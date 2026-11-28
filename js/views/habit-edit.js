// Habit editor (§5.2).
import { h, clear } from '../ui/dom.js';
import { icon, emojiPicker, colorSwatches, segmented, confirmDialog } from '../ui/components.js';
import { validateHabit, newHabit, SECTION_ORDER } from '../logic/habits.js';
import { normalizeSchedule } from '../logic/schedule.js';
import * as pwa from '../pwa.js';

export const title = (params) => (params.id ? 'Edit habit' : 'New habit');
export const rerenderOnData = false;

const STRINGS = {
  newTitle: 'New habit',
  editTitle: 'Edit habit',
  cancel: 'Cancel',
  save: 'Save',
  name: 'Name',
  icon: 'Icon',
  color: 'Color',
  type: 'Type',
  yesNo: 'Yes / No',
  number: 'Number',
  target: 'Target',
  unit: 'Unit',
  unitPh: 'pages, min, glasses…',
  goal: 'Goal',
  atLeast: 'At least',
  atMost: 'At most',
  step: '“+” button adds',
  autoMeet: 'Days without an entry count as success',
  autoMeetHint: 'Good for “break a habit” goals like “No soda”: only log the slips.',
  schedule: 'Schedule',
  kinds: { daily: 'Every day', weekdays: 'Specific weekdays', interval: 'Every N days', monthDays: 'Days of the month', perPeriod: 'Times per week / month' },
  every: 'Repeat every',
  days: 'days',
  times: 'Times',
  per: 'per',
  week: 'week',
  month: 'month',
  section: 'Time of day',
  sections: { anytime: 'Anytime', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' },
  reminders: 'Reminders',
  addReminder: 'Add reminder',
  remindersHint: 'Reminders fire while Steady is open. For alerts when it’s closed, export them to your calendar from the habit page.',
  start: 'Start date',
  description: 'Description',
  why: 'Why does this matter?',
  whyPh: 'I am someone who…',
  reeval: 'Past days will be re-evaluated with the new settings.',
  startLater: 'Check-ins before the new start date are kept but ignored.',
  notFound: 'Habit not found',
};

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function toForm(habit, today) {
  const s = habit?.schedule || { kind: 'daily' };
  return {
    name: habit?.name || '',
    emoji: habit?.emoji || '✅',
    color: habit?.color || 'indigo',
    type: habit?.type || 'boolean',
    target: habit?.type === 'numeric' ? String(habit.target) : '1',
    unit: habit?.unit || '',
    comparison: habit?.comparison || 'atLeast',
    step: habit?.type === 'numeric' ? String(habit.step) : '1',
    autoMeet: !!habit?.autoMeet,
    kind: s.kind,
    weekdays: s.kind === 'weekdays' ? [...s.days] : [1, 2, 3, 4, 5],
    every: s.kind === 'interval' ? String(s.every) : '2',
    anchor: s.kind === 'interval' ? s.anchor : null,
    monthDays: s.kind === 'monthDays' ? [...s.days] : [1],
    times: s.kind === 'perPeriod' ? String(s.times) : '3',
    period: s.kind === 'perPeriod' ? s.period : 'week',
    section: habit?.section || 'anytime',
    reminders: (habit?.reminders || []).map((r) => ({ ...r })),
    startDate: habit?.startDate || today,
    description: habit?.description || '',
    why: habit?.why || '',
  };
}

function scheduleFrom(f) {
  switch (f.kind) {
    case 'weekdays': return { kind: 'weekdays', days: [...f.weekdays].sort((a, b) => a - b) };
    case 'interval': return { kind: 'interval', every: Number(f.every), anchor: f.anchor || f.startDate };
    case 'monthDays': return { kind: 'monthDays', days: [...f.monthDays].sort((a, b) => a - b) };
    case 'perPeriod': return { kind: 'perPeriod', times: Number(f.times), period: f.period };
    default: return { kind: 'daily' };
  }
}

function toHabitFields(f) {
  const numeric = f.type === 'numeric';
  const sched = scheduleFrom(f);
  return {
    name: f.name.trim(),
    emoji: f.emoji,
    color: f.color,
    type: f.type,
    target: numeric ? (f.target === '' ? '' : Number(f.target)) : 1,
    unit: numeric ? f.unit.trim() : '',
    comparison: numeric ? f.comparison : 'atLeast',
    step: numeric ? (f.step === '' ? '' : Number(f.step)) : 1,
    autoMeet: numeric && f.comparison === 'atMost' && f.autoMeet,
    schedule: sched,
    section: f.section,
    reminders: f.reminders.filter((r) => r.time).map((r, i) => ({ id: r.id || `r${i + 1}`, time: r.time })),
    startDate: f.startDate,
    description: f.description,
    why: f.why,
  };
}

export async function render(outlet, params, app) {
  const today = app.today();
  const weekStart = app.settings.weekStart;
  let existing = null;
  if (params.id) {
    existing = await app.repo.getHabit(params.id);
    if (!existing) {
      outlet.appendChild(h('h1', null, STRINGS.notFound));
      outlet.appendChild(h('a', { href: '#/habits', class: 'btn' }, 'Back to habits'));
      return;
    }
  }
  const earliestEntry = existing ? (await app.repo.listEntries({ habitId: existing.id })).reduce((m, e) => (!m || e.date < m ? e.date : m), null) : null;
  const f = toForm(existing, today);
  const original = existing ? JSON.stringify([existing.schedule, existing.type, existing.target, existing.comparison]) : null;
  const touched = new Set();

  const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary', form: 'habit-form' }, STRINGS.save);
  outlet.appendChild(h('header', { class: 'view-head edit-head' },
    h('a', { href: existing ? `#/habits/${existing.id}` : '#/habits', class: 'back-link' }, icon('back', { size: 20 }), STRINGS.cancel),
    h('h1', null, existing ? STRINGS.editTitle : STRINGS.newTitle),
    saveBtn));

  const form = h('form', { id: 'habit-form', class: 'form card', novalidate: true });
  outlet.appendChild(form);

  const errEls = {};
  const errEl = (field) => (errEls[field] = h('p', { class: 'field-error', id: `err-${field}`, role: 'alert' }));
  const warnEl = h('p', { class: 'warn-text', role: 'status' });

  const validate = () => {
    const fields = toHabitFields(f);
    const errors = validateHabit(fields, { today });
    for (const [k, el] of Object.entries(errEls)) {
      const show = touched.has(k) || touched.has('*');
      el.textContent = show && errors[k] ? errors[k] : '';
      for (const input of form.querySelectorAll(`[data-field="${k}"]`)) {
        if (show && errors[k]) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      }
    }
    const valid = Object.keys(errors).length === 0;
    // Both Save buttons (header + bottom) are disabled while the form is invalid.
    for (const b of [saveBtn, ...form.querySelectorAll('button[type="submit"]')]) {
      b.disabled = !valid;
      b.setAttribute('aria-disabled', String(!valid));
    }
    const warns = [];
    if (existing && JSON.stringify([normalizeSchedule(fields.schedule, fields.startDate), fields.type, fields.type === 'numeric' ? fields.target : 1, fields.comparison]) !== original) warns.push(STRINGS.reeval);
    if (earliestEntry && fields.startDate > earliestEntry) warns.push(STRINGS.startLater);
    warnEl.textContent = warns.join(' ');
    return { valid, fields, errors };
  };

  const field = (label, control, { id, name, hint } = {}) => h('div', { class: 'field' },
    h('label', { class: 'field-label', for: id }, label),
    control,
    hint ? h('p', { class: 'field-hint', id: `hint-${name}` }, hint) : null,
    name ? errEl(name) : null);

  // attrs.errKey: validation key whose error this input shows (e.g. 'schedule' for every/times).
  const text = (name, attrs = {}) => {
    const errKey = attrs.errKey || name;
    const el = h(attrs.multiline ? 'textarea' : 'input', {
      id: `f-${name}`, class: 'input', 'data-field': errKey, 'aria-describedby': `err-${errKey}${attrs.hint ? ` hint-${name}` : ''}`,
      type: attrs.multiline ? null : (attrs.type || 'text'),
      inputmode: attrs.inputmode, min: attrs.min, max: attrs.max, step: attrs.step, maxlength: attrs.maxlength, placeholder: attrs.placeholder,
      rows: attrs.multiline ? 2 : null, required: attrs.required,
      oninput: (e) => { f[name] = e.target.value; touched.add(name); touched.add(errKey); validate(); },
      onblur: () => { touched.add(name); touched.add(errKey); validate(); },
    });
    el.value = f[name];
    return el;
  };

  const rebuild = () => {
    const focusId = document.activeElement?.id;
    clear(form);
    build();
    validate();
    if (focusId) document.getElementById(focusId)?.focus();
  };

  const build = () => {
    // 1. Name
    form.appendChild(field(STRINGS.name, text('name', { required: true, maxlength: 60, placeholder: 'e.g. Read' }), { id: 'f-name', name: 'name' }));
    // 2. Emoji + 3. Color
    const emojiBtn = h('button', { type: 'button', class: 'emoji-pick', id: 'f-emoji', 'aria-label': `Icon: ${f.emoji}. Change`,
      onclick: async () => { const e = await emojiPicker(f.emoji); if (e) { f.emoji = e; rebuild(); } } },
    h('span', { class: 'disc', style: { '--hc': `var(--c-${f.color})`, '--hcs': `var(--c-${f.color}-soft)` } }, f.emoji));
    form.appendChild(h('div', { class: 'field-row' },
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, STRINGS.icon), emojiBtn),
      h('div', { class: 'field grow' }, h('span', { class: 'field-label', id: 'color-label' }, STRINGS.color),
        colorSwatches('color', f.color, { onChange: (c) => { f.color = c; rebuild(); } }))));
    // 4. Type
    form.appendChild(h('div', { class: 'field' }, h('span', { class: 'field-label' }, STRINGS.type),
      segmented('type', [{ value: 'boolean', label: STRINGS.yesNo }, { value: 'numeric', label: STRINGS.number }], f.type,
        { label: STRINGS.type, onChange: (v) => { f.type = v; rebuild(); } })));
    // 5. Numeric
    if (f.type === 'numeric') {
      form.appendChild(h('div', { class: 'field' }, h('span', { class: 'field-label' }, STRINGS.goal),
        segmented('comparison', [{ value: 'atLeast', label: STRINGS.atLeast }, { value: 'atMost', label: STRINGS.atMost }], f.comparison,
          { label: STRINGS.goal, onChange: (v) => { f.comparison = v; if (v === 'atMost' && f.target === '1' && !existing) f.target = '0'; rebuild(); } })));
      form.appendChild(h('div', { class: 'field-row' },
        field(STRINGS.target, text('target', { type: 'number', inputmode: 'decimal', min: 0, step: 'any' }), { id: 'f-target', name: 'target' }),
        field(STRINGS.unit, text('unit', { maxlength: 16, placeholder: STRINGS.unitPh }), { id: 'f-unit', name: 'unit' }),
        field(STRINGS.step, text('step', { type: 'number', inputmode: 'decimal', min: 0, step: 'any' }), { id: 'f-step', name: 'step' })));
      if (f.comparison === 'atMost') {
        form.appendChild(h('div', { class: 'toggle-row' },
          h('label', { for: 'f-autoMeet' }, h('span', null, STRINGS.autoMeet), h('span', { class: 'field-hint' }, STRINGS.autoMeetHint)),
          h('input', { type: 'checkbox', id: 'f-autoMeet', checked: f.autoMeet, onchange: (e) => { f.autoMeet = e.target.checked; validate(); } })));
      }
    }
    // 6. Schedule
    const kindSel = h('select', { id: 'f-kind', class: 'input', 'data-field': 'schedule', 'aria-describedby': 'err-schedule',
      onchange: (e) => { f.kind = e.target.value; touched.add('schedule'); rebuild(); } },
    Object.entries(STRINGS.kinds).map(([k, label]) => h('option', { value: k, selected: f.kind === k }, label)));
    const sched = h('fieldset', { class: 'field schedule' }, h('legend', { class: 'field-label' }, STRINGS.schedule), kindSel);
    if (f.kind === 'weekdays') {
      const order = Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);
      sched.appendChild(h('div', { class: 'toggle-chips', role: 'group', 'aria-label': 'Weekdays' }, order.map((d) =>
        h('button', { type: 'button', class: 'chip', 'aria-pressed': String(f.weekdays.includes(d)), 'aria-label': WD_LONG[d], id: `wd-${d}`,
          onclick: () => {
            f.weekdays = f.weekdays.includes(d) ? f.weekdays.filter((x) => x !== d) : [...f.weekdays, d];
            touched.add('schedule'); rebuild();
          } }, WD[d]))));
    } else if (f.kind === 'interval') {
      sched.appendChild(h('div', { class: 'inline-field' }, h('label', { for: 'f-every' }, STRINGS.every),
        text('every', { type: 'number', inputmode: 'numeric', min: 2, max: 365, step: 1, errKey: 'schedule' }), h('span', null, STRINGS.days)));
    } else if (f.kind === 'monthDays') {
      sched.appendChild(h('div', { class: 'month-days', role: 'group', 'aria-label': 'Days of the month' },
        Array.from({ length: 31 }, (_, i) => i + 1).map((d) => h('button', { type: 'button', class: 'chip day', id: `md-${d}`,
          'aria-pressed': String(f.monthDays.includes(d)),
          onclick: () => {
            f.monthDays = f.monthDays.includes(d) ? f.monthDays.filter((x) => x !== d) : [...f.monthDays, d];
            touched.add('schedule'); rebuild();
          } }, String(d)))));
      if (f.monthDays.some((d) => d > 28)) sched.appendChild(h('p', { class: 'field-hint' }, 'In shorter months, days that don’t exist fall on the last day of the month.'));
    } else if (f.kind === 'perPeriod') {
      sched.appendChild(h('div', { class: 'inline-field' },
        h('label', { for: 'f-times' }, STRINGS.times),
        text('times', { type: 'number', inputmode: 'numeric', min: 1, max: f.period === 'week' ? 7 : 31, step: 1, errKey: 'schedule' }),
        h('label', { for: 'f-period', class: 'sr-only' }, 'Period'),
        h('span', null, STRINGS.per),
        h('select', { id: 'f-period', class: 'input', onchange: (e) => { f.period = e.target.value; touched.add('schedule'); rebuild(); } },
          h('option', { value: 'week', selected: f.period === 'week' }, STRINGS.week),
          h('option', { value: 'month', selected: f.period === 'month' }, STRINGS.month))));
    }
    sched.appendChild(errEl('schedule'));
    form.appendChild(sched);
    // 7. Section
    form.appendChild(field(STRINGS.section, h('select', { id: 'f-section', class: 'input', onchange: (e) => { f.section = e.target.value; } },
      SECTION_ORDER.map((s) => h('option', { value: s, selected: f.section === s }, STRINGS.sections[s]))), { id: 'f-section' }));
    // 8. Reminders
    const rem = h('fieldset', { class: 'field' }, h('legend', { class: 'field-label' }, STRINGS.reminders));
    f.reminders.forEach((r, i) => {
      const input = h('input', { type: 'time', class: 'input', id: `rem-${i}`, value: r.time || '', 'aria-label': `Reminder ${i + 1} time`, 'data-field': 'reminders',
        oninput: (e) => { r.time = e.target.value; touched.add('reminders'); validate(); } });
      rem.appendChild(h('div', { class: 'input-row' }, input,
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remove reminder ${i + 1}`, onclick: () => { f.reminders.splice(i, 1); rebuild(); } }, icon('x'))));
    });
    if (f.reminders.length < 3) {
      rem.appendChild(h('button', { type: 'button', class: 'btn btn-small', id: 'add-reminder', onclick: () => {
        const used = new Set(f.reminders.map((r) => r.id));
        let n = 1; while (used.has(`r${n}`)) n++;
        f.reminders.push({ id: `r${n}`, time: '08:00' });
        rebuild();
      } }, icon('bell', { size: 16 }), STRINGS.addReminder));
    }
    rem.appendChild(h('p', { class: 'field-hint' }, STRINGS.remindersHint));
    rem.appendChild(errEl('reminders'));
    form.appendChild(rem);
    // 9. Start date
    form.appendChild(field(STRINGS.start, text('startDate', { type: 'date', max: today }), { id: 'f-startDate', name: 'startDate' }));
    // 10. Description + why
    form.appendChild(field(STRINGS.description, text('description', { multiline: true, maxlength: 280 }), { id: 'f-description', name: 'description' }));
    form.appendChild(field(STRINGS.why, text('why', { multiline: true, maxlength: 280, placeholder: STRINGS.whyPh }), { id: 'f-why', name: 'why' }));
    form.appendChild(warnEl);
    form.appendChild(h('div', { class: 'btn-row end' },
      h('a', { href: existing ? `#/habits/${existing.id}` : '#/habits', class: 'btn btn-ghost' }, STRINGS.cancel),
      h('button', { type: 'submit', class: 'btn btn-primary' }, STRINGS.save)));
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    touched.add('*');
    const { valid, fields } = validate();
    if (!valid) {
      form.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }
    if (existing && earliestEntry && fields.startDate > earliestEntry && fields.startDate !== existing.startDate) {
      const ok = await confirmDialog({ title: 'Move start date?', body: STRINGS.startLater, confirmText: 'Save' });
      if (!ok) return;
    }
    try {
      let saved;
      if (existing) {
        saved = await app.repo.saveHabit({ ...existing, ...fields });
      } else {
        const habit = newHabit(fields, { now: new Date().toISOString(), today, id: app.repo.uuid() });
        saved = await app.repo.saveHabit(habit);
        const count = (await app.repo.listHabits()).length;
        if (count === 1) pwa.ensurePersistence();
      }
      app.toast(existing ? 'Saved' : `Added “${saved.name}”`);
      app.navigate(existing ? `/habits/${saved.id}` : '/today');
    } catch (err) {
      app.toast(err.message || String(err), { kind: 'error' });
    }
  });

  build();
  validate();
  if (!existing) setTimeout(() => document.getElementById('f-name')?.focus(), 50);
}
