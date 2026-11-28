// Habits list: active (reorderable), archived (collapsed), FAB (§5, M11, M12).
import { h } from '../ui/dom.js';
import { icon, collapsible, emptyState, habitDisc, announce } from '../ui/components.js';
import { rerender } from '../router.js';
import { describeSchedule } from '../logic/schedule.js';
import { buildCtx, groupEntries } from '../logic/stats.js';
import { computeStreaks } from '../logic/streaks.js';

export const title = 'Habits';

const STRINGS = {
  title: 'Habits',
  reorder: 'Reorder',
  done: 'Done',
  archived: (n) => `Archived (${n})`,
  newHabit: 'New habit',
  empty: 'No habits yet',
  emptyText: 'Create a habit to start tracking.',
  moved: (name, i, n) => `${name} moved to position ${i} of ${n}`,
  up: (name) => `Move ${name} up`,
  down: (name) => `Move ${name} down`,
  dragHint: 'Drag the handle, use the arrow buttons, or press Alt + ↑ / ↓ on a row.',
};

let editMode = false;

export async function render(outlet, params, app) {
  const settings = app.settings;
  const today = app.today();
  const { habits, entries, pauses } = await app.repo.loadAll();
  const byHabit = groupEntries(entries);
  const active = habits.filter((x) => !x.archivedAt);
  const archived = habits.filter((x) => x.archivedAt);


  outlet.appendChild(h('header', { class: 'view-head' },
    h('h1', null, STRINGS.title),
    active.length > 1 ? h('button', { type: 'button', class: 'btn btn-small', 'aria-pressed': String(editMode),
      'data-fk': 'reorder-toggle',
      // Re-render in place so focus stays on this toggle (no navigation / scroll to top).
      onclick: () => { editMode = !editMode; rerender(); } }, editMode ? STRINGS.done : STRINGS.reorder) : null));

  if (!habits.length) {
    outlet.appendChild(emptyState({ emoji: '🌱', title: STRINGS.empty, text: STRINGS.emptyText,
      actions: [h('a', { href: '#/habits/new', class: 'btn btn-primary' }, icon('plus', { size: 18 }), STRINGS.newHabit)] }));
    return;
  }

  let order = active.map((x) => x.id);
  const commit = async (movedId) => {
    const habit = active.find((x) => x.id === movedId);
    // Persistent live region outside the view: survives the re-render that reorderHabits triggers.
    announce(STRINGS.moved(habit.name, order.indexOf(movedId) + 1, order.length));
    await app.repo.reorderHabits(order);
  };
  const move = async (id, delta) => {
    const i = order.indexOf(id);
    const j = i + delta;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    await commit(id);
  };

  if (editMode) outlet.appendChild(h('p', { class: 'muted small pad' }, STRINGS.dragHint));
  const list = h('ul', { class: `habit-list${editMode ? ' editing' : ''}` });
  for (const habit of active) list.appendChild(row(habit, { editMode, move, today, settings, byHabit, pauses }));
  outlet.appendChild(list);

  if (editMode) enableDrag(list, order, async (newOrder, movedId) => { order = newOrder; await commit(movedId); });

  if (archived.length) {
    outlet.appendChild(collapsible(STRINGS.archived(archived.length),
      h('ul', { class: 'habit-list archived' }, archived.map((habit) => row(habit, { editMode: false, today, settings, byHabit, pauses })))));
  }

  outlet.appendChild(h('a', { href: '#/habits/new', class: 'fab', 'aria-label': STRINGS.newHabit }, icon('plus', { size: 28 }), h('span', { class: 'fab-label' }, STRINGS.newHabit)));
}

function row(habit, { editMode, move, today, settings, byHabit, pauses }) {
  const ctx = buildCtx(habit, byHabit, pauses, today, settings.weekStart, settings.dayStartHour);
  const s = computeStreaks(habit, ctx);
  const li = h('li', { class: 'list-row', dataset: { id: habit.id }, 'data-fk': `h-${habit.id}`, tabindex: editMode ? 0 : null,
    style: { '--hc': `var(--c-${habit.color})`, '--hcs': `var(--c-${habit.color}-soft)` },
    'aria-label': editMode ? `${habit.name}. Alt plus arrow keys to move.` : null,
    onkeydown: editMode ? (e) => {
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(habit.id, e.key === 'ArrowUp' ? -1 : 1); }
    } : null },
  editMode ? h('span', { class: 'drag-handle', 'aria-hidden': 'true', title: 'Drag to reorder' }, icon('drag')) : null,
  h('a', { href: `#/habits/${habit.id}`, class: 'row-main', tabindex: editMode ? -1 : null },
    habitDisc(habit, 40),
    h('span', { class: 'row-text' },
      h('span', { class: 'row-name' }, habit.name),
      h('span', { class: 'row-sub' }, describeSchedule(habit.schedule, settings.weekStart),
        s.current ? ` · 🔥 ${s.current}` : '', habit.reminders.length ? ' · 🔔' : ''))),
  editMode ? h('span', { class: 'move-btns' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Move ${habit.name} up`, 'data-fk': `up-${habit.id}`, onclick: () => move(habit.id, -1) }, icon('up')),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Move ${habit.name} down`, 'data-fk': `down-${habit.id}`, onclick: () => move(habit.id, 1) }, icon('down')))
    : icon('chevron', { size: 20 }));
  return li;
}

function enableDrag(list, order, onDrop) {
  let dragging = null, startY = 0, rows = [], fromIndex = 0, toIndex = 0, rowH = 0;
  list.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.drag-handle');
    if (!handle) return;
    e.preventDefault();
    dragging = handle.closest('.list-row');
    rows = [...list.children];
    fromIndex = toIndex = rows.indexOf(dragging);
    rowH = dragging.getBoundingClientRect().height + (parseFloat(getComputedStyle(list).rowGap) || 0);
    startY = e.clientY;
    dragging.classList.add('dragging');
    handle.setPointerCapture?.(e.pointerId);
    const onMove = (ev) => {
      const dy = ev.clientY - startY;
      dragging.style.transform = `translateY(${dy}px)`;
      toIndex = Math.max(0, Math.min(rows.length - 1, fromIndex + Math.round(dy / rowH)));
      rows.forEach((r, i) => {
        if (r === dragging) return;
        let shift = 0;
        if (fromIndex < toIndex && i > fromIndex && i <= toIndex) shift = -rowH;
        if (fromIndex > toIndex && i < fromIndex && i >= toIndex) shift = rowH;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const onUp = async () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      rows.forEach((r) => { r.style.transform = ''; });
      dragging.classList.remove('dragging');
      const id = dragging.dataset.id;
      dragging = null;
      if (toIndex !== fromIndex) {
        const next = [...order];
        next.splice(toIndex, 0, next.splice(fromIndex, 1)[0]);
        await onDrop(next, id);
      }
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  });
}
