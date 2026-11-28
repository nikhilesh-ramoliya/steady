// Display formatting helpers.
import { parseKey, diffDays } from '../logic/dates.js';

const dtf = (opts) => new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...opts });
const FMT_SHORT = dtf({ weekday: 'short', day: 'numeric', month: 'short' });
const FMT_LONG = dtf({ weekday: 'long', day: 'numeric', month: 'long' });
const FMT_MONTH = dtf({ month: 'long', year: 'numeric' });
const FMT_DATE = dtf({ day: 'numeric', month: 'short', year: 'numeric' });
const NUM = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

const utc = (key) => { const { y, m, d } = parseKey(key); return new Date(Date.UTC(y, m - 1, d)); };

export function formatDateLabel(key, today) {
  const n = diffDays(key, today);
  if (n === 0) return 'Today';
  if (n === 1) return 'Yesterday';
  return FMT_SHORT.format(utc(key));
}

export function formatLongDate(key) { return FMT_LONG.format(utc(key)); }
export function formatShortDate(key) { return FMT_SHORT.format(utc(key)); }
export function formatFullDate(key) { return FMT_DATE.format(utc(key)); }
export function formatMonth(y, m) { return FMT_MONTH.format(new Date(Date.UTC(y, m - 1, 1))); }

export function formatNumber(n) {
  return n == null || !Number.isFinite(n) ? '—' : NUM.format(n);
}

export function formatRelative(iso, now = new Date()) {
  if (!iso) return 'never';
  const sec = Math.round((now.getTime() - Date.parse(iso)) / 1000);
  if (sec < 45) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} hour${hr === 1 ? '' : 's'} ago`;
  const d = Math.round(hr / 24);
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString();
}

export function formatTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(iso) {
  return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatPercent(r) {
  return r == null ? '—' : `${Math.round(r * 100)}%`;
}

export function formatBytes(n) {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/** "1 page" / "3 pages" for simple English units; leaves others untouched. */
export function pluralUnit(n, unit) {
  if (!unit) return '';
  if (n === 1 && /[^s]s$/.test(unit) && unit.length > 2) return unit.slice(0, -1);
  return unit;
}

export function streakText(n, unit) {
  const u = { days: ['day', 'days'], times: ['time', 'times'], weeks: ['week', 'weeks'], months: ['month', 'months'] }[unit] || ['', ''];
  return `${n} ${n === 1 ? u[0] : u[1]}`;
}
