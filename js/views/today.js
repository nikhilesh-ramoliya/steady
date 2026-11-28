// Today: check-ins for a selected logical day (§5.1).
import { h } from '../ui/dom.js';
import { icon, banner, entrySheet, celebrate, vibrate, collapsible, emptyState, habitDisc, announce } from '../ui/components.js';
import { rerender } from '../router.js';
import { ring } from '../ui/charts.js';
import { formatDateLabel, formatLongDate, formatNumber, formatRelative, pluralUnit } from '../ui/format.js';
import { addDays, isValidKey } from '../logic/dates.js';
import { isDue, isPeriodic, describeSchedule } from '../logic/schedule.js';
import { sortHabits, SECTION_ORDER, TEMPLATES, newHabit } from '../logic/habits.js';
import { toggleBoolean, incrementEntry, setEntry } from '../logic/entries.js';
import { buildCtx, groupEntries } from '../logic/stats.js';
import { dayInfo, computeStreaks, periodProgress, crossedMilestone } from '../logic/streaks.js';
import * as pwa from '../pwa.js';
import * as reminders from '../reminders.js';
import { isStale } from '../backup/auto-backup.js';
import { getDrive } from '../backup/gdrive.js';
import { driveButton } from './backup.js';
import { exportJson } from '../backup/local.js';

export const title = 'Today';

const STRINGS = {
  today: 'Today',
  progress: (d, n) => `${d} of ${n} done`,
  notDue: (n) => `Not due today (${n})`,
  notDueOn: (n) => `Not due this day (${n})`,
  empty: 'Create your first habit',
  emptyText: 'Start small. Pick a template or make your own.',
  newHabit: 'New habit',
  pickDate: 'Pick date',
  nothingDue: 'Nothing due on this day.',
  allSections: 'All',
  installHint: 'Install Steady for offline use and safer storage.',
  install: 'Install',
  how: 'How',
  storageRisk: 'Install to keep your data. Safari may clear data of sites you don’t visit for a while.',
  backupNow: 'Back up now',
  decide: 'Your Google Drive already has a backup. Choose how to combine it.',
  decideBtn: 'Decide',
  reminders: (list) => `Reminders: ${list}`,
  sections: { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', anytime: 'Anytime' },
};

const viewState = { section: 'all', notDueOpen: false };
const dismissed = new Set();
// Saving re-renders the view, so the check-off celebration runs on the row of the *next* render.
let pendingCelebration = null; // { fk, date }
// Last progress shown, so the ring animates from it and the change is announced.
let lastProgress = { date: null, frac: null, text: null };

function queueCelebration(el, date) {
  const fk = el?.closest?.('[data-fk]')?.dataset.fk;
  if (!fk) { celebrate(el); return; }
  const pc = { fk, date };
  pendingCelebration = pc;
  // Fallback when no re-render happens (e.g. the save emitted nothing).
  setTimeout(() => {
    if (pendingCelebration !== pc) return;
    pendingCelebration = null;
    if (el.isConnected) celebrate(el);
  }, 1000);
}

function runPendingCelebration(date) {
  const pc = pendingCelebration;
  if (!pc || pc.date !== date) return;
  requestAnimationFrame(() => {
    if (pendingCelebration !== pc) return;
    const el = document.querySelector(`#view [data-fk="${CSS.escape(pc.fk)}"]`);
    if (!el) return; // a later render or the fallback will handle it
    pendingCelebration = null;
    celebrate(el);
  });
}

export async function render(outlet, params, app) {
  const today = app.today();
  const date = params.date && isValidKey(params.date) && params.date <= today ? params.date : today;
  const settings = app.settings;
  const { habits: all, entries, pauses } = await app.repo.loadAll();
  const byHabit = groupEntries(entries);
  const habits = sortHabits(all.filter((h) => !h.archivedAt && h.startDate <= date));

  const rows = [];
  const notDue = [];
  for (const habit of habits) {
    const ctx = buildCtx(habit, byHabit, pauses, today, settings.weekStart, settings.dayStartHour);
    const info = dayInfo(habit, date, ctx);
    const periodic = isPeriodic(habit.schedule);
    const row = { habit, ctx, info, periodic };
    if (periodic) row.progress = periodProgress(habit, date, ctx);
    if (periodic || isDue(habit.schedule, date)) rows.push(row); else notDue.push(row);
  }
  const isDone = (r) => r.info.status === 'done' || (r.periodic && r.progress.status === 'met');
  const doneCount = rows.filter(isDone).length;

  // ----- header -----
  const frac = rows.length ? doneCount / rows.length : 0;
  const progressText = rows.length ? STRINGS.progress(doneCount, rows.length) : null;
  const sameDay = lastProgress.date === date;
  if (sameDay && progressText && lastProgress.text && progressText !== lastProgress.text) announce(progressText);
  const ringFrom = sameDay ? lastProgress.frac : null;
  lastProgress = { date, frac, text: progressText };
  const head = h('header', { class: 'view-head today-head' },
    h('div', null,
      h('h1', null, formatDateLabel(date, today)),
      h('p', { class: 'muted' }, formatLongDate(date))),
    rows.length ? h('div', { class: 'today-progress' },
      ring(frac, { size: 48, label: progressText, from: ringFrom }),
      h('span', null, progressText)) : null);
  outlet.appendChild(head);

  // ----- banners -----
  const bannerHost = h('div', { class: 'banners' });
  outlet.appendChild(bannerHost);
  let bannerSeq = 0;
  const drawBanners = () => {
    const seq = ++bannerSeq;
    const tmp = h('div');
    buildBanners(tmp, app, { habitsCount: all.length })
      .then(() => { if (seq === bannerSeq) bannerHost.replaceChildren(...tmp.childNodes); })
      .catch((e) => console.warn(e));
  };
  drawBanners();
  // A backup or decision made from a banner (or elsewhere) must update the banners.
  const offBackup = app.events.on('backup-status', drawBanners);

  // ----- date strip -----
  const strip = h('nav', { class: 'date-strip', 'aria-label': 'Choose day' });
  for (let i = 6; i >= 0; i--) {
    const k = addDays(today, -i);
    const d = new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8)));
    strip.appendChild(h('a', {
      href: k === today ? '#/today' : `#/today/${k}`, class: 'day-chip',
      'aria-current': k === date ? 'date' : null,
      'aria-label': formatDateLabel(k, today) + (k === date ? ' (selected)' : ''),
    },
    h('span', { class: 'day-chip-wd' }, d.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' }).slice(0, 3)),
    h('span', { class: 'day-chip-d' }, String(+k.slice(8)))));
  }
  const picker = h('input', { type: 'date', class: 'date-input', max: today, value: date, 'aria-label': STRINGS.pickDate,
    onchange: (e) => { const v = e.target.value; if (isValidKey(v) && v <= today) app.navigate(v === today ? '/today' : `/today/${v}`); } });
  strip.appendChild(h('label', { class: 'day-chip day-pick', title: STRINGS.pickDate }, icon('calendar', { size: 20 }), h('span', { class: 'sr-only' }, STRINGS.pickDate), picker));
  outlet.appendChild(strip);

  if (!all.length) {
    outlet.appendChild(emptyState({
      emoji: '🌱 ✅ 📚',
      title: STRINGS.empty,
      text: STRINGS.emptyText,
      actions: [
        ...TEMPLATES.map((t) => h('button', { type: 'button', class: 'btn', onclick: async () => {
          const habit = newHabit(t, { now: new Date().toISOString(), today, id: app.repo.uuid() });
          await app.repo.saveHabit(habit);
          pwa.ensurePersistence();
          app.toast(`Added “${t.name}”`);
        } }, `${t.emoji} ${t.name}`)),
        h('a', { href: '#/habits/new', class: 'btn btn-primary' }, icon('plus', { size: 18 }), STRINGS.newHabit),
      ],
    }));
    return offBackup;
  }

  // ----- section chips -----
  const sectionsPresent = SECTION_ORDER.filter((s) => rows.some((r) => r.habit.section === s));
  if (sectionsPresent.length > 1) {
    if (viewState.section !== 'all' && !sectionsPresent.includes(viewState.section)) viewState.section = 'all';
    const chips = h('div', { class: 'chips', role: 'toolbar', 'aria-label': 'Filter by time of day' },
      ['all', ...sectionsPresent].map((s) => h('button', {
        type: 'button', class: 'chip', 'aria-pressed': String(viewState.section === s),
        'data-fk': `chip-${s}`,
        // Re-render in place (keeps scroll and focus on the pressed chip) instead of a navigation.
        onclick: () => { viewState.section = s; rerender(); },
      }, s === 'all' ? STRINGS.allSections : STRINGS.sections[s])));
    outlet.appendChild(chips);
  }

  const visible = rows.filter((r) => viewState.section === 'all' || r.habit.section === viewState.section);
  const list = h('div', { class: 'today-list' });
  if (!visible.length) list.appendChild(h('p', { class: 'muted pad' }, STRINGS.nothingDue));
  let lastSection = null;
  for (const r of visible) {
    if (sectionsPresent.length > 1 && r.habit.section !== lastSection && viewState.section === 'all') {
      list.appendChild(h('h2', { class: 'section-title' }, STRINGS.sections[r.habit.section]));
      lastSection = r.habit.section;
    }
    list.appendChild(habitRow(r, { date, today, app, settings }));
  }
  outlet.appendChild(list);
  runPendingCelebration(date);

  if (notDue.length) {
    const det = collapsible(date === today ? STRINGS.notDue(notDue.length) : STRINGS.notDueOn(notDue.length),
      h('div', { class: 'today-list' }, notDue.map((r) => habitRow(r, { date, today, app, settings, notDue: true }))),
      { open: viewState.notDueOpen });
    det.addEventListener('toggle', () => { viewState.notDueOpen = det.open; });
    outlet.appendChild(det);
  }

  // ----- keyboard -----
  const onKey = (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (document.querySelector('dialog[open]')) return;
    const prims = [...outlet.querySelectorAll('.row-primary')];
    const curRow = t?.closest?.('.habit-row');
    if (e.key === 'j' || e.key === 'k') {
      e.preventDefault();
      const i = prims.findIndex((p) => p.closest('.habit-row') === curRow);
      const next = e.key === 'j' ? Math.min(prims.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1);
      prims[next]?.focus();
      return;
    }
    if (e.key === '[' || e.key === ']') {
      e.preventDefault();
      const nd = addDays(date, e.key === '[' ? -1 : 1);
      if (nd <= today) app.navigate(nd === today ? '/today' : `/today/${nd}`);
      return;
    }
    if (!curRow) return;
    const act = { '+': 'inc', '=': 'inc', s: 'skip', f: 'fail', e: 'sheet' }[e.key];
    if (act) { e.preventDefault(); curRow.dispatchEvent(new CustomEvent('row-action', { detail: act })); }
  };
  document.addEventListener('keydown', onKey);
  return () => { document.removeEventListener('keydown', onKey); offBackup(); };
}

function habitRow(r, { date, today, app, settings, notDue = false }) {
  const { habit, ctx, info } = r;
  const entry = ctx.entries.get(date) || null;
  const streak = computeStreaks(habit, ctx);
  const st = info.status;
  const done = st === 'done';
  const dateLabel = formatDateLabel(date, today);

  const save = async (next, { celebrateEl } = {}) => {
    const before = streak.current;
    const saved = await app.repo.saveEntry(next, { habitId: habit.id, date });
    if (saved && saved.state == null && settings.celebrate) {
      const map = new Map(ctx.entries);
      map.set(date, saved);
      const after = computeStreaks(habit, { ...ctx, entries: map });
      const newInfo = dayInfo(habit, date, { ...ctx, entries: map });
      if (newInfo.status === 'done' && info.status !== 'done') {
        queueCelebration(celebrateEl, date);
        vibrate(12);
      }
      const m = crossedMilestone(before, after.current, after.unit);
      if (m) app.toast(`🎉 ${habit.emoji} ${habit.name}: ${m} ${after.unit} in a row!`, { timeout: 6000 });
    }
  };

  const openSheet = async () => {
    const res = await entrySheet(habit, date, entry, { today });
    if (!res) return;
    const next = setEntry(habit, entry, date, res, new Date().toISOString());
    await save(next, { celebrateEl: rowEl.querySelector('.row-primary') });
  };

  // subtitle
  const sub = [];
  if (r.periodic) {
    const p = r.progress;
    sub.push(`${p.doneDays}/${p.times} this ${habit.schedule.period}`);
  } else sub.push(describeSchedule(habit.schedule, settings.weekStart));
  if (habit.type === 'numeric' && habit.comparison === 'atMost') sub.push(`≤ ${formatNumber(habit.target)} ${habit.unit}`.trim());
  if (st === 'skipped') sub.push('Skipped');
  if (st === 'failed') sub.push('Failed');
  if (st === 'paused') sub.push('Paused');
  if (notDue && done) sub.push('Extra');

  let primary;
  if (habit.type === 'boolean') {
    primary = h('button', {
      type: 'button', class: `check row-primary st-${st}`, 'aria-pressed': String(done),
      'data-fk': `p-${habit.id}`,
      'aria-label': `Mark ${habit.name} ${done ? 'not done' : 'done'} for ${dateLabel}`,
      onclick: (e) => {
        const next = toggleBoolean(habit, entry, date, new Date().toISOString());
        save(next, { celebrateEl: e.currentTarget });
      },
    }, icon(st === 'skipped' ? 'skip' : st === 'failed' ? 'x' : 'check', { size: 26 }));
  } else {
    const v = entry && !entry.state ? entry.value : null;
    const pill = h('button', { type: 'button', class: `value-pill st-${st}`, 'data-fk': `v-${habit.id}`,
      'aria-label': `${habit.name}: ${formatNumber(v ?? 0)} of ${formatNumber(habit.target)} ${habit.unit}. Edit amount`,
      onclick: openSheet },
    h('span', { class: 'value-num' }, formatNumber(v ?? 0)), h('span', { class: 'value-target' }, `/${formatNumber(habit.target)}`),
    habit.unit ? h('span', { class: 'value-unit' }, habit.unit) : null);
    const plus = h('button', { type: 'button', class: `check plus row-primary st-${st}`, 'data-fk': `p-${habit.id}`,
      'aria-label': `Add ${formatNumber(habit.step)} ${pluralUnit(habit.step, habit.unit) || ''} to ${habit.name}`.replace(/\s+/g, ' '),
      onclick: (e) => {
        const next = incrementEntry(habit, entry, date, habit.step, new Date().toISOString());
        save(next, { celebrateEl: e.currentTarget });
      },
    }, done ? icon('check', { size: 24 }) : h('span', { class: 'plus-label' }, `+${formatNumber(habit.step)}`));
    primary = h('div', { class: 'numeric-ctl' }, pill, plus);
  }

  const more = h('button', { type: 'button', class: 'icon-btn row-more', 'data-fk': `m-${habit.id}`, 'aria-label': `More options for ${habit.name} on ${dateLabel}`, onclick: openSheet }, icon('more'));

  const fraction = r.periodic ? Math.min(1, r.progress.doneDays / Math.max(1, r.progress.times))
    : habit.type === 'numeric' && habit.comparison === 'atLeast' && entry?.value && !entry.state ? Math.min(1, entry.value / habit.target) : done ? 1 : 0;

  const rowEl = h('div', { class: `habit-row st-${st}${notDue ? ' not-due' : ''}`, style: { '--hc': `var(--c-${habit.color})`, '--hcs': `var(--c-${habit.color}-soft)`, '--frac': fraction } },
    h('a', { href: `#/habits/${habit.id}`, class: 'row-main', 'aria-label': `${habit.name}, details` },
      habitDisc(habit, 44),
      h('span', { class: 'row-text' },
        h('span', { class: 'row-name' }, habit.name),
        h('span', { class: 'row-sub' },
          sub.join(' · '),
          streak.current > 0 ? h('span', { class: 'flame', 'aria-label': `streak ${streak.current} ${streak.unit}` }, ` · 🔥 ${streak.current}`) : null,
          entry?.note ? h('span', { class: 'note-dot', 'aria-label': 'has note', title: entry.note }, ' · 📝') : null))),
    h('span', { class: 'row-progress', 'aria-hidden': 'true' }),
    primary,
    more);

  // long press opens the sheet
  let pressTimer = null;
  rowEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, a.row-main') && !e.target.closest('.row-main')) return;
    pressTimer = setTimeout(() => { pressTimer = 'fired'; openSheet(); }, 500);
  });
  const cancelPress = () => { if (pressTimer && pressTimer !== 'fired') clearTimeout(pressTimer); };
  rowEl.addEventListener('pointerup', cancelPress);
  rowEl.addEventListener('pointerleave', cancelPress);
  rowEl.addEventListener('pointercancel', cancelPress);
  rowEl.addEventListener('click', (e) => { if (pressTimer === 'fired') { e.preventDefault(); e.stopPropagation(); } pressTimer = null; }, true);
  rowEl.addEventListener('contextmenu', (e) => { if (e.target.closest('.row-main')) e.preventDefault(); });

  rowEl.addEventListener('row-action', (e) => {
    const now = new Date().toISOString();
    switch (e.detail) {
      case 'inc':
        if (habit.type === 'numeric') save(incrementEntry(habit, entry, date, habit.step, now), { celebrateEl: rowEl.querySelector('.row-primary') });
        break;
      case 'skip': save(setEntry(habit, entry, date, { state: entry?.state === 'skip' ? 'clear' : 'skip' }, now)); break;
      case 'fail': save(setEntry(habit, entry, date, { state: entry?.state === 'fail' ? 'clear' : 'fail' }, now)); break;
      case 'sheet': openSheet(); break;
      default:
    }
  });
  return rowEl;
}

async function buildBanners(host, app, { habitsCount }) {
  const nowIso = new Date().toISOString();
  const add = (el) => host.appendChild(el);

  // Install hint
  if (!pwa.isStandalone && !dismissed.has('install')) {
    const at = await app.repo.getMeta('installHintDismissedAt');
    const recent = at && (Date.now() - Date.parse(at)) < 14 * 86400_000;
    if (!recent) {
      const mode = pwa.installMode();
      if (mode !== 'firefox') {
        add(banner({
          text: STRINGS.installHint,
          iconName: 'download',
          action: mode === 'prompt'
            ? { label: STRINGS.install, onClick: async () => { await pwa.promptInstall(); app.navigate('/today'); } }
            : { label: STRINGS.how, onClick: () => app.navigate('/settings') },
          onDismiss: () => { dismissed.add('install'); app.repo.setMeta('installHintDismissedAt', nowIso); },
        }));
      }
    }
  }

  // Storage risk (iOS Safari tab only)
  if (pwa.isIOS && !pwa.isStandalone && habitsCount > 0 && !dismissed.has('storage')) {
    const info = await pwa.storageInfo();
    if (!info.persisted) {
      add(banner({ text: STRINGS.storageRisk, kind: 'warn', iconName: 'info',
        action: { label: 'Export', onClick: () => exportJson() },
        onDismiss: () => dismissed.add('storage') }));
    }
  }

  // Backup
  if (!dismissed.has('backup')) {
    const [drive, lastChangeAt] = await Promise.all([getDrive(), app.repo.getMeta('lastChangeAt')]);
    if (drive.connected && drive.needsDecision) {
      add(banner({ text: STRINGS.decide, kind: 'warn', iconName: 'cloud',
        action: { label: STRINGS.decideBtn, onClick: () => app.navigate('/settings/backup') },
        onDismiss: () => dismissed.add('backup') }));
    } else if (drive.connected && isStale(app.settings, drive, lastChangeAt, new Date(), habitsCount > 0)) {
      const text = drive.lastBackupAt ? `Last backup: ${formatRelative(drive.lastBackupAt)}` : 'Not backed up to Google Drive yet';
      const b = banner({ text, iconName: 'cloud', onDismiss: () => dismissed.add('backup') });
      const btn = driveButton(app, { intent: 'backup', label: STRINGS.backupNow, className: 'btn btn-small btn-primary' });
      b.insertBefore(btn, b.querySelector('.icon-btn'));
      add(b);
    }
  }

  // Missed reminders (catch-up)
  if (app.settings.remindersEnabled && !dismissed.has('reminders')) {
    const missed = await reminders.missedToday();
    if (missed.length) {
      add(banner({ text: STRINGS.reminders(missed.map((m) => `${m.habit.name} (${m.time})`).join(', ')), iconName: 'bell',
        onDismiss: () => dismissed.add('reminders') }));
    }
  }
}
