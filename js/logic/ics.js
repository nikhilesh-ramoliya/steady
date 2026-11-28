// Pure iCalendar (.ics) export of reminders (§8). RFC 5545.
import { maxKey, addDays, daysInMonth } from './dates.js';
import { nextDueDate } from './schedule.js';

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export function icsEscape(text) {
  return String(text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

const enc = new TextEncoder();
const octets = (s) => enc.encode(s).length;

/** Fold a content line so that no physical line exceeds 75 octets (CRLF + space continuation). */
export function foldLine(line) {
  if (octets(line) <= 75) return line;
  const parts = [];
  let cur = '';
  let limit = 75;
  for (const ch of line) { // iterates code points, never splits a UTF-8 sequence
    if (octets(cur + ch) > limit) {
      parts.push(cur);
      cur = '';
      limit = 74; // continuation lines start with one space
    }
    cur += ch;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

export function buildRRule(schedule) {
  switch (schedule.kind) {
    case 'daily':
      return 'FREQ=DAILY';
    case 'weekdays':
      return 'FREQ=WEEKLY;BYDAY=' + schedule.days.map((d) => BYDAY[d]).join(',');
    case 'interval':
      return `FREQ=DAILY;INTERVAL=${schedule.every}`;
    case 'monthDays':
      // Days that don't exist in a month are covered by monthEndRule() (§4.2 clamping).
      return 'FREQ=MONTHLY;BYMONTHDAY=' + uniqDays(schedule.days).join(',');
    case 'perPeriod':
    default:
      return 'FREQ=DAILY';
  }
}

const uniqDays = (days) => [...new Set(days)].sort((a, b) => a - b);
// Month lengths in a common year (February = 28).
const MONTH_LEN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Months where a configured day 29–31 does not exist and is clamped to the month's last day
 * (§4.2), excluding months whose last day is already configured.
 */
function clampMonths(days) {
  const set = new Set(days);
  const max = Math.max(...days);
  const out = [];
  for (let m = 1; m <= 12; m++) {
    const len = MONTH_LEN[m - 1];
    if (max > len && !set.has(len)) out.push(m);
  }
  return out;
}

/**
 * Extra RRULE for monthDays schedules with days 29–31: fires on the last day of only those
 * months that are too short (e.g. 31 → Feb, Apr, Jun, Sep, Nov). Returns null when not needed.
 * Using BYMONTHDAY=-1 in every month would fire on days that are not due (§4.2).
 * Known approximation: in leap years February's alarm falls on the 29th.
 */
export function monthEndRule(schedule) {
  if (schedule?.kind !== 'monthDays' || !schedule.days?.length) return null;
  const months = clampMonths(uniqDays(schedule.days));
  return months.length ? `FREQ=MONTHLY;BYMONTH=${months.join(',')};BYMONTHDAY=-1` : null;
}

/** First key >= from matching pred (within ~2 years). */
function firstMatch(from, pred) {
  for (let i = 0; i <= 800; i++) {
    const k = addDays(from, i);
    if (pred(k)) return k;
  }
  return null;
}

/** [{ rule, first, suffix }] — one entry per VEVENT needed for a habit's schedule. */
function eventRules(schedule, from) {
  if (schedule.kind !== 'monthDays') {
    const first = nextDueDate(schedule, from);
    return first ? [{ rule: buildRRule(schedule), first, suffix: '' }] : [];
  }
  const days = uniqDays(schedule.days);
  const out = [];
  const first = firstMatch(from, (k) => days.includes(+k.slice(8)));
  if (first) out.push({ rule: buildRRule(schedule), first, suffix: '' });
  const months = clampMonths(days);
  if (months.length) {
    const eom = firstMatch(from, (k) => {
      const y = +k.slice(0, 4), m = +k.slice(5, 7);
      return months.includes(m) && +k.slice(8) === daysInMonth(y, m);
    });
    if (eom) out.push({ rule: monthEndRule(schedule), first: eom, suffix: '-eom' });
  }
  return out;
}

const compactDate = (key) => key.replace(/-/g, '');
const stamp = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d+/, '');

export function remindersToIcs(habits, { today, nowIso }) {
  const events = [];
  for (const h of habits) {
    if (h.archivedAt || !h.reminders?.length) continue;
    const from = maxKey(today, h.startDate);
    const rules = eventRules(h.schedule, from);
    if (!rules.length) continue;
    for (const r of h.reminders) for (const { rule, first, suffix } of rules) {
      const [hh, mm] = r.time.split(':');
      events.push([
        'BEGIN:VEVENT',
        `UID:${h.id}-${r.id}${suffix}@steady.local`,
        `DTSTAMP:${stamp(nowIso)}`,
        `DTSTART:${compactDate(first)}T${hh}${mm}00`,
        'DURATION:PT5M',
        `RRULE:${rule}`,
        `SUMMARY:${icsEscape(`${h.emoji} ${h.name}`)}`,
        `DESCRIPTION:${icsEscape(h.why ? `${h.why}\nOpen Steady to check in.` : 'Open Steady to check in.')}`,
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${icsEscape(`Time for ${h.name}`)}`,
        'TRIGGER:PT0M',
        'END:VALARM',
        'END:VEVENT',
      ]);
    }
  }
  if (!events.length) return '';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Steady//Habit Tracker//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events.flat(),
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
