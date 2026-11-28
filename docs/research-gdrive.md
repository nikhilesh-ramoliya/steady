# Backing up and restoring a JSON file to Google Drive from a browser-only app

**Bottom line:** Get a short-lived token with the Google Identity Services (GIS) token client and the `drive.appdata` scope. Keep one JSON file in the hidden `appDataFolder` and use plain `fetch` against Drive v3: list, multipart create, media `PATCH` and `alt=media` download. In iOS home-screen PWAs, the popup may not open. If it doesn't, fall back to a full-page redirect to Google's OAuth 2.0 implicit flow endpoint. GIS's own redirect mode won't work without a server.

Where a point comes from my own knowledge rather than the docs I fetched, it is marked **(not verified)**.

---

## 1. Scope choice: `drive.appdata` (recommended) vs `drive.file`

| | `drive.appdata` | `drive.file` |
|---|---|---|
| Sensitivity | Non-sensitive | Non-sensitive |
| What the app can reach | Only its own hidden `appDataFolder` | Only files the app created or the user opened or picked with it |
| Visible in Drive UI | No (hidden from the user and other apps) | Yes, in My Drive |
| Can share, move or trash | No (returns `notSupportedForAppDataFolderFiles`) | Yes |
| Lifetime | Deleted when the user uninstalls the app from Drive; the user can also delete the data | A normal file |

**Use `drive.appdata` for backups.** It is the narrowest scope. Because it is non-sensitive, the app doesn't need the full sensitive-scope verification, so there is no "unverified app" screen and no 100-user cap. Users also can't accidentally edit or move the backup file. Choose `drive.file` only if users should see, download or share the backup themselves (for example `MyApp-backup.json` in My Drive). In that case, store the file ID locally: the app can only find files it created or the user opened with it.

```js
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
```

---

## 2. Google Cloud Console setup

1. **Create or select a project** at console.cloud.google.com.
2. **Enable the Google Drive API** (APIs & Services → Library → "Google Drive API" → Enable).
3. **Configure the OAuth consent screen**, now under "Google Auth Platform" (Branding / Audience / Data access):
   - User type: **External**, unless every user is in your Workspace org.
   - App name, support email, developer contact. An app home page, privacy policy link and authorized domain are needed before you publish.
   - Data access: add `.../auth/drive.appdata`.
   - Audience: while **Testing**, add test users.
4. **Create credentials**: OAuth client ID → Application type **Web application**.
   - **Authorized JavaScript origins**: `https://yourapp.example.com`, plus `http://localhost:5173` (or whatever dev port you use). Origins can't contain a path, query, fragment or wildcard, and must be HTTPS. `localhost` and localhost IPs are exempt from the HTTPS rule. The port must match exactly.
   - **Authorized redirect URIs**: only needed for the iOS redirect fallback in section 9, e.g. `https://yourapp.example.com/oauth-callback.html` (exact match: scheme, case and trailing slash all count).
5. Copy the **Client ID**. The browser flow uses no client secret, so never put one in front-end code.

### Testing mode and verification limits
- **Testing** publishing status:
  - Only listed test users can authorize, up to **100 test users** per project.
  - A test user's consent **expires after 7 days**.
  - With the token model this rarely matters, because every token already expires after about an hour.
- **In production**: anyone can sign in.
  - With only non-sensitive scopes like `drive.appdata` / `drive.file`, there is no full verification, no unverified-app warning and no 100-user cap. Brand verification (name, logo, domain) may still be needed to show your logo.
  - Sensitive or restricted scopes (e.g. full `drive`) without verification show the "Google hasn't verified this app" screen. They are also capped at **100 new users** over the project's lifetime, and that cap can't be reset.

---

## 3. Load GIS and request a token (token model)

```html
<script src="https://accounts.google.com/gsi/client" async defer></script>
```

```js
const CLIENT_ID = 'YOUR_CLIENT_ID.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

let tokenClient;
let accessToken = null;
let tokenExpiresAt = 0;
let pending = null; // {resolve, reject} for the in-flight request

function initAuth() {
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID,
    scope: SCOPE,
    prompt: '', // '' = only show UI if needed; 'consent' forces consent; default is 'select_account'
    callback: (resp) => {
      if (resp.error) { pending?.reject(new Error(resp.error)); pending = null; return; }
      if (!google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) {
        pending?.reject(new Error('Drive permission not granted')); pending = null; return;
      }
      accessToken = resp.access_token;
      tokenExpiresAt = Date.now() + (Number(resp.expires_in) - 60) * 1000; // 60s safety margin
      pending?.resolve(accessToken); pending = null;
    },
    error_callback: (err) => {
      // err.type: 'popup_failed_to_open' | 'popup_closed' | 'unknown'
      pending?.reject(Object.assign(new Error(err.type), { type: err.type }));
      pending = null;
    },
  });
}

// MUST be called synchronously inside a click/tap handler (no awaits before it).
function requestToken(opts = {}) {
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    tokenClient.requestAccessToken(opts); // opts can override prompt, login_hint, scope
  });
}

function hasValidToken() { return accessToken && Date.now() < tokenExpiresAt; }
```

What the docs say about this model:
- **No refresh tokens.** The token client only returns short-lived access tokens. `expires_in` is in seconds, typically 3600 (one hour). The browser doesn't store them; you request one each session.
- **The flow must start from a user gesture.** It opens a popup, which is the only UX the token model supports. It has **no `ux_mode: 'redirect'`**; that option exists only on `initCodeClient`.
- If the user closes the account chooser, the `callback` is never called. Handle `error_callback` with `popup_closed` instead.
- Users can decline individual scopes, so always check `hasGrantedAllScopes`.
- To sign out or disconnect: `google.accounts.oauth2.revoke(accessToken, () => {...})`.

### Getting a new token after expiry
Without a refresh token, the only option is to call `requestAccessToken()` again, ideally from a user gesture:
```js
async function ensureToken() {
  if (hasValidToken()) return accessToken;
  // Must be in a gesture handler. Once consent is granted, prompt:'' usually shows a popup
  // that closes itself without input (not verified: behavior can vary).
  return requestToken({ prompt: '' });
}
```
Recommended UX:
- Fetch a token **when the user taps "Back up" or "Restore"**, not on page load. One tap then covers both the token and the API calls.
- If a Drive call returns **401**, mark the token expired and show a "Reconnect Google Drive" button. Don't open the popup automatically from a timer or an `await` chain, because browsers block popups that aren't tied to a gesture.
- Optionally store `login_hint` (the user's email) and pass it so the account chooser is skipped (not verified: the exact chooser behavior wasn't checked).

---

## 4. Drive helpers (plain fetch)

```js
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const BACKUP_NAME = 'backup.json';

async function driveFetch(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers || {}) },
  });
  if (res.status === 401) { accessToken = null; throw Object.assign(new Error('auth'), { status: 401 }); }
  if (!res.ok) throw new Error(`Drive ${res.status}: ${await res.text()}`);
  return res;
}
```

### 4a. List and find the backup in `appDataFolder`
```js
async function findBackup() {
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name = '${BACKUP_NAME}' and trashed = false`,
    fields: 'files(id,name,modifiedTime,size)',
    orderBy: 'modifiedTime desc',
    pageSize: '10',
  });
  const res = await driveFetch(`${DRIVE}/files?${params}`);
  const { files } = await res.json();
  return files[0] || null; // {id, name, modifiedTime, size}
}
```

### 4b. Create the file (multipart upload, metadata + content)
Multipart is for files of 5 MB or less. Metadata must be the first part.
```js
async function createBackup(data) {
  const metadata = { name: BACKUP_NAME, parents: ['appDataFolder'], mimeType: 'application/json' };
  const boundary = '-------' + crypto.randomUUID();
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify(metadata) + `\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    JSON.stringify(data) + `\r\n` +
    `--${boundary}--`;

  const res = await driveFetch(`${UPLOAD}/files?uploadType=multipart&fields=id,modifiedTime`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return res.json(); // {id, modifiedTime}
}
```
Alternative that avoids building the body by hand: `FormData` with Blobs. Drive accepts `multipart/form-data` here too (not verified against the docs; `multipart/related` above is the documented form).
```js
const form = new FormData();
form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
form.append('file', new Blob([JSON.stringify(data)], { type: 'application/json' }));
await driveFetch(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', body: form });
```

### 4c. Update the existing file (PATCH)
Content only is simplest:
```js
async function updateBackup(fileId, data) {
  const res = await driveFetch(`${UPLOAD}/files/${fileId}?uploadType=media&fields=id,modifiedTime`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return res.json();
}
```
To change metadata and content together, use `PATCH ${UPLOAD}/files/${fileId}?uploadType=multipart` with the same body as 4b. Leave **`parents`** out of the metadata: `files.update` doesn't accept `parents` directly and uses the `addParents` / `removeParents` query params instead (from my knowledge of the v3 API; the uploads page I fetched doesn't cover it).

### 4d. Upsert = back up
```js
async function backup(data) {
  const existing = await findBackup();
  return existing ? updateBackup(existing.id, data) : createBackup(data);
}
```
Keeping several versions (e.g. `backup-2026-11-28.json`) also works: always create, then delete old ones with `DELETE ${DRIVE}/files/{id}`. Files in `appDataFolder` can't be trashed, only deleted.

### 4e. Download = restore
```js
async function restore() {
  const file = await findBackup();
  if (!file) return null;
  const res = await driveFetch(`${DRIVE}/files/${file.id}?alt=media`);
  return res.json();
}
```

### 4f. Wiring to a button (keeps the popup inside the gesture)
```js
backupBtn.addEventListener('click', () => {
  const go = () => backup(getAppState()).then(() => toast('Backed up'));
  if (hasValidToken()) { go().catch(handleErr); return; }
  requestToken({ prompt: '' })        // called synchronously in the click
    .then(go)
    .catch(err => err.type === 'popup_failed_to_open' ? startRedirectAuth() : handleErr(err));
});
```

---

## 5. Pitfalls in iOS standalone (home-screen) PWAs

Symptoms on iOS:
- `requestAccessToken()` triggers `error_callback` with `popup_failed_to_open`.
- Or the popup opens in a separate in-app Safari sheet and never posts back (`window.opener` is lost), so the PWA appears frozen or blank.
- Safari also blocks popups that aren't started *synchronously* from a tap, so any `await` before `requestAccessToken` breaks it.

Google's Sign in with Google browser-support page says iOS needs redirect mode because of ITP. Several community reports (Firebase, Auth0, MSAL) say the same applies to home-screen PWAs: popup auth is unreliable there, and the workaround is to detect standalone mode and use a redirect. I found no Google doc specifically about `initTokenClient` in standalone PWAs, so treat this as observed behavior.

```js
const isIOSStandalone =
  window.navigator.standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches && /iP(hone|ad|od)/.test(navigator.userAgent);
```

### Why GIS's own redirect mode doesn't solve it
- `initTokenClient` has **no `ux_mode`**.
- `initCodeClient({ ux_mode: 'redirect' })` returns an **authorization code**, and Google's docs say your backend must exchange it at the token endpoint. A Web-application client needs a client secret for that, so it isn't possible without a server.

### Fallback for apps with no backend: implicit flow via full-page redirect
Navigate to Google's OAuth 2.0 endpoint with `response_type=token`. The token comes back in the URL **fragment**.

**Caveat:** Google now calls direct use of the implicit flow "strongly discouraged" for SPAs and recommends the code flow with PKCE via GIS. It is still the only redirect option that works with no server. Mitigate the risk:
- Use `state`.
- Use the narrow `drive.appdata` scope.
- Clear the fragment right away.
- Never log or persist the token beyond its hour.

Register the callback URL under **Authorized redirect URIs**, with an exact match.

```js
const REDIRECT_URI = location.origin + '/oauth-callback.html'; // or your app root

function startRedirectAuth() {
  const state = crypto.randomUUID();
  sessionStorage.setItem('oauth_state', state);
  sessionStorage.setItem('oauth_after', 'backup'); // or 'restore': resume intent after return
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state,
    prompt: 'select_account', // or omit; 'none' = silent (fails with error if interaction needed)
  });
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}

// Run on load of the redirect target:
function handleRedirectResult() {
  if (!location.hash.includes('access_token') && !location.hash.includes('error')) return false;
  const p = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search); // strip token from URL
  const expected = sessionStorage.getItem('oauth_state');
  sessionStorage.removeItem('oauth_state');
  if (!expected || p.get('state') !== expected) throw new Error('OAuth state mismatch');
  if (p.get('error')) throw new Error(p.get('error')); // e.g. access_denied
  if (!(p.get('scope') || '').split(' ').includes(SCOPE)) throw new Error('Scope not granted');
  accessToken = p.get('access_token');
  tokenExpiresAt = Date.now() + (Number(p.get('expires_in')) - 60) * 1000;
  // Optionally keep in sessionStorage for the hour so a reload doesn't lose it.
  return true;
}
```

iOS redirect notes:
- Make sure your manifest `scope` covers the redirect URI. Otherwise iOS may open the return trip in Safari instead of the PWA, and the PWA never gets the token. This is a common report (not verified on current iOS).
- Before redirecting, save any unsaved app state (IndexedDB/localStorage), because the page is unloaded.
- Silent renewal: once the user has consented, `prompt=none` plus `login_hint` can re-issue a token with a quick bounce through Google and no UI. If it fails with `interaction_required` / `login_required`, fall back to the interactive redirect. In iOS standalone mode, Google session cookies may be isolated from Safari's, so the user may have to sign in once inside the PWA (not verified).

---

## 6. Other pitfalls checklist
- **`idpiframe_initialization_failed` / origin mismatch** means the dev origin (exact port) is missing from Authorized JavaScript origins. Changes can take a few minutes to take effect (not verified).
- **No client secret** in front-end code, ever.
- **The token is a bearer credential.** Keep it in memory or `sessionStorage`, not `localStorage`, and use a strict CSP.
- **Large backups (>5 MB)**: switch to `uploadType=resumable`.
- **Concurrency**: two devices can upsert at the same time. Compare `modifiedTime` before overwriting, or keep timestamped versions.
- **Users can wipe `appDataFolder`** (Drive settings → Manage apps → "Delete hidden app data"), so handle "no backup found" gracefully.
- **In Testing status**, users not on the test list get `access_denied` / "app has not completed verification". Add them, or publish the app.
- **Quota**: files in `appDataFolder` count against the user's Drive storage.

---

## Sources
- [GIS: Using the token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model)
- [GIS JavaScript API reference (TokenClientConfig, error_callback, TokenResponse)](https://developers.google.com/identity/oauth2/web/reference/js-reference)
- [GIS: Using the code model (ux_mode redirect needs backend exchange)](https://developers.google.com/identity/oauth2/web/guides/use-code-model)
- [OAuth 2.0 for client-side web apps (implicit flow, redirect, fragment, localhost exemption)](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow)
- [Drive API: Store application-specific data (appDataFolder)](https://developers.google.com/workspace/drive/api/guides/appdata)
- [Drive API: Upload file data (multipart, 5 MB, PATCH)](https://developers.google.com/workspace/drive/api/guides/manage-uploads)
- [Drive API scopes and sensitivity](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Manage App Audience (100 test users, 7-day expiry)](https://support.google.com/cloud/answer/15549945)
- [Unverified apps (100-user cap)](https://support.google.com/cloud/answer/7454865)
- [OAuth production readiness](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)
- [Sign in with Google supported browsers (iOS/ITP redirect note)](https://developers.google.com/identity/siwg/supported-browsers)
- [Firebase JS SDK issue #77 (iOS home-screen popup → redirect workaround)](https://github.com/firebase/firebase-js-sdk/issues/77)
- [Progressier: Google OAuth2 not working in iOS PWA](https://intercom.help/progressier/en/articles/9519381-google-oauth2-is-not-working-in-my-pwa-on-ios-why)
- [Apple forums: WKWebView OAuth popup misses window.opener (iOS 17.5+)](https://developer.apple.com/forums/thread/759487)
