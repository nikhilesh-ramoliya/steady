// Local JSON / CSV export and JSON import (§6, M14).
import * as repo from '../repo.js';
import { APP_VERSION } from '../../config.js';
import { DB_VERSION } from '../db.js';
import { buildBackup, validateBackup } from '../logic/backup-format.js';
import { entriesToCsv } from '../logic/csv.js';
import { logicalToday } from '../logic/dates.js';
import { isIOS } from '../pwa.js';

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 60_000);
}

async function shareOrDownload(blob, filename) {
  // On iOS the share sheet ("Save to Files") is more reliable than a download, esp. in standalone mode.
  if (isIOS && navigator.canShare && typeof File === 'function') {
    try {
      const file = new File([blob], filename, { type: blob.type });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return 'shared';
      }
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      // fall back to download
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

const todayKey = () => logicalToday(new Date(), repo.cachedSettings().dayStartHour);

export async function buildLocalBackup() {
  const snapshot = await repo.exportSnapshot();
  const deviceId = await repo.getMeta('deviceId');
  return buildBackup(snapshot, { appVersion: APP_VERSION, schemaVersion: DB_VERSION, deviceId, now: new Date().toISOString() });
}

export async function exportJson() {
  const backup = await buildLocalBackup();
  const blob = new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' });
  const result = await shareOrDownload(blob, `steady-backup-${todayKey()}.json`);
  if (result !== 'cancelled') await repo.setMeta('lastExportAt', new Date().toISOString());
  return result;
}

export async function exportCsv() {
  const { habits, entries } = await repo.loadAll();
  const blob = new Blob([entriesToCsv(habits, entries)], { type: 'text/csv;charset=utf-8' });
  return shareOrDownload(blob, `steady-entries-${todayKey()}.csv`);
}

/** Read + validate a user-chosen file. Returns validateBackup's result. */
export async function readBackupFile(file) {
  if (!file) return { ok: false, errors: ['No file chosen'], warnings: [], backup: null };
  if (file.size > 50 * 1024 * 1024) return { ok: false, errors: ['File is too large (over 50 MB)'], warnings: [], backup: null };
  let obj;
  try {
    obj = JSON.parse(await file.text());
  } catch {
    return { ok: false, errors: ['This file is not valid JSON'], warnings: [], backup: null };
  }
  return validateBackup(obj);
}

/** Apply a validated backup (mode 'merge' | 'replace'). Saves a pre-restore snapshot first. */
export async function applyBackup(backup, mode) {
  await repo.savePreRestore();
  if (mode === 'replace') {
    await repo.replaceAll(backup.data);
    return { added: backup.data.habits.length + backup.data.entries.length + backup.data.pauses.length, updated: 0, deleted: 0, unchanged: 0, replaced: true };
  }
  return repo.applyMerge(backup.data);
}

export function describeStats(stats) {
  if (stats.replaced) return 'Restored: all data replaced';
  return `Restored: ${stats.added} added, ${stats.updated} updated, ${stats.deleted} removed`;
}
