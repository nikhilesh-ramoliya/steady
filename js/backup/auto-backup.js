// Opportunistic auto-backup (§7.4). Runs only while a Google token from the last hour is valid;
// otherwise the Today banner asks the user to "Back up now".
import * as repo from '../repo.js';
import { on, emit } from '../events.js';
import { hasValidToken, NeedsAuthError } from './gdrive-auth.js';
import { backupNow, getDrive } from './gdrive.js';

const DEBOUNCE_MS = 30_000;
const MIN_INTERVAL_MS = 5 * 60_000;

let timer = null;
let lastAutoRun = 0;
let started = false;

/** Pure-ish: is the last backup stale enough to nag about? */
export function isStale(settings, drive, lastChangeAt, now, hasHabits = true) {
  if (!drive?.lastBackupAt) return !!hasHabits;
  if (!lastChangeAt || lastChangeAt <= drive.lastBackupAt) return false;
  const ageH = (now.getTime() - Date.parse(drive.lastBackupAt)) / 3600_000;
  return ageH > (settings?.staleBackupHours ?? 24);
}

async function eligible() {
  const [settings, drive] = await Promise.all([repo.getSettings(), getDrive()]);
  return settings.autoBackup && drive.connected && !drive.needsDecision && hasValidToken();
}

async function hasUnsavedChanges() {
  const [drive, lastChangeAt] = await Promise.all([getDrive(), repo.getMeta('lastChangeAt')]);
  return !!lastChangeAt && (!drive.lastBackupAt || lastChangeAt > drive.lastBackupAt);
}

async function run() {
  timer = null;
  if (!(await eligible()) || !(await hasUnsavedChanges())) return;
  lastAutoRun = Date.now();
  try {
    await backupNow({ reason: 'auto' });
    // Edits made while the upload was in flight are newer than lastBackupAt: back them up too.
    if (await hasUnsavedChanges()) schedule();
  } catch (err) {
    if (!(err instanceof NeedsAuthError)) console.warn('Auto-backup failed', err);
    emit('backup-status', { drive: await getDrive() });
  }
}

export async function schedule() {
  if (!(await eligible())) return;
  clearTimeout(timer);
  const sinceLast = Date.now() - lastAutoRun;
  const wait = Math.max(DEBOUNCE_MS, MIN_INTERVAL_MS - sinceLast);
  timer = setTimeout(run, wait);
}

/** Run a pending auto-backup right away (page hidden / closing). Best effort. */
export function flush() {
  if (!timer) return;
  clearTimeout(timer);
  timer = null;
  if (Date.now() - lastAutoRun < MIN_INTERVAL_MS) {
    // Too soon; try again on next visibility.
    return;
  }
  run();
}

export async function status() {
  const [settings, drive, lastChangeAt] = await Promise.all([repo.getSettings(), getDrive(), repo.getMeta('lastChangeAt')]);
  const base = { lastBackupAt: drive.lastBackupAt, error: drive.lastError, lastChangeAt, drive, settings };
  if (!drive.connected) return { ...base, state: 'off' };
  const pending = !!lastChangeAt && (!drive.lastBackupAt || lastChangeAt > drive.lastBackupAt);
  if (drive.lastError && drive.lastError !== 'needs-auth') return { ...base, state: 'error' };
  if (pending && !hasValidToken()) return { ...base, state: 'needs-auth' };
  return { ...base, state: pending ? 'pending' : 'saved' };
}

export function start() {
  if (started) return;
  started = true;
  on('data-changed', (d) => { if (!d?.remote) schedule(); });
  on('settings-changed', () => schedule());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
    else schedule();
  });
  window.addEventListener('pagehide', flush);
  // On app open: a token may have survived in sessionStorage (e.g. after the iOS redirect).
  (async () => {
    if ((await eligible()) && (await hasUnsavedChanges())) {
      lastAutoRun = 0;
      clearTimeout(timer);
      timer = setTimeout(run, 2000);
    }
  })();
}
