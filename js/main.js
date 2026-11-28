// Boot sequence (§10.3): theme → OAuth return → DB → settings → PWA → reminders → auto-backup → router → intent → shortcuts.
import * as repo from './repo.js';
import * as events from './events.js';
import * as db from './db.js';
import * as router from './router.js';
import * as pwa from './pwa.js';
import * as reminders from './reminders.js';
import * as autoBackup from './backup/auto-backup.js';
import * as gauth from './backup/gdrive-auth.js';
import * as gdrive from './backup/gdrive.js';
import { toast, openSheet, confirmDialog } from './ui/components.js';
import { h, clear } from './ui/dom.js';
import { initChrome, applyGlassPref, readGlassPref } from './ui/chrome.js';
import { logicalToday } from './logic/dates.js';
import { APP_VERSION } from '../config.js';

const THEME_KEY = 'steady.theme';

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
  requestAnimationFrame(() => {
    const bg = getComputedStyle(document.body).getPropertyValue('--bg').trim();
    if (!bg) return;
    for (const m of document.querySelectorAll('meta[name="theme-color"]')) {
      if (theme === 'system') {
        // Restore per-scheme defaults.
        m.setAttribute('content', m.media?.includes('dark') ? '#000000' : '#f2f2f7');
      } else m.setAttribute('content', bg);
    }
  });
}

// 1. Quick theme from the localStorage mirror to avoid a flash.
try { applyTheme(localStorage.getItem(THEME_KEY) || 'system'); } catch { /* ignore */ }
// Device-local glass preference (Reduce transparency), applied before first paint.
applyGlassPref(readGlassPref());

const routes = [
  { name: 'today', pattern: '#/today', view: () => import('./views/today.js') },
  { name: 'today', pattern: '#/today/:date', view: () => import('./views/today.js') },
  { name: 'habits', pattern: '#/habits', view: () => import('./views/habits.js') },
  { name: 'habit-edit', pattern: '#/habits/new', view: () => import('./views/habit-edit.js') },
  { name: 'habit-edit', pattern: '#/habits/:id/edit', view: () => import('./views/habit-edit.js') },
  { name: 'habit-detail', pattern: '#/habits/:id', view: () => import('./views/habit-detail.js') },
  { name: 'stats', pattern: '#/stats', view: () => import('./views/stats.js') },
  { name: 'backup', pattern: '#/settings/backup', view: () => import('./views/backup.js') },
  { name: 'settings', pattern: '#/settings', view: () => import('./views/settings.js') },
];

export const app = {
  repo,
  events,
  navigate: router.navigate,
  toast,
  sheet: openSheet,
  confirm: confirmDialog,
  get settings() { return repo.cachedSettings(); },
  today() { return logicalToday(new Date(), repo.cachedSettings().dayStartHour); },
  applyTheme,
  version: APP_VERSION,
  flags: {},
};

function fatal(err) {
  const view = document.getElementById('view');
  clear(view).appendChild(h('div', { class: 'view' },
    h('h1', null, 'Steady can’t start'),
    h('p', { role: 'alert' }, String(err?.message || err)),
    h('p', { class: 'muted' }, 'Steady stores your habits in this browser’s IndexedDB. Private browsing or blocked site data can prevent that. Try a normal window, or allow site data for this page.')));
}

function showShortcuts() {
  const rows = [
    ['1 – 4', 'Switch tab'], ['n', 'New habit'], ['j / k', 'Next / previous habit (Today)'],
    ['Space / Enter', 'Toggle'], ['+', 'Increment'], ['s', 'Skip'], ['f', 'Fail'], ['e', 'Open check-in sheet'],
    ['[ / ]', 'Previous / next day'], ['Alt + ↑ / ↓', 'Move habit (Habits, edit mode)'], ['?', 'This help'],
  ];
  openSheet({
    title: 'Keyboard shortcuts',
    content: h('table', { class: 'kbd-table' }, h('tbody', null, rows.map(([k, d]) => h('tr', null, h('th', { scope: 'row' }, h('kbd', null, k)), h('td', null, d))))),
    actions: [{ label: 'Close', value: null, variant: 'primary' }],
  });
}

function isTyping(e) {
  const t = e.target;
  return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

function bindShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
    if (document.querySelector('dialog[open]')) return;
    const tabs = { 1: '/today', 2: '/habits', 3: '/stats', 4: '/settings' };
    if (tabs[e.key]) { e.preventDefault(); router.navigate(tabs[e.key]); return; }
    if (e.key === 'n') { e.preventDefault(); router.navigate('/habits/new'); return; }
    if (e.key === '?') { e.preventDefault(); showShortcuts(); }
  });
}

async function resumeIntent(result) {
  if (!result) return;
  if (result.error) {
    gauth.consumeIntent();
    toast(result.error, { kind: 'error', timeout: 8000 });
    await gdrive.setDrive({ lastError: result.error });
    return;
  }
  const intent = gauth.consumeIntent() || result.intent;
  try {
    if (intent === 'connect') {
      await gdrive.connect();
      toast('Google Drive connected');
      const r = await gdrive.backupNow({ reason: 'manual' });
      if (r.status === 'uploaded') toast('Backed up to Google Drive');
      if (r.status === 'restored') toast('Restored from Google Drive');
    } else if (intent === 'backup') {
      await gdrive.setDrive({ connected: true });
      const r = await gdrive.backupNow({ reason: 'manual' });
      if (r.status === 'uploaded') toast('Backed up to Google Drive');
      if (r.status === 'restored') toast('Restored from Google Drive');
    } else if (intent === 'restore') {
      await gdrive.setDrive({ connected: true });
      app.flags.openRestore = true; // never apply a restore automatically
      router.navigate('/settings/backup');
    } else if (intent === 'delete') {
      await gdrive.setDrive({ connected: true });
      app.flags.openDelete = true; // the Backup view asks for confirmation; never delete automatically
      router.navigate('/settings/backup');
    }
  } catch (err) {
    if (!(err instanceof gauth.NeedsAuthError)) toast(err.message || String(err), { kind: 'error', timeout: 8000 });
  }
}

// Re-render when the logical day rolls over (e.g. a PWA resumed the next morning), so Today never
// writes check-ins to a stale date.
function watchDayRollover() {
  let lastDay = app.today();
  const check = () => {
    const d = app.today();
    if (d === lastDay) return;
    lastDay = d;
    router.rerender();
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  window.addEventListener('pageshow', check);
  window.addEventListener('focus', check);
  events.on('settings-changed', () => { lastDay = app.today(); });
  setInterval(check, 30_000);
}

async function boot() {
  db.setNotifier((msg) => toast(msg, { kind: 'error', timeout: 10000 }));
  // 2. OAuth redirect return (iOS standalone). Must happen before the router reads the hash.
  let oauth = null;
  try { oauth = gauth.handleRedirectResult(); } catch (err) { oauth = { error: err.message }; }
  if (oauth?.redirecting) return;
  // 3. Database
  let settings;
  try {
    settings = await repo.init();
  } catch (err) {
    console.error(err);
    fatal(err);
    return;
  }
  // 4. Settings
  applyTheme(settings.theme);
  events.on('settings-changed', ({ settings: s }) => { if (s) applyTheme(s.theme); });
  await gdrive.syncHints();
  events.on('settings-changed', () => gdrive.syncHints());
  // Cross-tab (§13): another tab changed settings, or replaced them with a restore. Reload the
  // settings cache first so this tab applies them and never writes back a stale copy.
  events.setRemoteHandler(async (type, detail) => {
    const before = JSON.stringify(repo.cachedSettings());
    const s = await repo.reloadSettings();
    const settingsChanged = JSON.stringify(s) !== before;
    if (type === 'settings-changed') events.emit('settings-changed', { ...detail, settings: s });
    else {
      if (settingsChanged) events.emit('settings-changed', { remote: true, settings: s });
      events.emit(type, detail);
    }
  });
  // 5. PWA
  pwa.init();
  if (pwa.isStandalone) pwa.ensurePersistence();
  // 6–7.
  reminders.start();
  autoBackup.start();
  // 8. Router
  await router.start(routes, document.getElementById('view'), app);
  initChrome({ outlet: document.getElementById('view'), on: events.on });
  watchDayRollover();
  // 9. Resume OAuth intent
  await resumeIntent(oauth);
  // 10. Shortcuts
  bindShortcuts();
  repo.pruneOldTombstones().catch(() => {});
}

boot();
