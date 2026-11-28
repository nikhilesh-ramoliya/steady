// Pure habit record helpers (§3.2).
import { isValidKey, logicalDayOfIso, minKey } from './dates.js';
import { normalizeSchedule, validateSchedule } from './schedule.js';

export const COLORS = ['indigo', 'blue', 'teal', 'green', 'lime', 'amber', 'orange', 'red', 'pink', 'purple'];
export const SECTIONS = ['anytime', 'morning', 'afternoon', 'evening'];
/** Display order of sections on Today. */
export const SECTION_ORDER = ['morning', 'afternoon', 'evening', 'anytime'];

const EPOCH = '1970-01-01T00:00:00.000Z';
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'system',
  weekStart: 1,
  dayStartHour: 0,
  googleClientId: '',
  autoBackup: true,
  staleBackupHours: 24,
  remindersEnabled: false,
  celebrate: true,
  updatedAt: EPOCH,
});

export function normalizeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_SETTINGS;
  const int = (v, lo, hi, def) => (Number.isInteger(v) && v >= lo && v <= hi ? v : def);
  return {
    theme: ['system', 'light', 'dark'].includes(r.theme) ? r.theme : d.theme,
    weekStart: r.weekStart === 0 || r.weekStart === 1 ? r.weekStart : d.weekStart,
    dayStartHour: int(r.dayStartHour, 0, 6, d.dayStartHour),
    googleClientId: typeof r.googleClientId === 'string' ? r.googleClientId.trim() : '',
    autoBackup: typeof r.autoBackup === 'boolean' ? r.autoBackup : d.autoBackup,
    staleBackupHours: int(r.staleBackupHours, 1, 24 * 30, d.staleBackupHours),
    remindersEnabled: typeof r.remindersEnabled === 'boolean' ? r.remindersEnabled : d.remindersEnabled,
    celebrate: typeof r.celebrate === 'boolean' ? r.celebrate : d.celebrate,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : d.updatedAt,
  };
}

const str = (v, max) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
const graphemes = (s) => Array.from(s);

export function newHabit(partial, { now, today, id }) {
  return normalizeHabit({
    emoji: '✅',
    color: 'indigo',
    type: 'boolean',
    schedule: { kind: 'daily' },
    section: 'anytime',
    reminders: [],
    archivedAt: null,
    order: 0,
    ...partial,
    id,
    startDate: partial?.startDate || today,
    createdAt: now,
    updatedAt: now,
  });
}

export function normalizeHabit(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : EPOCH;
  let startDate = isValidKey(raw.startDate) ? raw.startDate : createdAt.slice(0, 10);
  if (!isValidKey(startDate)) return null;
  const type = raw.type === 'numeric' ? 'numeric' : 'boolean';
  const comparison = type === 'numeric' && raw.comparison === 'atMost' ? 'atMost' : 'atLeast';
  let target = 1, step = 1, unit = '';
  if (type === 'numeric') {
    const t = Number(raw.target);
    target = comparison === 'atMost'
      ? (Number.isFinite(t) && t >= 0 ? t : 0)
      : (Number.isFinite(t) && t > 0 ? t : 1);
    const s = Number(raw.step);
    step = Number.isFinite(s) && s > 0 ? s : 1;
    unit = str(raw.unit, 16).trim();
  }
  let schedule = normalizeSchedule(raw.schedule || { kind: 'daily' }, startDate);
  if (validateSchedule(schedule).length) schedule = { kind: 'daily' };
  const emoji = graphemes(str(raw.emoji, 64).trim()).slice(0, 8).join('') || '✅';
  const reminders = (Array.isArray(raw.reminders) ? raw.reminders : [])
    .filter((r) => r && TIME_RE.test(r.time))
    .slice(0, 3)
    .map((r, i) => ({ id: typeof r.id === 'string' && r.id ? r.id : `r${i + 1}`, time: r.time }));
  const name = str(raw.name, 200).trim().slice(0, 60) || 'Untitled';
  return {
    id: raw.id,
    name,
    emoji,
    color: COLORS.includes(raw.color) ? raw.color : 'indigo',
    description: str(raw.description, 280),
    why: str(raw.why, 280),
    type,
    target,
    unit,
    comparison,
    step,
    autoMeet: type === 'numeric' && comparison === 'atMost' && raw.autoMeet === true,
    schedule,
    section: SECTIONS.includes(raw.section) ? raw.section : 'anytime',
    reminders,
    startDate,
    archivedAt: typeof raw.archivedAt === 'string' && raw.archivedAt ? raw.archivedAt : null,
    order: Number.isFinite(Number(raw.order)) ? Math.trunc(Number(raw.order)) : 0,
    createdAt,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : createdAt,
  };
}

/** Validates user-entered habit fields. Returns { field: message }; empty object = valid. */
export function validateHabit(habit, { today } = {}) {
  const e = {};
  const h = habit || {};
  const name = typeof h.name === 'string' ? h.name.trim() : '';
  if (!name) e.name = 'Name is required';
  else if (name.length > 60) e.name = 'Name must be 60 characters or fewer';
  if (typeof h.emoji === 'string' && graphemes(h.emoji.trim()).length > 8) e.emoji = 'Use at most 8 characters';
  if (h.color != null && !COLORS.includes(h.color)) e.color = 'Pick a color';
  if (h.type !== 'boolean' && h.type !== 'numeric') e.type = 'Pick a type';
  if (h.type === 'numeric') {
    const t = Number(h.target);
    if (h.target === '' || h.target == null || !Number.isFinite(t)) e.target = 'Enter a number';
    else if (h.comparison === 'atMost' ? t < 0 : t <= 0) {
      e.target = h.comparison === 'atMost' ? 'Target must be 0 or more' : 'Target must be more than 0';
    }
    const s = Number(h.step);
    if (h.step === '' || h.step == null || !Number.isFinite(s) || s <= 0) e.step = 'Step must be more than 0';
    if (typeof h.unit === 'string' && h.unit.length > 16) e.unit = 'Unit must be 16 characters or fewer';
    if (h.comparison !== 'atLeast' && h.comparison !== 'atMost') e.comparison = 'Pick a goal';
  }
  const sErr = validateSchedule(h.schedule);
  if (sErr.length) e.schedule = sErr.join('. ');
  if (Array.isArray(h.reminders)) {
    if (h.reminders.length > 3) e.reminders = 'Up to 3 reminders';
    else if (h.reminders.some((r) => !TIME_RE.test(r?.time || ''))) e.reminders = 'Enter a valid time (HH:MM)';
  }
  if (!isValidKey(h.startDate)) e.startDate = 'Enter a valid start date';
  else if (today && h.startDate > today) e.startDate = 'Start date can’t be in the future';
  if (typeof h.description === 'string' && h.description.length > 280) e.description = 'Keep it under 280 characters';
  if (typeof h.why === 'string' && h.why.length > 280) e.why = 'Keep it under 280 characters';
  return e;
}

export function habitEnd(habit, today, dayStartHour = 0) {
  if (!habit.archivedAt) return today;
  return minKey(today, logicalDayOfIso(habit.archivedAt, dayStartHour));
}

export function isActive(habit) {
  return !habit.archivedAt;
}

export function sortHabits(habits) {
  return [...habits].sort((a, b) =>
    SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section) ||
    a.order - b.order ||
    a.name.localeCompare(b.name));
}

export function sortByOrder(habits) {
  return [...habits].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

export const TEMPLATES = [
  { name: 'Drink water', emoji: '💧', color: 'blue', type: 'numeric', target: 8, unit: 'glasses', step: 1, comparison: 'atLeast', schedule: { kind: 'daily' }, section: 'anytime' },
  { name: 'Read', emoji: '📚', color: 'amber', type: 'numeric', target: 20, unit: 'pages', step: 5, comparison: 'atLeast', schedule: { kind: 'daily' }, section: 'evening' },
  { name: 'Meditate', emoji: '🧘', color: 'teal', type: 'boolean', schedule: { kind: 'daily' }, section: 'morning' },
];
