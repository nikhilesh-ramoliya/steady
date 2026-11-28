// Stats: aggregate heatmap, perfect days, per-habit table, vacation mode (§5.4).
import { h } from '../ui/dom.js';
import { icon, emptyState, confirmDialog } from '../ui/components.js';
import { yearHeatmap } from '../ui/charts.js';
import { formatPercent, formatShortDate, formatFullDate, streakText } from '../ui/format.js';
import { startOfMonth, addDays } from '../logic/dates.js';
import { buildCtx, groupEntries, aggregateDay, rateWindows, strengthScore, yearGrid } from '../logic/stats.js';
import { occurrences, computeStreaks } from '../logic/streaks.js';
import { pauseSheet } from './habit-detail.js';

export const title = 'Stats';

const STRINGS = {
  title: 'Stats',
  year: 'All habits, last 12 months',
  perfect: (n, m) => `Perfect days: ${n} this month · ${m} total`,
  perfectHint: 'A perfect day is one where every scheduled habit was done (skips and pauses are fine).',
  table: 'Habits by strength',
  habit: 'Habit',
  score: 'Strength',
  streak: 'Current / best',
  rate: '30-day',
  vacation: 'Vacation mode',
  vacationText: 'Pause all habits for a while without breaking streaks.',
  vacationOn: (to) => `Vacation mode is on${to ? ` until ${to}` : ''}.`,
  start: 'Start vacation',
  end: 'End vacation',
  empty: 'No stats yet',
  emptyText: 'Stats appear once you’ve added a habit and checked in.',
};

const idle = (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 300 }) : setTimeout(fn, 1));

export async function render(outlet, params, app) {
  const settings = app.settings;
  const today = app.today();
  const { habits, entries, pauses } = await app.repo.loadAll();
  outlet.appendChild(h('header', { class: 'view-head' }, h('h1', null, STRINGS.title)));
  if (!habits.length) {
    outlet.appendChild(emptyState({ emoji: '📊', title: STRINGS.empty, text: STRINGS.emptyText,
      actions: [h('a', { href: '#/habits/new', class: 'btn btn-primary' }, 'New habit')] }));
    return;
  }
  const byHabit = groupEntries(entries);
  const ctxById = new Map(habits.map((x) => [x.id, buildCtx(x, byHabit, pauses, today, settings.weekStart, settings.dayStartHour)]));
  const earliest = habits.reduce((m, x) => (x.startDate < m ? x.startDate : m), today);

  // Aggregate heatmap
  const agg = new Map();
  const cols = yearGrid(today, settings.weekStart, (key) => {
    if (key < earliest) return null;
    const a = aggregateDay(habits, ctxById, key);
    agg.set(key, a);
    return a.active ? a.level : null;
  });
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'agg-h' },
    h('h2', { id: 'agg-h' }, STRINGS.year),
    yearHeatmap(cols, {
      color: 'indigo', label: STRINGS.year,
      describe: (d) => { const a = agg.get(d.key); return a ? `${formatShortDate(d.key)}: ${a.done} of ${a.active} done${a.perfect ? ' · perfect' : ''}` : formatShortDate(d.key); },
    })));

  // Perfect days
  const monthStart = startOfMonth(today);
  let perfectAll = 0, perfectMonth = 0;
  const from = earliest > addDays(today, -730) ? earliest : addDays(today, -730);
  for (let k = from; k <= today; k = addDays(k, 1)) {
    const a = agg.get(k) || aggregateDay(habits, ctxById, k);
    if (a.perfect) { perfectAll++; if (k >= monthStart) perfectMonth++; }
  }
  outlet.appendChild(h('section', { class: 'card perfect' },
    h('p', { class: 'perfect-line' }, '⭐ ', STRINGS.perfect(perfectMonth, perfectAll)),
    h('p', { class: 'muted small' }, STRINGS.perfectHint)));

  // Per-habit table (computed lazily)
  const tbody = h('tbody');
  const table = h('table', { class: 'stats-table' },
    h('caption', { class: 'sr-only' }, STRINGS.table),
    h('thead', null, h('tr', null,
      h('th', { scope: 'col' }, STRINGS.habit), h('th', { scope: 'col', class: 'num' }, STRINGS.score),
      h('th', { scope: 'col', class: 'num' }, STRINGS.streak), h('th', { scope: 'col', class: 'num' }, STRINGS.rate))),
    tbody);
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'tbl-h' }, h('h2', { id: 'tbl-h' }, STRINGS.table), h('div', { class: 'table-wrap' }, table)));

  const rows = [];
  let cancelled = false;
  const queue = habits.filter((x) => !x.archivedAt).concat(habits.filter((x) => x.archivedAt));
  const step = () => {
    if (cancelled) return;
    const habit = queue.shift();
    if (!habit) return;
    const ctx = ctxById.get(habit.id);
    const occs = occurrences(habit, ctx);
    const s = computeStreaks(habit, ctx, occs);
    const r = { habit, score: strengthScore(habit, occs), s, rate: rateWindows(habit, ctx, occs).d30.rate };
    rows.push(r);
    rows.sort((a, b) => b.score - a.score);
    const tr = h('tr', { class: habit.archivedAt ? 'archived' : '' },
      h('th', { scope: 'row' }, h('a', { href: `#/habits/${habit.id}` }, `${habit.emoji} ${habit.name}`)),
      h('td', { class: 'num' }, h('span', { class: 'score-bar', style: { '--hc': `var(--c-${habit.color})`, '--w': `${Math.round(r.score * 100)}%` } }), formatPercent(r.score)),
      h('td', { class: 'num' }, `${r.s.current} / ${streakText(r.s.best, r.s.unit)}`),
      h('td', { class: 'num' }, formatPercent(r.rate)));
    r.el = tr;
    const idx = rows.indexOf(r);
    tbody.insertBefore(tr, rows[idx + 1]?.el || null);
    idle(step);
  };
  idle(step);

  // Vacation mode
  const vac = pauses.find((p) => p.habitId === '*' && p.from <= today && (!p.to || p.to >= today));
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'vac-h' },
    h('h2', { id: 'vac-h' }, icon('pause', { size: 20 }), STRINGS.vacation),
    h('p', { class: 'muted' }, vac ? STRINGS.vacationOn(vac.to ? formatFullDate(vac.to) : '') : STRINGS.vacationText),
    vac
      ? h('button', { type: 'button', class: 'btn', onclick: async () => {
        if (!(await confirmDialog({ title: 'End vacation?', body: 'Habits resume from today.', confirmText: 'End vacation' }))) return;
        const end = addDays(today, -1);
        if (end < vac.from) await app.repo.deletePause(vac.id);
        else await app.repo.savePause({ ...vac, to: end });
        app.toast('Welcome back!');
      } }, STRINGS.end)
      : h('button', { type: 'button', class: 'btn', onclick: () => pauseSheet(app, '*', today) }, STRINGS.start)));

  return () => { cancelled = true; };
}
