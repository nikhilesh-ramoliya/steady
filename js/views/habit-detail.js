// Habit detail: stats, calendar, heatmap, charts, notes, pauses, actions (§5.3).
import { h, clear } from '../ui/dom.js';
import { icon, entrySheet, confirmDialog, openSheet, habitDisc, segmented } from '../ui/components.js';
import { monthCalendar, calendarLegend, yearHeatmap, barChart, lineChart, weekdayChart, STATE_LABEL } from '../ui/charts.js';
import { formatPercent, formatNumber, formatMonth, formatShortDate, formatFullDate, streakText } from '../ui/format.js';
import { addDays, isValidKey } from '../logic/dates.js';
import { describeSchedule } from '../logic/schedule.js';
import { setEntry } from '../logic/entries.js';
import { buildCtx, monthGrid, yearGrid, rateWindows, strengthScore, scoreSeries, totals, weekdayBreakdown, periodBars } from '../logic/stats.js';
import { occurrences, computeStreaks, dayInfo } from '../logic/streaks.js';
import { downloadIcs } from '../reminders.js';

export const title = 'Habit';

const STRINGS = {
  notFound: 'Habit not found',
  back: 'Habits',
  current: 'Current streak',
  best: 'Best streak',
  score: 'Strength',
  rate30: '30-day rate',
  total: 'Completions',
  sum: 'Total',
  slip: 'Days since last slip',
  prev: 'Previous month',
  next: 'Next month',
  year: 'Last 12 months',
  progress: 'Progress',
  scoreTitle: 'Strength over 180 days',
  weekdays: 'Done rate by weekday',
  notes: 'Notes',
  noNotes: 'No notes yet. Add one from the check-in sheet.',
  pauses: 'Pauses',
  noPauses: 'No pauses. Pausing keeps streaks intact during holidays or illness.',
  addPause: 'Add pause',
  edit: 'Edit',
  archive: 'Archive',
  unarchive: 'Unarchive',
  ics: 'Export reminders (.ics)',
  del: 'Delete',
  archived: 'Archived',
  rates: 'Completion rate',
};

const monthState = new Map(); // habitId → 'YYYY-MM'
let barPeriod = 'week';

export async function render(outlet, params, app) {
  const habit = await app.repo.getHabit(params.id);
  if (!habit) {
    outlet.appendChild(h('h1', null, STRINGS.notFound));
    outlet.appendChild(h('a', { href: '#/habits', class: 'btn' }, 'Back to habits'));
    return;
  }
  const settings = app.settings;
  const today = app.today();
  const [entries, pauses] = await Promise.all([app.repo.listEntries({ habitId: habit.id }), app.repo.listPauses()]);
  const ctx = buildCtx(habit, entries, pauses, today, settings.weekStart, settings.dayStartHour);
  const occs = occurrences(habit, ctx);
  const streak = computeStreaks(habit, ctx, occs);
  const rates = rateWindows(habit, ctx, occs);
  const score = strengthScore(habit, occs);
  const tot = totals(habit, ctx);
  const color = habit.color;

  const openEntry = async (key) => {
    if (key > today) return;
    const entry = ctx.entries.get(key) || null;
    const res = await entrySheet(habit, key, entry, { today });
    if (!res) return;
    await app.repo.saveEntry(setEntry(habit, entry, key, res, new Date().toISOString()), { habitId: habit.id, date: key });
  };

  // ----- header -----
  outlet.appendChild(h('header', { class: 'view-head detail-head', style: { '--hc': `var(--c-${color})`, '--hcs': `var(--c-${color}-soft)` } },
    h('a', { href: '#/habits', class: 'back-link' }, icon('back', { size: 20 }), STRINGS.back),
    h('div', { class: 'detail-title' },
      habitDisc(habit, 56),
      h('div', null,
        h('h1', null, habit.name),
        h('p', { class: 'muted' },
          describeSchedule(habit.schedule, settings.weekStart),
          habit.type === 'numeric' ? ` · ${habit.comparison === 'atMost' ? '≤' : '≥'} ${formatNumber(habit.target)} ${habit.unit}` : '',
          habit.archivedAt ? ` · ${STRINGS.archived}` : ''))),
    habit.why ? h('blockquote', { class: 'why' }, habit.why) : null,
    habit.description ? h('p', { class: 'desc' }, habit.description) : null));

  // ----- stat cards -----
  const cards = [
    [STRINGS.current, streakText(streak.current, streak.unit), '🔥'],
    [STRINGS.best, streakText(streak.best, streak.unit), '🏆'],
    [STRINGS.score, formatPercent(score), '💪'],
    [STRINGS.rate30, formatPercent(rates.d30.rate), '📈'],
    [STRINGS.total, formatNumber(tot.completions), '✅'],
  ];
  if (habit.type === 'numeric') cards.push([STRINGS.sum, `${formatNumber(tot.sum)} ${habit.unit}`.trim(), 'Σ']);
  if (tot.daysSinceLastSlip != null) cards.push([STRINGS.slip, formatNumber(tot.daysSinceLastSlip), '🛡️']);
  outlet.appendChild(h('section', { class: 'stat-grid', 'aria-label': 'Statistics' }, cards.map(([label, value, emoji]) =>
    h('div', { class: 'stat-card' }, h('span', { class: 'stat-emoji', 'aria-hidden': 'true' }, emoji), h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label' }, label)))));

  outlet.appendChild(h('section', { class: 'card rates', 'aria-labelledby': 'rates-h' },
    h('h2', { id: 'rates-h' }, STRINGS.rates),
    h('dl', { class: 'rate-row' }, [['7 days', rates.d7], ['30 days', rates.d30], ['90 days', rates.d90], ['365 days', rates.d365], ['All time', rates.all]].map(([l, r]) =>
      h('div', null, h('dt', null, l), h('dd', null, formatPercent(r.rate)))))));

  // ----- month calendar -----
  const calHost = h('section', { class: 'card', 'aria-labelledby': 'cal-h', style: { '--hc': `var(--c-${color})`, '--hcs': `var(--c-${color}-soft)` } });
  outlet.appendChild(calHost);
  const minMonth = habit.startDate.slice(0, 7);
  const maxMonth = today.slice(0, 7);
  const drawCalendar = () => {
    clear(calHost);
    let ym = monthState.get(habit.id) || maxMonth;
    if (ym > maxMonth) ym = maxMonth;
    const [y, m] = ym.split('-').map(Number);
    const grid = monthGrid(habit, ctx, y, m, settings.weekStart);
    const shift = (delta) => {
      const d = new Date(Date.UTC(y, m - 1 + delta, 1));
      monthState.set(habit.id, d.toISOString().slice(0, 7));
      drawCalendar();
      calHost.querySelector(delta < 0 ? '.cal-prev' : '.cal-next')?.focus();
    };
    calHost.appendChild(h('div', { class: 'cal-head' },
      h('button', { type: 'button', class: 'icon-btn cal-prev', 'aria-label': STRINGS.prev, disabled: ym <= minMonth, onclick: () => shift(-1) }, icon('back')),
      h('h2', { id: 'cal-h' }, formatMonth(y, m)),
      h('button', { type: 'button', class: 'icon-btn cal-next', 'aria-label': STRINGS.next, disabled: ym >= maxMonth, onclick: () => shift(1) }, icon('chevron'))));
    calHost.appendChild(monthCalendar(grid, { onPick: openEntry, color, today, weekStart: settings.weekStart, unit: habit.type === 'numeric' ? habit.unit || ' ' : '' }));
    calHost.appendChild(calendarLegend());
  };
  drawCalendar();

  // ----- year heatmap -----
  const LEVEL = { done: 4, partial: 2, missed: 1, failed: 1, skipped: 0, paused: 0, pending: 0, open: 0, unscheduled: 0 };
  const cols = yearGrid(today, settings.weekStart, (key) => {
    const st = dayInfo(habit, key, ctx).status;
    return st === 'out' ? null : (LEVEL[st] ?? 0);
  });
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'year-h' },
    h('h2', { id: 'year-h' }, STRINGS.year),
    yearHeatmap(cols, {
      color, label: `${habit.name}: last 12 months`,
      describe: (d) => `${formatShortDate(d.key)}: ${STATE_LABEL[dayInfo(habit, d.key, ctx).status] || ''}`,
      onPick: (key) => { monthState.set(habit.id, key.slice(0, 7)); drawCalendar(); calHost.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    })));

  // ----- charts -----
  const barHost = h('div');
  const drawBars = () => {
    clear(barHost);
    const bars = periodBars(habit, ctx, barPeriod, 12);
    const unit = habit.type === 'numeric' ? habit.unit : 'days done';
    barHost.appendChild(barChart(bars, { color, unit, label: `${barPeriod === 'week' ? 'Weekly' : 'Monthly'} ${unit}` }));
  };
  drawBars();
  const from180 = addDays(today, -179);
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'prog-h' },
    h('div', { class: 'card-head' }, h('h2', { id: 'prog-h' }, STRINGS.progress),
      segmented('bars-period', [{ value: 'week', label: 'Weeks' }, { value: 'month', label: 'Months' }], barPeriod,
        { label: 'Group by', onChange: (v) => { barPeriod = v; drawBars(); } })),
    barHost,
    h('h3', null, STRINGS.scoreTitle),
    lineChart(scoreSeries(habit, occs, from180 > habit.startDate ? from180 : habit.startDate), { color, label: STRINGS.scoreTitle }),
    h('h3', null, STRINGS.weekdays),
    weekdayChart(weekdayBreakdown(habit, ctx, occs), settings.weekStart, { color })));

  // ----- notes -----
  const notes = entries.filter((e) => e.note).sort((a, b) => (a.date < b.date ? 1 : -1));
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'notes-h' },
    h('h2', { id: 'notes-h' }, icon('note', { size: 20 }), STRINGS.notes),
    notes.length ? h('ul', { class: 'notes' }, notes.slice(0, 100).map((e) => h('li', null,
      h('button', { type: 'button', class: 'note-btn', onclick: () => openEntry(e.date) },
        h('span', { class: 'note-date' }, formatFullDate(e.date)),
        h('span', { class: 'note-text' }, e.note)))))
      : h('p', { class: 'muted' }, STRINGS.noNotes)));

  // ----- pauses -----
  const myPauses = pauses.filter((p) => p.habitId === habit.id || p.habitId === '*').sort((a, b) => (a.from < b.from ? 1 : -1));
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'pause-h' },
    h('h2', { id: 'pause-h' }, icon('pause', { size: 20 }), STRINGS.pauses),
    myPauses.length ? h('ul', { class: 'pause-list' }, myPauses.map((p) => h('li', null,
      h('span', null, `${formatFullDate(p.from)} – ${p.to ? formatFullDate(p.to) : 'until resumed'}${p.habitId === '*' ? ' (all habits)' : ''}${p.note ? ` · ${p.note}` : ''}`),
      h('span', { class: 'btn-row tight' },
        !p.to || p.to >= today ? h('button', { type: 'button', class: 'btn btn-small', onclick: async () => {
          const yesterday = addDays(today, -1);
          // A pause that starts today or later is removed entirely; otherwise it ends yesterday.
          if (yesterday < p.from) await app.repo.deletePause(p.id);
          else await app.repo.savePause({ ...p, to: yesterday });
          app.toast('Pause ended');
        } }, 'End now') : null,
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Delete pause', onclick: async () => {
          if (await confirmDialog({ title: 'Delete pause?', body: 'Days in this range will count normally again.', confirmText: 'Delete', danger: true })) await app.repo.deletePause(p.id);
        } }, icon('trash', { size: 18 }))))))
      : h('p', { class: 'muted' }, STRINGS.noPauses),
    h('button', { type: 'button', class: 'btn', onclick: () => pauseSheet(app, habit.id, today) }, icon('pause', { size: 18 }), STRINGS.addPause)));

  // ----- actions -----
  outlet.appendChild(h('section', { class: 'btn-row actions' },
    h('a', { href: `#/habits/${habit.id}/edit`, class: 'btn' }, icon('edit', { size: 18 }), STRINGS.edit),
    h('button', { type: 'button', class: 'btn', onclick: async () => {
      await app.repo.archiveHabit(habit.id, !habit.archivedAt);
      app.toast(habit.archivedAt ? 'Habit restored' : 'Habit archived');
    } }, icon('archive', { size: 18 }), habit.archivedAt ? STRINGS.unarchive : STRINGS.archive),
    habit.reminders.length ? h('button', { type: 'button', class: 'btn', onclick: () => downloadIcs([habit]) }, icon('calendar', { size: 18 }), STRINGS.ics) : null,
    h('button', { type: 'button', class: 'btn btn-ghost danger-text', onclick: async () => {
      const r = await confirmDialog({
        title: `Delete “${habit.name}”?`,
        body: h('p', null, 'This removes the habit and all of its check-ins and notes. ', habit.archivedAt ? '' : 'Archiving keeps the history and hides it from Today.'),
        confirmText: 'Delete', danger: true, extra: habit.archivedAt ? undefined : 'Archive instead',
      });
      if (r === 'extra') { await app.repo.archiveHabit(habit.id, true); app.toast('Habit archived'); return; }
      if (!r) return;
      await app.repo.deleteHabit(habit.id);
      app.toast('Habit deleted');
      app.navigate('/habits');
    } }, icon('trash', { size: 18 }), STRINGS.del)));
}

export async function pauseSheet(app, habitId, today) {
  const from = h('input', { type: 'date', class: 'input', id: 'pause-from', value: today });
  const to = h('input', { type: 'date', class: 'input', id: 'pause-to', min: today });
  const note = h('input', { type: 'text', class: 'input', id: 'pause-note', maxlength: 100, placeholder: 'Holiday, sick…' });
  const err = h('p', { class: 'field-error', role: 'alert' });
  from.addEventListener('change', () => { to.min = from.value; });
  const res = await openSheet({
    title: habitId === '*' ? 'Vacation mode' : 'Pause habit',
    content: [
      habitId === '*' ? h('p', { class: 'muted' }, 'Pauses all habits. Paused days don’t break streaks and don’t count against your rates.') : null,
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'pause-from' }, 'From'), from),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'pause-to' }, 'Until (optional)'), to, h('p', { class: 'field-hint' }, 'Leave empty to pause until you end it.')),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'pause-note' }, 'Note'), note),
      err,
    ],
    actions: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Pause', value: 'ok', variant: 'primary', onClick: () => {
        if (!isValidKey(from.value)) { err.textContent = 'Choose a start date'; return false; }
        if (to.value && (!isValidKey(to.value) || to.value < from.value)) { err.textContent = 'End date must be on or after the start date'; return false; }
        return { from: from.value, to: to.value || null, note: note.value.trim() };
      } },
    ],
  });
  if (!res || typeof res !== 'object') return;
  await app.repo.savePause({ habitId, ...res });
  app.toast('Pause added');
}
