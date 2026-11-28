// Unit tests for the pure logic modules. Run: node --test tests/
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as D from '../js/logic/dates.js';
import * as S from '../js/logic/schedule.js';
import { normalizeHabit, validateHabit, sortHabits, newHabit, habitEnd, TEMPLATES, COLORS, normalizeSettings } from '../js/logic/habits.js';
import { entryOutcome, toggleBoolean, incrementEntry, setEntry, entryId, isPaused, normalizeEntry } from '../js/logic/entries.js';
import { dayStatus, dayInfo, evalPeriod, occurrences, computeStreaks, currentStreak, bestStreak, periodProgress, crossedMilestone, streakUnit } from '../js/logic/streaks.js';
import { completionRate, rateWindows, strengthScore, totals, aggregateDay, perfectDays, buildCtx, scoreSeries, weekdayBreakdown, periodBars, monthGrid, yearGrid } from '../js/logic/stats.js';
import { buildBackup, validateBackup, mergeSnapshots, pruneTombstones, summarize, FORMAT_VERSION } from '../js/logic/backup-format.js';
import { csvEscape, entriesToCsv } from '../js/logic/csv.js';
import { icsEscape, foldLine, buildRRule, monthEndRule, remindersToIcs } from '../js/logic/ics.js';
import { APP_VERSION } from '../config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TODAY = '2026-11-28';
const NOW = '2026-11-28T09:15:00.000Z';

// ---------- fixtures ----------
const H = (partial = {}) => normalizeHabit({ id: 'h1', name: 'Test', startDate: '2026-11-01', ...partial });
const E = (date, value = 1, extra = {}) => ({ id: `h1:${date}`, habitId: 'h1', date, value, state: null, note: '', updatedAt: NOW, ...extra });
const ctx = (entries = [], { today = TODAY, weekStart = 1, pauses = [] } = {}) =>
  ({ today, weekStart, entries: new Map(entries.map((e) => [e.date, e])), pauses });
const days = (from, to) => D.rangeKeys(from, to);
const doneRange = (from, to) => days(from, to).map((d) => E(d));
const streaks = (h, c) => computeStreaks(h, c);

// ---------- 1. dates ----------
describe('dates', () => {
  test('logicalToday uses the wall clock on DST transition days (§4.1)', () => {
    const prev = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      // Fall back: 02:30 local (second pass) is still before 03:00 → previous day.
      assert.equal(D.logicalToday(new Date('2026-11-01T07:30:00Z'), 3), '2026-10-31');
      // Spring forward: 03:30 local is after 03:00 → same day.
      assert.equal(D.logicalToday(new Date('2026-03-08T07:30:00Z'), 3), '2026-03-08');
      assert.equal(D.logicalToday(new Date('2026-03-08T06:30:00Z'), 3), '2026-03-07'); // 01:30 local
    } finally {
      if (prev === undefined) delete process.env.TZ; else process.env.TZ = prev;
    }
  });
  test('addDays across month, year and leap boundaries', () => {
    assert.equal(D.addDays('2026-11-30', 1), '2026-12-01');
    assert.equal(D.addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(D.addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(D.addDays('2027-02-28', 1), '2027-03-01');
    assert.equal(D.addDays('2026-03-01', -1), '2026-02-28');
  });
  test('diffDays is exact across DST weeks', () => {
    for (const k of ['2026-03-29', '2026-10-25', '2026-03-08', '2026-11-01']) {
      assert.equal(D.diffDays(D.addDays(k, -3), D.addDays(k, 3)), 6);
      assert.ok(Number.isInteger(D.diffDays(k, D.addDays(k, 1))));
    }
    assert.equal(D.diffDays('2026-11-28', '2026-11-01'), -27);
  });
  test('weekday / startOfWeek / endOfWeek', () => {
    assert.equal(D.weekday('2026-11-28'), 6);
    assert.equal(D.weekday('2026-11-01'), 0);
    assert.equal(D.startOfWeek('2026-11-28', 1), '2026-11-23');
    assert.equal(D.startOfWeek('2026-11-28', 0), '2026-11-22');
    assert.equal(D.startOfWeek('2026-11-23', 1), '2026-11-23');
    assert.equal(D.startOfWeek('2026-11-29', 1), '2026-11-23');
    assert.equal(D.endOfWeek('2026-11-28', 1), '2026-11-29');
  });
  test('logicalToday honours dayStartHour', () => {
    assert.equal(D.logicalToday(new Date(2026, 10, 28, 1, 30), 3), '2026-11-27');
    assert.equal(D.logicalToday(new Date(2026, 10, 28, 1, 30), 0), '2026-11-28');
    assert.equal(D.logicalToday(new Date(2026, 10, 28, 3, 0), 3), '2026-11-28');
  });
  test('month helpers, rangeKeys', () => {
    assert.equal(D.daysInMonth(2026, 2), 28);
    assert.equal(D.daysInMonth(2028, 2), 29);
    assert.equal(D.startOfMonth('2026-11-28'), '2026-11-01');
    assert.equal(D.endOfMonth('2026-02-10'), '2026-02-28');
    assert.deepEqual(D.rangeKeys('2026-11-29', '2026-12-02'), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
    assert.deepEqual(D.rangeKeys('2026-12-02', '2026-11-29'), []);
    assert.equal(D.monthKey('2026-11-28'), '2026-11');
  });
  test('parseKey validation', () => {
    assert.throws(() => D.parseKey('2026-13-01'));
    assert.throws(() => D.parseKey('2026-02-30'));
    assert.throws(() => D.parseKey('26-1-1'));
    assert.deepEqual(D.parseKey('2026-11-28'), { y: 2026, m: 11, d: 28 });
    assert.equal(D.isValidKey('2026-02-29'), false);
    assert.equal(D.isValidKey('2028-02-29'), true);
    assert.equal(D.compareKeys('2026-01-01', '2026-01-02'), -1);
    assert.equal(D.minKey('2026-01-01', '2026-01-02'), '2026-01-01');
    assert.equal(D.maxKey('2026-01-01', '2026-01-02'), '2026-01-02');
  });
});

// ---------- 2. schedule ----------
describe('schedule', () => {
  test('isDue for each kind', () => {
    assert.equal(S.isDue({ kind: 'daily' }, TODAY), true);
    assert.equal(S.isDue({ kind: 'weekdays', days: [1, 3, 5] }, '2026-11-27'), true);
    assert.equal(S.isDue({ kind: 'weekdays', days: [1, 3, 5] }, TODAY), false);
    assert.equal(S.isDue({ kind: 'interval', every: 3, anchor: '2026-11-01' }, TODAY), true);
    assert.equal(S.isDue({ kind: 'interval', every: 3, anchor: '2026-11-01' }, '2026-11-27'), false);
    assert.equal(S.isDue({ kind: 'monthDays', days: [1, 15] }, '2026-11-15'), true);
    assert.equal(S.isDue({ kind: 'perPeriod', times: 3, period: 'week' }, TODAY), false);
  });
  test('interval anchor arithmetic, negative offsets are never due', () => {
    const s = { kind: 'interval', every: 3, anchor: '2026-11-10' };
    assert.equal(S.isDue(s, '2026-11-07'), false);
    assert.equal(S.isDue(s, '2026-11-10'), true);
    assert.equal(S.isDue(s, '2026-11-13'), true);
    assert.deepEqual(S.dueDatesBetween(s, '2026-11-01', '2026-11-20'), ['2026-11-10', '2026-11-13', '2026-11-16', '2026-11-19']);
    assert.deepEqual(S.dueDatesBetween({ kind: 'interval', every: 3, anchor: '2026-11-01' }, '2026-11-02', '2026-11-11'), ['2026-11-04', '2026-11-07', '2026-11-10']);
  });
  test('monthDays clamping', () => {
    const s31 = { kind: 'monthDays', days: [31] };
    assert.equal(S.isDue(s31, '2026-11-30'), true);
    assert.equal(S.isDue(s31, '2027-02-28'), true);
    assert.equal(S.isDue(s31, '2028-02-28'), false);
    assert.equal(S.isDue(s31, '2028-02-29'), true);
    assert.equal(S.isDue(s31, '2026-10-31'), true);
    assert.equal(S.isDue(s31, '2026-10-30'), false);
    assert.deepEqual(S.dueDatesBetween({ kind: 'monthDays', days: [30, 31] }, '2026-11-01', '2026-11-30'), ['2026-11-30']);
  });
  test('dueDatesBetween counts and nextDueDate', () => {
    assert.equal(S.dueDatesBetween({ kind: 'daily' }, '2026-11-01', '2026-11-30').length, 30);
    assert.equal(S.dueDatesBetween({ kind: 'weekdays', days: [1, 3, 5] }, '2026-11-02', '2026-11-28').length, 12);
    assert.deepEqual(S.dueDatesBetween({ kind: 'perPeriod', times: 2, period: 'week' }, '2026-11-01', '2026-11-30'), []);
    assert.equal(S.nextDueDate({ kind: 'weekdays', days: [1] }, TODAY), '2026-11-30');
    assert.equal(S.nextDueDate({ kind: 'daily' }, TODAY), TODAY);
    assert.equal(S.nextDueDate({ kind: 'monthDays', days: [31] }, '2026-11-01'), '2026-11-30');
    assert.equal(S.nextDueDate({ kind: 'perPeriod', times: 2, period: 'week' }, TODAY), TODAY);
  });
  test('validateSchedule', () => {
    assert.deepEqual(S.validateSchedule({ kind: 'daily' }), []);
    assert.ok(S.validateSchedule({ kind: 'weekdays', days: [] }).length);
    assert.ok(S.validateSchedule({ kind: 'interval', every: 1 }).length);
    assert.ok(S.validateSchedule({ kind: 'perPeriod', times: 8, period: 'week' }).length);
    assert.deepEqual(S.validateSchedule({ kind: 'perPeriod', times: 8, period: 'month' }), []);
    assert.ok(S.validateSchedule({ kind: 'monthDays', days: [0] }).length);
    assert.ok(S.validateSchedule({ kind: 'nope' }).length);
    assert.ok(S.validateSchedule(null).length);
  });
  test('normalizeSchedule sorts, dedupes and anchors', () => {
    assert.deepEqual(S.normalizeSchedule({ kind: 'weekdays', days: [5, 1, 3, 1] }), { kind: 'weekdays', days: [1, 3, 5] });
    assert.deepEqual(S.normalizeSchedule({ kind: 'interval', every: 3 }, '2026-11-05'), { kind: 'interval', every: 3, anchor: '2026-11-05' });
  });
  test('describeSchedule', () => {
    assert.equal(S.describeSchedule({ kind: 'daily' }), 'Every day');
    assert.equal(S.describeSchedule({ kind: 'weekdays', days: [1, 3, 5] }), 'Mon, Wed, Fri');
    assert.equal(S.describeSchedule({ kind: 'weekdays', days: [0, 1] }, 1), 'Mon, Sun');
    assert.equal(S.describeSchedule({ kind: 'weekdays', days: [0, 1] }, 0), 'Sun, Mon');
    assert.equal(S.describeSchedule({ kind: 'interval', every: 3 }), 'Every 3 days');
    assert.equal(S.describeSchedule({ kind: 'monthDays', days: [1, 15] }), 'On the 1st, 15th');
    assert.equal(S.describeSchedule({ kind: 'monthDays', days: [2, 3, 22] }), 'On the 2nd, 3rd, 22nd');
    assert.equal(S.describeSchedule({ kind: 'perPeriod', times: 3, period: 'week' }), '3× a week');
  });
  test('expectedPer30', () => {
    assert.equal(S.expectedPer30({ kind: 'daily' }), 30);
    assert.equal(S.expectedPer30({ kind: 'interval', every: 3 }), 10);
    assert.equal(S.expectedPer30({ kind: 'perPeriod', times: 1, period: 'month' }), 1);
  });
});

// ---------- 3. entryOutcome ----------
describe('entryOutcome', () => {
  const b = H();
  const least = H({ type: 'numeric', target: 20, comparison: 'atLeast' });
  const most = H({ type: 'numeric', target: 2, comparison: 'atMost' });
  test('boolean', () => {
    assert.equal(entryOutcome(b, null), 'none');
    assert.equal(entryOutcome(b, E(TODAY, 1)), 'done');
    assert.equal(entryOutcome(b, E(TODAY, null)), 'none');
  });
  test('atLeast', () => {
    assert.equal(entryOutcome(least, E(TODAY, null)), 'none');
    assert.equal(entryOutcome(least, E(TODAY, 0)), 'none');
    assert.equal(entryOutcome(least, E(TODAY, 12)), 'partial');
    assert.equal(entryOutcome(least, E(TODAY, 20)), 'done');
    assert.equal(entryOutcome(least, E(TODAY, 25)), 'done');
  });
  test('atMost', () => {
    assert.equal(entryOutcome(most, E(TODAY, null)), 'none');
    assert.equal(entryOutcome(most, E(TODAY, 0)), 'done');
    assert.equal(entryOutcome(most, E(TODAY, 2)), 'done');
    assert.equal(entryOutcome(most, E(TODAY, 3)), 'failed');
  });
  test('skip / fail overrides', () => {
    assert.equal(entryOutcome(b, E(TODAY, 1, { state: 'skip' })), 'skipped');
    assert.equal(entryOutcome(least, E(TODAY, 50, { state: 'fail' })), 'failed');
  });
});

// ---------- 4. dayStatus ----------
describe('dayStatus', () => {
  const daily = H();
  const mwf = H({ schedule: { kind: 'weekdays', days: [1, 3, 5] } });
  test('pending today, missed in the past', () => {
    assert.equal(dayStatus(daily, TODAY, ctx()), 'pending');
    assert.equal(dayStatus(daily, '2026-11-27', ctx()), 'missed');
    assert.equal(dayStatus(daily, '2026-11-27', ctx([E('2026-11-27')])), 'done');
  });
  test('unscheduled and extra', () => {
    assert.equal(dayStatus(mwf, '2026-11-15', ctx()), 'unscheduled');
    const info = dayInfo(mwf, '2026-11-15', ctx([E('2026-11-15')]));
    assert.equal(info.status, 'done');
    assert.equal(info.extra, true);
    assert.equal(dayInfo(mwf, '2026-11-16', ctx([E('2026-11-16')])).extra, false);
  });
  test('paused: habit pause, * pause, open-ended pause; done wins in a pause', () => {
    const p1 = [{ id: 'p', habitId: 'h1', from: '2026-11-10', to: '2026-11-12' }];
    assert.equal(dayStatus(daily, '2026-11-11', ctx([], { pauses: p1 })), 'paused');
    assert.equal(dayStatus(daily, '2026-11-13', ctx([], { pauses: p1 })), 'missed');
    const pAll = [{ id: 'p', habitId: '*', from: '2026-11-10', to: '2026-11-12' }];
    assert.equal(dayStatus(daily, '2026-11-12', ctx([], { pauses: pAll })), 'paused');
    const open = [{ id: 'p', habitId: 'h1', from: '2026-11-20', to: null }];
    assert.equal(dayStatus(daily, TODAY, ctx([], { pauses: open })), 'paused');
    assert.equal(dayStatus(daily, '2026-11-21', ctx([E('2026-11-21')], { pauses: open })), 'done');
    const other = [{ id: 'p', habitId: 'h2', from: '2026-11-01', to: null }];
    assert.equal(dayStatus(daily, '2026-11-21', ctx([], { pauses: other })), 'missed');
  });
  test('out before startDate and after archivedAt; future', () => {
    assert.equal(dayStatus(daily, '2026-10-31', ctx()), 'out');
    assert.equal(dayStatus(daily, '2026-11-29', ctx()), 'future');
    const arch = H({ archivedAt: '2026-11-20T12:00:00.000Z' });
    assert.equal(dayStatus(arch, '2026-11-20', ctx()), 'missed');
    assert.equal(dayStatus(arch, '2026-11-21', ctx()), 'out');
  });
  test('autoMeet', () => {
    const soda = H({ type: 'numeric', target: 0, comparison: 'atMost', autoMeet: true });
    assert.equal(dayStatus(soda, '2026-11-05', ctx()), 'done');
    assert.equal(dayStatus(soda, TODAY, ctx()), 'pending');
    assert.equal(dayStatus(soda, '2026-11-10', ctx([E('2026-11-10', 2)])), 'failed');
  });
  test('period-based: open and partial', () => {
    const w = H({ schedule: { kind: 'perPeriod', times: 3, period: 'week' } });
    assert.equal(dayStatus(w, '2026-11-20', ctx()), 'open');
    const num = H({ type: 'numeric', target: 10, schedule: { kind: 'perPeriod', times: 3, period: 'week' } });
    assert.equal(dayStatus(num, '2026-11-20', ctx([E('2026-11-20', 4)])), 'partial');
  });
  test('failed today makes today a missed occurrence', () => {
    const occs = occurrences(daily, ctx([E(TODAY, null, { state: 'fail' })]));
    assert.equal(occs.at(-1).status, 'missed');
  });
});

// ---------- 5. Worked examples §4.7 ----------
describe('streaks: worked examples (§4.7)', () => {
  test('1. daily with a skip', () => {
    const h = H();
    const base = [...doneRange('2026-11-01', '2026-11-04'), E('2026-11-05', null, { state: 'skip' }), ...doneRange('2026-11-06', '2026-11-27')];
    assert.deepEqual(streaks(h, ctx(base)), { current: 26, best: 26, unit: 'days' });
    assert.deepEqual(streaks(h, ctx([...base, E(TODAY)])), { current: 27, best: 27, unit: 'days' });
    const holed = base.filter((e) => e.date !== '2026-11-20');
    assert.deepEqual(streaks(h, ctx(holed)), { current: 7, best: 18, unit: 'days' });
  });
  test('2. daily, today failed', () => {
    const h = H();
    const es = [...doneRange('2026-11-01', '2026-11-27'), E(TODAY, null, { state: 'fail' })];
    const r = streaks(h, ctx(es));
    assert.equal(r.current, 0);
    assert.equal(r.best, 27);
  });
  test('3. weekdays Mon/Wed/Fri', () => {
    const h = H({ startDate: '2026-11-02', schedule: { kind: 'weekdays', days: [1, 3, 5] } });
    const due = S.dueDatesBetween(h.schedule, '2026-11-02', TODAY);
    assert.deepEqual(due, ['2026-11-02', '2026-11-04', '2026-11-06', '2026-11-09', '2026-11-11', '2026-11-13', '2026-11-16', '2026-11-18', '2026-11-20', '2026-11-23', '2026-11-25', '2026-11-27']);
    const es = due.filter((d) => d !== '2026-11-11').map((d) => E(d));
    assert.deepEqual(streaks(h, ctx(es)), { current: 7, best: 7, unit: 'times' });
    assert.deepEqual(streaks(h, ctx([...es, E('2026-11-15')])), { current: 7, best: 7, unit: 'times' });
  });
  test('4. interval every 3 days', () => {
    const h = H({ schedule: { kind: 'interval', every: 3, anchor: '2026-11-01' } });
    const due = S.dueDatesBetween(h.schedule, '2026-11-01', TODAY);
    assert.deepEqual(due, ['2026-11-01', '2026-11-04', '2026-11-07', '2026-11-10', '2026-11-13', '2026-11-16', '2026-11-19', '2026-11-22', '2026-11-25', '2026-11-28']);
    const c = ctx(due.slice(0, -1).map((d) => E(d)));
    assert.deepEqual(streaks(h, c), { current: 9, best: 9, unit: 'times' });
    assert.equal(dayStatus(h, TODAY, c), 'pending');
  });
  test('5. monthDays [31] clamps', () => {
    const s = { kind: 'monthDays', days: [31] };
    assert.deepEqual(S.dueDatesBetween(s, '2026-10-01', '2027-02-28'), ['2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28']);
    assert.deepEqual(S.dueDatesBetween({ kind: 'monthDays', days: [30, 31] }, '2026-11-01', '2026-11-30'), ['2026-11-30']);
  });
  test('6. 3× per week', () => {
    const h = H({ startDate: '2026-11-02', schedule: { kind: 'perPeriod', times: 3, period: 'week' } });
    const es = [
      E('2026-11-02'), E('2026-11-04'), E('2026-11-06'),
      E('2026-11-10'), E('2026-11-12'),
      E('2026-11-16'), E('2026-11-17'), E('2026-11-18'),
      E('2026-11-24'),
    ];
    const occs = occurrences(h, ctx(es));
    assert.deepEqual(occs.map((o) => o.status), ['met', 'missed', 'met', 'pending']);
    assert.deepEqual(streaks(h, ctx(es)), { current: 1, best: 1, unit: 'weeks' });
    const more = [...es, E('2026-11-25'), E('2026-11-26')];
    assert.equal(streaks(h, ctx(more)).current, 2);
    // Skipped Mon–Fri, only Saturday done
    const sk = [...days('2026-11-16', '2026-11-20').map((d) => E(d, null, { state: 'skip' })), E('2026-11-21')];
    const p = occurrences(h, ctx(sk))[2];
    assert.equal(p.required, 2);
    assert.equal(p.doneDays, 1);
    assert.equal(p.status, 'missed');
  });
  test('7. 3× per week starting on a Saturday is clipped', () => {
    const h = H({ startDate: '2026-11-07', schedule: { kind: 'perPeriod', times: 3, period: 'week' } });
    const first = occurrences(h, ctx())[0];
    assert.equal(first.start, '2026-11-07');
    assert.equal(first.end, '2026-11-08');
    assert.equal(first.required, 2);
  });
  test('8. 5× per month with an October pause bridges Sep → Nov', () => {
    const h = H({ startDate: '2026-09-01', schedule: { kind: 'perPeriod', times: 5, period: 'month' } });
    const pauses = [{ id: 'p', habitId: 'h1', from: '2026-10-01', to: '2026-10-31' }];
    const es = [...days('2026-09-01', '2026-09-05'), ...days('2026-11-01', '2026-11-05')].map((d) => E(d));
    const c = ctx(es, { pauses });
    assert.deepEqual(occurrences(h, c).map((o) => o.status), ['met', 'neutral', 'met']);
    assert.deepEqual(streaks(h, c), { current: 2, best: 2, unit: 'months' });
  });
  test('9. "No soda" atMost 0 with autoMeet', () => {
    const h = H({ name: 'No soda', type: 'numeric', target: 0, unit: 'cans', comparison: 'atMost', autoMeet: true });
    const c = ctx([E('2026-11-10', 2)]);
    assert.equal(dayStatus(h, '2026-11-10', c), 'failed');
    assert.deepEqual(streaks(h, c), { current: 17, best: 17, unit: 'days' });
    assert.equal(totals(h, c).daysSinceLastSlip, 18);
  });
  test('10. numeric atLeast partial', () => {
    const h = H({ type: 'numeric', target: 20, unit: 'pages' });
    assert.equal(dayStatus(h, TODAY, ctx([E(TODAY, 12)])), 'pending');
    assert.equal(occurrences(h, ctx([E(TODAY, 12)])).at(-1).status, 'pending');
    assert.equal(dayStatus(h, '2026-11-27', ctx([E('2026-11-27', 12)])), 'missed');
    assert.equal(dayInfo(h, '2026-11-27', ctx([E('2026-11-27', 12)])).outcome, 'partial');
  });
});

// ---------- 6. Streak extras ----------
describe('streak extras', () => {
  test('a skip bridges but does not count', () => {
    const occs = ['met', 'met', 'neutral', 'met'].map((status) => ({ status, start: 'x', end: 'x' }));
    assert.equal(currentStreak(occs), 3);
    assert.equal(bestStreak(occs).count, 3);
  });
  test('consecutive skips at the start', () => {
    const h = H();
    const es = [...days('2026-11-01', '2026-11-05').map((d) => E(d, null, { state: 'skip' })), ...doneRange('2026-11-06', '2026-11-27')];
    assert.deepEqual(streaks(h, ctx(es)), { current: 22, best: 22, unit: 'days' });
  });
  test('best >= current; empty habit → 0/0', () => {
    const h = H({ startDate: TODAY });
    assert.deepEqual(streaks(h, ctx()), { current: 0, best: 0, unit: 'days' });
    const future = H({ startDate: '2026-12-05' });
    assert.deepEqual(occurrences(future, ctx()), []);
    assert.deepEqual(bestStreak([]), { count: 0, start: null, end: null });
  });
  test('archived habit streak ends at archive day', () => {
    const h = H({ archivedAt: '2026-11-10T12:00:00.000Z' });
    const c = ctx(doneRange('2026-11-01', '2026-11-10'));
    const occs = occurrences(h, c);
    assert.equal(occs.length, 10);
    assert.deepEqual(streaks(h, c), { current: 10, best: 10, unit: 'days' });
    assert.equal(habitEnd(h, TODAY), '2026-11-10');
  });
  test('weekStart changes week periods', () => {
    const h = H({ startDate: '2026-11-02', schedule: { kind: 'perPeriod', times: 2, period: 'week' } });
    const es = [E('2026-11-08'), E('2026-11-09')]; // Sun + Mon
    const mon = occurrences(h, ctx(es, { weekStart: 1 }));
    const sun = occurrences(h, ctx(es, { weekStart: 0 }));
    assert.equal(mon[0].status, 'missed'); // Mon-start: Sun 8 alone in week 1
    assert.equal(sun[1].status, 'met'); // Sun-start: Nov 8 + 9 same week
    assert.notDeepEqual(mon.map((o) => o.start), sun.map((o) => o.start));
  });
  test('streakUnit and milestones', () => {
    assert.equal(streakUnit({ kind: 'monthDays', days: [1] }), 'times');
    assert.equal(crossedMilestone(6, 7, 'days'), 7);
    assert.equal(crossedMilestone(7, 8, 'days'), null);
    assert.equal(crossedMilestone(3, 4, 'weeks'), 4);
    assert.equal(crossedMilestone(2, 3, 'months'), 3);
  });
});

// ---------- 7. periodProgress ----------
describe('periodProgress', () => {
  test('archived mid-period: the clipped period is missed, not pending (§4.5)', () => {
    const h = H({ schedule: { kind: 'perPeriod', times: 3, period: 'week' }, archivedAt: '2026-11-24T12:00:00.000Z' });
    const r = evalPeriod(h, '2026-11-23', '2026-11-29', ctx([]));
    assert.equal(r.status, 'missed');
    assert.equal(r.end, '2026-11-24');
  });
  test('current week with skips', () => {
    const h = H({ schedule: { kind: 'perPeriod', times: 3, period: 'week' } });
    const c = ctx([E('2026-11-23'), E('2026-11-24', null, { state: 'skip' }), E('2026-11-25')]);
    const p = periodProgress(h, TODAY, c);
    assert.equal(p.doneDays, 2);
    assert.equal(p.required, 3); // 6 available
    assert.equal(p.status, 'pending');
    assert.equal(p.start, '2026-11-23');
    assert.equal(p.end, '2026-11-29');
  });
  test('clipping at the start date', () => {
    const h = H({ startDate: TODAY, schedule: { kind: 'perPeriod', times: 3, period: 'week' } });
    const p = periodProgress(h, TODAY, ctx([E(TODAY)]));
    assert.equal(p.required, 2); // Sat + Sun
    assert.equal(p.doneDays, 1);
    const p2 = periodProgress(h, TODAY, ctx([E(TODAY), E('2026-11-29')], { today: '2026-11-29' }));
    assert.equal(p2.status, 'met');
  });
});

// ---------- 8. Rates ----------
describe('rates', () => {
  test('neutral and pending excluded; window inclusive', () => {
    const occs = [
      { start: '2026-11-01', end: '2026-11-01', status: 'met' },
      { start: '2026-11-02', end: '2026-11-02', status: 'missed' },
      { start: '2026-11-03', end: '2026-11-03', status: 'neutral' },
      { start: '2026-11-04', end: '2026-11-04', status: 'pending' },
    ];
    assert.deepEqual(completionRate(occs, '2026-11-01', '2026-11-04'), { met: 1, missed: 1, rate: 0.5 });
    assert.deepEqual(completionRate(occs, '2026-11-02', '2026-11-02'), { met: 0, missed: 1, rate: 0 });
    assert.equal(completionRate(occs, '2026-11-03', '2026-11-04').rate, null);
    assert.equal(completionRate([], '2026-11-01', '2026-11-30').rate, null);
  });
  test('current period counts only when met', () => {
    const h = H({ startDate: '2026-11-16', schedule: { kind: 'perPeriod', times: 2, period: 'week' } });
    const es = [E('2026-11-16'), E('2026-11-17')];
    assert.deepEqual(rateWindows(h, ctx(es)).d30, { met: 1, missed: 0, rate: 1 });
    const es2 = [...es, E('2026-11-23'), E('2026-11-24')];
    assert.deepEqual(rateWindows(h, ctx(es2)).d30, { met: 2, missed: 0, rate: 1 });
  });
  test('rateWindows on daily', () => {
    const h = H();
    const r = rateWindows(h, ctx(doneRange('2026-11-14', '2026-11-27')));
    assert.deepEqual(r.d7, { met: 6, missed: 0, rate: 1 });
    assert.equal(r.d30.met, 14);
    assert.equal(r.d30.missed, 13);
    assert.equal(r.all.met, 14);
  });
});

// ---------- 9. Score ----------
describe('strength score', () => {
  const occ = (s) => ({ status: s, start: 'x', end: 'x' });
  test('30 perfect days ≈ 0.8', () => {
    const s = strengthScore(H(), Array(30).fill(occ('met')));
    assert.ok(s >= 0.79 && s <= 0.81, String(s));
  });
  test('all misses → 0; skips unchanged; monotone', () => {
    assert.equal(strengthScore(H(), Array(10).fill(occ('missed'))), 0);
    const a = strengthScore(H(), [occ('met'), occ('met')]);
    const b = strengthScore(H(), [occ('met'), occ('neutral'), occ('met'), occ('neutral')]);
    assert.equal(a, b);
    let prev = 0;
    for (let i = 1; i <= 40; i++) {
      const s = strengthScore(H(), Array(i).fill(occ('met')));
      assert.ok(s > prev);
      prev = s;
    }
  });
  test('weekly perPeriod with ~4 met periods ≈ 0.8', () => {
    const h = H({ schedule: { kind: 'perPeriod', times: 3, period: 'week' } });
    const s = strengthScore(h, Array(4).fill(occ('met')));
    assert.ok(s > 0.75 && s < 0.85, String(s));
  });
  test('scoreSeries is ascending for perfect habit', () => {
    const h = H();
    const c = ctx(doneRange('2026-11-01', '2026-11-27'));
    const series = scoreSeries(h, occurrences(h, c), '2026-11-10');
    assert.equal(series[0].key, '2026-11-10');
    assert.ok(series.at(-1).score > series[0].score);
  });
});

// ---------- 10. Totals ----------
describe('totals', () => {
  test('completions include extras; sum; daysSinceLastSlip', () => {
    const mwf = H({ startDate: '2026-11-02', schedule: { kind: 'weekdays', days: [1, 3, 5] } });
    const t = totals(mwf, ctx([E('2026-11-02'), E('2026-11-15'), E('2026-11-16', null, { state: 'skip' }), E('2026-11-18', null, { state: 'fail' })]));
    assert.equal(t.completions, 2);
    assert.equal(t.skipped, 1);
    assert.equal(t.failed, 1);
    assert.equal(t.firstDate, '2026-11-02');
    assert.equal(t.daysSinceLastSlip, null);
    const num = H({ type: 'numeric', target: 10 });
    assert.equal(totals(num, ctx([E('2026-11-02', 4), E('2026-11-03', 12.5)])).sum, 16.5);
    const most = H({ type: 'numeric', target: 1, comparison: 'atMost' });
    assert.equal(totals(most, ctx()).daysSinceLastSlip, 27);
  });
  test('periodBars sums values for every numeric habit (atMost too)', () => {
    const h = H({ type: 'numeric', comparison: 'atMost', target: 1, unit: 'cans' });
    const c = ctx([E('2026-11-24', 2), E('2026-11-25', 0), E('2026-11-26', 3)]);
    assert.equal(periodBars(h, c, 'week', 1).at(-1).value, 5);
  });
  test('weekdayBreakdown, periodBars, monthGrid, yearGrid', () => {
    const h = H();
    const c = ctx(doneRange('2026-11-01', '2026-11-27'));
    const wb = weekdayBreakdown(h, c);
    assert.equal(wb.length, 7);
    assert.equal(wb[6].rate, 1);
    const bars = periodBars(h, c, 'week', 4);
    assert.equal(bars.length, 4);
    assert.equal(bars.at(-1).start, '2026-11-23');
    assert.equal(bars.at(-1).value, 5);
    const g = monthGrid(h, c, 2026, 11, 1);
    assert.equal(g.weeks[0].filter(Boolean)[0].key, '2026-11-01');
    assert.equal(g.weeks[0].indexOf(g.weeks[0].find(Boolean)), 6); // Sunday last with Monday start
    const y = yearGrid(TODAY, 1, () => 1);
    assert.equal(y.length, 53);
    assert.equal(y.at(-1)[5].key, TODAY);
    assert.equal(y.at(-1)[6].future, true);
  });
});

// ---------- 11. Aggregate ----------
describe('aggregate', () => {
  test('aggregateDay levels and perfectDays', () => {
    const a = normalizeHabit({ id: 'a', name: 'A', startDate: '2026-11-01' });
    const b = normalizeHabit({ id: 'b', name: 'B', startDate: '2026-11-01' });
    const w = normalizeHabit({ id: 'w', name: 'W', startDate: '2026-11-01', schedule: { kind: 'perPeriod', times: 2, period: 'week' } });
    const ent = [
      { habitId: 'a', date: '2026-11-20', value: 1 }, { habitId: 'b', date: '2026-11-20', value: 1 },
      { habitId: 'a', date: '2026-11-21', value: 1 }, { habitId: 'b', date: '2026-11-21', value: null, state: 'skip' },
      { habitId: 'a', date: '2026-11-22', value: 1 },
    ].map((e) => normalizeEntry(e));
    const habits = [a, b, w];
    const ctxById = new Map(habits.map((h) => [h.id, buildCtx(h, ent, [], TODAY, 1)]));
    const d20 = aggregateDay(habits, ctxById, '2026-11-20');
    assert.equal(d20.active, 3);
    assert.equal(d20.done, 2);
    assert.equal(d20.level, 3);
    assert.equal(d20.perfect, true);
    assert.equal(aggregateDay(habits, ctxById, '2026-11-21').perfect, true);
    assert.equal(aggregateDay(habits, ctxById, '2026-11-22').perfect, false);
    assert.equal(aggregateDay(habits, ctxById, '2026-11-23').level, 0);
    assert.equal(perfectDays(habits, ctxById, '2026-11-01', TODAY), 2);
  });
});

// ---------- 12. Entry helpers ----------
describe('entry helpers', () => {
  const b = H();
  test('toggleBoolean none → done → null', () => {
    const e1 = toggleBoolean(b, null, TODAY, NOW);
    assert.equal(e1.value, 1);
    assert.equal(e1.id, entryId('h1', TODAY));
    assert.equal(toggleBoolean(b, e1, TODAY, NOW), null);
  });
  test('toggleBoolean keeps a note', () => {
    const e = toggleBoolean(b, E(TODAY, 1, { note: 'hi' }), TODAY, NOW);
    assert.equal(e.value, null);
    assert.equal(e.note, 'hi');
  });
  test('toggleBoolean from skip sets done', () => {
    const e = toggleBoolean(b, E(TODAY, null, { state: 'skip' }), TODAY, NOW);
    assert.equal(e.state, null);
    assert.equal(e.value, 1);
  });
  test('incrementEntry clears skip, never below 0', () => {
    const n = H({ type: 'numeric', target: 5 });
    const e = incrementEntry(n, E(TODAY, 3, { state: 'skip' }), TODAY, 1, NOW);
    assert.equal(e.state, null);
    assert.equal(e.value, 1);
    assert.equal(incrementEntry(n, E(TODAY, 1), TODAY, -5, NOW).value, 0);
    assert.equal(incrementEntry(n, E(TODAY, 0.1), TODAY, 0.2, NOW).value, 0.3);
  });
  test('setEntry', () => {
    assert.equal(setEntry(b, E(TODAY), TODAY, { state: 'clear', note: '' }, NOW), null);
    assert.equal(setEntry(b, null, TODAY, { state: 'skip' }, NOW).state, 'skip');
    const n = H({ type: 'numeric', target: 5 });
    assert.equal(setEntry(n, null, TODAY, { state: 'done' }, NOW).value, 5);
    assert.equal(setEntry(n, null, TODAY, { value: 2.345 }, NOW).value, 2.35);
    assert.equal(setEntry(n, null, TODAY, { value: '' , note: '' }, NOW), null);
  });
  test('isPaused', () => {
    assert.equal(isPaused([{ habitId: '*', from: '2026-11-01', to: null }], 'x', TODAY), true);
    assert.equal(isPaused([{ habitId: 'y', from: '2026-11-01', to: null }], 'x', TODAY), false);
  });
});

// ---------- 13. Backup format ----------
const snap = () => ({
  habits: [H({ updatedAt: '2026-11-20T00:00:00.000Z' })],
  entries: [E('2026-11-20', 1, { updatedAt: '2026-11-20T00:00:00.000Z' })],
  pauses: [],
  tombstones: [],
  settings: normalizeSettings({ googleClientId: 'abc.apps.googleusercontent.com', updatedAt: '2026-11-01T00:00:00.000Z' }),
});
const meta = { appVersion: APP_VERSION, schemaVersion: 1, deviceId: 'dev1', now: NOW };

describe('backup format', () => {
  test('round trip', () => {
    const b = buildBackup(snap(), meta);
    const v = validateBackup(JSON.parse(JSON.stringify(b)));
    assert.equal(v.ok, true, v.errors.join());
    assert.equal(v.backup.data.habits.length, 1);
    assert.equal(v.backup.data.entries.length, 1);
    assert.deepEqual(v.backup.data.habits[0], snap().habits[0]);
    assert.equal(summarize(v.backup).habits, 1);
    assert.equal(b.counts.entries, 1);
  });
  test('rejects wrong format / newer version', () => {
    assert.equal(validateBackup({ format: 'x', formatVersion: 1, data: {} }).ok, false);
    const r = validateBackup({ format: 'steady-backup', formatVersion: FORMAT_VERSION + 1, data: {} });
    assert.equal(r.ok, false);
    assert.match(r.errors[0], /newer version/);
    assert.equal(validateBackup(null).ok, false);
    assert.equal(validateBackup({ format: 'steady-backup', formatVersion: 1, data: { habits: 'x' } }).ok, false);
  });
  test('drops orphans and invalid records with warnings', () => {
    const s = snap();
    s.entries.push({ ...E('2026-11-21'), habitId: 'ghost', id: 'ghost:2026-11-21' });
    s.habits.push({ name: 'no id' });
    const v = validateBackup(JSON.parse(JSON.stringify(buildBackup(s, meta))));
    assert.equal(v.ok, true);
    assert.equal(v.backup.data.entries.length, 1);
    assert.equal(v.backup.data.habits.length, 1);
    assert.equal(v.warnings.length, 2);
  });
  test('googleClientId never in output', () => {
    const json = JSON.stringify(buildBackup(snap(), meta));
    assert.equal(json.includes('googleClientId'), false);
    assert.equal(json.includes('apps.googleusercontent.com'), false);
  });
});

// ---------- 14. Merge ----------
describe('mergeSnapshots', () => {
  const T1 = '2026-11-20T00:00:00.000Z', T2 = '2026-11-21T00:00:00.000Z', T3 = '2026-11-22T00:00:00.000Z';
  const hab = (id, updatedAt, name = id) => normalizeHabit({ id, name, startDate: '2026-11-01', updatedAt });
  const ent = (habitId, date, updatedAt, value = 1) => ({ id: `${habitId}:${date}`, habitId, date, value, state: null, note: '', updatedAt });
  const S0 = (o = {}) => ({ habits: [], entries: [], pauses: [], tombstones: [], settings: normalizeSettings({}), ...o });

  test('newer wins on both sides; tie keeps local', () => {
    const local = S0({ habits: [hab('a', T2, 'A-local'), hab('b', T1, 'B-local'), hab('c', T1, 'C-local')] });
    const inc = S0({ habits: [hab('a', T1, 'A-inc'), hab('b', T2, 'B-inc'), hab('c', T1, 'C-inc')] });
    const { merged, stats } = mergeSnapshots(local, inc, { now: NOW });
    const names = Object.fromEntries(merged.habits.map((h) => [h.id, h.name]));
    assert.deepEqual(names, { a: 'A-local', b: 'B-inc', c: 'C-local' });
    assert.deepEqual(stats, { added: 0, updated: 1, deleted: 0, unchanged: 2 });
  });
  test('tombstones delete older records, newer edits resurrect', () => {
    const local = S0({ habits: [hab('a', T1), hab('b', T3)] });
    const inc = S0({ tombstones: [
      { id: 'habits:a', store: 'habits', key: 'a', deletedAt: T2 },
      { id: 'habits:b', store: 'habits', key: 'b', deletedAt: T2 },
    ] });
    const { merged, stats } = mergeSnapshots(local, inc, { now: NOW });
    assert.deepEqual(merged.habits.map((h) => h.id), ['b']);
    assert.equal(stats.deleted, 1);
    assert.equal(merged.tombstones.length, 2);
  });
  test('union of one-sided records + orphan cleanup', () => {
    const local = S0({ habits: [hab('a', T1)], entries: [ent('a', '2026-11-20', T1)] });
    const inc = S0({
      habits: [hab('b', T1)],
      entries: [ent('b', '2026-11-20', T1), ent('a', '2026-11-21', T1)],
      pauses: [{ id: 'p1', habitId: 'a', from: '2026-11-01', to: null, note: '', updatedAt: T1 }, { id: 'p2', habitId: '*', from: '2026-11-01', to: null, note: '', updatedAt: T1 }],
      tombstones: [{ id: 'habits:a', store: 'habits', key: 'a', deletedAt: T2 }],
    });
    const { merged, stats } = mergeSnapshots(local, inc, { now: NOW });
    assert.deepEqual(merged.habits.map((h) => h.id), ['b']);
    assert.deepEqual(merged.entries.map((e) => e.id), ['b:2026-11-20']);
    assert.deepEqual(merged.pauses.map((p) => p.id), ['p2']);
    assert.deepEqual(stats, { added: 3, updated: 0, deleted: 2, unchanged: 0 });
  });
  test('settings: newer wins, local clientId kept', () => {
    const local = S0({ settings: normalizeSettings({ theme: 'dark', googleClientId: 'local.apps.googleusercontent.com', updatedAt: T1 }) });
    const inc = S0({ settings: normalizeSettings({ theme: 'light', updatedAt: T2 }) });
    const { merged } = mergeSnapshots(local, inc, { now: NOW });
    assert.equal(merged.settings.theme, 'light');
    assert.equal(merged.settings.googleClientId, 'local.apps.googleusercontent.com');
    const { merged: m2 } = mergeSnapshots(inc, local, { now: NOW });
    assert.equal(m2.settings.theme, 'light');
  });
  test('idempotent', () => {
    const local = S0({ habits: [hab('a', T1)], entries: [ent('a', '2026-11-20', T1)] });
    const inc = S0({ habits: [hab('a', T2, 'new'), hab('b', T1)], entries: [ent('b', '2026-11-21', T1)] });
    const once = mergeSnapshots(local, inc, { now: NOW }).merged;
    const twice = mergeSnapshots(once, inc, { now: NOW });
    assert.deepEqual(twice.merged, once);
    assert.equal(twice.stats.added + twice.stats.updated + twice.stats.deleted, 0);
  });
  test('tombstones pruned after 400 days', () => {
    const old = { id: 'habits:x', store: 'habits', key: 'x', deletedAt: '2025-01-01T00:00:00.000Z' };
    const fresh = { id: 'habits:y', store: 'habits', key: 'y', deletedAt: '2026-11-01T00:00:00.000Z' };
    assert.deepEqual(pruneTombstones([old, fresh], NOW), [fresh]);
    const { merged } = mergeSnapshots(S0({ tombstones: [old] }), S0({ tombstones: [fresh] }), { now: NOW });
    assert.deepEqual(merged.tombstones, [fresh]);
  });
});

// ---------- 15. CSV ----------
describe('csv', () => {
  test('escaping, BOM, header', () => {
    assert.equal(csvEscape('a,b'), '"a,b"');
    assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
    assert.equal(csvEscape('l1\nl2'), '"l1\nl2"');
    assert.equal(csvEscape(null), '');
    assert.equal(csvEscape(3), '3');
    const h = H({ name: 'Read, daily', type: 'numeric', target: 20, unit: 'pages' });
    const out = entriesToCsv([h], [E('2026-11-20', 12, { note: 'ch "3"' }), { ...E('2026-11-21'), habitId: 'ghost' }]);
    assert.equal(out.charCodeAt(0), 0xfeff);
    const lines = out.slice(1).split('\r\n');
    assert.equal(lines[0], 'habit,habit_id,date,status,value,unit,note');
    assert.equal(lines[1], '"Read, daily",h1,2026-11-20,partial,12,pages,"ch ""3"""');
    assert.equal(lines.length, 3); // header, row, trailing ''
  });
});

// ---------- 16. ICS ----------
describe('ics', () => {
  test('buildRRule for each kind', () => {
    assert.equal(buildRRule({ kind: 'daily' }), 'FREQ=DAILY');
    assert.equal(buildRRule({ kind: 'weekdays', days: [1, 3, 5] }), 'FREQ=WEEKLY;BYDAY=MO,WE,FR');
    assert.equal(buildRRule({ kind: 'interval', every: 3 }), 'FREQ=DAILY;INTERVAL=3');
    assert.equal(buildRRule({ kind: 'monthDays', days: [1, 31] }), 'FREQ=MONTHLY;BYMONTHDAY=1,31');
    // Clamp only in months that are too short (§4.2), never BYMONTHDAY=-1 in every month.
    assert.equal(monthEndRule({ kind: 'monthDays', days: [1, 31] }), 'FREQ=MONTHLY;BYMONTH=2,4,6,9,11;BYMONTHDAY=-1');
    assert.equal(monthEndRule({ kind: 'monthDays', days: [29] }), 'FREQ=MONTHLY;BYMONTH=2;BYMONTHDAY=-1');
    assert.equal(monthEndRule({ kind: 'monthDays', days: [30, 31] }), 'FREQ=MONTHLY;BYMONTH=2;BYMONTHDAY=-1');
    assert.equal(monthEndRule({ kind: 'monthDays', days: [15] }), null);
    assert.equal(buildRRule({ kind: 'monthDays', days: [15] }), 'FREQ=MONTHLY;BYMONTHDAY=15');
    assert.equal(buildRRule({ kind: 'perPeriod', times: 3, period: 'week' }), 'FREQ=DAILY');
  });
  test('escaping', () => {
    assert.equal(icsEscape('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
  });
  test('folding at 75 octets incl. multi-byte', () => {
    const long = 'SUMMARY:' + '📚'.repeat(60) + 'x'.repeat(50);
    const folded = foldLine(long);
    for (const l of folded.split('\r\n')) assert.ok(Buffer.byteLength(l, 'utf8') <= 75);
    assert.equal(folded.split('\r\n').map((l, i) => (i ? l.slice(1) : l)).join(''), long);
    assert.equal(foldLine('short'), 'short');
  });
  test('remindersToIcs', () => {
    const h = H({ name: 'Read, a lot; really', emoji: '📚', reminders: [{ id: 'r1', time: '08:30' }], schedule: { kind: 'weekdays', days: [1] } });
    const ics = remindersToIcs([h, H({ id: 'h2' })], { today: TODAY, nowIso: NOW });
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.includes('\r\nUID:h1-r1@steady.local\r\n'));
    assert.ok(ics.includes('DTSTART:20261130T083000\r\n'));
    assert.ok(ics.includes('RRULE:FREQ=WEEKLY;BYDAY=MO'));
    assert.ok(ics.includes('TRIGGER:PT0M'));
    assert.ok(ics.includes('Read\\, a lot\\; really'));
    assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
    assert.equal(ics.replace(/\r\n/g, '').includes('\n'), false);
    assert.equal(remindersToIcs([H()], { today: TODAY, nowIso: NOW }), '');
    const m = H({ id: 'h3', reminders: [{ id: 'r1', time: '09:00' }], schedule: { kind: 'monthDays', days: [31] } });
    const ics2 = remindersToIcs([m], { today: TODAY, nowIso: NOW });
    assert.equal((ics2.match(/BEGIN:VEVENT/g) || []).length, 2);
    assert.ok(ics2.includes('RRULE:FREQ=MONTHLY;BYMONTHDAY=31\r\n'));
    assert.ok(ics2.includes('DTSTART:20261130T090000\r\nDURATION:PT5M\r\nRRULE:FREQ=MONTHLY;BYMONTH=2,4,6,9,11;BYMONTHDAY=-1'));
    assert.ok(ics2.includes('DTSTART:20261231T090000\r\nDURATION:PT5M\r\nRRULE:FREQ=MONTHLY;BYMONTHDAY=31'));
  });
});

// ---------- 17. Habits ----------
describe('habits', () => {
  test('validateHabit messages', () => {
    const ok = { name: 'Read', type: 'boolean', schedule: { kind: 'daily' }, startDate: TODAY, reminders: [] };
    assert.deepEqual(validateHabit(ok), {});
    assert.equal(validateHabit({ ...ok, name: '  ' }).name, 'Name is required');
    assert.ok(validateHabit({ ...ok, type: 'numeric', target: 0, step: 1, comparison: 'atLeast' }).target);
    assert.deepEqual(validateHabit({ ...ok, type: 'numeric', target: 0, step: 1, comparison: 'atMost' }), {});
    assert.ok(validateHabit({ ...ok, schedule: { kind: 'weekdays', days: [] } }).schedule);
    assert.ok(validateHabit({ ...ok, startDate: '2026-12-01' }, { today: TODAY }).startDate);
    assert.ok(validateHabit({ ...ok, reminders: [{ time: '25:00' }] }).reminders);
  });
  test('normalizeHabit fills defaults and coerces types', () => {
    const h = normalizeHabit({ id: 'x', name: '  Walk ', target: 'abc', color: 'neon', order: '3', schedule: { kind: 'weekdays', days: [] }, startDate: '2026-11-01' });
    assert.equal(h.name, 'Walk');
    assert.equal(h.color, 'indigo');
    assert.equal(h.order, 3);
    assert.equal(h.target, 1);
    assert.equal(h.type, 'boolean');
    assert.deepEqual(h.schedule, { kind: 'daily' });
    assert.equal(h.emoji, '✅');
    assert.equal(h.archivedAt, null);
    assert.equal(normalizeHabit({ name: 'no id' }), null);
    const n = normalizeHabit({ id: 'y', type: 'numeric', target: '5', comparison: 'atMost', autoMeet: true, startDate: '2026-11-01' });
    assert.equal(n.target, 5);
    assert.equal(n.autoMeet, true);
    assert.ok(COLORS.length === 10);
  });
  test('newHabit + templates', () => {
    const h = newHabit(TEMPLATES[0], { now: NOW, today: TODAY, id: 'new' });
    assert.equal(h.startDate, TODAY);
    assert.equal(h.type, 'numeric');
    assert.equal(h.target, 8);
    assert.equal(TEMPLATES.length, 3);
  });
  test('sortHabits by section, order, name', () => {
    const list = [
      normalizeHabit({ id: '1', name: 'b', section: 'anytime', order: 0, startDate: TODAY }),
      normalizeHabit({ id: '2', name: 'a', section: 'morning', order: 5, startDate: TODAY }),
      normalizeHabit({ id: '3', name: 'c', section: 'morning', order: 1, startDate: TODAY }),
      normalizeHabit({ id: '4', name: 'a', section: 'anytime', order: 0, startDate: TODAY }),
    ];
    assert.deepEqual(sortHabits(list).map((h) => h.id), ['3', '2', '4', '1']);
  });
});

// ---------- 18. Packaging guard ----------
describe('packaging', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const version = /const VERSION = '([^']+)'/.exec(sw)?.[1];
  const shellSrc = /const SHELL = \[([\s\S]*?)\];/.exec(sw)?.[1] || '';
  const shell = [...shellSrc.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  test('sw VERSION === APP_VERSION', () => {
    assert.equal(version, APP_VERSION);
  });
  test('every SHELL entry exists', () => {
    assert.ok(shell.length > 20);
    for (const p of shell) {
      if (p === './') continue;
      assert.ok(fs.existsSync(path.join(ROOT, p)), `missing ${p}`);
    }
  });
  test('every js file is in SHELL', () => {
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
    const files = walk(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js')).map((f) => path.relative(ROOT, f).split(path.sep).join('/'));
    for (const f of files) assert.ok(shell.includes(f), `${f} not in SHELL`);
  });
  test('manifest is valid JSON with icons that exist', () => {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
    assert.equal(m.display, 'standalone');
    for (const i of m.icons) assert.ok(fs.existsSync(path.join(ROOT, i.src)), i.src);
  });
});
