// Pure date-key helpers. A date key is 'YYYY-MM-DD' and represents a logical local day.
// Arithmetic is done in UTC so DST transitions never produce fractional days.

const DAY_MS = 86400000;
const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (n, w = 2) => String(n).padStart(w, '0');

export function toKey(y, m, d) {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

export function keyFromLocalDate(date) {
  return toKey(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function parseKey(key) {
  const match = typeof key === 'string' ? KEY_RE.exec(key) : null;
  if (!match) throw new Error(`Invalid date key: ${key}`);
  const y = +match[1], m = +match[2], d = +match[3];
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) throw new Error(`Invalid date key: ${key}`);
  return { y, m, d };
}

export function isValidKey(key) {
  try { parseKey(key); return true; } catch { return false; }
}

function toUtcMs(key) {
  const { y, m, d } = parseKey(key);
  const dt = new Date(Date.UTC(2000, m - 1, d));
  dt.setUTCFullYear(y); // keeps years < 100 correct
  return dt.getTime();
}

function fromUtcMs(ms) {
  const dt = new Date(ms);
  return toKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addDays(key, n) {
  return fromUtcMs(toUtcMs(key) + n * DAY_MS);
}

/** Integer number of days from a to b (b − a). */
export function diffDays(a, b) {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / DAY_MS);
}

export function compareKeys(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function minKey(a, b) { return a <= b ? a : b; }
export function maxKey(a, b) { return a >= b ? a : b; }

/** 0 = Sunday … 6 = Saturday */
export function weekday(key) {
  return new Date(toUtcMs(key)).getUTCDay();
}

export function startOfWeek(key, weekStart = 1) {
  return addDays(key, -((weekday(key) - weekStart + 7) % 7));
}

export function endOfWeek(key, weekStart = 1) {
  return addDays(startOfWeek(key, weekStart), 6);
}

export function startOfMonth(key) {
  parseKey(key);
  return key.slice(0, 8) + '01';
}

export function endOfMonth(key) {
  const { y, m } = parseKey(key);
  return toKey(y, m, daysInMonth(y, m));
}

export function rangeKeys(from, to) {
  const out = [];
  if (from > to) return out;
  const n = diffDays(from, to);
  let ms = toUtcMs(from);
  for (let i = 0; i <= n; i++, ms += DAY_MS) out.push(fromUtcMs(ms));
  return out;
}

/**
 * Logical day for a moment: the local calendar date, or the previous one when the local
 * wall-clock hour is before dayStartHour. Uses wall-clock components (not a fixed ms offset)
 * so DST transition days follow §4.1. The only place "now" enters the domain.
 */
export function logicalToday(now, dayStartHour = 0) {
  const d = new Date(now.getTime());
  if (d.getHours() < (dayStartHour || 0)) {
    d.setHours(12, 0, 0, 0); // midday avoids DST edge cases when stepping back a day
    d.setDate(d.getDate() - 1);
  }
  return keyFromLocalDate(d);
}

export function logicalDayOfIso(iso, dayStartHour = 0) {
  return logicalToday(new Date(iso), dayStartHour);
}

export function monthKey(key) {
  return key.slice(0, 7);
}
