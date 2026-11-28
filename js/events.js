// Tiny event bus. Types: data-changed {stores}, settings-changed {settings}, backup-status {drive}, route {route}.
const listeners = new Map();

export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type)?.delete(fn);
}

export function emit(type, detail) {
  for (const fn of [...(listeners.get(type) || [])]) {
    try { fn(detail); } catch (err) { console.error(`[events] ${type} handler failed`, err); }
  }
}

// Cross-tab notifications (§13): other tabs re-render on data changes.
let channel = null;
try { channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('steady') : null; } catch { channel = null; }

export function broadcast(type, detail) {
  try { channel?.postMessage({ type, detail }); } catch { /* ignore */ }
}

// Optional async hook (set by main.js) that refreshes caches, e.g. settings, before re-emitting.
let remoteHandler = null;
export function setRemoteHandler(fn) { remoteHandler = fn; }

if (channel) {
  channel.onmessage = async (ev) => {
    const { type, detail } = ev.data || {};
    if (type !== 'data-changed' && type !== 'settings-changed') return;
    const d = { ...(detail || {}), remote: true };
    if (remoteHandler) {
      try { await remoteHandler(type, d); return; } catch (err) { console.error('[events] remote handler failed', err); }
    }
    emit(type, d);
  };
}
