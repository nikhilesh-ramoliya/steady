// Pure backup file format + merge (§6, §7.5).
import { normalizeHabit, normalizeSettings } from './habits.js';
import { normalizeEntry, normalizePause } from './entries.js';

export const FORMAT_ID = 'steady-backup';
export const FORMAT_VERSION = 1;

const STORES = ['habits', 'entries', 'pauses'];

/** @typedef {{habits: any[], entries: any[], pauses: any[], tombstones: any[], settings: any}} Snapshot */

function stripSettings(settings) {
  const s = { ...normalizeSettings(settings) };
  delete s.googleClientId;
  return s;
}

export function buildBackup(snapshot, { appVersion, schemaVersion, deviceId, now }) {
  const data = {
    habits: snapshot.habits || [],
    entries: snapshot.entries || [],
    pauses: snapshot.pauses || [],
    tombstones: snapshot.tombstones || [],
    settings: stripSettings(snapshot.settings),
  };
  return {
    format: FORMAT_ID,
    formatVersion: FORMAT_VERSION,
    schemaVersion,
    appVersion,
    exportedAt: now,
    deviceId: deviceId || null,
    counts: {
      habits: data.habits.length,
      entries: data.entries.length,
      pauses: data.pauses.length,
      tombstones: data.tombstones.length,
    },
    data,
  };
}

/** Upgrade an older backup object to FORMAT_VERSION. Throws if the file is newer. */
export function migrateBackup(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('Not a Steady backup file');
  const v = obj.formatVersion;
  if (!Number.isInteger(v) || v < 1) throw new Error('Missing or invalid formatVersion');
  if (v > FORMAT_VERSION) throw new Error('Created by a newer version of Steady; please update');
  let out = obj;
  // Future: if (out.formatVersion === 1) out = v1to2(out);
  return out;
}

export function normalizeTombstone(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!STORES.includes(raw.store) || typeof raw.key !== 'string' || !raw.key) return null;
  if (typeof raw.deletedAt !== 'string') return null;
  return { id: `${raw.store}:${raw.key}`, store: raw.store, key: raw.key, deletedAt: raw.deletedAt };
}

export function validateBackup(obj) {
  const errors = [], warnings = [];
  const fail = (msg) => ({ ok: false, errors: [msg], warnings, backup: null });
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return fail('Not a Steady backup file');
  if (obj.format !== FORMAT_ID) return fail('Not a Steady backup file (wrong format)');
  let m;
  try { m = migrateBackup(obj); } catch (e) { return fail(e.message); }
  const data = m.data;
  if (!data || typeof data !== 'object') return fail('Backup has no data section');
  for (const k of ['habits', 'entries', 'pauses', 'tombstones']) {
    if (data[k] != null && !Array.isArray(data[k])) errors.push(`"${k}" must be a list`);
  }
  if (errors.length) return { ok: false, errors, warnings, backup: null };

  const normList = (list, fn, label) => {
    const out = [];
    let bad = 0;
    const seen = new Set();
    for (const r of list || []) {
      const n = fn(r);
      if (!n) { bad++; continue; }
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      out.push(n);
    }
    if (bad) warnings.push(`${bad} invalid ${label} skipped`);
    return out;
  };
  const habits = normList(data.habits, normalizeHabit, 'habit(s)');
  const ids = new Set(habits.map((h) => h.id));
  let entries = normList(data.entries, normalizeEntry, 'entry(ies)');
  const orphanE = entries.filter((e) => !ids.has(e.habitId)).length;
  if (orphanE) { warnings.push(`${orphanE} entr${orphanE === 1 ? 'y' : 'ies'} for unknown habits dropped`); entries = entries.filter((e) => ids.has(e.habitId)); }
  let pauses = normList(data.pauses, normalizePause, 'pause(s)');
  const orphanP = pauses.filter((p) => p.habitId !== '*' && !ids.has(p.habitId)).length;
  if (orphanP) { warnings.push(`${orphanP} pause(s) for unknown habits dropped`); pauses = pauses.filter((p) => p.habitId === '*' || ids.has(p.habitId)); }
  const tombstones = normList(data.tombstones, normalizeTombstone, 'deletion marker(s)');
  const settings = stripSettings(data.settings);

  const backup = {
    ...m,
    counts: { habits: habits.length, entries: entries.length, pauses: pauses.length, tombstones: tombstones.length },
    data: { habits, entries, pauses, tombstones, settings },
  };
  return { ok: true, errors, warnings, backup };
}

export function pruneTombstones(tombstones, now, days = 400) {
  const cutoff = new Date(Date.parse(now) - days * 86400000).toISOString();
  return tombstones.filter((t) => t.deletedAt >= cutoff);
}

/**
 * Merge two snapshots record by record (§7.5). Pure.
 * @returns {{ merged: Snapshot, stats: {added, updated, deleted, unchanged} }}
 */
export function mergeSnapshots(local, incoming, { now }) {
  // 1. tombstones union, larger deletedAt wins
  const tombs = new Map();
  for (const t of [...(local.tombstones || []), ...(incoming.tombstones || [])]) {
    const cur = tombs.get(t.id);
    if (!cur || t.deletedAt > cur.deletedAt) tombs.set(t.id, t);
  }
  const merged = {};
  const stats = { added: 0, updated: 0, deleted: 0, unchanged: 0 };
  const localById = {};
  for (const store of STORES) {
    const map = new Map();
    const lmap = new Map((local[store] || []).map((r) => [r.id, r]));
    localById[store] = lmap;
    for (const r of local[store] || []) map.set(r.id, r);
    for (const r of incoming[store] || []) {
      const cur = map.get(r.id);
      if (!cur || r.updatedAt > cur.updatedAt) map.set(r.id, r);
    }
    // 3. apply tombstones
    for (const [id, r] of map) {
      const t = tombs.get(`${store}:${id}`);
      if (t && t.deletedAt >= r.updatedAt) map.delete(id);
    }
    merged[store] = map;
  }
  // 4. orphans
  for (const store of ['entries', 'pauses']) {
    for (const [id, r] of merged[store]) {
      if (store === 'pauses' && r.habitId === '*') continue;
      if (!merged.habits.has(r.habitId)) merged[store].delete(id);
    }
  }
  // stats vs local
  for (const store of STORES) {
    const lmap = localById[store];
    for (const [id, r] of merged[store]) {
      const l = lmap.get(id);
      if (!l) stats.added++;
      else if (l !== r && l.updatedAt !== r.updatedAt) stats.updated++;
      else stats.unchanged++;
    }
    for (const id of lmap.keys()) if (!merged[store].has(id)) stats.deleted++;
  }
  // 5. settings
  const ls = normalizeSettings(local.settings);
  const is = normalizeSettings(incoming.settings);
  const settings = is.updatedAt > ls.updatedAt ? { ...is, googleClientId: ls.googleClientId } : ls;

  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return {
    merged: {
      habits: [...merged.habits.values()].sort(byId),
      entries: [...merged.entries.values()].sort(byId),
      pauses: [...merged.pauses.values()].sort(byId),
      tombstones: pruneTombstones([...tombs.values()], now).sort(byId),
      settings,
    },
    stats,
  };
}

export function summarize(backup) {
  const d = backup?.data || {};
  return {
    habits: (d.habits || []).length,
    entries: (d.entries || []).length,
    pauses: (d.pauses || []).length,
    exportedAt: backup?.exportedAt || null,
    deviceId: backup?.deviceId || null,
    appVersion: backup?.appVersion || null,
  };
}
