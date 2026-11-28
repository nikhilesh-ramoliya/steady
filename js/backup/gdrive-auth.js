// Google auth for Drive backup (§7.1).
// - Desktop / Android / iOS Safari tab: Google Identity Services token client (popup).
// - iOS home-screen app (standalone): OAuth 2.0 implicit flow via full-page redirect,
//   because popups are unreliable there (research-gdrive.md §5).
// The access token lives only in memory + sessionStorage, never in localStorage or IndexedDB.
import { DEFAULT_GOOGLE_CLIENT_ID, DRIVE_SCOPE } from '../../config.js';
import { isIOS, isStandalone } from '../pwa.js';

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const K_TOKEN = 'steady.gtoken';
const K_STATE = 'steady.oauthState';
const K_INTENT = 'steady.oauthIntent';
const K_SILENT = 'steady.oauthSilent';
const K_RETRIED = 'steady.oauthRetried';
const K_CLIENT = 'steady.oauthClientId'; // survives the redirect so a silent→interactive retry has it
const K_LOGIN_HINT = 'steady.oauthLoginHint';
const CLIENT_ID_RE = /^[0-9A-Za-z-]+\.apps\.googleusercontent\.com$/;

export class NeedsAuthError extends Error {
  constructor(message = 'Sign in to Google Drive to continue') {
    super(message);
    this.name = 'NeedsAuthError';
  }
}

let memToken = null; // { token, exp }
let gisPromise = null;
let tokenClient = null;
let tokenClientId = null;
let pending = null;
let hint = { connected: false, email: null, clientId: '' };

const ss = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* private mode */ } },
  del(k) { try { sessionStorage.removeItem(k); } catch { /* ignore */ } },
};

/** Called by gdrive.js / views so auth knows the current client ID and login hint. */
export function setHint(next) { hint = { ...hint, ...next }; }

export function getClientId(settings) {
  const id = (settings?.googleClientId || '').trim() || DEFAULT_GOOGLE_CLIENT_ID || '';
  return id.trim();
}

export function isValidClientId(id) {
  return typeof id === 'string' && CLIENT_ID_RE.test(id.trim());
}

export function redirectUri() {
  return new URL('./', location.href).href;
}

export function usesRedirectFlow() {
  return isIOS && isStandalone;
}

export function isGisReady() {
  return !!(window.google && window.google.accounts && window.google.accounts.oauth2);
}

/** Lazily inject the GIS script once. Resolves when google.accounts.oauth2 exists. */
export function loadGis() {
  if (isGisReady()) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    if (!navigator.onLine) { reject(new Error('Couldn’t reach Google (offline?)')); return; }
    let script = document.querySelector(`script[src="${GIS_SRC}"]`);
    if (!script) {
      script = document.createElement('script');
      script.src = GIS_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    const started = Date.now();
    const poll = () => {
      if (isGisReady()) { resolve(); return; }
      if (Date.now() - started > 15000) { reject(new Error('Couldn’t reach Google (offline?)')); return; }
      setTimeout(poll, 100);
    };
    script.addEventListener('error', () => reject(new Error('Couldn’t reach Google (offline?)')));
    poll();
  }).catch((err) => {
    gisPromise = null;
    document.querySelector(`script[src="${GIS_SRC}"]`)?.remove();
    throw err;
  });
  return gisPromise;
}

function readStored() {
  if (memToken) return memToken;
  const raw = ss.get(K_TOKEN);
  if (!raw) return null;
  try { memToken = JSON.parse(raw); } catch { memToken = null; }
  return memToken;
}

function storeToken(token, expiresIn) {
  const secs = Number(expiresIn) || 3600;
  memToken = { token, exp: Date.now() + (secs - 60) * 1000 };
  ss.set(K_TOKEN, JSON.stringify(memToken));
}

export function clearToken() {
  memToken = null;
  ss.del(K_TOKEN);
}

export function hasValidToken() {
  const t = readStored();
  return !!(t && t.token && Date.now() < t.exp);
}

export function getToken() {
  return hasValidToken() ? readStored().token : null;
}

export function tokenExpiresAt() {
  return hasValidToken() ? readStored().exp : null;
}

function ensureTokenClient(clientId) {
  if (tokenClient && tokenClientId === clientId) return tokenClient;
  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: DRIVE_SCOPE,
    prompt: '',
    callback: (resp) => {
      const p = pending; pending = null;
      if (!p) return;
      if (resp.error) { p.reject(new Error(resp.error_description || resp.error)); return; }
      if (!window.google.accounts.oauth2.hasGrantedAllScopes(resp, DRIVE_SCOPE)) {
        p.reject(new Error('Drive permission was not granted. Tick the Google Drive box when signing in.'));
        return;
      }
      storeToken(resp.access_token, resp.expires_in);
      p.resolve(resp.access_token);
    },
    error_callback: (err) => {
      const p = pending; pending = null;
      if (!p) return;
      const type = err?.type || 'unknown';
      if (type === 'popup_failed_to_open') {
        p.reject(Object.assign(new Error('Popup blocked — switching to full-page sign-in'), { type }));
        startRedirect({ intent: p.intent, silent: false });
        return;
      }
      if (type === 'popup_closed') { p.reject(Object.assign(new Error('Sign-in cancelled'), { type })); return; }
      p.reject(Object.assign(new Error('Google sign-in failed'), { type }));
    },
  });
  tokenClientId = clientId;
  return tokenClient;
}

/**
 * MUST be called synchronously inside a click handler (no awaits before it).
 * Resolves with an access token (popup flow). In the redirect flow the page navigates away
 * and the promise never settles; the intent is resumed after return by main.js.
 */
export function requestTokenInGesture({ intent = 'connect', clientId = hint.clientId } = {}) {
  if (hasValidToken()) return Promise.resolve(getToken());
  if (!isValidClientId(clientId)) return Promise.reject(new Error('Add a valid Google Client ID first'));
  if (usesRedirectFlow()) {
    startRedirect({ intent, silent: hint.connected, clientId });
    return new Promise(() => {});
  }
  if (!isGisReady()) {
    loadGis().catch(() => {}); // make sure the next tap works
    return Promise.reject(new Error('Google sign-in is still loading. Try again in a moment.'));
  }
  const client = ensureTokenClient(clientId);
  return new Promise((resolve, reject) => {
    if (pending) pending.reject(new Error('Sign-in superseded'));
    pending = { resolve, reject, intent };
    const opts = { prompt: '' }; // only shows UI when Google needs it
    if (hint.email) opts.login_hint = hint.email;
    try {
      client.requestAccessToken(opts);
    } catch (err) {
      pending = null;
      reject(err);
    }
  });
}

export function startRedirect({ intent = 'connect', silent = false, clientId = hint.clientId } = {}) {
  const state = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
  ss.set(K_STATE, state);
  ss.set(K_INTENT, intent);
  ss.set(K_SILENT, silent ? '1' : '0');
  if (clientId) ss.set(K_CLIENT, clientId);
  if (hint.email) ss.set(K_LOGIN_HINT, hint.email);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: DRIVE_SCOPE,
    include_granted_scopes: 'true',
    state,
    prompt: silent ? 'none' : 'select_account',
  });
  if (hint.email) params.set('login_hint', hint.email);
  location.assign(`${AUTH_ENDPOINT}?${params}`);
}

/**
 * Parse an OAuth redirect fragment (run before the router starts).
 * Returns { intent } on success, { error } on failure, { redirecting: true } when retrying, or null.
 */
export function handleRedirectResult(hash = location.hash) {
  if (!hash || hash.startsWith('#/')) return null;
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  if (!p.has('access_token') && !p.has('error')) return null;
  // Strip the token from the URL immediately.
  history.replaceState(null, '', `${location.pathname}${location.search}#/settings/backup`);
  const expected = ss.get(K_STATE);
  const silent = ss.get(K_SILENT) === '1';
  const intent = ss.get(K_INTENT) || 'connect';
  ss.del(K_STATE);
  ss.del(K_SILENT);
  if (!expected || p.get('state') !== expected) {
    ss.del(K_INTENT);
    return { error: 'Sign-in response did not match (state mismatch). Please try again.' };
  }
  const error = p.get('error');
  if (error) {
    if (silent && ['interaction_required', 'login_required', 'consent_required'].includes(error) && !ss.get(K_RETRIED)) {
      // Runs at boot before settings are loaded, so `hint` is still empty: use the stored values.
      const clientId = ss.get(K_CLIENT) || hint.clientId;
      if (isValidClientId(clientId)) {
        ss.set(K_RETRIED, '1');
        const email = ss.get(K_LOGIN_HINT);
        if (email && !hint.email) hint = { ...hint, email };
        startRedirect({ intent, silent: false, clientId });
        return { redirecting: true };
      }
    }
    ss.del(K_RETRIED);
    ss.del(K_INTENT);
    return { error: error === 'access_denied' ? 'Sign-in was cancelled or access was denied' : `Google sign-in failed (${error})` };
  }
  ss.del(K_RETRIED);
  const scopes = (p.get('scope') || '').split(/\s+/);
  if (!scopes.includes(DRIVE_SCOPE)) {
    ss.del(K_INTENT);
    return { error: 'Drive permission was not granted. Tick the Google Drive box when signing in.' };
  }
  storeToken(p.get('access_token'), p.get('expires_in'));
  return { intent };
}

/** Returns and clears the pending intent after a redirect sign-in. */
export function consumeIntent() {
  const v = ss.get(K_INTENT);
  ss.del(K_INTENT);
  return v === 'connect' || v === 'backup' || v === 'restore' || v === 'delete' ? v : null;
}

export async function revoke() {
  const t = getToken();
  clearToken();
  if (t && isGisReady()) {
    await new Promise((resolve) => {
      try { window.google.accounts.oauth2.revoke(t, () => resolve()); } catch { resolve(); }
      setTimeout(resolve, 3000);
    });
  }
}
