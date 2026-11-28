# iOS Safari and Desktop PWA Constraints (2025–2026): Research Report

## 1. Install flow: Add to Home Screen

**iOS / iPadOS 26 (shipped Sept 2025)**
- Any site added to the Home Screen now opens as a web app by default. Safari no longer has any install requirements, and a manifest is not required. The share sheet has an "Open as Web App" switch that the user can turn off to save a plain bookmark instead. ([WebKit, Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/), [heise](https://heise.de/-10749652))
- **There is no `beforeinstallprompt` on iOS, in Safari or in any iOS browser.** Installing is manual: Share, then Add to Home Screen. Since iOS 16.4, Chrome, Edge and Firefox on iOS can also add to the Home Screen through their share menus. You need your own instructions UI for this, shown only when the page is not already standalone.
- The manifest still matters. Safari uses its `name`, `icons`, `display`, `start_url`, `scope` and `theme_color`. Safari 26 also accepts SVG and data-URL icons.
- People have reported iOS 26 bugs: a blank "Add" modal, and a status-bar/safe-area regression in 26.1 ([Apple forums](https://developer.apple.com/forums/thread/794662), [WebKit bug 301994](https://bugs.webkit.org/show_bug.cgi?id=301994)). Test on real devices.

**Desktop**
- Chrome and Edge show an install prompt through `beforeinstallprompt`. They need a manifest with `name`, 192px and 512px icons, `start_url` and `display` set to `standalone` or `minimal-ui`, plus HTTPS. A fetch handler in the service worker is no longer required.
- Safari on macOS Sonoma and later uses File, then Add to Dock. It does not fire an event.
- Firefox desktop has no full PWA install. Firefox 143+ on Windows added "Taskbar Tabs" (from memory, not verified here). Plan for Firefox to run your app as a normal tab.

**Head tags and manifest**
```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#0f172a" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<!-- iOS -->
<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png"> <!-- 180x180, opaque, no transparency -->
<meta name="apple-mobile-web-app-title" content="MyApp">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"> <!-- content goes under the status bar -->
<meta name="mobile-web-app-capable" content="yes"> <!-- apple-mobile-web-app-capable is legacy; harmless to add -->
```
```json
{
  "name": "MyApp", "short_name": "MyApp", "id": "/",
  "start_url": "/?source=pwa", "scope": "/",
  "display": "standalone",
  "background_color": "#ffffff", "theme_color": "#ffffff",
  "icons": [
    { "src": "/icons/192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```
iOS splash screens still need the `apple-touch-startup-image` link tags, one per device size. Without them iOS shows `background_color`. Most apps can skip them.

## 2. Standalone display mode detection
```js
const isStandalone =
  window.matchMedia('(display-mode: standalone)').matches ||
  window.navigator.standalone === true;           // iOS legacy flag
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS reports itself as a Mac
```
- **On iOS, an installed web app has its own storage container. Cookies, IndexedDB, localStorage and caches are not shared with Safari.** Anything a user saved in Safari before installing will not appear in the installed app. Show the install prompt early, or offer export and import or sync.
- Standalone mode has no back button. Your UI needs its own navigation.

## 3. Safe-area insets
```css
:root {
  --sat: env(safe-area-inset-top, 0px);
  --sab: env(safe-area-inset-bottom, 0px);
  --sal: env(safe-area-inset-left, 0px);
  --sar: env(safe-area-inset-right, 0px);
}
body { padding: var(--sat) var(--sar) var(--sab) var(--sal); min-height: 100dvh; }
.bottom-bar { padding-bottom: max(12px, var(--sab)); }   /* home-indicator area */
```
- `env()` returns non-zero values only when the viewport meta includes `viewport-fit=cover`.
- With `black-translucent`, content draws under the status bar, so the top inset is required.
- Use `100dvh` and `100svh` instead of `100vh`.

## 4. Storage: IndexedDB persistence and eviction

**How it works** ([WebKit storage policy, Safari 17+](https://webkit.org/blog/14403/updates-to-storage-policy/), [MDN](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria))
- **Quotas.** In a browser app, one origin can use up to about 60% of the disk. Standalone web apps get the same quota (Safari 17 and later). When the quota is exceeded, writes throw `QuotaExceededError`.
- **The 7-day ITP cap (Safari tabs).** If a site gets no user interaction for 7 days of Safari use, all its script-writable storage is deleted: IndexedDB, localStorage, Cache API and service worker registrations. "Days of use" counts only days the browser is used, not calendar days.
- **Home Screen web apps are exempt from Safari's counter.** They keep their own days-of-use count, and in practice their data persists while the app is installed.
- **Other eviction.** WebKit can also evict data under storage pressure or when the overall quota is exceeded. It removes whole origins, least recently used first. Origins in persistent mode are excluded.
- **`navigator.storage.persist()`.** WebKit decides using heuristics, and being a Home Screen web app counts in favour. Reports exist of it always returning `false` in some Safari 17 contexts ([WebKit bug 271401](https://bugs.webkit.org/show_bug.cgi?id=271401)).
- **Desktop.** Chrome grants persistence silently based on engagement, install or bookmark status. Firefox shows the user a permission prompt.

**Recommendations**
```js
async function ensurePersistence() {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist(); // call after install / a meaningful user action
}
const { usage, quota } = await navigator.storage.estimate();
```
- Treat local data as a cache that can be lost unless the app is installed and `persisted()` returns true. Offer JSON export and import, and optionally cloud sync (for example Google Drive appDataFolder) as the durable copy.
- In the Safari-tab case, show a banner: "Install to keep your data."
- Wrap IndexedDB in a library such as `idb` and handle `QuotaExceededError` and `UnknownError`. iOS has known IDB connection drops after the app is backgrounded, so reopen the connection when an error occurs.

## 5. Service worker offline caching
- Service workers are fully supported on iOS Safari and in installed web apps. There is no Background Sync or Periodic Background Sync on iOS. Firefox and Safari desktop do not have them either; only Chromium supports Periodic Background Sync, and only for installed apps.
- iOS suspends the service worker as soon as the app is backgrounded. Do not rely on long-running work in it.
- Suggested pattern:
  - Precache the app shell, versioned at build time with Workbox or a hand-rolled list.
  - Serve navigations network-first with a cache fallback, or stale-while-revalidate for a pure static SPA.
  - Serve hashed assets cache-first.
  - Keep user data in IndexedDB, not in the Cache API.
```js
// sw.js (minimal, no Workbox)
const V = 'v42', SHELL = ['/', '/index.html', '/app.js', '/app.css', '/manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== V) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).catch(() => caches.match('/index.html')));
  } else {
    e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => {
      const copy = res.clone(); caches.open(V).then(c => c.put(r, copy)); return res;
    })));
  }
});
self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
```
- Let the user trigger updates with an "Update available, reload" toast, which posts `SKIP_WAITING`. iOS keeps an installed app alive for a long time, so check with `registration.update()` on `visibilitychange`.

## 6. Notifications and reminders

**What iOS supports** ([WebKit, Web Push for Home Screen web apps](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [Declarative Web Push](https://webkit.org/blog/16535/meet-declarative-web-push/))
- **Web Push needs iOS 16.4+ and an installed web app.** Safari tabs and Home Screen bookmarks cannot request notification permission. `Notification.requestPermission()` has to be called from a user gesture inside the installed app.
- **Declarative Web Push** (iOS/iPadOS 18.4+, macOS Safari 18.5+) lets a JSON payload show a notification without running service worker code. It still needs a push server to send it.
- **Every push must show a notification** (`userVisibleOnly: true`). Silent pushes are not allowed.

**Notification Triggers (`showTrigger` / `TimestampTrigger`)**
- Not shipped anywhere. Chrome's origin trial ended in about 2020 and its status still says "Launch: not started" ([Chrome docs](https://developer.chrome.com/docs/web-platform/notification-triggers)).
- Safari and Firefox never implemented it. Do not plan on it.

**Local reminders without a server: what works**

| Approach | iOS installed | Desktop | Fires when app is closed? |
|---|---|---|---|
| `setTimeout` plus `registration.showNotification()` while the app is open | Yes, if permission is granted | Yes | **No.** iOS suspends JS once the app is backgrounded. |
| On-open catch-up: an in-app "due" list and badge when the app opens | Yes | Yes | Not applicable |
| App badge via `navigator.setAppBadge(n)` (iOS 16.4+, installed, needs notification permission) | Yes | Chromium | Set while the app is open |
| **`.ics` export or `webcal:` subscription, so the OS Calendar sends the reminders** | **Yes. Tapping a `.ics` opens "Add to Calendar".** | Yes | **Yes. Most reliable without a server.** |
| Periodic Background Sync | No | Chromium installed only, not exact timing | Unreliable |
| Minimal push backend: a free Cloudflare Worker or Vercel cron plus VAPID `web-push`, storing subscriptions and due times | Yes (16.4+, installed) | Yes | **Yes. The only true background option.** |

**Recommendation**
- Use in-app reminders and a badge when the app opens.
- Generate a `.ics` file with a `VALARM` for each reminder; this is the zero-server way to get OS-level alerts.
- Add the small serverless push worker later if you need true push.

```js
// .ics with alarm
function ics({uid, title, start /* Date */}) {
  const f = d => d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//MyApp//EN','BEGIN:VEVENT',
    `UID:${uid}`,`DTSTAMP:${f(new Date())}`,`DTSTART:${f(start)}`,`SUMMARY:${title}`,
    'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Reminder','TRIGGER:-PT0M','END:VALARM',
    'END:VEVENT','END:VCALENDAR'].join('\r\n');
}
const url = URL.createObjectURL(new Blob([ics(r)], {type:'text/calendar'}));
// iOS: use an <a href=url download="reminder.ics"> tap; iOS shows the Calendar import sheet
```
```js
// Push subscribe (only in standalone on iOS, from a click handler)
btn.onclick = async () => {
  if (await Notification.requestPermission() !== 'granted') return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID_PUBLIC_KEY });
  await fetch('/api/subscribe', { method: 'POST', body: JSON.stringify(sub) });
};
```

## 7. OAuth in iOS standalone PWAs

**Known behaviour and issues**
- An installed web app has its own cookie jar. If login finishes in Safari, the session never reaches the app.
- **Popups (`window.open`) in standalone mode are unreliable on iOS.**
  - They can open in an in-app browser sheet or in Safari.
  - `window.opener` and `postMessage` to the app can be lost, leaving a stuck `about:blank` page or a popup that never returns.
  - Popups are blocked if `window.open` does not run synchronously inside the click handler, for example after an `await`.
  - Sources: [Apple forums](https://developer.apple.com/forums/thread/649699), [Auth0 community](https://community.auth0.com/t/auth0-gettokensilently-failing-when-using-safari-pwa-standalone-mode/48051), [Entra guidance](https://www.wps.com/office-quick-solution/login-account-issues/how-to-fix-microsoft-entra-id-login-popup-failure-in-ios-pwas/).
  - Some reports say Google popups work on iOS 17+ ([Progressier](https://intercom.help/progressier/en/articles/9519381-google-oauth2-is-not-working-in-my-pwa-on-ios-why)). Behaviour depends on the iOS version, so test it.
- **Full-page redirects inside standalone work.**
  - An out-of-scope navigation (to `accounts.google.com`) stays inside the web app with a small browser bar.
  - Redirecting back to an in-scope URL returns to the app with its own storage.
  - This is the robust pattern.
- **Silent token refresh through hidden iframes or third-party cookies fails** under ITP (`getTokenSilently` and `prompt: ''` iframes).

**Google Identity Services specifics** ([GIS supported browsers](https://developers.google.com/identity/siwg/supported-browsers))
- **`google.accounts.oauth2.initTokenClient` (implicit flow) supports popup only.** It has no redirect `ux_mode`, so it inherits the popup problems above in iOS standalone.
- `initCodeClient` supports `ux_mode: 'redirect'`, but the authorization code goes to your `redirect_uri` and has to be exchanged with a client secret. That needs a backend.
- Google says ITP browsers (iOS) need redirect mode for Sign In With Google. FedCM is recommended for sign-in. FedCM does authentication only; it does not issue API access tokens.

**Recommended serverless approach**
1. On desktop and in Safari tabs, use the GIS token client popup, calling `requestAccessToken()` synchronously in the click handler.
2. In iOS standalone (`isStandalone && isIOS`), or as a fallback when the popup fails or times out, use a manual OAuth 2.0 implicit redirect to Google's endpoint.
3. Tokens last about an hour and there is no refresh token without a backend. Re-run the redirect with `prompt=none` and `login_hint` when the token expires; it is usually a fast flash.
4. Store the token in memory or `sessionStorage` together with its expiry time.

```js
const CLIENT_ID = '...apps.googleusercontent.com';
const SCOPES = 'https://www.googleapis.com/auth/drive.appdata';
const REDIRECT = location.origin + '/oauth-callback.html'; // must be in manifest scope + registered in GCP

function loginRedirect({ silent = false, hint } = {}) {
  const state = crypto.randomUUID();
  sessionStorage.setItem('oauth_state', state);
  sessionStorage.setItem('oauth_return', location.pathname + location.search);
  const p = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'token',
    scope: SCOPES, state, include_granted_scopes: 'true',
    ...(silent ? { prompt: 'none' } : {}), ...(hint ? { login_hint: hint } : {})
  });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p);
}

// oauth-callback.html
const h = new URLSearchParams(location.hash.slice(1));
if (h.get('state') === sessionStorage.getItem('oauth_state') && h.get('access_token')) {
  sessionStorage.setItem('gtoken', JSON.stringify({
    t: h.get('access_token'), exp: Date.now() + (+h.get('expires_in') - 60) * 1000 }));
}
history.replaceState(null, '', '/');
location.replace(sessionStorage.getItem('oauth_return') || '/');

// popup path (desktop / Safari tab)
const tokenClient = google.accounts.oauth2.initTokenClient({
  client_id: CLIENT_ID, scope: SCOPES,
  callback: r => r.access_token && saveToken(r),
  error_callback: e => { if (e.type === 'popup_failed_to_open' || e.type === 'popup_closed') loginRedirect(); }
});
signInBtn.onclick = () => (isStandalone && isIOS) ? loginRedirect() : tokenClient.requestAccessToken(); // no await before this
```
- For long sessions and refresh tokens, add a small backend using the authorization code flow with PKCE and an HttpOnly first-party cookie. The same backend could also send push notifications (section 6).

## 8. Checklist summary
1. Add a manifest with `id`, `scope` and `display: standalone`, a 180px opaque `apple-touch-icon`, `viewport-fit=cover`, `black-translucent`, and `env(safe-area-inset-*)` padding.
2. Show custom iOS install instructions, because there is no install prompt. Use `beforeinstallprompt` on Chromium.
3. Encourage installing before data entry. Installed iOS apps do not share storage with Safari.
4. Call `persist()` after install. Show `persisted()` in settings. Always offer export, import or sync.
5. Use a service worker for the app shell and IndexedDB for data. Do not rely on Background Sync.
6. Reminders: in-app plus badge, `.ics` with VALARM, and optionally a serverless VAPID push worker. Notification Triggers are not available.
7. OAuth: popup on desktop, full-page implicit redirect in iOS standalone. Expect hourly re-auth without a backend.

Sources:
- [WebKit: Features in Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)
- [heise: iOS 26 web app behaviour](https://heise.de/-10749652)
- [Apple forums: blank Add to Home Screen modal](https://developer.apple.com/forums/thread/794662)
- [WebKit bug 301994](https://bugs.webkit.org/show_bug.cgi?id=301994)
- [WebKit: Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/)
- [MDN: Storage quotas and eviction](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- [WebKit bug 271401: persist() returns false](https://bugs.webkit.org/show_bug.cgi?id=271401)
- [Apple forums: PWA data beyond 7 days](https://developer.apple.com/forums/thread/710157)
- [WebKit: Web Push for Web Apps on iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- [WebKit: Meet Declarative Web Push](https://webkit.org/blog/16535/meet-declarative-web-push/)
- [Chrome: Notification Triggers API](https://developer.chrome.com/docs/web-platform/notification-triggers)
- [Google: Sign In With Google supported browsers](https://developers.google.com/identity/siwg/supported-browsers)
- [Progressier: Google OAuth in iOS PWA](https://intercom.help/progressier/en/articles/9519381-google-oauth2-is-not-working-in-my-pwa-on-ios-why)
- [Auth0: getTokenSilently fails in standalone](https://community.auth0.com/t/auth0-gettokensilently-failing-when-using-safari-pwa-standalone-mode/48051)
- [Apple forums: PWA freezing after OpenID](https://developer.apple.com/forums/thread/649699)
- [Entra popup failure in iOS PWAs](https://www.wps.com/office-quick-solution/login-account-issues/how-to-fix-microsoft-entra-id-login-popup-failure-in-ios-pwas/)
- [W3C list: window.open in installed PWAs](https://lists.w3.org/Archives/Public/public-webapps-github/2021Jul/0705.html)
