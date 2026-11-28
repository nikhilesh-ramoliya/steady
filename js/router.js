// Hash router. Ignores any hash that does not start with "#/" (keeps OAuth fragments intact).
import { on, emit } from './events.js';
import { clear, h } from './ui/dom.js';

let routes = [];
let outlet = null;
let app = null;
let cur = { name: null, params: {}, path: '' };
let cleanup = null;
let renderSeq = 0;
let rerenderTimer = null;

function compile(pattern) {
  const keys = [];
  const src = pattern.replace(/^#/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\?:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; });
  return { re: new RegExp(`^${src}/?$`), keys };
}

function match(path) {
  for (const r of routes) {
    const m = r.compiled.re.exec(path);
    if (m) {
      const params = {};
      r.compiled.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params };
    }
  }
  return null;
}

function pathFromHash() {
  const hash = location.hash;
  return hash.startsWith('#/') ? hash.slice(1) : null;
}

async function render({ keepScroll = false, isNav = true } = {}) {
  const path = pathFromHash() || '/today';
  const m = match(path) || match('/today');
  const seq = ++renderSeq;
  const scrollY = window.scrollY;
  // Remember focus inside the view: by data-fk, else by a stable element id (§11 focus rules).
  const active = document.activeElement;
  const inView = !!(active && outlet && outlet.contains(active));
  const focusKey = inView ? active.closest?.('[data-fk]')?.dataset.fk : null;
  const focusId = inView && !focusKey && active.id ? active.id : null;
  let mod;
  try {
    mod = await m.route.view();
  } catch (err) {
    console.error(err);
    clear(outlet).appendChild(h('div', { class: 'view' }, h('h1', { tabindex: -1 }, 'Couldn’t load this screen'), h('p', null, String(err.message || err))));
    placeFab(null);
    return;
  }
  if (seq !== renderSeq) return;
  if (!isNav && mod.rerenderOnData === false) return;
  const prevCleanup = cleanup;
  cleanup = null;
  try { prevCleanup?.(); } catch (e) { console.error(e); }
  cur = { name: m.route.name, params: m.params, path };
  // Entrance fade only on real navigations, not on data re-renders.
  const container = h('div', { class: `view view-${m.route.name}${isNav ? ' view-enter' : ''}` });
  try {
    const result = await mod.render(container, m.params, app);
    if (seq !== renderSeq) { if (typeof result === 'function') result(); return; }
    cleanup = typeof result === 'function' ? result : null;
  } catch (err) {
    console.error(err);
    container.appendChild(h('p', { role: 'alert', class: 'error' }, `Something went wrong: ${err.message || err}`));
  }
  if (seq !== renderSeq) return;
  clear(outlet).appendChild(container);
  placeFab(container);
  document.title = mod.title ? `${typeof mod.title === 'function' ? mod.title(m.params) : mod.title} · Steady` : 'Steady';
  updateTabs(path);
  if (keepScroll) {
    window.scrollTo(0, scrollY);
    const target = focusKey ? container.querySelector(`[data-fk="${CSS.escape(focusKey)}"]`)
      : focusId ? container.querySelector(`#${CSS.escape(focusId)}`) : null;
    target?.focus({ preventScroll: true });
  } else {
    window.scrollTo(0, 0);
    const h1 = container.querySelector('h1');
    if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
  }
  if (isNav) emit('route', { route: cur });
}

// A view's floating action button lives outside .view (in #fab-slot), so the view's entrance
// animation never becomes its containing block or backdrop root.
function placeFab(container) {
  const slot = document.getElementById('fab-slot');
  if (!slot) return;
  clear(slot);
  const fab = container?.querySelector(':scope > .fab');
  if (fab) slot.appendChild(fab);
}

function updateTabs(path) {
  for (const a of document.querySelectorAll('.tabbar a[data-tab]')) {
    const active = path.startsWith(`/${a.dataset.tab}`);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

export function start(routeTable, outletEl, appObj) {
  routes = routeTable.map((r) => ({ ...r, compiled: compile(r.pattern) }));
  outlet = outletEl;
  app = appObj;
  window.addEventListener('hashchange', () => {
    if (pathFromHash() === null && location.hash) return; // not ours
    render();
  });
  on('data-changed', () => rerender());
  on('settings-changed', () => rerender());
  if (!pathFromHash()) history.replaceState(null, '', `${location.pathname}${location.search}#/today`);
  return render();
}

/** Re-render the current view keeping scroll + focus (debounced). */
export function rerender() {
  clearTimeout(rerenderTimer);
  rerenderTimer = setTimeout(() => render({ keepScroll: true, isNav: false }), 30);
}

export function navigate(path) {
  const target = path.startsWith('#') ? path : `#${path}`;
  if (location.hash === target) render();
  else location.hash = target;
}

export function current() {
  return { ...cur };
}
