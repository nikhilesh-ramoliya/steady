// Hand-written SVG / DOM charts. Each has role="img", an aria-label summary and a hidden data table.
import { h, svg } from './dom.js';
import { formatShortDate, formatNumber, formatPercent, formatMonth } from './format.js';
import { weekday } from '../logic/dates.js';

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const STATE_GLYPH = {
  done: '✓', partial: '◐', skipped: '–', failed: '✕', missed: '·', paused: '‖', pending: '', open: '', unscheduled: '', future: '', out: '',
};
export const STATE_LABEL = {
  done: 'done', partial: 'partial', skipped: 'skipped', failed: 'failed', missed: 'missed', paused: 'paused',
  pending: 'pending', open: 'not logged', unscheduled: 'not scheduled', future: 'future', out: 'not tracked',
};

function hiddenTable(caption, headers, rows) {
  return h('table', { class: 'sr-only' },
    h('caption', null, caption),
    h('thead', null, h('tr', null, headers.map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', null, rows.map((r) => h('tr', null, r.map((c) => h('td', null, c))))));
}

/** grid from stats.monthGrid. onPick(key) for non-future cells. */
export function monthCalendar(grid, { onPick, color = 'indigo', weekStart = 1, unit = '', today = null } = {}) {
  const head = Array.from({ length: 7 }, (_, i) => WD[(i + weekStart) % 7]);
  const table = h('table', { class: 'calendar', style: { '--hc': `var(--c-${color})`, '--hcs': `var(--c-${color}-soft)` } },
    h('caption', { class: 'sr-only' }, formatMonth(grid.y, grid.m)),
    h('thead', null, h('tr', null, head.map((d, i) => h('th', { scope: 'col', abbr: WD_LONG[(i + weekStart) % 7] }, d)))),
    h('tbody', null, grid.weeks.map((week) => h('tr', null, week.map((cell) => {
      if (!cell) return h('td', { class: 'cal-empty' });
      const day = Number(cell.key.slice(8));
      const st = cell.status;
      const parts = [`${formatShortDate(cell.key)}: ${STATE_LABEL[st] || st}`];
      if (cell.extra && st === 'done') parts.push('extra');
      if (cell.value != null && unit) parts.push(`${formatNumber(cell.value)} ${unit}`);
      if (cell.note) parts.push('note');
      const disabled = st === 'future' || st === 'out';
      return h('td', null, h('button', {
        type: 'button',
        'data-fk': `cal-${cell.key}`,
        class: `cal-cell st-${st}${cell.extra ? ' extra' : ''}${cell.due === false ? ' not-due' : ''}${cell.note ? ' has-note' : ''}${cell.key === today ? ' is-today' : ''}`,
        'aria-current': cell.key === today ? 'date' : null,
        'aria-label': parts.join(', '),
        disabled: disabled && st === 'future',
        'aria-disabled': disabled ? 'true' : null,
        onclick: disabled ? null : () => onPick?.(cell.key),
      }, h('span', { class: 'cal-day' }, day), h('span', { class: 'cal-glyph', 'aria-hidden': 'true' }, STATE_GLYPH[st] || '')));
    })))));
  return table;
}

export function calendarLegend() {
  const items = ['done', 'partial', 'skipped', 'failed', 'missed', 'paused', 'pending'];
  return h('ul', { class: 'legend', 'aria-label': 'Legend' }, items.map((s) =>
    h('li', null, h('span', { class: `legend-swatch cal-cell st-${s}`, 'aria-hidden': 'true' }, h('span', { class: 'cal-glyph' }, STATE_GLYPH[s] || '')), STATE_LABEL[s])));
}

/** columns from stats.yearGrid; values are levels 0..4 or null. */
export function yearHeatmap(columns, { color = 'indigo', label = 'Year heatmap', onPick, describe } = {}) {
  const cell = 11, gap = 2, W = columns.length * (cell + gap) + 24, H = 7 * (cell + gap) + 22, top = 20; // room for 14-unit month labels
  // With onPick the cells are interactive: a group of buttons with a roving tabindex
  // (one tab stop; arrow keys move by day / week; Enter or Space picks).
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'heatmap', role: onPick ? 'group' : 'img',
    'aria-label': onPick ? `${label}. Use arrow keys to move between days, Enter to open that month.` : label, preserveAspectRatio: 'xMinYMin meet',
    style: { '--hc': `var(--c-${color})` } });
  const cellEls = []; // [col][row] → rect
  let lastMonth = null;
  columns.forEach((col, c) => {
    const first = col[0].key;
    const mo = first.slice(5, 7);
    if (mo !== lastMonth && Number(first.slice(8)) <= 7 && c > 0 && c < columns.length - 1) {
      root.appendChild(svg('text', { x: 24 + c * (cell + gap), y: 14, class: 'heat-label' }, formatMonth(+first.slice(0, 4), +mo).slice(0, 3)));
      lastMonth = mo;
    }
    col.forEach((d, r) => {
      if (d.future) return;
      const lvl = d.value == null ? 'none' : d.value;
      const rect = svg('rect', {
        x: 24 + c * (cell + gap), y: top + r * (cell + gap), width: cell, height: cell, rx: 2.5,
        class: `heat heat-${lvl}`,
      }, svg('title', null, describe ? describe(d) : `${formatShortDate(d.key)}: ${lvl}`));
      if (onPick) {
        const text = describe ? describe(d) : `${formatShortDate(d.key)}: ${lvl}`;
        rect.setAttribute('role', 'button');
        rect.setAttribute('aria-label', text);
        rect.setAttribute('tabindex', '-1');
        rect.addEventListener('click', () => onPick(d.key));
        rect.style.cursor = 'pointer';
        (cellEls[c] ||= [])[r] = rect;
      }
      root.appendChild(rect);
    });
  });
  if (onPick) {
    const all = cellEls.flatMap((col) => (col || []).filter(Boolean));
    const lastCell = all.at(-1);
    if (lastCell) lastCell.setAttribute('tabindex', '0');
    const pos = (el) => { for (let c = 0; c < cellEls.length; c++) { const r = (cellEls[c] || []).indexOf(el); if (r >= 0) return [c, r]; } return null; };
    root.addEventListener('keydown', (e) => {
      const p = pos(e.target);
      if (!p) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); return; }
      const i = all.indexOf(e.target);
      let next = null;
      if (e.key === 'ArrowUp') next = all[i - 1];
      else if (e.key === 'ArrowDown') next = all[i + 1];
      else if (e.key === 'ArrowLeft') next = cellEls[p[0] - 1]?.[p[1]];
      else if (e.key === 'ArrowRight') next = cellEls[p[0] + 1]?.[p[1]];
      else if (e.key === 'Home') next = all[0];
      else if (e.key === 'End') next = lastCell;
      else return;
      e.preventDefault();
      if (!next) return;
      e.target.setAttribute('tabindex', '-1');
      next.setAttribute('tabindex', '0');
      next.focus();
    });
  }
  [1, 3, 5].forEach((r) => root.appendChild(svg('text', { x: 0, y: top + r * (cell + gap) + 10, class: 'heat-label' }, WD[(weekday(columns[0][r].key))].slice(0, 1))));
  const counts = [0, 0, 0, 0, 0];
  for (const col of columns) for (const d of col) if (!d.future && typeof d.value === 'number') counts[d.value]++;
  return h('figure', { class: 'chart heatmap-wrap' }, h('div', { class: 'heatmap-scroll' }, root),
    hiddenTable(`${label}: days by level`, ['Level', 'Days'], counts.map((n, i) => [String(i), String(n)])));
}

export function barChart(bars, { color = 'indigo', unit = '', label = 'Bar chart' } = {}) {
  const W = 320, H = 140, pad = 20, bw = (W - pad) / bars.length;
  const max = Math.max(1, ...bars.map((b) => b.value));
  const root = svg('svg', { viewBox: `0 0 ${W} ${H + 18}`, class: 'bars', role: 'img', style: { '--hc': `var(--c-${color})` },
    'aria-label': `${label}. ${bars.map((b) => `${b.label}: ${formatNumber(b.value)}`).join(', ')}` });
  root.appendChild(svg('line', { x1: pad, x2: W, y1: H, y2: H, class: 'axis' }));
  root.appendChild(svg('text', { x: 0, y: 10, class: 'axis-label' }, formatNumber(max)));
  bars.forEach((b, i) => {
    const bh = (b.value / max) * (H - 12);
    const x = pad + i * bw + bw * 0.15;
    root.appendChild(svg('rect', { x, y: H - bh, width: bw * 0.7, height: Math.max(bh, b.value ? 1 : 0), rx: 4, class: 'bar' },
      svg('title', null, `${b.label}: ${formatNumber(b.value)} ${unit}`)));
    if (i % Math.ceil(bars.length / 6) === 0 || i === bars.length - 1) {
      root.appendChild(svg('text', { x: x + bw * 0.35, y: H + 14, class: 'axis-label', 'text-anchor': 'middle' }, b.label));
    }
  });
  return h('figure', { class: 'chart' }, root, hiddenTable(label, ['Period', unit || 'Value'], bars.map((b) => [b.label, formatNumber(b.value)])));
}

export function lineChart(series, { color = 'indigo', label = 'Score' } = {}) {
  const W = 320, H = 120, pad = 26;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H + 18}`, class: 'line', role: 'img', style: { '--hc': `var(--c-${color})` },
    'aria-label': series.length ? `${label}: from ${formatPercent(series[0].score)} to ${formatPercent(series.at(-1).score)}` : `${label}: no data yet` });
  [0, 0.5, 1].forEach((v) => {
    const y = H - v * (H - 8);
    root.appendChild(svg('line', { x1: pad, x2: W, y1: y, y2: y, class: v ? 'grid' : 'axis' }));
    root.appendChild(svg('text', { x: 0, y: y + 4, class: 'axis-label' }, `${v * 100}%`));
  });
  if (series.length > 1) {
    const pts = series.map((p, i) => [pad + (i / (series.length - 1)) * (W - pad), H - p.score * (H - 8)]);
    const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    root.appendChild(svg('path', { d: `${d} L${W},${H} L${pad},${H} Z`, class: 'area' }));
    root.appendChild(svg('path', { d, class: 'stroke' }));
    root.appendChild(svg('text', { x: pad, y: H + 14, class: 'axis-label' }, formatShortDate(series[0].key)));
    root.appendChild(svg('text', { x: W, y: H + 14, class: 'axis-label', 'text-anchor': 'end' }, formatShortDate(series.at(-1).key)));
  }
  const sample = series.filter((_, i) => i % Math.ceil(series.length / 12 || 1) === 0 || i === series.length - 1);
  return h('figure', { class: 'chart' }, root, hiddenTable(label, ['Date', 'Score'], sample.map((p) => [p.key, formatPercent(p.score)])));
}

/** rows: 7 × {met, missed, rate} indexed by weekday. */
export function weekdayChart(rows, weekStart = 1, { color = 'indigo' } = {}) {
  const order = Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);
  const list = h('div', { class: 'wd-chart', role: 'img', style: { '--hc': `var(--c-${color})` },
    'aria-label': 'Done rate by weekday: ' + order.map((d) => `${WD[d]} ${formatPercent(rows[d].rate)}`).join(', ') },
  order.map((d) => h('div', { class: 'wd-row', 'aria-hidden': 'true' },
    h('span', { class: 'wd-name' }, WD[d]),
    h('span', { class: 'wd-track' }, h('span', { class: 'wd-fill', style: { width: `${Math.round((rows[d].rate || 0) * 100)}%` } })),
    h('span', { class: 'wd-val' }, formatPercent(rows[d].rate)))));
  return h('figure', { class: 'chart' }, list, hiddenTable('Done rate by weekday', ['Weekday', 'Rate'], order.map((d) => [WD_LONG[d], formatPercent(rows[d].rate)])));
}

/** Small progress ring (0..1). `from` (0..1): animate the fill from this value (the ring is new after a re-render). */
export function ring(fraction, { size = 44, label, from = null } = {}) {
  const r = (size - 6) / 2, c = 2 * Math.PI * r;
  const clamp = (x) => Math.max(0, Math.min(1, x || 0));
  const f = clamp(fraction);
  const dash = (x) => `${(c * x).toFixed(2)} ${c.toFixed(2)}`;
  const start = from == null ? f : clamp(from);
  const fill = svg('circle', { cx: size / 2, cy: size / 2, r, class: 'ring-fill', opacity: f > 0 || start > 0 ? 1 : 0, transform: `rotate(-90 ${size / 2} ${size / 2})` });
  fill.style.strokeDasharray = dash(start);
  if (start !== f && typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      fill.style.strokeDasharray = dash(f);
      if (f === 0) fill.setAttribute('opacity', '0');
    }));
  }
  return svg('svg', { class: 'ring', width: size, height: size, viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': label || `${Math.round(f * 100)}%` },
    svg('circle', { cx: size / 2, cy: size / 2, r, class: 'ring-track' }),
    fill);
}
