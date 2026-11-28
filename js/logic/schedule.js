// Pure schedule logic (§3.3, §4.2).
import {
  isValidKey, diffDays, weekday, parseKey, daysInMonth, startOfWeek, endOfWeek,
  startOfMonth, endOfMonth, rangeKeys, addDays,
} from './dates.js';

export const SCHEDULE_KINDS = ['daily', 'weekdays', 'interval', 'monthDays', 'perPeriod'];

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const isInt = (n) => Number.isInteger(n);

export function validateSchedule(schedule) {
  const errors = [];
  if (!schedule || typeof schedule !== 'object') return ['Schedule is missing'];
  switch (schedule.kind) {
    case 'daily':
      break;
    case 'weekdays': {
      const days = schedule.days;
      if (!Array.isArray(days) || days.length === 0) errors.push('Pick at least one weekday');
      else if (!days.every((d) => isInt(d) && d >= 0 && d <= 6)) errors.push('Weekdays must be 0–6');
      break;
    }
    case 'interval':
      if (!isInt(schedule.every) || schedule.every < 2 || schedule.every > 365) errors.push('Repeat every 2–365 days');
      if (schedule.anchor != null && !isValidKey(schedule.anchor)) errors.push('Invalid anchor date');
      break;
    case 'monthDays': {
      const days = schedule.days;
      if (!Array.isArray(days) || days.length === 0) errors.push('Pick at least one day of the month');
      else if (!days.every((d) => isInt(d) && d >= 1 && d <= 31)) errors.push('Days of the month must be 1–31');
      break;
    }
    case 'perPeriod': {
      const { period, times } = schedule;
      if (period !== 'week' && period !== 'month') errors.push('Period must be week or month');
      else {
        const max = period === 'week' ? 7 : 31;
        if (!isInt(times) || times < 1 || times > max) errors.push(`Times per ${period} must be 1–${max}`);
      }
      break;
    }
    default:
      errors.push('Unknown schedule type');
  }
  return errors;
}

const uniqSorted = (arr) => [...new Set(arr.map(Number).filter(Number.isFinite).map(Math.trunc))].sort((a, b) => a - b);

export function normalizeSchedule(schedule, startDate) {
  const s = schedule && typeof schedule === 'object' ? schedule : { kind: 'daily' };
  switch (s.kind) {
    case 'weekdays':
      return { kind: 'weekdays', days: uniqSorted(Array.isArray(s.days) ? s.days : []) };
    case 'interval':
      return {
        kind: 'interval',
        every: Math.trunc(Number(s.every)),
        anchor: isValidKey(s.anchor) ? s.anchor : startDate,
      };
    case 'monthDays':
      return { kind: 'monthDays', days: uniqSorted(Array.isArray(s.days) ? s.days : []) };
    case 'perPeriod':
      return {
        kind: 'perPeriod',
        times: Math.trunc(Number(s.times)),
        period: s.period === 'month' ? 'month' : 'week',
      };
    case 'daily':
      return { kind: 'daily' };
    default:
      return { kind: s.kind };
  }
}

export function isPeriodic(schedule) {
  return schedule?.kind === 'perPeriod';
}

export function isDue(schedule, key) {
  switch (schedule.kind) {
    case 'daily':
      return true;
    case 'weekdays':
      return schedule.days.includes(weekday(key));
    case 'interval': {
      const n = diffDays(schedule.anchor, key);
      return n >= 0 && n % schedule.every === 0;
    }
    case 'monthDays': {
      const { y, m, d } = parseKey(key);
      if (schedule.days.includes(d)) return true;
      const dim = daysInMonth(y, m);
      return d === dim && schedule.days.some((x) => x > dim);
    }
    default:
      return false;
  }
}

export function periodBounds(schedule, key, weekStart = 1) {
  if (schedule.period === 'month') return { start: startOfMonth(key), end: endOfMonth(key) };
  return { start: startOfWeek(key, weekStart), end: endOfWeek(key, weekStart) };
}

export function dueDatesBetween(schedule, from, to) {
  if (isPeriodic(schedule)) return [];
  if (schedule.kind === 'interval') {
    const out = [];
    if (from > to) return out;
    let n = diffDays(schedule.anchor, from);
    let first = n <= 0 ? schedule.anchor : addDays(from, (schedule.every - (n % schedule.every)) % schedule.every);
    for (let k = first; k <= to; k = addDays(k, schedule.every)) if (k >= from) out.push(k);
    return out;
  }
  return rangeKeys(from, to).filter((k) => isDue(schedule, k));
}

export function nextDueDate(schedule, fromKey) {
  if (isPeriodic(schedule)) return fromKey;
  for (let i = 0; i <= 400; i++) {
    const k = addDays(fromKey, i);
    if (isDue(schedule, k)) return k;
  }
  return null;
}

export function expectedPer30(schedule) {
  switch (schedule.kind) {
    case 'daily': return 30;
    case 'weekdays': return (30 * schedule.days.length) / 7;
    case 'interval': return 30 / schedule.every;
    case 'monthDays': return schedule.days.length;
    case 'perPeriod': return schedule.period === 'month' ? 1 : 30 / 7; // occurrences are periods
    default: return 30;
  }
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function describeSchedule(schedule, weekStart = 1) {
  switch (schedule.kind) {
    case 'daily':
      return 'Every day';
    case 'weekdays': {
      const days = schedule.days;
      if (days.length === 7) return 'Every day';
      if (days.join() === '1,2,3,4,5') return 'Weekdays';
      if (days.join() === '0,6') return 'Weekends';
      const ordered = [...days].sort((a, b) => ((a - weekStart + 7) % 7) - ((b - weekStart + 7) % 7));
      return ordered.map((d) => WEEKDAY_SHORT[d]).join(', ');
    }
    case 'interval':
      return schedule.every === 2 ? 'Every other day' : `Every ${schedule.every} days`;
    case 'monthDays':
      return 'On the ' + schedule.days.map(ordinal).join(', ');
    case 'perPeriod':
      return `${schedule.times}× a ${schedule.period}`;
    default:
      return '';
  }
}
