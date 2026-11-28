// Pure status / occurrence / streak logic (§4). Normative rules live in SPEC.md §4.
import { addDays, rangeKeys, maxKey, minKey, logicalDayOfIso } from './dates.js';
import { isDue, isPeriodic, periodBounds } from './schedule.js';
import { entryOutcome, isPaused } from './entries.js';

/**
 * @typedef {{ today: string, weekStart: 0|1, entries: Map<string, any>, pauses: any[],
 *             end?: string, archivedDay?: string|null, dayStartHour?: number }} CalcContext
 */

/** Last logical day the habit was active, ignoring `today` (null if not archived). */
export function archivedDay(habit, ctx) {
  if (ctx.archivedDay !== undefined) return ctx.archivedDay;
  return habit.archivedAt ? logicalDayOfIso(habit.archivedAt, ctx.dayStartHour || 0) : null;
}

/** min(today, archived day) */
export function evalEnd(habit, ctx) {
  if (ctx.end) return ctx.end;
  const a = archivedDay(habit, ctx);
  return a ? minKey(ctx.today, a) : ctx.today;
}

export function dayInfo(habit, key, ctx) {
  const entry = ctx.entries.get(key) || null;
  const outcome = entryOutcome(habit, entry);
  const info = { status: 'out', extra: false, value: entry?.value ?? null, note: entry?.note || '', outcome, entry };
  const arch = archivedDay(habit, ctx);
  if (key < habit.startDate || (arch && key > arch)) return info;
  if (key > ctx.today) { info.status = 'future'; return info; }
  const periodic = isPeriodic(habit.schedule);
  const due = !periodic && isDue(habit.schedule, key);
  if (isPaused(ctx.pauses, habit.id, key)) {
    if (outcome === 'done') { info.status = 'done'; info.extra = !periodic && !due; }
    else info.status = 'paused';
    return info;
  }
  if (outcome === 'done') { info.status = 'done'; info.extra = !periodic && !due; return info; }
  if (outcome === 'skipped') { info.status = 'skipped'; return info; }
  if (outcome === 'failed') { info.status = 'failed'; return info; }
  const isToday = key === ctx.today;
  if (!periodic) {
    if (!due) {
      if (outcome === 'partial') { info.status = 'partial'; info.extra = true; }
      else info.status = 'unscheduled';
      return info;
    }
    if (isToday) { info.status = 'pending'; return info; }
    if (outcome === 'partial') { info.status = 'missed'; return info; }
    if (habit.autoMeet) { info.status = 'done'; info.value = 0; return info; }
    info.status = 'missed';
    return info;
  }
  if (outcome === 'partial') { info.status = 'partial'; return info; }
  if (habit.autoMeet && !isToday) { info.status = 'done'; info.value = 0; return info; }
  info.status = 'open';
  return info;
}

export function dayStatus(habit, key, ctx) {
  return dayInfo(habit, key, ctx).status;
}

const OCC_FROM_DAY = { done: 'met', skipped: 'neutral', paused: 'neutral', missed: 'missed', failed: 'missed', pending: 'pending' };

/** Evaluate one period [ps, pe] of a perPeriod habit. */
export function evalPeriod(habit, ps, pe, ctx) {
  const arch = archivedDay(habit, ctx);
  const cs = maxKey(ps, habit.startDate);
  const ce = arch ? minKey(pe, arch) : pe;
  let doneDays = 0, available = 0;
  for (const k of rangeKeys(cs, ce)) {
    if (k > ctx.today) {
      if (!isPaused(ctx.pauses, habit.id, k)) available++;
      continue;
    }
    const st = dayStatus(habit, k, ctx);
    if (st === 'done') doneDays++;
    if (st !== 'skipped' && st !== 'paused') available++;
  }
  const times = habit.schedule.times;
  const required = Math.min(times, available);
  let status;
  if (required === 0) status = 'neutral';
  else if (doneDays >= required) status = 'met';
  else if (ps <= ctx.today && ctx.today <= ce) status = 'pending'; // clipped end: archived periods can't stay pending
  else status = 'missed';
  return { start: cs, end: ce, periodStart: ps, periodEnd: pe, status, doneDays, required, times };
}

export function occurrences(habit, ctx) {
  const end = evalEnd(habit, ctx);
  const start = habit.startDate;
  const out = [];
  if (start > end) return out;
  if (!isPeriodic(habit.schedule)) {
    for (const k of rangeKeys(start, end)) {
      if (!isDue(habit.schedule, k)) continue;
      const st = dayStatus(habit, k, ctx);
      out.push({ start: k, end: k, status: OCC_FROM_DAY[st] || 'neutral' });
    }
    return out;
  }
  let { start: ps, end: pe } = periodBounds(habit.schedule, start, ctx.weekStart);
  while (ps <= end) {
    out.push(evalPeriod(habit, ps, pe, ctx));
    const next = periodBounds(habit.schedule, addDays(pe, 1), ctx.weekStart);
    ps = next.start; pe = next.end;
  }
  return out;
}

export function currentStreak(occs) {
  let n = 0;
  for (let i = occs.length - 1; i >= 0; i--) {
    const s = occs[i].status;
    if (s === 'pending' || s === 'neutral') continue;
    if (s === 'met') n++;
    else break;
  }
  return n;
}

export function bestStreak(occs) {
  let best = { count: 0, start: null, end: null };
  let run = 0, runStart = null;
  for (const o of occs) {
    if (o.status === 'met') {
      if (run === 0) runStart = o.start;
      run++;
      if (run > best.count) best = { count: run, start: runStart, end: o.end };
    } else if (o.status === 'missed') {
      run = 0; runStart = null;
    }
  }
  return best;
}

export function streakUnit(schedule) {
  switch (schedule.kind) {
    case 'daily': return 'days';
    case 'perPeriod': return schedule.period === 'month' ? 'months' : 'weeks';
    default: return 'times';
  }
}

export function computeStreaks(habit, ctx, occs = occurrences(habit, ctx)) {
  const current = currentStreak(occs);
  const best = Math.max(bestStreak(occs).count, current);
  return { current, best, unit: streakUnit(habit.schedule) };
}

export function periodProgress(habit, key, ctx) {
  const { start, end } = periodBounds(habit.schedule, key, ctx.weekStart);
  const p = evalPeriod(habit, start, end, ctx);
  return { doneDays: p.doneDays, times: p.times, required: p.required, start, end, status: p.status };
}

const MILESTONES = {
  days: [7, 30, 100, 365],
  times: [7, 30, 100, 365],
  weeks: [4, 12, 52],
  months: [3, 6, 12],
};

export function crossedMilestone(prev, next, unit) {
  let hit = null;
  for (const m of MILESTONES[unit] || []) if (prev < m && next >= m) hit = m;
  return hit;
}
