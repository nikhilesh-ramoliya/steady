// Domain CRUD on top of db.js. All writes set updatedAt, write tombstones on delete,
// update meta.lastChangeAt and emit data-changed.
import * as db from './db.js';
import { emit, broadcast } from './events.js';
import { normalizeHabit, normalizeSettings, sortByOrder, DEFAULT_SETTINGS } from './logic/habits.js';
import { normalizeEntry, normalizePause, entryId, isEmptyEntry } from './logic/entries.js';
import { mergeSnapshots, pruneTombstones, normalizeTombstone } from './logic/backup-format.js';

const nowIso = () => new Date().toISOString();
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15);
  return (c === 'x' ? r : (r & 3) | 8).toString(16);
}));
export { uuid };

let settingsCache = null;

function changed(stores) {
  const at = nowIso();
  // Fire-and-forget; failure here must not break the write that already succeeded.
  db.put('meta', { key: 'lastChangeAt', value: at }).catch(() => {});
  emit('data-changed', { stores });
  broadcast('data-changed', { stores });
}

const tomb = (store, key, deletedAt) => ({ id: `${store}:${key}`, store, key, deletedAt });

export async function init() {
  await db.openDB();
  const deviceId = await getMeta('deviceId');
  if (!deviceId) await setMeta('deviceId', uuid());
  const s = await getMeta('settings');
  if (!s) await setMeta('settings', { ...DEFAULT_SETTINGS, updatedAt: nowIso() });
  settingsCache = normalizeSettings(await getMeta('settings'));
  return settingsCache;
}

// ---------- meta / settings ----------
export async function getMeta(key) {
  const rec = await db.get('meta', key);
  return rec ? rec.value : undefined;
}

export async function setMeta(key, value) {
  if (value === undefined) await db.del('meta', key);
  else await db.put('meta', { key, value });
}

export async function getSettings() {
  if (!settingsCache) settingsCache = normalizeSettings(await getMeta('settings'));
  return settingsCache;
}

export function cachedSettings() {
  return settingsCache || normalizeSettings(null);
}

export async function saveSettings(patch, { touch = true } = {}) {
  const cur = await getSettings();
  const next = normalizeSettings({ ...cur, ...patch, updatedAt: touch ? nowIso() : cur.updatedAt });
  await setMeta('settings', next);
  settingsCache = next;
  emit('settings-changed', { settings: next });
  broadcast('settings-changed', {});
  // googleClientId is device-local; only synced settings count as a data change.
  const synced = Object.keys(patch).some((k) => k !== 'googleClientId');
  if (synced && touch) db.put('meta', { key: 'lastChangeAt', value: nowIso() }).catch(() => {});
  return next;
}

export async function reloadSettings() {
  settingsCache = null;
  return getSettings();
}

// ---------- habits ----------
export async function listHabits({ includeArchived = true } = {}) {
  const all = (await db.getAll('habits')).map(normalizeHabit).filter(Boolean);
  return sortByOrder(includeArchived ? all : all.filter((h) => !h.archivedAt));
}

export async function getHabit(id) {
  return normalizeHabit(await db.get('habits', id));
}

export async function saveHabit(habit) {
  const now = nowIso();
  const isNew = !habit.id || !(await db.get('habits', habit.id));
  let rec = { ...habit, id: habit.id || uuid(), updatedAt: now };
  if (isNew) {
    rec.createdAt = rec.createdAt || now;
    const all = await db.getAll('habits');
    rec.order = all.reduce((m, h) => Math.max(m, Number(h.order) || 0), -1) + 1;
  }
  rec = normalizeHabit(rec);
  if (!rec) throw new Error('Invalid habit');
  await db.put('habits', rec);
  changed(['habits']);
  return rec;
}

export async function archiveHabit(id, archived) {
  const h = await getHabit(id);
  if (!h) return null;
  h.archivedAt = archived ? nowIso() : null;
  h.updatedAt = nowIso();
  await db.put('habits', h);
  changed(['habits']);
  return h;
}

export async function deleteHabit(id) {
  const now = nowIso();
  await db.tx(['habits', 'entries', 'pauses', 'tombstones'], 'readwrite', async (s) => {
    const entries = await new Promise((res, rej) => {
      const r = s.entries.index('habitId').getAllKeys(id);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const pauses = await new Promise((res, rej) => {
      const r = s.pauses.index('habitId').getAllKeys(id);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    s.habits.delete(id);
    s.tombstones.put(tomb('habits', id, now));
    for (const k of entries) { s.entries.delete(k); s.tombstones.put(tomb('entries', k, now)); }
    for (const k of pauses) { s.pauses.delete(k); s.tombstones.put(tomb('pauses', k, now)); }
  });
  changed(['habits', 'entries', 'pauses']);
}

export async function reorderHabits(idsInOrder) {
  const now = nowIso();
  await db.tx('habits', 'readwrite', async (s) => {
    const all = await new Promise((res, rej) => {
      const r = s.habits.getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const byId = new Map(all.map((h) => [h.id, h]));
    idsInOrder.forEach((id, i) => {
      const h = byId.get(id);
      if (h && h.order !== i) s.habits.put({ ...h, order: i, updatedAt: now });
    });
  });
  changed(['habits']);
}

// ---------- entries ----------
export async function listEntries({ habitId, from, to } = {}) {
  let list;
  if (habitId) list = await db.getAll('entries', { index: 'habitId', query: habitId });
  else if (from || to) {
    const range = from && to ? IDBKeyRange.bound(from, to) : from ? IDBKeyRange.lowerBound(from) : IDBKeyRange.upperBound(to);
    list = await db.getAll('entries', { index: 'date', query: range });
  } else list = await db.getAll('entries');
  return list
    .map(normalizeEntry)
    .filter((e) => e && (!from || e.date >= from) && (!to || e.date <= to));
}

export async function getEntry(habitId, date) {
  return normalizeEntry(await db.get('entries', entryId(habitId, date)));
}

/** Save an entry; null or empty → delete it and write a tombstone. Returns the saved entry or null. */
export async function saveEntry(entryOrNull, { habitId, date }) {
  const id = entryId(habitId, date);
  if (!entryOrNull || isEmptyEntry(entryOrNull)) {
    const now = nowIso();
    await db.tx(['entries', 'tombstones'], 'readwrite', (s) => {
      s.entries.delete(id);
      s.tombstones.put(tomb('entries', id, now));
    });
    changed(['entries']);
    return null;
  }
  const rec = normalizeEntry({ ...entryOrNull, habitId, date, updatedAt: nowIso() });
  await db.tx(['entries', 'tombstones'], 'readwrite', (s) => {
    s.entries.put(rec);
    s.tombstones.delete(`entries:${id}`);
  });
  changed(['entries']);
  return rec;
}

// ---------- pauses ----------
export async function listPauses() {
  return (await db.getAll('pauses')).map(normalizePause).filter(Boolean);
}

export async function savePause(p) {
  const rec = normalizePause({ ...p, id: p.id || uuid(), updatedAt: nowIso() });
  if (!rec) throw new Error('Invalid pause');
  await db.put('pauses', rec);
  changed(['pauses']);
  return rec;
}

export async function deletePause(id) {
  const now = nowIso();
  await db.tx(['pauses', 'tombstones'], 'readwrite', (s) => {
    s.pauses.delete(id);
    s.tombstones.put(tomb('pauses', id, now));
  });
  changed(['pauses']);
}

// ---------- bulk ----------
export async function loadAll() {
  const [habits, entries, pauses, settings] = await Promise.all([listHabits(), listEntries(), listPauses(), getSettings()]);
  return { habits, entries, pauses, settings };
}

export async function exportSnapshot({ includeClientId = false } = {}) {
  const [habits, entries, pauses, tombstones, settings] = await Promise.all([
    listHabits(), listEntries(), listPauses(), db.getAll('tombstones'), getSettings(),
  ]);
  const s = { ...settings };
  if (!includeClientId) delete s.googleClientId;
  return { habits, entries, pauses, tombstones: tombstones.map(normalizeTombstone).filter(Boolean), settings: s };
}

async function writeSnapshot(snapshot, { keepClientId }) {
  const cur = await getSettings();
  const settings = normalizeSettings({ ...snapshot.settings, googleClientId: keepClientId ?? cur.googleClientId });
  await db.tx(['habits', 'entries', 'pauses', 'tombstones', 'meta'], 'readwrite', (s) => {
    for (const n of ['habits', 'entries', 'pauses', 'tombstones']) s[n].clear();
    for (const h of snapshot.habits || []) s.habits.put(h);
    for (const e of snapshot.entries || []) s.entries.put(e);
    for (const p of snapshot.pauses || []) s.pauses.put(p);
    for (const t of snapshot.tombstones || []) s.tombstones.put(t);
    s.meta.put({ key: 'settings', value: settings });
  });
  settingsCache = settings;
  emit('settings-changed', { settings });
  changed(['habits', 'entries', 'pauses', 'tombstones']);
}

/** §7.5 Replace: single transaction; keeps device meta and the local Google Client ID. */
export async function replaceAll(snapshot) {
  await writeSnapshot(snapshot, { keepClientId: (await getSettings()).googleClientId });
}

/** Merge incoming snapshot into local data. Returns merge stats. */
export async function applyMerge(incoming) {
  const local = await exportSnapshot({ includeClientId: true });
  const { merged, stats } = mergeSnapshots(local, incoming, { now: nowIso() });
  await writeSnapshot(merged, { keepClientId: local.settings.googleClientId });
  return stats;
}

export async function savePreRestore() {
  const snapshot = await exportSnapshot();
  await setMeta('preRestore', { at: nowIso(), snapshot });
}

export async function hasPreRestore() {
  return !!(await getMeta('preRestore'));
}

export async function undoRestore() {
  const pre = await getMeta('preRestore');
  if (!pre) return false;
  await replaceAll(pre.snapshot);
  await setMeta('preRestore', undefined);
  return true;
}

/** Delete all habit data on this device (keeps settings, deviceId and Drive connection). */
export async function clearAllData() {
  await db.tx(['habits', 'entries', 'pauses', 'tombstones'], 'readwrite', (s) => {
    for (const n of ['habits', 'entries', 'pauses', 'tombstones']) s[n].clear();
  });
  await setMeta('preRestore', undefined);
  // Forget the Drive sync point so the next backup asks before overwriting Drive with empty data.
  const drive = await getMeta('drive');
  if (drive) await setMeta('drive', { ...drive, lastRemoteModifiedTime: null, needsDecision: false });
  changed(['habits', 'entries', 'pauses', 'tombstones']);
}

export async function pruneOldTombstones() {
  const all = await db.getAll('tombstones');
  const keep = new Set(pruneTombstones(all, nowIso()).map((t) => t.id));
  const drop = all.filter((t) => !keep.has(t.id));
  if (drop.length) await db.tx('tombstones', 'readwrite', (s) => { for (const t of drop) s.tombstones.delete(t.id); });
}
