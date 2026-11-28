// Shared UI components: toasts, sheets, dialogs, pickers, icons.
import { h, svg, clear, $ } from './dom.js';
import { COLORS } from '../logic/habits.js';
import { formatDateLabel, formatNumber } from './format.js';
import { entryOutcome } from '../logic/entries.js';

// ---------- icons ----------
const ICONS = {
  today: 'M8 2v4M16 2v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM9 15l2 2 4-4',
  list: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01',
  chart: 'M3 3v18h18M8 16v-4M13 16V8M18 16v-7',
  gear: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  check: 'M5 12.5l4.5 4.5L19 7',
  x: 'M6 6l12 12M18 6L6 18',
  skip: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  drag: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  chevron: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  flame: 'M12 2c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .5 2 1.5 3 2.5 3 0-3-1-5 0-8z',
  pause: 'M9 5v14M15 5v14',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  cloud: 'M17.5 19H8a5 5 0 1 1 1.1-9.9A6 6 0 0 1 20 11.5a3.75 3.75 0 0 1-2.5 7.5z',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  upload: 'M12 21V9M7 14l5-5 5 5M5 3h14',
  calendar: 'M8 2v4M16 2v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
  info: 'M12 16v-4M12 8h.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  note: 'M4 4h16v12l-4 4H4zM16 20v-4h4',
};

export function icon(name, { size = 24, label } = {}) {
  const el = svg('svg', {
    class: `icon icon-${name}`, width: size, height: size, viewBox: '0 0 24 24',
    fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'more' || name === 'drag' ? 3.2 : 2,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': label ? null : 'true', role: label ? 'img' : null, 'aria-label': label || null, focusable: 'false',
  }, svg('path', { d: ICONS[name] || ICONS.info }));
  return el;
}

// ---------- screen-reader announcements ----------
/**
 * Speak a message through the persistent live region in index.html (outside the view outlet, so
 * view re-renders never recreate it).
 */
let announceTimer = null;
export function announce(text) {
  const el = typeof document !== 'undefined' ? document.getElementById('announcer') : null;
  if (!el) return;
  clearTimeout(announceTimer);
  el.textContent = '';
  // Set after a tick so repeating the same text is announced again.
  announceTimer = setTimeout(() => { el.textContent = text; }, 50);
}

// ---------- toasts ----------
export function toast(msg, { action, timeout = 4000, kind = 'info' } = {}) {
  const host = $('#toasts');
  if (!host) return () => {};
  const el = h('div', { class: `toast toast-${kind}`, role: kind === 'error' ? 'alert' : 'status' },
    h('span', { class: 'toast-msg' }, msg));
  let timer = null;
  const close = () => {
    clearTimeout(timer);
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 200);
  };
  if (action) {
    el.appendChild(h('button', { class: 'toast-action', type: 'button', onclick: () => { close(); action.onClick(); } }, action.label));
  }
  el.appendChild(h('button', { class: 'toast-close', type: 'button', 'aria-label': 'Dismiss', onclick: close }, icon('x', { size: 18 })));
  el._close = close;
  host.appendChild(el);
  // At most two visible toasts (blur budget; older ones would stack up over content).
  const live = [...host.querySelectorAll('.toast:not(.leaving)')];
  for (const old of live.slice(0, Math.max(0, live.length - 2))) old._close?.();
  if (timeout) timer = setTimeout(close, action ? Math.max(timeout, 8000) : timeout);
  return close;
}

// ---------- dialogs ----------
function showDialog(dlg) {
  const opener = document.activeElement;
  if (dlg.open) dlg.close();
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  const restore = () => { if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus(); };
  return restore;
}

/**
 * Open the bottom sheet. actions: [{ label, value, variant: 'primary'|'danger'|'ghost', onClick?(): value|false, disabled? }]
 * Resolves with the chosen value, or null if dismissed.
 */
export function openSheet({ title, content, actions = [], className = '' }) {
  const dlg = $('#sheet');
  return new Promise((resolve) => {
    clear(dlg);
    dlg.className = `sheet ${className}`;
    const titleId = 'sheet-title';
    dlg.setAttribute('aria-labelledby', titleId);
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      dlg.removeEventListener('close', onClose);
      dlg.removeEventListener('cancel', onCancel);
      if (dlg.open) dlg.close();
      restore();
      resolve(v);
    };
    const onClose = () => finish(null);
    const onCancel = (e) => { e.preventDefault(); finish(null); };
    const btns = actions.map((a) => h('button', {
      type: a.submit ? 'submit' : 'button',
      class: `btn ${a.variant ? `btn-${a.variant}` : ''}`,
      disabled: a.disabled,
      dataset: { action: String(a.value ?? a.label) },
      onclick: (e) => {
        e.preventDefault();
        const r = a.onClick ? a.onClick() : a.value;
        if (r === false) return;
        finish(r === undefined ? a.value : r);
      },
    }, a.label));
    const form = h('form', { method: 'dialog', class: 'sheet-inner', onsubmit: (e) => e.preventDefault() },
      h('div', { class: 'sheet-grabber', 'aria-hidden': 'true' }),
      h('header', { class: 'sheet-head' },
        h('h2', { id: titleId }, title),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => finish(null) }, icon('x'))),
      h('div', { class: 'sheet-body' }, content),
      btns.length ? h('footer', { class: 'sheet-actions' }, btns) : null);
    dlg.appendChild(form);
    dlg.addEventListener('close', onClose);
    dlg.addEventListener('cancel', onCancel);
    dlg.onclick = (e) => { if (e.target === dlg) finish(null); }; // backdrop tap
    const restore = showDialog(dlg);
    const first = dlg.querySelector('[autofocus]') || dlg.querySelector('.sheet-body input, .sheet-body textarea, .sheet-body button, .sheet-body select');
    if (first) setTimeout(() => first.focus(), 30);
  });
}

export function closeSheet() {
  const dlg = $('#sheet');
  if (dlg?.open) dlg.close();
}

export function confirmDialog({ title, body, confirmText = 'OK', cancelText = 'Cancel', danger = false, extra }) {
  const dlg = $('#confirm');
  return new Promise((resolve) => {
    clear(dlg);
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      restore();
      resolve(v);
    };
    const onClose = () => finish(dlg.returnValue === 'extra' ? 'extra' : false);
    dlg.setAttribute('aria-labelledby', 'confirm-title');
    dlg.setAttribute('aria-describedby', 'confirm-body');
    dlg.appendChild(h('form', { method: 'dialog', class: 'confirm-inner', onsubmit: (e) => e.preventDefault() },
      h('h2', { id: 'confirm-title' }, title),
      h('div', { id: 'confirm-body', class: 'confirm-body' }, body),
      h('div', { class: 'confirm-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => finish(false) }, cancelText),
        extra ? h('button', { type: 'button', class: 'btn', onclick: () => finish('extra') }, extra) : null,
        h('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, autofocus: !danger, onclick: () => finish(true) }, confirmText))));
    dlg.addEventListener('close', onClose);
    const restore = showDialog(dlg);
  });
}

// ---------- form controls ----------
export function segmented(name, options, value, { onChange, label } = {}) {
  const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label || name });
  for (const o of options) {
    const id = `${name}-${o.value}-${Math.random().toString(36).slice(2, 7)}`;
    const input = h('input', { type: 'radio', name, id, value: o.value, checked: o.value === value, class: 'sr-only-input', 'data-fk': `seg-${name}-${o.value}`,
      onchange: () => onChange?.(o.value) });
    group.appendChild(h('span', { class: 'seg-item' }, input, h('label', { for: id, class: o.className || '' }, o.icon ? icon(o.icon, { size: 18 }) : null, o.label)));
  }
  return group;
}

export function colorSwatches(name, value, { onChange } = {}) {
  const group = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Color' });
  for (const c of COLORS) {
    const id = `${name}-${c}`;
    group.appendChild(h('span', { class: 'swatch-item' },
      h('input', { type: 'radio', name, id, value: c, checked: c === value, class: 'sr-only-input', onchange: () => onChange?.(c) }),
      h('label', { for: id, class: 'swatch', style: { '--hc': `var(--c-${c})` }, title: c },
        h('span', { class: 'sr-only' }, c))));
  }
  return group;
}

const EMOJI = (
  '✅ 💧 📚 🧘 🏃 🚶 🚴 🏊 🏋️ 🤸 🧗 ⚽ 🎾 🏀 🥾 🛌 😴 🌅 🌙 ☀️ ' +
  '🍎 🥗 🥦 🥕 🍳 🥛 🍵 ☕ 🚭 🚫 🍺 🍷 🍬 🍔 🥤 🧂 💊 🦷 🪥 🧴 ' +
  '🧠 📝 ✍️ 📖 🎓 💻 ⌨️ 🗣️ 🌍 🎹 🎸 🎨 📷 🎧 🎮 🧩 ♟️ 🧶 🪴 🌱 ' +
  '🧹 🧺 🛏️ 🍽️ 🧽 🗑️ 🐶 🐱 💰 💳 📈 🏦 📵 📱 📧 📅 ⏰ ⏳ 🎯 🏆 ' +
  '❤️ 💪 🙏 😊 😌 🤗 👪 📞 💌 🎁 🌳 🌊 ⛰️ 🚲 🚗 🚿 🛁 🧖 💤 🔋 ' +
  '⭐ 🔥 ✨ 🌈 🍀 💎 🔔 🔑 🧭 🛠️ 🧪 🔬 🎤 🎬 🕯️ 🧘‍♀️ 🤝 💡 📿 🫁'
).split(' ');

export function emojiPicker(current) {
  let chosen = current || '';
  const input = h('input', { type: 'text', class: 'input', value: chosen, maxlength: 16, 'aria-label': 'Or type any emoji', placeholder: 'Type or paste any emoji',
    oninput: (e) => { chosen = e.target.value.trim(); } });
  const grid = h('div', { class: 'emoji-grid', role: 'listbox', 'aria-label': 'Emoji' },
    EMOJI.map((e) => h('button', { type: 'button', class: `emoji-btn${e === current ? ' selected' : ''}`, role: 'option', 'aria-selected': String(e === current), 'aria-label': e,
      onclick: () => { chosen = e; resolveNow(e); } }, e)));
  let resolveNow;
  const p = openSheet({
    title: 'Choose an icon',
    className: 'sheet-tall',
    content: [grid, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Custom'), input)],
    actions: [{ label: 'Use', value: 'use', variant: 'primary', onClick: () => chosen || false }],
  });
  return new Promise((resolve) => {
    resolveNow = (e) => { closeSheet(); resolve(e); };
    p.then((v) => resolve(v && v !== 'use' ? v : (v === 'use' ? chosen : null)));
  });
}

/** Entry sheet: Done / Skip / Fail / Clear + value + note. Resolves {state, value, note} or null. */
export function entrySheet(habit, date, entry, { today } = {}) {
  const outcome = entryOutcome(habit, entry);
  let state = entry?.state === 'skip' ? 'skip' : entry?.state === 'fail' ? 'fail' : outcome === 'done' ? 'done' : null;
  const opts = [
    { value: 'done', label: 'Done', icon: 'check' },
    { value: 'skip', label: 'Skip', icon: 'skip' },
    { value: 'fail', label: 'Fail', icon: 'x' },
    { value: 'clear', label: 'Clear' },
  ];
  const valueInput = habit.type === 'numeric'
    ? h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', class: 'input', id: 'entry-value',
      value: entry?.value ?? '', 'aria-describedby': 'entry-value-hint' })
    : null;
  const note = h('textarea', { class: 'input', id: 'entry-note', rows: 3, maxlength: 500, placeholder: 'How did it go?' });
  note.value = entry?.note || '';
  const content = [
    h('p', { class: 'muted sheet-sub' }, `${habit.emoji} ${habit.name} · ${formatDateLabel(date, today || date)}`),
    segmented('entry-state', opts, state, { label: 'Status', onChange: (v) => {
      state = v;
      if (valueInput && v === 'clear') valueInput.value = '';
      if (valueInput && v === 'done' && entryOutcome(habit, { value: Number(valueInput.value || 0) }) !== 'done') {
        valueInput.value = habit.comparison === 'atMost' ? 0 : habit.target;
      }
    } }),
    valueInput ? h('label', { class: 'field', for: 'entry-value' },
      h('span', { class: 'field-label' }, `Amount${habit.unit ? ` (${habit.unit})` : ''}`),
      valueInput,
      h('span', { class: 'field-hint', id: 'entry-value-hint' },
        `${habit.comparison === 'atMost' ? 'Goal: at most' : 'Goal: at least'} ${formatNumber(habit.target)} ${habit.unit}`)) : null,
    h('label', { class: 'field', for: 'entry-note' }, h('span', { class: 'field-label' }, 'Note'), note),
  ];
  return openSheet({
    title: 'Check-in',
    content,
    actions: [
      { label: 'Cancel', value: null, variant: 'ghost' },
      { label: 'Save', value: 'save', variant: 'primary', onClick: () => {
        let value;
        if (valueInput) {
          const raw = valueInput.value.trim();
          if (raw !== '' && (!Number.isFinite(Number(raw)) || Number(raw) < 0)) { valueInput.setCustomValidity('Enter 0 or more'); valueInput.reportValidity(); return false; }
          value = raw === '' ? null : Number(raw);
        }
        let s = state;
        if (valueInput && s === 'done') s = value != null && entryOutcome(habit, { value }) === 'done' ? null : 'done';
        if (valueInput && (s === 'clear') && value != null) s = null;
        return { state: s, value, note: note.value };
      } },
    ],
  }).then((v) => (v && typeof v === 'object' ? v : null));
}

export function banner({ text, action, onDismiss, kind = 'info', iconName = 'info' }) {
  const el = h('div', { class: `banner banner-${kind}`, role: kind === 'error' ? 'alert' : 'status' },
    icon(iconName, { size: 20 }),
    h('div', { class: 'banner-text' }, text),
    action ? h('button', { type: 'button', class: 'btn btn-small btn-primary', onclick: action.onClick, disabled: action.disabled, ref: action.ref }, action.label) : null,
    onDismiss ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Dismiss', onclick: () => { el.remove(); onDismiss(); } }, icon('x', { size: 18 })) : null);
  return el;
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function celebrate(el, { emoji = ['🎉', '✨', '🔥', '⭐', '💪'] } = {}) {
  if (!el) return;
  el.classList.remove('pop');
  void el.offsetWidth; // restart animation
  el.classList.add('pop');
  if (reducedMotion()) return;
  const burst = h('span', { class: 'burst', 'aria-hidden': 'true' }, emoji.slice(0, 5).map((e, i) => h('span', { style: { '--i': i } }, e)));
  el.appendChild(burst);
  setTimeout(() => burst.remove(), 900);
}

export function vibrate(ms = 10) {
  try { navigator.vibrate?.(ms); } catch { /* ignore */ }
}

/** Collapsible group built on <details>. */
export function collapsible(summary, content, { open = false, className = '' } = {}) {
  return h('details', { class: `collapsible ${className}`, open },
    h('summary', null, icon('chevron', { size: 18 }), h('span', null, summary)),
    h('div', { class: 'collapsible-body' }, content));
}

export function emptyState({ emoji, title, text, actions = [] }) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-art', 'aria-hidden': 'true' }, emoji),
    h('h2', null, title),
    text ? h('p', { class: 'muted' }, text) : null,
    actions.length ? h('div', { class: 'empty-actions' }, actions) : null);
}

export function habitDisc(habit, size = 40) {
  return h('span', { class: 'disc', style: { '--hc': `var(--c-${habit.color})`, '--hcs': `var(--c-${habit.color}-soft)`, width: `${size}px`, height: `${size}px` }, 'aria-hidden': 'true' }, habit.emoji);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    toast('Copy failed — select and copy manually', { kind: 'error' });
  }
}
