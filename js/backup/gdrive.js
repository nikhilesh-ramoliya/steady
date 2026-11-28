// Google Drive v3 REST client for backups in the hidden appDataFolder (§7.2–7.5).
import * as repo from '../repo.js';
import { emit } from '../events.js';
import { APP_VERSION, BACKUP_FILE, DAILY_SNAPSHOTS_KEEP } from '../../config.js';
import { DB_VERSION } from '../db.js';
import { buildBackup, validateBackup, summarize } from '../logic/backup-format.js';
import { logicalToday } from '../logic/dates.js';
import { getToken, clearToken, NeedsAuthError, setHint, getClientId, revoke } from './gdrive-auth.js';
import { confirmDialog } from '../ui/components.js';
import { formatDateTime } from '../ui/format.js';
import { h } from '../ui/dom.js';

const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const MULTIPART_LIMIT = 5 * 1024 * 1024;
const DAILY_RE = /^steady-backup-(\d{4}-\d{2}-\d{2})\.json$/;

export const DEFAULT_DRIVE = Object.freeze({
  connected: false, email: null, fileId: null, lastRemoteModifiedTime: null, lastBackupAt: null,
  lastDailySnapshotDate: null, needsDecision: false, lastError: null,
});

export class DriveError extends Error {
  constructor(message, { status = 0, offline = false } = {}) {
    super(message);
    this.name = 'DriveError';
    this.status = status;
    this.offline = offline;
  }
}

// ---------- state ----------
export async function getDrive() {
  return { ...DEFAULT_DRIVE, ...((await repo.getMeta('drive')) || {}) };
}

export async function setDrive(patch) {
  const next = { ...(await getDrive()), ...patch };
  await repo.setMeta('drive', next);
  setHint({ connected: next.connected, email: next.email });
  emit('backup-status', { drive: next });
  return next;
}

/** Keep the auth module's hints (client ID, login_hint) in sync. */
export async function syncHints() {
  const [drive, settings] = await Promise.all([getDrive(), repo.getSettings()]);
  setHint({ connected: drive.connected, email: drive.email, clientId: getClientId(settings) });
  return drive;
}

// ---------- fetch ----------
async function driveFetch(url, init = {}) {
  const token = getToken();
  if (!token) throw new NeedsAuthError();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new DriveError('Offline — will retry', { offline: true });
  let res;
  try {
    res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
  } catch (err) {
    throw new DriveError('Offline — will retry', { offline: true });
  }
  if (res.status === 401) {
    clearToken();
    throw new NeedsAuthError('Google sign-in expired. Reconnect to continue.');
  }
  if (res.status === 403 || res.status === 429) {
    let detail = '';
    try { detail = (await res.json())?.error?.message || ''; } catch { /* ignore */ }
    if (/has not been used|is disabled|accessNotConfigured/i.test(detail)) {
      throw new DriveError('The Google Drive API is not enabled for this Client ID’s project (setup step 2).', { status: res.status });
    }
    if (/insufficient/i.test(detail)) {
      clearToken();
      throw new NeedsAuthError('Drive permission missing. Reconnect and allow Google Drive access.');
    }
    throw new DriveError('Google is busy, try later', { status: res.status });
  }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.error?.message || ''; } catch { /* ignore */ }
    throw new DriveError(`Google Drive error ${res.status}${detail ? `: ${detail}` : ''}`, { status: res.status });
  }
  return res;
}

// ---------- files ----------
export async function listBackups() {
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: "name contains 'steady-backup' and trashed = false",
    fields: 'files(id,name,modifiedTime,size)',
    orderBy: 'modifiedTime desc',
    pageSize: '50',
  });
  const res = await driveFetch(`${DRIVE}/files?${params}`);
  const { files = [] } = await res.json();
  return files.map((f) => ({ ...f, size: f.size != null ? Number(f.size) : null }));
}

export async function findMain(files) {
  const list = files || await listBackups();
  return list.find((f) => f.name === BACKUP_FILE) || null;
}

async function resumable(method, url, metadata, json) {
  const init = await driveFetch(url, {
    method,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  });
  const location = init.headers.get('Location');
  if (!location) throw new DriveError('Large upload could not start (no upload URL). Try exporting a local file instead.');
  const res = await driveFetch(location, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: json });
  return res.json();
}

export async function createFile(name, json) {
  const metadata = { name, parents: ['appDataFolder'], mimeType: 'application/json' };
  if (new Blob([json]).size > MULTIPART_LIMIT) {
    return resumable('POST', `${UPLOAD}/files?uploadType=resumable&fields=id,modifiedTime`, metadata, json);
  }
  const boundary = `steady-${crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${json}\r\n--${boundary}--`;
  const res = await driveFetch(`${UPLOAD}/files?uploadType=multipart&fields=id,modifiedTime`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return res.json();
}

export async function updateFile(id, json) {
  if (new Blob([json]).size > MULTIPART_LIMIT) {
    return resumable('PATCH', `${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=resumable&fields=id,modifiedTime`, {}, json);
  }
  const res = await driveFetch(`${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media&fields=id,modifiedTime`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: json,
  });
  return res.json();
}

export async function download(id) {
  const res = await driveFetch(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`);
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new DriveError('The backup on Drive is not valid JSON'); }
}

export async function deleteFile(id) {
  await driveFetch(`${DRIVE}/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Optional: may fail with the appdata-only scope; failure is ignored. */
export async function fetchEmail() {
  // Unverified whether about.get works with the drive.appdata scope alone (§7.1), so any failure
  // (403 insufficient scope, network, …) is ignored and must not invalidate the token.
  const token = getToken();
  if (!token) return null;
  try {
    const res = await fetch(`${DRIVE}/about?fields=user(emailAddress)`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    const data = await res.json();
    const email = data?.user?.emailAddress || null;
    if (email) await setDrive({ email });
    return email;
  } catch {
    return null;
  }
}

// ---------- backup ----------
const todayKey = () => logicalToday(new Date(), repo.cachedSettings().dayStartHour);

async function buildJson() {
  const snapshot = await repo.exportSnapshot();
  const deviceId = await repo.getMeta('deviceId');
  const backup = buildBackup(snapshot, { appVersion: APP_VERSION, schemaVersion: DB_VERSION, deviceId, now: new Date().toISOString() });
  return { json: JSON.stringify(backup), backup };
}

async function rotateDailySnapshots(files) {
  const daily = files.filter((f) => DAILY_RE.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : -1));
  for (const f of daily.slice(DAILY_SNAPSHOTS_KEEP)) {
    try { await deleteFile(f.id); } catch (err) { if (err instanceof NeedsAuthError) throw err; }
  }
}

async function errorToState(err) {
  const message = err instanceof NeedsAuthError ? 'needs-auth' : (err?.message || String(err));
  await setDrive({ lastError: message });
}

let inflight = null;

/**
 * Back up to Drive (single-flight).
 * reason: 'manual' | 'auto'. Returns { status: 'uploaded'|'needs-decision'|'cancelled'|'restored', stats? }.
 */
export function backupNow({ reason = 'manual' } = {}) {
  if (inflight) return inflight;
  inflight = doBackup(reason).finally(() => { inflight = null; });
  return inflight;
}

export function isBackingUp() { return !!inflight; }

async function doBackup(reason) {
  try {
    if (!getToken()) throw new NeedsAuthError();
    let drive = await getDrive();
    const files = await listBackups();
    const remote = await findMain(files);
    let mergeStats = null;

    if (remote && remote.modifiedTime !== drive.lastRemoteModifiedTime) {
      if (drive.lastRemoteModifiedTime != null && drive.fileId === remote.id) {
        // We synced with this file before and someone else changed it: merge automatically.
        mergeStats = await mergeRemote(remote.id);
      } else {
        const habits = await repo.listHabits();
        let remoteSummary = null;
        let remoteBackup = null;
        try {
          const v = validateBackup(await download(remote.id));
          if (v.ok) { remoteBackup = v.backup; remoteSummary = summarize(v.backup); }
        } catch (err) {
          if (err instanceof NeedsAuthError) throw err;
        }
        if (!remoteBackup) {
          // Unreadable remote main file: only overwrite after explicit consent.
          if (reason !== 'manual') { await setDrive({ needsDecision: true }); return { status: 'needs-decision' }; }
          const ok = await confirmDialog({ title: 'Replace unreadable Drive backup?', body: 'The backup file on Drive could not be read. Replace it with this device’s data?', confirmText: 'Replace', danger: true });
          if (!ok) return { status: 'cancelled' };
        } else if (habits.length === 0) {
          if (reason !== 'manual') { await setDrive({ needsDecision: true }); return { status: 'needs-decision' }; }
          const ok = await confirmDialog({
            title: 'Restore from Drive?',
            body: h('p', null, `A backup from ${formatDateTime(remoteSummary.exportedAt || remote.modifiedTime)} with ${remoteSummary.habits} habit${remoteSummary.habits === 1 ? '' : 's'} is in your Google Drive. This device has no habits yet.`),
            confirmText: 'Restore from Drive',
          });
          if (!ok) return { status: 'cancelled' };
          const stats = await applyRemote(remoteBackup, 'replace', remote);
          return { status: 'restored', stats };
        } else {
          if (reason !== 'manual') { await setDrive({ needsDecision: true }); return { status: 'needs-decision' }; }
          const choice = await confirmDialog({
            title: 'A backup already exists',
            body: h('div', null,
              h('p', null, `A backup from ${formatDateTime(remoteSummary.exportedAt || remote.modifiedTime)} (${remoteSummary.habits} habit${remoteSummary.habits === 1 ? '' : 's'}) already exists in Drive.`),
              h('p', null, h('strong', null, 'Merge'), ' combines both, keeping the newest edit of each record. ', h('strong', null, 'Replace Drive'), ' overwrites the Drive copy with this device’s data.')),
            confirmText: 'Merge (recommended)',
            extra: 'Replace Drive with this device',
          });
          if (choice === false) return { status: 'cancelled' };
          if (choice === true) mergeStats = await applyRemote(remoteBackup, 'merge', remote);
        }
      }
    }

    // Upload. lastBackupAt is the time the snapshot was taken, not when the upload finished,
    // so edits made while the upload is in flight still count as unsaved.
    const snapshotAt = new Date().toISOString();
    const { json } = await buildJson();
    drive = await getDrive();
    const fileId = remote?.id || null;
    const result = fileId ? await updateFile(fileId, json) : await createFile(BACKUP_FILE, json);
    drive = await setDrive({
      connected: true, fileId: result.id, lastRemoteModifiedTime: result.modifiedTime || null,
      lastBackupAt: snapshotAt, lastError: null, needsDecision: false,
    });

    // Daily snapshot
    const today = todayKey();
    if (drive.lastDailySnapshotDate !== today) {
      try {
        const name = `steady-backup-${today}.json`;
        const existing = files.find((f) => f.name === name);
        if (existing) await updateFile(existing.id, json); else await createFile(name, json);
        await rotateDailySnapshots(await listBackups());
        await setDrive({ lastDailySnapshotDate: today });
      } catch (err) {
        if (err instanceof NeedsAuthError) throw err;
        console.warn('Daily snapshot failed', err);
      }
    }
    return { status: 'uploaded', stats: mergeStats };
  } catch (err) {
    await errorToState(err);
    throw err;
  }
}

async function mergeRemote(fileId) {
  const v = validateBackup(await download(fileId));
  if (!v.ok) throw new DriveError(`Drive backup is invalid: ${v.errors.join('; ')}`);
  return repo.applyMerge(v.backup.data);
}

/**
 * Apply a downloaded backup locally. `current` is true only when `backup` is the content of the
 * main file at `remoteFile.modifiedTime`; only then is main marked as synced. Otherwise main may
 * hold changes (e.g. from another device) that this device never merged, so the next backup must
 * merge main (merge mode) or ask Merge/Replace Drive (replace mode) instead of overwriting it.
 */
async function applyRemote(backup, mode, remoteFile, { current = true } = {}) {
  await repo.savePreRestore();
  let stats;
  if (mode === 'replace') {
    await repo.replaceAll(backup.data);
    stats = { replaced: true, added: 0, updated: 0, deleted: 0, unchanged: 0 };
  } else {
    stats = await repo.applyMerge(backup.data);
  }
  if (remoteFile) {
    if (current) {
      await setDrive({ connected: true, fileId: remoteFile.id, lastRemoteModifiedTime: remoteFile.modifiedTime, needsDecision: false });
    } else if (mode === 'merge') {
      const drive = await getDrive();
      const synced = drive.fileId === remoteFile.id && drive.lastRemoteModifiedTime != null;
      // Non-null and != main's modifiedTime → the next backup merges main automatically (§7.3 step 3).
      await setDrive({ connected: true, fileId: remoteFile.id, lastRemoteModifiedTime: synced ? drive.lastRemoteModifiedTime : 'unmerged', needsDecision: false });
    } else {
      // Replaced with something other than the current main: the next backup asks Merge / Replace Drive.
      await setDrive({ connected: true, fileId: remoteFile.id, lastRemoteModifiedTime: null });
    }
  }
  return stats;
}

/** Download a backup file, validate it and return { backup, summary, warnings } for a preview. */
export async function previewBackup(fileId, { modifiedTime = null } = {}) {
  const v = validateBackup(await download(fileId));
  if (!v.ok) throw new DriveError(v.errors.join('; '));
  // modifiedTime comes from the listing made before the download (never newer than the content).
  return { backup: v.backup, summary: summarize(v.backup), warnings: v.warnings, fileId, modifiedTime };
}

/** Restore from a Drive file. mode: 'merge' | 'replace'. Returns stats. */
export async function restoreFrom(fileId, mode = 'merge', preview = null) {
  try {
    const p = preview || await previewBackup(fileId);
    const files = await listBackups();
    const main = await findMain(files);
    const current = !!main && main.id === fileId && !!p.modifiedTime && p.modifiedTime === main.modifiedTime;
    return await applyRemote(p.backup, mode, main, { current });
  } catch (err) {
    await errorToState(err);
    throw err;
  }
}

export async function deleteAllBackups() {
  const files = await listBackups();
  for (const f of files) await deleteFile(f.id);
  await setDrive({ fileId: null, lastRemoteModifiedTime: null, lastDailySnapshotDate: null, needsDecision: false });
  return files.length;
}

/** Call after a token was obtained from a Connect tap. */
export async function connect() {
  await setDrive({ connected: true, lastError: null });
  await fetchEmail();
}

export async function disconnect() {
  await revoke();
  await setDrive({ connected: false, lastError: null, needsDecision: false });
}
