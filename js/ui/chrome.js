// Liquid Glass chrome (docs/DESIGN.md §10): large title → inline title, scroll-edge effect,
// tab bar shrink, sliding tab pill, press-glow origin, device-local "Reduce transparency" pref.
const GLASS_KEY = 'steady.glass';

export function readGlassPref() {
  try { return localStorage.getItem(GLASS_KEY) === 'reduced' ? 'reduced' : 'full'; } catch { return 'full'; }
}

export function applyGlassPref(pref) {
  const root = document.documentElement;
  if (pref === 'reduced') root.dataset.glass = 'reduced'; else delete root.dataset.glass;
  try { localStorage.setItem(GLASS_KEY, pref); } catch { /* private mode */ }
}

let started = false;

export function initChrome({ outlet, on }) {
  if (started || !outlet) return;
  started = true;
  const root = document.documentElement;
  const navbar = document.getElementById('navbar');
  const tabbar = document.querySelector('.tabbar');
  if (!navbar || !tabbar) return;
  const navTitle = navbar.querySelector('.nav-title');
  const navBack = navbar.querySelector('.nav-back');
  const indicator = tabbar.querySelector('.tab-indicator');

  // 1. Large title → inline title (IntersectionObserver; rebinds whenever the view node is replaced).
  let io = null;
  let boundView = null;
  let hasBack = false;
  // nav-back is `hidden` (out of the a11y tree) whenever it is not visible (§5.2).
  const setInline = (inline) => {
    root.classList.toggle('title-inline', inline);
    if (!navBack) return;
    const show = inline && hasBack;
    if (!show && document.activeElement === navBack) {
      outlet.querySelector('.view-head .back-link')?.focus({ preventScroll: true });
    }
    navBack.hidden = !show;
    navBack.tabIndex = show ? 0 : -1;
  };
  const bind = () => {
    const view = outlet.querySelector('.view');
    if (view === boundView) return;
    boundView = view;
    io?.disconnect();
    io = null;
    const h1 = view?.querySelector('h1');
    if (navTitle) navTitle.textContent = h1?.textContent?.trim() || '';
    const back = view?.querySelector('.view-head .back-link');
    hasBack = !!back;
    if (navBack && back) {
      navBack.setAttribute('href', back.getAttribute('href') || '#/today');
      navBack.setAttribute('aria-label', (back.textContent || '').trim() || 'Back');
    }
    setInline(root.classList.contains('title-inline'));
    tintAmbient(view);
    if (!h1 || !('IntersectionObserver' in window)) { setInline(false); return; }
    const top = navbar.offsetHeight || 44;
    io = new IntersectionObserver(([e]) => {
      setInline(!e.isIntersecting && e.boundingClientRect.bottom <= top + 1);
    }, { rootMargin: `-${top}px 0px 0px 0px` });
    io.observe(h1);
  };
  new MutationObserver(bind).observe(outlet, { childList: true });
  bind();

  // 2. Scroll: edge effect + tab bar shrink (passive listener, rAF-throttled).
  let lastY = window.scrollY;
  let ticking = false;
  const setMin = (v) => root.classList.toggle('tabbar-min', v);
  const onScroll = () => {
    ticking = false;
    const y = Math.max(0, window.scrollY);
    const dy = y - lastY;
    root.classList.toggle('is-scrolled', y > 2);
    if (y < 24) setMin(false);
    else if (dy > 8 && !tabbar.contains(document.activeElement)) setMin(true);
    else if (dy < -8) setMin(false);
    if (Math.abs(dy) > 8 || y < 24) lastY = y;
  };
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(onScroll);
  }, { passive: true });
  tabbar.addEventListener('focusin', () => setMin(false));

  // 3. Active tab pill.
  const place = () => {
    const a = tabbar.querySelector('.tab[aria-current="page"]');
    if (!a || !indicator) { tabbar.classList.remove('has-indicator'); return; }
    const prevX = tabbar.style.getPropertyValue('--ind-x');
    const prevY = tabbar.style.getPropertyValue('--ind-y');
    const prevW = tabbar.style.getPropertyValue('--ind-w');
    const prevH = tabbar.style.getPropertyValue('--ind-h');
    const nx = `${a.offsetLeft}px`;
    const ny = `${a.offsetTop}px`;
    const nw = `${a.offsetWidth}px`;
    const nh = `${a.offsetHeight}px`;
    // The ResizeObserver fires every frame while the bar's height animates: write nothing unless something moved.
    if (tabbar.classList.contains('has-indicator') && prevX === nx && prevY === ny && prevW === nw && prevH === nh) return;
    tabbar.style.setProperty('--ind-x', nx);
    tabbar.style.setProperty('--ind-y', ny);
    tabbar.style.setProperty('--ind-w', nw);
    tabbar.style.setProperty('--ind-h', nh);
    if (tabbar.classList.contains('has-indicator') && (prevX !== nx || prevY !== ny)) {
      indicator.classList.remove('squish');
      void indicator.offsetWidth; // restart the keyframe
      indicator.classList.add('squish');
    }
    tabbar.classList.add('has-indicator');
  };
  indicator?.addEventListener('animationend', () => indicator.classList.remove('squish'));
  on('route', () => {
    setMin(false);
    root.classList.toggle('is-scrolled', window.scrollY > 2);
    lastY = window.scrollY;
    requestAnimationFrame(place);
  });
  if ('ResizeObserver' in window) new ResizeObserver(() => place()).observe(tabbar);
  place();

  // 4. Press-glow origin (optional polish).
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('.tab, .nav-back, .fab, .btn, .chip, .check, .view-head .back-link');
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--px', `${e.clientX - r.left}px`);
    el.style.setProperty('--py', `${e.clientY - r.top}px`);
  }, { passive: true });
}

// Re-tint the ambient background with the habit colour on the detail view (§3, optional polish).
function tintAmbient(view) {
  const root = document.documentElement;
  const hc = view?.classList.contains('view-habit-detail')
    ? view.querySelector('.detail-head')?.style.getPropertyValue('--hc').trim()
    : '';
  if (hc) root.style.setProperty('--amb-1', `color-mix(in srgb, ${hc} 22%, transparent)`); // 22%: label-2 keeps 4.5:1 on cards at the blob centre
  else root.style.removeProperty('--amb-1');
}
