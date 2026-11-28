// Pure statistics (§4.8).
import {
  addDays, diffDays, rangeKeys, weekday, startOfWeek, startOfMonth, endOfMonth,
  parseKey, daysInMonth, toKey, logicalDayOfIso, minKey,
} from './dates.js';
import { expectedPer30, isPeriodic, isDue, periodBounds } from './schedule.js';
import { indexByDate } from './entries.js';
import { dayInfo, dayStatus, occurrences, evalEnd, evalPeriod } from './streaks.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Key used to place an occurrence in a window: date for date-based, period end for periods. */
function occKey(o, to) {
  if (o.periodEnd) {
    // The current (met) period counts on `to` when the window ends inside it.
    if (o.periodEnd > to && o.periodStart <= to) return o.status === 'met' ? to : null;
    return o.periodEnd;
  }
  return o.end;
}

export function completionRate(occs, from, to) {
  let met = 0, missed = 0;
  for (const o of occs) {
    const k = occKey(o, to);
    if (k == null || k < from || k > to) continue;
    if (o.status === 'met') met++;
    else if (o.status === 'missed') missed++;
  }
  return { met, missed, rate: met + missed === 0 ? null : met / (met + missed) };
}

export function rateWindows(habit, ctx, occs = occurrences(habit, ctx)) {
  const t = ctx.today;
  return {
    d7: completionRate(occs, addDays(t, -6), t),
    d30: completionRate(occs, addDays(t, -29), t),
    d90: completionRate(occs, addDays(t, -89), t),
    d365: completionRate(occs, addDays(t, -364), t),
    all: completionRate(occs, '0000-01-01', t),
  };
}

function alphaFor(schedule) {
  const k = expectedPer30(schedule);
  return 1 - Math.pow(0.2, 1 / Math.max(k, 1));
}

export function strengthScore(habit, occs) {
  const a = alphaFor(habit.schedule);
  let s = 0;
  for (const o of occs) {
    if (o.status === 'met') s = s * (1 - a) + a;
    else if (o.status === 'missed') s = s * (1 - a);
  }
  return s;
}

/** Score after each occurrence whose end is >= from: [{ key, score }]. */
export function scoreSeries(habit, occs, from) {
  const a = alphaFor(habit.schedule);
  let s = 0;
  const out = [];
  let startVal = null;
  for (const o of occs) {
    if (o.status === 'met') s = s * (1 - a) + a;
    else if (o.status === 'missed') s = s * (1 - a);
    else if (o.status === 'pending') continue;
    const key = o.end;
    if (key < from) { startVal = s; continue; }
    if (startVal !== null && out.length === 0) out.push({ key: from, score: startVal });
    out.push({ key, score: s });
  }
  return out;
}

export function totals(habit, ctx) {
  const end = evalEnd(habit, ctx);
  let completions = 0, skipped = 0, failed = 0, sum = 0, firstDate = null, lastFail = null;
  for (const k of rangeKeys(habit.startDate, end)) {
    const info = dayInfo(habit, k, ctx);
    if (info.status === 'done') { completions++; if (!firstDate) firstDate = k; }
    else if (info.status === 'skipped') skipped++;
    else if (info.status === 'failed') { failed++; lastFail = k; }
    if (habit.type === 'numeric' && info.entry && info.entry.value != null && !info.entry.state) sum += info.entry.value;
  }
  sum = Math.round(sum * 100) / 100;
  let daysSinceLastSlip = null;
  if (habit.comparison === 'atMost' && habit.type === 'numeric' && habit.startDate <= ctx.today) {
    daysSinceLastSlip = diffDays(lastFail || habit.startDate, ctx.today);
  }
  return { completions, skipped, failed, sum, firstDate, daysSinceLastSlip };
}

export function weekdayBreakdown(habit, ctx, occs = null) {
  const rows = Array.from({ length: 7 }, () => ({ met: 0, missed: 0, rate: null }));
  if (!isPeriodic(habit.schedule)) {
    for (const o of occs || occurrences(habit, ctx)) {
      const r = rows[weekday(o.start)];
      if (o.status === 'met') r.met++;
      else if (o.status === 'missed') r.missed++;
    }
  } else {
    const end = evalEnd(habit, ctx);
    for (const k of rangeKeys(habit.startDate, end)) {
      const st = dayStatus(habit, k, ctx);
      const r = rows[weekday(k)];
      if (st === 'done') r.met++;
      else if ((st === 'open' || st === 'partial') && k < ctx.today) r.missed++;
    }
  }
  for (const r of rows) r.rate = r.met + r.missed ? r.met / (r.met + r.missed) : null;
  return rows;
}

export function periodBars(habit, ctx, period = 'week', count = 12) {
  const bars = [];
  let start = period === 'month' ? startOfMonth(ctx.today) : startOfWeek(ctx.today, ctx.weekStart);
  const starts = [];
  for (let i = 0; i < count; i++) {
    starts.unshift(start);
    start = period === 'month' ? startOfMonth(addDays(start, -1)) : addDays(start, -7);
  }
  const end = evalEnd(habit, ctx);
  for (const s of starts) {
    const e = period === 'month' ? endOfMonth(s) : addDays(s, 6);
    let value = 0;
    for (const k of rangeKeys(s > habit.startDate ? s : habit.startDate, minKey(e, end))) {
      const info = dayInfo(habit, k, ctx);
      if (habit.type === 'numeric') {
        if (info.entry && !info.entry.state && info.entry.value) value += info.entry.value;
      } else if (info.status === 'done') value++;
    }
    const { m, d } = parseKey(s);
    const label = period === 'month' ? MONTHS[m - 1] : `${d} ${MONTHS[m - 1]}`;
    bars.push({ start: s, end: e, label, value: Math.round(value * 100) / 100 });
  }
  return bars;
}

export function monthGrid(habit, ctx, y, m, weekStart = 1) {
  const first = toKey(y, m, 1);
  const lead = (weekday(first) - weekStart + 7) % 7;
  const cells = Array(lead).fill(null);
  for (let d = 1; d <= daysInMonth(y, m); d++) {
    const key = toKey(y, m, d);
    const info = dayInfo(habit, key, ctx);
    const due = isPeriodic(habit.schedule) ? null : isDue(habit.schedule, key);
    cells.push({ key, ...info, due });
  }
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { weeks, y, m };
}

/** 53 columns × 7 cells ending with the week that contains endKey. */
export function yearGrid(endKey, weekStart, valueFn) {
  const lastWeek = startOfWeek(endKey, weekStart);
  const first = addDays(lastWeek, -52 * 7);
  const columns = [];
  for (let c = 0; c < 53; c++) {
    const col = [];
    for (let r = 0; r < 7; r++) {
      const key = addDays(first, c * 7 + r);
      col.push({ key, future: key > endKey, value: key > endKey ? null : valueFn(key) });
    }
    columns.push(col);
  }
  return columns;
}

export function aggregateDay(habits, ctxById, key) {
  let active = 0, done = 0;
  let perfectEligible = 0, perfectOk = true, perfectDone = 0;
  for (const h of habits) {
    const ctx = ctxById.get ? ctxById.get(h.id) : ctxById[h.id];
    if (!ctx) continue;
    const end = evalEnd(h, ctx);
    if (key < h.startDate || key > end) continue;
    active++;
    const st = dayStatus(h, key, ctx);
    if (st === 'done') done++;
    if (!h.archivedAt && !isPeriodic(h.schedule) && isDue(h.schedule, key)) {
      perfectEligible++;
      if (st === 'done') perfectDone++;
      else if (st !== 'skipped' && st !== 'paused') perfectOk = false;
    }
  }
  const ratio = active ? done / active : 0;
  const level = done === 0 ? 0 : ratio <= 0.25 ? 1 : ratio <= 0.5 ? 2 : ratio <= 0.75 ? 3 : 4;
  return { active, done, level, perfect: perfectEligible > 0 && perfectOk && perfectDone > 0 };
}

export function perfectDays(habits, ctxById, from, to) {
  let n = 0;
  for (const k of rangeKeys(from, to)) if (aggregateDay(habits, ctxById, k).perfect) n++;
  return n;
}

/**
 * Build the CalcContext for one habit.
 * allEntries: Entry[] (any habits) or Map<habitId, Entry[]>.
 */
export function buildCtx(habit, allEntries, allPauses, today, weekStart = 1, dayStartHour = 0) {
  const list = allEntries instanceof Map
    ? allEntries.get(habit.id) || []
    : (allEntries || []).filter((e) => e.habitId === habit.id);
  const archivedDayKey = habit.archivedAt ? logicalDayOfIso(habit.archivedAt, dayStartHour) : null;
  return {
    today,
    weekStart,
    dayStartHour,
    entries: indexByDate(list),
    pauses: (allPauses || []).filter((p) => p.habitId === habit.id || p.habitId === '*'),
    archivedDay: archivedDayKey,
    end: archivedDayKey ? minKey(today, archivedDayKey) : today,
  };
}

/** Group entries by habit id → Map<habitId, Entry[]>. */
export function groupEntries(entries) {
  const m = new Map();
  for (const e of entries) {
    if (!m.has(e.habitId)) m.set(e.habitId, []);
    m.get(e.habitId).push(e);
  }
  return m;
}

export { periodBounds, evalPeriod };
