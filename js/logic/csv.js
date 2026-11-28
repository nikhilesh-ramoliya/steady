// Pure CSV export (§6). RFC 4180 with a UTF-8 BOM for Excel.
import { entryOutcome } from './entries.js';

export const CSV_HEADER = ['habit', 'habit_id', 'date', 'status', 'value', 'unit', 'note'];

export function csvEscape(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function entriesToCsv(habits, entries) {
  const byId = new Map(habits.map((h) => [h.id, h]));
  const rows = [CSV_HEADER.join(',')];
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.habitId < b.habitId ? -1 : 1));
  for (const e of sorted) {
    const h = byId.get(e.habitId);
    if (!h) continue;
    rows.push([
      h.name, h.id, e.date, entryOutcome(h, e),
      e.value == null ? '' : e.value, h.type === 'numeric' ? h.unit : '', e.note || '',
    ].map(csvEscape).join(','));
  }
  return '﻿' + rows.join('\r\n') + '\r\n';
}
