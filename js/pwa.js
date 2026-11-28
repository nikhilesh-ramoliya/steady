// Service worker registration, update flow, install prompt, storage persistence, badge (§9).
import { toast } from './ui/components.js';

const nav = typeof navigator !== 'undefined' ? navigator : {};
export const isIOS = /iP(hone|ad|od)/.test(nav.userAgent || '') ||
  (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
export const isStandalone = typeof window !== 'undefined' && (
  window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true);
export const isMacSafari = !isIOS && /Macintosh/.test(nav.userAgent || '') && /Safari\//.test(nav.userAgent || '') && !/Chrome|Chromium|Edg\//.test(nav.userAgent || '');
export const isFirefox = /Firefox\//.test(nav.userAgent || '');

let deferredPrompt = null;
let lastUpdateCheck = 0;
const installListeners = new Set();

export function onInstallAvailabilityChange(fn) {
  installListeners.add(fn);
  return () => installListeners.delete(fn);
}

export function init() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installListeners.forEach((fn) => fn(true));
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installListeners.forEach((fn) => fn(false));
    toast('Steady installed');
  });
  if (!('serviceWorker' in navigator)) return;
  let refreshing = false;
  // The first install also fires controllerchange (clients.claim() in sw.js). Only reload when a
  // controller existed before, i.e. a waiting update was activated via "Reload".
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing || !hadController) return;
    refreshing = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const promptUpdate = (worker) => {
      toast('Update available', {
        timeout: 0,
        action: { label: 'Reload', onClick: () => worker.postMessage('SKIP_WAITING') },
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(w);
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastUpdateCheck < 3600_000) return;
      lastUpdateCheck = Date.now();
      reg.update().catch(() => {});
    });
    lastUpdateCheck = Date.now();
  }).catch((err) => console.warn('Service worker registration failed', err));
}

export function canPromptInstall() {
  return !!deferredPrompt;
}

export async function promptInstall() {
  if (!deferredPrompt) return 'unavailable';
  const p = deferredPrompt;
  deferredPrompt = null;
  p.prompt();
  const choice = await p.userChoice.catch(() => ({ outcome: 'dismissed' }));
  installListeners.forEach((fn) => fn(false));
  return choice.outcome;
}

export async function ensurePersistence() {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function storageInfo() {
  const out = { persisted: null, usage: null, quota: null, installed: isStandalone };
  try {
    if (navigator.storage?.persisted) out.persisted = await navigator.storage.persisted();
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      out.usage = e.usage ?? null;
      out.quota = e.quota ?? null;
    }
  } catch { /* ignore */ }
  return out;
}

export function setBadge(n) {
  try {
    if (n > 0) navigator.setAppBadge?.(n)?.catch?.(() => {});
    else navigator.clearAppBadge?.()?.catch?.(() => {});
  } catch { /* unsupported */ }
}

/** Which install instructions apply to this browser. */
export function installMode() {
  if (isStandalone) return 'installed';
  if (deferredPrompt) return 'prompt';
  if (isIOS) return 'ios';
  if (isMacSafari) return 'mac-safari';
  if (isFirefox) return 'firefox';
  return 'browser-menu';
}
