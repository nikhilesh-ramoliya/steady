// Pure entry helpers (§3.2, §4.3).
import { isValidKey } from './dates.js';

const EPOCH = '1970-01-01T00:00:00.000Z';

export function entryId(habitId, date) {
  return `${habitId}:${date}`;
}

export function roundValue(v) {
  return Math.round(v * 100) / 100;
}

function cleanValue(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return roundValue(n);
}

export function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.habitId !== 'string' || !raw.habitId || !isValidKey(raw.date)) return null;
  return {
    id: entryId(raw.habitId, raw.date),
    habitId: raw.habitId,
    date: raw.date,
    value: cleanValue(raw.value),
    state: raw.state === 'skip' || raw.state === 'fail' ? raw.state : null,
    note: typeof raw.note === 'string' ? raw.note.slice(0, 500) : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : EPOCH,
  };
}

export function normalizePause(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.habitId !== 'string' || !raw.habitId || !isValidKey(raw.from)) return null;
  const to = raw.to == null || raw.to === '' ? null : raw.to;
  if (to !== null && (!isValidKey(to) || to < raw.from)) return null;
  return {
    id: raw.id,
    habitId: raw.habitId,
    from: raw.from,
    to,
    note: typeof raw.note === 'string' ? raw.note.slice(0, 280) : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : EPOCH,
  };
}

export function isEmptyEntry(e) {
  return !e || (e.value == null && e.state == null && !e.note);
}

export function entryOutcome(habit, entry) {
  if (!entry) return 'none';
  if (entry.state === 'skip') return 'skipped';
  if (entry.state === 'fail') return 'failed';
  const v = entry.value;
  if (habit.type === 'boolean') return v != null && v >= 1 ? 'done' : 'none';
  if (habit.comparison === 'atMost') {
    if (v == null) return 'none';
    return v <= habit.target ? 'done' : 'failed';
  }
  if (v == null || v <= 0) return 'none';
  return v >= habit.target ? 'done' : 'partial';
}

function base(habit, entry, date, now) {
  return {
    id: entryId(habit.id, date),
    habitId: habit.id,
    date,
    value: entry?.value ?? null,
    state: entry?.state ?? null,
    note: entry?.note ?? '',
    updatedAt: now,
  };
}

const finalize = (e) => (isEmptyEntry(e) ? null : e);

/** Tap on a boolean check button. Returns the new entry, or null meaning "delete". */
export function toggleBoolean(habit, entry, date, now) {
  const e = base(habit, entry, date, now);
  if (entry?.state) { e.state = null; e.value = 1; return e; }
  if (entryOutcome(habit, entry) === 'done') {
    e.value = null;
    return finalize(e);
  }
  e.value = 1;
  e.state = null;
  return e;
}

export function incrementEntry(habit, entry, date, delta, now) {
  const e = base(habit, entry, date, now);
  e.state = null;
  e.value = roundValue(Math.max(0, (entry?.state ? 0 : entry?.value || 0) + delta));
  return e;
}

/**
 * Apply an edit from the entry sheet.
 * state: 'done' | 'skip' | 'fail' | 'clear' | null (null = keep value-only status)
 */
export function setEntry(habit, entry, date, { state, value, note } = {}, now) {
  const e = base(habit, entry, date, now);
  if (note !== undefined) e.note = String(note ?? '').slice(0, 500);
  if (value !== undefined) e.value = cleanValue(value);
  if (state === 'skip' || state === 'fail') {
    e.state = state;
    if (habit.type === 'boolean') e.value = null;
  } else if (state === 'done') {
    e.state = null;
    if (habit.type === 'boolean') e.value = 1;
    else if (entryOutcome(habit, { value: e.value }) !== 'done') {
      e.value = habit.comparison === 'atMost' ? 0 : habit.target;
    }
  } else if (state === 'clear') {
    e.state = null;
    e.value = null;
  } else {
    e.state = null;
    if (habit.type === 'boolean' && e.value != null) e.value = e.value >= 1 ? 1 : null;
  }
  return finalize(e);
}

export function indexByDate(entries) {
  const map = new Map();
  for (const e of entries) map.set(e.date, e);
  return map;
}

export function isPaused(pauses, habitId, key) {
  for (const p of pauses || []) {
    if ((p.habitId === habitId || p.habitId === '*') && p.from <= key && (p.to == null || key <= p.to)) return true;
  }
  return false;
}
