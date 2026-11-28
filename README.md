# Steady: habit tracker

Steady is a private habit tracker that runs entirely in your browser.

- **Your data stays on your device.** It is stored in IndexedDB. There is no server and no account.
- **Works offline and installs like an app** on iPhone, Android, Mac, Windows and Linux. It is a PWA.
- **Optional Google Drive backup.** Backups go to a hidden app folder in *your own* Drive and use the narrowest permission, `drive.appdata`. Steady can only see the files it created.
- **No build step and no dependencies.** It is plain HTML, CSS and JavaScript modules, and any static file host can serve it.

Features:
- Yes/no and number habits, including "at most" goals for breaking a habit.
- Schedules: every day, chosen weekdays, every N days, days of the month, and X times per week or month.
- Skip, fail, notes, editing past days, pause or vacation mode, and a custom start of the day and week.
- Streaks that follow the schedule, a strength score, completion rates, a month calendar, a year heatmap and charts.
- Reminders, with calendar (.ics) export.
- JSON and CSV export, plus JSON import.
- Dark mode, keyboard shortcuts and screen-reader support.

The full product and technical spec is in [`docs/SPEC.md`](docs/SPEC.md).

---

## Run it locally

You need Python 3 (preinstalled on macOS and most Linux systems) or any other static file server.

```sh
cd habit-app
python3 tools/serve.py 8080        # or: npm run serve
# open http://localhost:8080/
```

`tools/serve.py` is the standard library `http.server` with a larger connection backlog. Plain `python3 -m http.server 8080` also works. On the very first, uncached load it can drop a few of the ~40 parallel module requests ("connection reset") and show a blank page. If that happens, reload.

Notes:
- The service worker, the install prompt and Google sign-in all need a **secure context**: `http://localhost` or HTTPS. Opening the server's LAN IP (`http://192.168.x.x:8080`) on your phone loads the app but **without** offline support or Drive backup. Use an HTTPS deploy (below) to test on a phone.
- After changing files, bump the version (see "Releasing an update") or use DevTools → Application → Service Workers → "Update on reload". The service worker serves the app shell cache-first.

## Run the tests

```sh
node --test tests/          # Node 18+; no packages needed
```

The tests cover the pure logic in `js/logic/`: dates, schedules, all streak examples in the spec, stats, backup format and merge, CSV and ICS. They also include a packaging check that every file is in the service worker's offline list and that the versions match.

Syntax check of every file: `for f in $(find . -name '*.js' -o -name '*.mjs'); do node --check "$f"; done`

## Deploy to Vercel

Steady deploys to Vercel as a **pure static site**. There is no backend, no serverless function, no build step and **no environment variables**. The included `vercel.json` already sets everything:

- Framework Preset **Other** (`"framework": null`), an empty install command and an empty build command, and the folder itself (`"outputDirectory": "."`) as the output.
- Cache headers that keep updates working: `sw.js`, `index.html` and `manifest.webmanifest` are always revalidated, CSS/JS are revalidated on every load (the file names are not hashed), and icons are cached for a day.
- Security headers: `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS, `X-Frame-Options: DENY`, and `Cross-Origin-Opener-Policy: same-origin-allow-popups` (plain `same-origin` would break the Google sign-in popup). The Content Security Policy stays in the `<meta>` tag in `index.html`.

`.vercelignore` uploads only the runtime files (`index.html`, `sw.js`, `config.js`, `manifest.webmanifest`, `css/`, `js/`, `icons/`) and leaves out `docs/`, `tests/`, `tools/`, `README.md` and `package.json`.

### Option A: Vercel CLI

```sh
cd habit-app
npx vercel          # first run: log in, link or create a project; makes a preview deployment
npx vercel --prod   # deploy to production, e.g. https://steady-yourname.vercel.app
```

Accept the detected settings. Vercel reads `vercel.json`, so there is nothing to build.

### Option B: Import from GitHub

1. Push the repository to GitHub.
2. In Vercel, go to **Add New → Project** and import the repository.
3. Set **Framework Preset** to **Other**.
4. Set **Root Directory** to `habit-app` (if the app is not at the repository root).
5. Leave **Build Command** empty (turn on Override and leave the field empty) and leave **Output Directory** as the default. Add no environment variables.
6. Click **Deploy**. Every push to the main branch then redeploys production.

### After the first deploy: Google OAuth and iPhone

1. **Add the URL to your Google OAuth client.** In Google Cloud Console → Google Auth Platform → **Clients** → your Web client:
   - **Authorized JavaScript origins:** the origin with no path and no trailing slash, for example `https://steady-yourname.vercel.app`. Add your custom domain too if you have one, for example `https://habits.example.com`.
   - **Authorized redirect URIs:** the app URL **with a trailing slash**, for example `https://steady-yourname.vercel.app/` (and `https://habits.example.com/`). Steady computes this as `new URL('./', location.href)`, so at the root of a Vercel domain it is always the origin plus `/`. It is used by iPhone Home Screen installs, which sign in by redirect instead of a popup.
   - Both values are shown with Copy buttons in **Settings → Backup & restore → How to get a Client ID** on the deployed site. Copy them from there to be exact.
   - Use the **production** domain. Preview deployments get a different URL for every deployment, and Google would reject them unless each one is added. Vercel's Deployment Protection also puts preview URLs behind a Vercel login by default.
2. **Enter your Client ID.** Paste it in **Settings → Backup & restore** on the deployed app. Or, to ship it to everyone using your deployment, set `DEFAULT_GOOGLE_CLIENT_ID` in `config.js` and redeploy. A Client ID is public; never add a client secret anywhere.
3. **Install on iPhone.** Open the production URL in **Safari**, tap **Share → Add to Home Screen**, keep **Open as Web App** on, and tap **Add** (see [Install on iPhone / iPad](#install-on-iphone--ipad)).

To ship an update, bump the versions (see "Releasing an update" below) and run `npx vercel --prod` again, or push to GitHub.

## Deploy (any static HTTPS host)

Upload the contents of `habit-app/` as is. There is nothing to build. All paths are relative, so the app also works from a sub-path such as `https://you.github.io/steady/`.

- **GitHub Pages:**
  1. Push the folder to a repository, so that `index.html` is at the root of the branch or in `/docs`.
  2. Go to Settings → Pages → Deploy from a branch, then pick the branch and folder.
  3. Your URL is `https://<user>.github.io/<repo>/`.
- **Netlify:** drag and drop the folder at <https://app.netlify.com/drop>. Or connect the repo with an empty build command and the folder as the publish directory.
- **Cloudflare Pages:** Workers & Pages → Create → Pages → Upload assets (or connect Git). Leave the build command empty and set the output directory to the folder.

After deploying, add the new URL to your Google OAuth client (see below). The *origin* goes in Authorized JavaScript origins. The *app URL with a trailing slash* goes in Authorized redirect URIs.

### Releasing an update

Bump `VERSION` in `sw.js` **and** `APP_VERSION` in `config.js`. They must match, and a test checks this. Then deploy. Open copies of the app show "Update available · Reload". If you add a new JS file, add it to `SHELL` in `sw.js` too. The tests fail if you forget.

## Install on iPhone / iPad

1. Open your Steady URL in **Safari**. From iOS 16.4, Chrome and Edge on iOS work too.
2. Tap **Share** (the square with an arrow), then **Add to Home Screen**.
3. Leave **Open as Web App** on, then tap **Add**.
4. Open Steady from the Home Screen icon.

Important:
- **Safari and the installed app have separate storage.** If you already added habits in a Safari tab, first export them (Settings → Export JSON) or back up to Drive. Then import or restore inside the installed app.
- Installing protects your data from Safari's 7-day storage clean-up. Steady also asks the browser for persistent storage.
- Notifications need iOS 16.4 or later and the installed app. They only fire while Steady is open or was recently open. For alerts when it is closed, use **Settings → Reminders → Export to Calendar (.ics)**.

Other platforms:
- **Android Chrome:** use the menu, then Install app (or the in-app "Install" banner).
- **Desktop Chrome or Edge:** use the install icon in the address bar.
- **Mac Safari:** File → Add to Dock.
- **Firefox:** works in a normal tab, but cannot install.

## Set up Google Drive backup (your own OAuth Client ID)

Steady has no server, so you create a free Google OAuth client for your copy of the app. You only do this once. The same steps, with your exact URLs and Copy buttons, are shown in the app under **Settings → Backup & restore → How to get a Client ID**.

1. Open <https://console.cloud.google.com/> and create a project, for example "Steady backup".
2. Go to **APIs & Services → Library**, then **Google Drive API** → **Enable**.
3. Go to **Google Auth Platform**, the OAuth consent screen:
   - **Branding:** enter an app name and a support email.
   - **Audience:** choose **External**.
   - **Data access:** **Add scope** `https://www.googleapis.com/auth/drive.appdata`.
4. Under **Audience**, either add your Google account as a **Test user**, or click **Publish app**. `drive.appdata` is a non-sensitive scope, so publishing needs no verification. In Testing mode, Google asks you to approve again every 7 days.
5. Go to **Clients → Create client → Web application**:
   - **Authorized JavaScript origins:** your origin, for example `https://you.github.io` or `http://localhost:8080`.
   - **Authorized redirect URIs:** the app URL **with a trailing slash**, for example `https://you.github.io/steady/`. This is needed for iPhone Home Screen installs, which sign in by redirect instead of a popup.
6. Copy the **Client ID** (`….apps.googleusercontent.com`). In Steady, go to **Settings → Backup & restore**, paste it, and tap **Save**. Steady needs **no client secret**. Never paste one.
   - To ship a default for everyone who uses your deployment, put it in `DEFAULT_GOOGLE_CLIENT_ID` in `config.js` instead.
7. Tap **Connect Google Drive**.

How backup behaves:
- **Back up now** uploads `steady-backup.json` and keeps up to 7 daily copies, all in the hidden app folder.
- **Auto-backup** runs about 30 seconds after a change, but only while your Google sign-in from the last hour is still valid. Browsers do not allow silent sign-in without a tap. When the sign-in has expired, the Today screen shows "Back up now".
- **Restore** offers **Merge**, which keeps the newest edit of each record and is safe across devices, or **Replace**. Each restore can be undone once from Settings.
- **Two devices:** connect both. The second device asks whether to merge with the existing backup. After that, each backup merges any changes from the other device first.
- **Disconnect** keeps your Drive backups. "Delete Drive backups" removes them.

Changes in Google Cloud can take a few minutes to take effect. `origin_mismatch` or `redirect_uri_mismatch` errors mean the URL in step 5 does not exactly match the address bar. Check the scheme, the port and the trailing slash.

## Project layout

```
index.html, manifest.webmanifest, sw.js, config.js, css/app.css, icons/
js/main.js            boot sequence, routes, shortcuts
js/router.js          hash router (#/today, #/habits/:id, …)
js/db.js, js/repo.js  IndexedDB (versioned migrations) and domain CRUD
js/logic/*.js         pure logic: dates, schedule, streaks, stats, backup format, csv, ics (unit-tested)
js/backup/*.js        local export/import, Google auth, Drive REST client, auto-backup
js/ui/*.js            DOM helpers, components (sheets, dialogs, toasts), SVG charts
js/views/*.js         Today, Habits, Habit editor, Habit detail, Stats, Settings, Backup
tools/make-icons.mjs  regenerates icons/ (node tools/make-icons.mjs)
tools/serve.py        local static server
tests/                node --test suite
```

## Privacy

- Steady makes no network requests except to Google, and only when you use Drive backup. It has no analytics and no tracking.
- The Google access token is kept only for the current session (memory and `sessionStorage`), never in IndexedDB or localStorage.
- Backups contain your habits, check-ins, notes and settings. They never contain your Client ID.

## Known limitations

- Reminders cannot fire while the app is fully closed; that would need a push server. The calendar (.ics) export is the reliable way to get alerts.
- Three things have not been verified on real devices yet:
  - **Account email.** Fetching the account email with the `drive.appdata` scope may fail. Steady ignores that, and the email is only used as a sign-in hint.
  - **Large backups.** The resumable upload path for backups over 5 MB.
  - **iPhone sign-in.** How silent re-sign-in behaves in an installed iPhone app.
