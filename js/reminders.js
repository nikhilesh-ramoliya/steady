// In-app reminders while Steady is open, catch-up list, app badge, .ics export (§8).
import * as repo from './repo.js';
import { on } from './events.js';
import { logicalToday } from './logic/dates.js';
import { isPeriodic, isDue } from './logic/schedule.js';
import { buildCtx, groupEntries } from './logic/stats.js';
import { dayStatus, periodProgress } from './logic/streaks.js';
import { remindersToIcs } from './logic/ics.js';
import { setBadge } from './pwa.js';
import { toast } from './ui/components.js';
import { downloadBlob } from './backup/local.js';

const TICK_MS = 20000;
const WINDOW_MIN = 180;
let timer = null;
let offData = null;
let ticking = false;

const minutesOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

async function todayState() {
  const settings = await repo.getSettings();
  const now = new Date();
  const today = logicalToday(now, settings.dayStartHour);
  const habits = (await repo.listHabits({ includeArchived: false })).filter((h) => h.startDate <= today);
  const entries = groupEntries(await repo.listEntries({ from: addMonthsBack(today), to: today }));
  const pauses = await repo.listPauses();
  const rows = habits.map((h) => {
    const ctx = buildCtx(h, entries, pauses, today, settings.weekStart, settings.dayStartHour);
    const st = dayStatus(h, today, ctx);
    let due;
    if (isPeriodic(h.schedule)) due = periodProgress(h, today, ctx).status === 'pending';
    else due = isDue(h.schedule, today);
    const handled = st === 'done' || st === 'skipped' || st === 'paused';
    return { habit: h, due, handled, status: st };
  });
  return { settings, now, today, rows };
}

// A period can span up to a month, so load the last ~6 weeks of entries.
function addMonthsBack(today) {
  const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10) - 42));
  return d.toISOString().slice(0, 10);
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const { settings, now, today, rows } = await todayState();
    setBadge(rows.filter((r) => r.due && !r.handled).length);
    if (!settings.remindersEnabled) return;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    let fired = (await repo.getMeta('remindersFired')) || { date: today, keys: [] };
    if (fired.date !== today) fired = { date: today, keys: [] };
    const toFire = [];
    for (const r of rows) {
      if (!r.due || r.handled) continue;
      for (const rem of r.habit.reminders) {
        const key = `${r.habit.id}|${rem.id}`;
        const t = minutesOf(rem.time);
        if (nowMin >= t && nowMin < t + WINDOW_MIN && !fired.keys.includes(key)) toFire.push({ habit: r.habit, key });
      }
    }
    if (!toFire.length) return;
    for (const { habit, key } of toFire) {
      await show(habit);
      fired.keys.push(key);
    }
    await repo.setMeta('remindersFired', fired);
  } catch (err) {
    console.warn('reminder tick failed', err);
  } finally {
    ticking = false;
  }
}

async function show(habit) {
  const body = `${habit.emoji} Time for ${habit.name}`;
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(habit.name, { body, tag: habit.id, data: { url: './#/today' }, icon: './icons/icon-192.png', badge: './icons/icon-192.png' });
      return;
    } catch { /* fall through to toast */ }
  }
  toast(body, { timeout: 10000, action: { label: 'Open', onClick: () => { location.hash = '#/today'; } } });
}

function onVisible() {
  if (document.visibilityState === 'visible') tick();
}

export function start() {
  stop();
  timer = setInterval(tick, TICK_MS);
  document.addEventListener('visibilitychange', onVisible);
  offData = on('data-changed', () => setTimeout(tick, 50));
  tick();
}

export function stop() {
  clearInterval(timer);
  timer = null;
  document.removeEventListener('visibilitychange', onVisible);
  offData?.();
  offData = null;
}

export function permissionState() {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

/** Must be called inside a tap handler. */
export async function requestPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

/** Reminders whose time already passed today and whose habit is not yet handled. */
export async function missedToday() {
  const { now, rows } = await todayState();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const out = [];
  for (const r of rows) {
    if (!r.due || r.handled) continue;
    for (const rem of r.habit.reminders) if (minutesOf(rem.time) <= nowMin) out.push({ habit: r.habit, time: rem.time });
  }
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

export function downloadIcs(habits) {
  const settings = repo.cachedSettings();
  const now = new Date();
  const text = remindersToIcs(habits, { today: logicalToday(now, settings.dayStartHour), nowIso: now.toISOString() });
  if (!text) {
    toast('No reminders to export. Add reminder times to a habit first.');
    return false;
  }
  const name = habits.length === 1 ? `steady-${habits[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'habit'}.ics` : 'steady-reminders.ics';
  downloadBlob(new Blob([text], { type: 'text/calendar;charset=utf-8' }), name);
  return true;
}
