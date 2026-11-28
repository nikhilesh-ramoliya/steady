# Steady: Habit Tracker, Product and Technical Spec

Version 1.0. Date: 2026-11-28. Status: ready to build.
Research inputs: `research-competitors.md`, `research-pwa-ios.md` and `research-gdrive.md` in this folder.

---

## 0. Summary

Steady is a habit manager for one person. It runs entirely in the browser.

- **Storage.** All data lives in IndexedDB on the device. We run no server.
- **Install.** It can be installed as an app on iPhone (Add to Home Screen), on desktop (Chrome/Edge install, Safari "Add to Dock") and on Android. After the first load it works offline.
- **Durability.** Google Drive backups are stored in the hidden `appDataFolder` with the `drive.appdata` scope. Local JSON export and import is the fallback.
- **Build.** There is no build step: plain HTML, CSS and ES modules, with no npm runtime dependencies, no framework and no CDN. Any static file server can serve it, including from a sub-path such as `https://user.github.io/steady/`.

### 0.1 Hard constraints

| # | Constraint | How the spec meets it |
|---|---|---|
| C1 | Fully functional habit manager | Section 1: MUST-HAVE items plus most SHOULD-HAVE items |
| C2 | Browser only, local database, no backend | IndexedDB (section 3). The only network calls go to Google, and only when the user uses Drive backup |
| C3 | Installable on iPhone, works on desktop and Android | Manifest, service worker, iOS meta tags, safe areas, install guide (section 9) |
| C4 | Back up and restore with Google Drive | GIS token popup, or an OAuth implicit redirect on iOS standalone, then Drive REST v3 (section 7) |
| C5 | No build step and no runtime dependencies | Vanilla ES modules. Node is used only for tests and icon generation, with no packages |

### 0.2 Non-goals

- Accounts, real-time sync and social features.
- Push notifications while the app is closed. These would need a push server, which we do not have.
- Health integrations, widgets, checklist or timer habit types, gamification.
- Schedule history. Changing a habit's schedule re-evaluates all past stats, and the editor warns the user about this.

---

## 1. MVP feature list

IDs refer to `research-competitors.md` §4. Every item listed here is in scope for v1.

### 1.1 MUST-HAVE (all of them)

| ID | Feature | Notes |
|---|---|---|
| M1 | Create, edit and delete habits | Name, emoji (a built-in picker of about 120 curated emoji plus free text), one of 10 colors, optional description, optional "why" (N6, which is cheap) |
| M2 | Yes/No habits | `type: 'boolean'` |
| M3 | Numeric habits | Target, unit, step, and a comparison of `atLeast` or `atMost` |
| M4 | Schedules | daily, weekdays and perPeriod (week). The S1 schedules are listed below |
| M5 | Today view | One tap to check off. Numeric habits get a `+step` button and a value sheet. Period habits show progress such as "2/3 this week" |
| M6 | Edit past days | Use the date strip on Today, or tap a calendar cell in Habit detail. Logging future dates is not allowed |
| M7 | Entry states | done, partial, skipped and failed (S13), plus no entry |
| M8 | Current and best streaks that respect the schedule | Rules in section 4 |
| M9 | Month calendar per habit | Each state has its own shape as well as its own color |
| M10 | Stats per habit | Rates over 7, 30 and 90 days and all time, totals, streaks |
| M11 | Archive and delete | Delete asks for confirmation, and the dialog suggests archiving instead |
| M12 | Reorder | Drag handle (pointer events) plus "Move up/down" buttons for keyboard and screen reader users |
| M13 | IndexedDB with versioned migrations | Calls `navigator.storage.persist()` |
| M14 | JSON export and import | The same format as the Drive backup |
| M15 | Dark mode | System, Light or Dark |
| M16 | Responsive, installable PWA that works offline | |

### 1.2 SHOULD-HAVE (selected)

| ID | Feature | In v1? | Notes |
|---|---|---|---|
| S1 | Every N days, X times per month, days of the month | Yes | Schedule kinds `interval`, `perPeriod` (month) and `monthDays` |
| S2 | Year heatmap | Yes | Per habit and in aggregate (Stats tab) |
| S3 | Notes on each entry | Yes | `entry.note`, up to 500 characters |
| S4 | Reminders | Yes, honest version | In-app notifications while the app is open, catch-up when it opens, a badge, and `.ics` calendar export. Section 8 |
| S5 | Time-of-day sections | Yes | `habit.section`: anytime, morning, afternoon or evening. Today has filter chips |
| S6 | Timed habit with stopwatch | No | Use a numeric habit with the unit "min" instead |
| S7 | Strength score | Yes | Section 4.8 |
| S8 | Charts | Yes | Bars by week or month, score line, weekday breakdown. Hand-written SVG |
| S9 | Pause / vacation | Yes | For one habit or for all habits, over a date range |
| S10 | CSV export | Yes | |
| S11 | Custom start of day and first day of week | Yes | `dayStartHour` from 0 to 6; `weekStart` 0 (Sunday) or 1 (Monday) |
| S12 | "Break a habit" | Yes | An `atMost` numeric habit with `autoMeet`, and a "days since last slip" stat |
| S13 | Explicit Failed state | Yes | |
| S14 | Start date | Yes | Schedule history is **not** included (see non-goals) |
| S15 | Keyboard shortcuts and color-blind safety | Yes | Section 11 |
| S16 | Completion feedback and milestones | Yes | CSS animation, `navigator.vibrate` where available, and a toast at streaks of 7, 30, 100 and 365 |

NICE-TO-HAVE items in v1: N5 (count of perfect days on Stats) and N6 (the "why" field). Everything else is deferred.

---

## 2. Architecture

```
┌──────────────── index.html (shell, tab bar) ───────────────┐
│ js/main.js ─ boot: OAuth return → db open → settings → router│
│   ├─ js/router.js (hash routes) → js/views/*.js             │
│   ├─ js/repo.js (domain CRUD, events) → js/db.js (IDB)      │
│   ├─ js/logic/*.js  (PURE: dates, schedule, entries,        │
│   │                  streaks, stats, habits, backup-format, │
│   │                  csv, ics)  ← tested by node:test        │
│   ├─ js/backup/{local,gdrive-auth,gdrive,auto-backup}.js    │
│   ├─ js/reminders.js, js/pwa.js                             │
│   └─ js/ui/{dom,components,charts,format}.js                │
└─────────────────────────────────────────────────────────────┘
sw.js ─ precache shell, cache-first, never touches Google URLs
```

Rules:

1. Modules under `js/logic/` are **pure**. They must not touch `window`, `document`, `indexedDB`, `localStorage`, `fetch`, or the current time (`Date.now()` or `new Date()` without arguments). They take `today` or `now` as parameters, so Node can import and test them.
2. Every date in the domain is a **date key**, a string `"YYYY-MM-DD"` that represents a *logical* local day. Date arithmetic uses UTC internally (`Date.UTC`), which keeps it safe from DST changes.
3. Every timestamp is an ISO string from `new Date().toISOString()`, for example `2026-11-28T09:15:00.123Z`. Timestamps are compared as strings, which works because they all have the same format.
4. IDs come from `crypto.randomUUID()`. Entry IDs are deterministic: `` `${habitId}:${date}` ``.
5. Paths are relative everywhere (`./`) so the app works from a sub-path.
6. `package.json` contains `"type": "module"` and no dependencies, so Node treats the `.js` files as ESM.

---

## 3. Data model

### 3.1 IndexedDB

- `DB_NAME = 'steady'`
- `DB_VERSION = 1` (this is the **schema version**)

| Store | keyPath | Indexes | Contents |
|---|---|---|---|
| `habits` | `id` | `order` (non-unique), `updatedAt` | Habit |
| `entries` | `id` (`habitId:date`) | `habitId`, `date`, `updatedAt` | Entry |
| `pauses` | `id` | `habitId` | Pause (`habitId` is `'*'` for a pause on all habits; IDB cannot index null) |
| `tombstones` | `id` (`store:key`) | `deletedAt` | Deletion markers used by merge |
| `meta` | `key` | — | `{key, value}`: settings, deviceId, drive state, reminder log, pre-restore snapshot |

### 3.2 Records

```js
// Habit
{
  id: 'uuid',
  name: 'Read',                 // 1..60 chars, trimmed
  emoji: '📚',                  // 1..8 chars (grapheme), default '✅'
  color: 'blue',                // one of COLORS (see §12)
  description: '',              // 0..280
  why: '',                      // 0..280 ("I am someone who…")
  type: 'boolean' | 'numeric',
  target: 1,                    // numeric: >0 if atLeast, >=0 if atMost; boolean: always 1
  unit: '',                     // numeric only, 0..16 chars, e.g. 'pages', 'min'
  comparison: 'atLeast' | 'atMost',  // boolean: 'atLeast'
  step: 1,                      // numeric: increment for the + button, >0
  autoMeet: false,              // numeric atMost only: past due days with no entry count as met (value 0)
  schedule: Schedule,           // §3.3
  section: 'anytime' | 'morning' | 'afternoon' | 'evening',
  reminders: [{ id: 'r1', time: '08:00' }],  // 0..3, 'HH:MM' 24h local
  startDate: '2026-11-01',      // date key; no states before it
  archivedAt: null | ISO,       // archived habits stop on the logical day of archivedAt
  order: 0,                     // integer, ascending; gaps allowed
  createdAt: ISO,
  updatedAt: ISO
}

// Entry (one per habit per logical day)
{
  id: 'habitId:2026-11-28',
  habitId: 'uuid',
  date: '2026-11-28',
  value: number | null,         // boolean: 1 = done, null otherwise; numeric: logged amount (>=0) or null
  state: null | 'skip' | 'fail',// explicit overrides; when set, value is ignored for status
  note: '',                     // 0..500
  updatedAt: ISO
}
// An entry with value=null, state=null, note='' is meaningless → delete it instead of storing it.

// Pause
{ id: 'uuid', habitId: 'uuid' | '*', from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' | null /* open-ended */, note: '', updatedAt: ISO }

// Tombstone
{ id: 'habits:uuid', store: 'habits'|'entries'|'pauses', key: 'uuid', deletedAt: ISO }

// meta keys
'settings'        → Settings (below)
'deviceId'        → 'uuid' (created on first boot)
'drive'           → { connected: bool, email: string|null, fileId: string|null,
                      lastRemoteModifiedTime: string|null, lastBackupAt: ISO|null,
                      lastDailySnapshotDate: 'YYYY-MM-DD'|null, needsDecision: bool, lastError: string|null }
'lastChangeAt'    → ISO of the last local data mutation (drives auto-backup + "unsaved" badge)
'remindersFired'  → { date: 'YYYY-MM-DD', keys: ['habitId|r1', ...] }
'preRestore'      → { at: ISO, snapshot: Snapshot } | absent
'installHintDismissedAt' → ISO
```

`Settings`, with defaults:

```js
{
  theme: 'system',           // 'system' | 'light' | 'dark'
  weekStart: 1,              // 0 = Sunday, 1 = Monday
  dayStartHour: 0,           // 0..6
  googleClientId: '',        // '' → fall back to config.DEFAULT_GOOGLE_CLIENT_ID
  autoBackup: true,          // Drive auto-backup when a token is available
  staleBackupHours: 24,      // show "Back up now" banner after this
  remindersEnabled: false,
  celebrate: true,           // animations + milestone toasts (also disabled by prefers-reduced-motion for motion)
  updatedAt: ISO
}
```

### 3.3 Schedule

```js
{ kind: 'daily' }
{ kind: 'weekdays',  days: [1,3,5] }                 // 0=Sun..6=Sat, non-empty, unique, sorted
{ kind: 'interval',  every: 3, anchor: '2026-11-01' } // every 2..365 days; anchor defaults to startDate
{ kind: 'monthDays', days: [1, 15, 31] }             // 1..31, non-empty; see clamping rule §4.2
{ kind: 'perPeriod', times: 3, period: 'week' }      // week: 1..7, month: 1..31
```

Schedules split into two families:

- **Date-based** (`daily`, `weekdays`, `interval`, `monthDays`): an occurrence is one due date.
- **Period-based** (`perPeriod`): an occurrence is one week or calendar month.

### 3.4 Migrations

`db.js` keeps a migration list:

```js
export const MIGRATIONS = [
  /* v1 */ (db, tx) => { /* create all stores + indexes listed in §3.1 */ },
  // /* v2 */ (db, tx) => { ... e.g. tx.objectStore('habits').openCursor() to backfill a field },
];
```

- `onupgradeneeded` runs `MIGRATIONS[v-1]` for every `v` from `oldVersion + 1` to `DB_VERSION`, inside the version-change transaction.
- `onblocked` shows a toast: "Close other Steady tabs to finish updating".
- `onversionchange` closes the connection, so the new version is not blocked.
- **Record-level normalisation** (`logic/habits.js#normalizeHabit`) fills in defaults for missing fields on every read. This means a small change such as a new optional field needs no IDB migration.

The **backup format** is versioned separately (`formatVersion`, section 6). `backup-format.js#migrateBackup` upgrades older files before they are validated.

---

## 4. Completion, status and streak rules (normative)

Notation:
- `today` = `logicalToday(now, dayStartHour)`
- `end` = `min(today, logicalDay(archivedAt))`
- A habit is **evaluated only on dates from `startDate` to `end`**. Dates outside that range have status `out` and are ignored everywhere.

### 4.1 Logical day

`logicalToday(now, h)` is the local calendar date of `now − h hours`.

Example: with `h = 3`, Saturday at 01:30 local time still counts as Friday.

Every date key the UI creates goes through this function, and it is the only place the current time enters the domain.

### 4.2 When is a date due? (date-based schedules)

`isDue(schedule, date)`:

| kind | Due when |
|---|---|
| daily | always |
| weekdays | `weekday(date) ∈ days` |
| interval | `diffDays(anchor, date) ≥ 0 && diffDays(anchor, date) % every === 0` |
| monthDays | `day(date) ∈ days`, **or** `date` is the last day of its month and some `d ∈ days` has `d > daysInMonth`. This is clamping: day 31 falls on the 30th in November and on the 28th or 29th in February. Each date counts once even when several configured days clamp to it |
| perPeriod | never "due" per date. Use periods (section 4.5) |

### 4.3 What one entry means

`entryOutcome(habit, entry)` returns one of `done`, `partial`, `failed`, `skipped` or `none`:

1. No entry → `none`.
2. `state === 'skip'` → `skipped`. `state === 'fail'` → `failed`.
3. Boolean habit: `value >= 1` → `done`, otherwise `none`.
4. Numeric habit with `atLeast`: `value >= target` → `done`. `0 < value < target` → `partial`. `value` is null or 0 → `none`.
5. Numeric habit with `atMost`: `value` is null → `none`. `value <= target` → `done`. `value > target` → `failed`.

The status of a calendar day comes from `dayStatus(habit, date, ctx)`, checked in this order:

1. `date < startDate` or `date > end` → `out`. A date after `today` → `future`.
2. The date is inside a pause, either for this habit or for `'*'` → `paused`. Entries on paused days are kept but treated as neutral, **unless** the outcome is `done`. A done day inside a pause still counts as done.
3. Otherwise apply the entry's outcome:
   - `done` → `done`
   - `skipped` → `skipped`
   - `failed` → `failed`
4. Otherwise, for **date-based** habits:
   - The date is not due: `unscheduled`, or `extra` if a `partial` entry exists. A done entry on a day that is not due is `done`, flagged `extra: true` (see note).
   - The date is due and is `today` with outcome `none` or `partial` → `pending`.
   - The date is due and in the past, with outcome `partial` → `missed` (partial is shown, but counts as a miss).
   - The date is due and in the past, with outcome `none`: if `autoMeet` is on (atMost only), → `done`; otherwise → `missed`.
5. Otherwise, for **period-based** habits: `partial` → `partial`; `none` → `open`. `open` is neutral, because a single day cannot be missed; only a whole period can.

Note: a `done` on a date that is not due, for a date-based habit, counts toward *totals* but **not** toward streaks, rates or score.

### 4.4 Occurrences for date-based schedules

For each due date `d` in `[startDate, end]`, the occurrence status is:

| dayStatus | occurrence |
|---|---|
| done | **met** |
| skipped, paused | **neutral** |
| missed, failed | **missed** |
| pending | **pending** |

A `failed` entry *today* makes today **missed** at once. An explicit fail does not wait for the day to end.

### 4.5 Occurrences for period-based schedules (`times` per week or month)

- **Week periods** start on `weekStart`. **Month periods** are calendar months.
- A period `P = [ps, pe]` is clipped to `[max(ps, startDate), min(pe, archivedEnd)]`. For the current period, the upper bound is still `pe`; future days in it count as available.
- In each clipped period:
  - `doneDays` = days whose outcome is `done`. Each day counts at most once, and paused days that are done still count.
  - `available` = days that are neither `skipped` nor `paused`. Future days in the current period count as available.
  - `required` = `min(times, available)`.
- The period status is:
  - `required === 0` → **neutral**. The whole period was skipped or paused, or the habit started after the period.
  - `doneDays >= required` → **met**. This applies to the current period too, so a period counts as soon as its target is reached.
  - The period contains `today` and is not met → **pending**.
  - Otherwise → **missed**.

### 4.6 Streaks

`occurrences` is the ordered list of occurrence statuses, oldest first.

- **Current streak.**
  - Walk backwards from the newest occurrence.
  - Skip `pending` occurrences (there is at most one, the newest).
  - Skip `neutral` occurrences.
  - Count `met` occurrences.
  - Stop at the first `missed` occurrence.
- **Best streak.** The longest run of `met` occurrences in which neutral occurrences do not break the run and do not add to it. It is always at least the current streak.
- **Unit:**
  - `daily` → "days"
  - `weekdays`, `interval` or `monthDays` → "times", e.g. "12 in a row"
  - `perPeriod` → "weeks" or "months"
- **Skips** bridge a gap but never add to the count. Pending today never breaks a streak.

### 4.7 Worked examples

All dates are in 2026. Weekdays: Sun 1 Nov, Mon 2 Nov, ..., **Sat 28 Nov = today**. `weekStart = 1` (Monday).

1. **Daily, start 1 Nov.**
   - Entries: done on Nov 1–4, skip on Nov 5, done on Nov 6–27, nothing today.
   - Today is pending, so it is ignored. Nov 6–27 gives 22. Nov 5 is neutral. Nov 1–4 gives 4.
   - **Current 26, best 26**, unit days.
   - If today is ticked: 27.
   - If instead Nov 20 had no entry, Nov 20 is missed: **current 7** (Nov 21–27), **best 18** (Nov 1–19, minus the skip).
2. **Daily, today marked `fail`.** Current = 0. The best streak is unchanged.
3. **Weekdays Mon/Wed/Fri, start 2 Nov.**
   - Due dates: 2, 4, 6, 9, 11, 13, 16, 18, 20, 23, 25 and 27 Nov. Today (Saturday) is not due.
   - All done except Nov 11 (no entry): **current 7** (Nov 13 → 27), **best 7**.
   - A done entry on Sunday Nov 15 is an `extra` and has no effect on the streak.
4. **Interval every 3 days, anchor 1 Nov.**
   - Due dates: 1, 4, 7, 10, 13, 16, 19, 22, 25 and 28 Nov.
   - Done on all of them through Nov 25, today not yet done: **current 9**. Today is pending.
5. **monthDays [31].**
   - Due 31 Oct, then **30 Nov** (clamped), 31 Dec and 28 Feb 2027.
   - monthDays [30, 31] in November: due only once, on Nov 30.
6. **3× per week, start Mon 2 Nov.**

   | Week | Entries | Result |
   |---|---|---|
   | Nov 2–8 | done Mon, Wed, Fri | met |
   | Nov 9–15 | done ×2 | missed |
   | Nov 16–22 | done ×3 | met |
   | Nov 23–29 (current) | done ×1 | pending |

   **Current 1 week, best 1.** If this week already had 3 done: current 2.

   If Nov 16–20 (Mon–Fri) were skipped and only Saturday was done: available = 2, required = 2, doneDays = 1 → missed.
7. **3× per week, start Saturday 7 Nov.** The first period is clipped to Nov 7–8, so available = 2 and required = 2.
8. **5× per month, a pause from 1 to 31 Oct.** October is neutral and bridges September to November.
9. **"No soda": atMost 0, unit "cans", autoMeet on, start Nov 1.**
   - Entry on Nov 10 with value 2 → failed.
   - Every other past day has no entry → done.
   - **Current 17** (Nov 11–27; today is pending), **best 17**.
   - "Days since last slip" = `diffDays('2026-11-10', today)` = 18.
10. **Numeric atLeast 20 pages, today value 12** → partial, which counts as pending. If the same happened yesterday, yesterday is missed.

### 4.8 Rates, score and totals

- **Completion rate** over a window `[from, to]`:
  - Count date occurrences whose date is in the window, or period occurrences whose `pe` is in the window. The current period counts only if it is met.
  - `rate = met / (met + missed)`, giving `null` (shown as "—") when the denominator is 0.
  - Neutral and pending occurrences are excluded.
  - Windows: the last 7, 30, 90 and 365 days ending today, and all time.
- **Strength score** (0–100%, similar to Loop):
  - `k = expectedPer30(schedule)`:
    - daily: 30
    - weekdays: 30·n/7
    - interval: 30/every
    - monthDays: n
    - perPeriod week: 30/7
    - perPeriod month: 1
  - `α = 1 − 0.2^(1/max(k,1))`, so 30 days of perfect behaviour gives about 80%.
  - Start with `s = 0`. For each non-pending occurrence, oldest first:
    - met: `s = s·(1−α) + α`
    - missed: `s = s·(1−α)`
    - neutral: unchanged
  - A pending occurrence that is already met (the current period) is processed as met.
  - The result is displayed as `Math.round(s*100)`.
- **Totals:**
  - `completions`: number of `done` days, including extras
  - `skipped`, `failed`
  - `sum`: total value, numeric only
  - `firstDate`
  - `daysSinceLastSlip`: atMost only; days since the last failed day, or since `startDate` if there is none
- **Perfect day** (aggregate): every non-archived date-based habit that is due that day is done or neutral, and at least one is done. Period habits are ignored.
- **Aggregate heatmap level** for a day: `done entries / active habits that day` (habits whose `[startDate, end]` contains the day), bucketed into 0, 1–25%, 26–50%, 51–75% and 76–100%.

### 4.9 Milestones

When a check-off raises the current streak from below `m` to at least `m`, for `m` in [7, 30, 100, 365] with unit days or times, or [4, 12, 52] for weeks and [3, 6, 12] for months, show a celebration toast, unless `celebrate` is off.

---

## 5. Screens and navigation

The design is mobile-first. On narrow screens a bottom tab bar is **fixed** and padded with `env(safe-area-inset-bottom)`. From 900px wide it becomes a left rail. Content has a maximum width of 720px.

Tabs: **Today**, **Habits**, **Stats**, **Settings**. Each is a `<button role="tab">`-style link with an icon and a label.

Routes use the hash. `router.js` ignores any hash that does not start with `#/`, which leaves the OAuth fragment alone.

| Route | View module | Content |
|---|---|---|
| `#/today` and `#/today/2026-11-25` | `views/today.js` | Date strip; habits grouped by section; "Not due today" group (collapsed); banners |
| `#/habits` | `views/habits.js` | Active list with reorder; "Archived" group (collapsed); FAB "New habit" |
| `#/habits/new`, `#/habits/:id/edit` | `views/habit-edit.js` | Editor form |
| `#/habits/:id` | `views/habit-detail.js` | Header (emoji, name, schedule text, why); stat cards; month calendar; year heatmap; charts; notes list; pauses; actions |
| `#/stats` | `views/stats.js` | Aggregate year heatmap; perfect days (this month and all time); table of habits (score, current/best, 30-day rate) |
| `#/settings` | `views/settings.js` | Appearance, week start, day start, reminders, install/storage status, data (export JSON/CSV, import), link to Backup, about/version |
| `#/settings/backup` | `views/backup.js` | Google Drive: Client ID field, setup guide, connect, back up now, restore list, auto-backup toggle, status, disconnect; local export/import |

### 5.1 Today

- **Header:** the date ("Today", "Yesterday" or a weekday and date), and progress such as "4 of 6 done", with an `aria-live` ring.
- **Date strip:** the last 7 logical days ending today, plus a "Pick date" button (`<input type="date">` capped at today). Selecting a date reruns the view for that date, which is how backfilling works.
- **Section filter chips:** All / Morning / Afternoon / Evening / Anytime. Only sections that have habits are shown.
- **The list contains:**
  - Active date-based habits due on the selected date.
  - Active period habits whose period contains the date. They show progress `doneDays/times this week|month`.
  - Habits are ordered by section, then by `order`.
- **"Not due today"** is a collapsed group of date-based habits that are not due. Logging one makes it `extra`.
- **Habit row:** emoji in a colored disc, the name, a subtitle (schedule or progress, streak flame "🔥 12"), and a primary control:
  - **Boolean:** a 44×44 round check button with `aria-pressed`.
    - Tap: none → done (value 1); done → none (the entry is deleted unless it has a note, in which case value = null).
    - If the state is skip or fail, a tap sets done.
  - **Numeric:** a "+step" button (adds `step` and clears skip or fail state) and a value pill showing "12/20 pages". Tapping the pill opens the **Entry sheet**.
  - **Row menu "⋯"** (or a long press of 500ms) opens the Entry sheet:
    - Done / Skip / Fail / Clear as segmented buttons
    - A number input for numeric habits
    - A note textarea
    - Save / Cancel
- **Banners** (at most one of each, dismissible):
  - Install hint: not standalone, not dismissed in the last 14 days.
  - Backup: stale, or a Drive decision is needed.
  - Missed reminders today.
  - Storage not persistent: shown only in a Safari tab on iOS, with the text "Install to keep your data".
- **Empty state:** an illustration made of emoji, plus "Create your first habit" and three template buttons: Drink water (numeric 8 glasses), Read (20 pages), Meditate (boolean daily).

### 5.2 Habit editor

Fields, in order:

1. Name
2. Emoji (picker button)
3. Color swatches (radio group)
4. Type: Yes/No or Number (segmented)
5. For Number: Target, Unit, Goal (At least / At most), Step, and for At most the checkbox "Days without an entry count as success"
6. Schedule kind (select):
   - Every day
   - Specific weekdays: 7 toggle chips, ordered by weekStart
   - Every N days: number input
   - Days of month: a grid of 31 toggles
   - Times per week / Times per month: number input and period select
7. Section
8. Reminders: up to 3 time inputs, with add and remove
9. Start date
10. Description, Why

Validation messages appear inline (`aria-describedby`). Save is disabled while the form is invalid. When editing changes the schedule, type, target or comparison, a note says: "Past days will be re-evaluated with the new settings."

### 5.3 Habit detail

- **Stat cards:** Current streak, Best streak, Score, 30-day rate, Total completions (and Sum for numeric), and Days since last slip (atMost).
- **Month calendar:**
  - Previous/next month buttons.
  - Each cell is a `<button>` with `aria-label` "Tue 3 Nov: done, 12 pages, note".
  - Tapping a cell that is not in the future opens the Entry sheet for that date.
- **Year heatmap:** 53×7 SVG ending today. Cells are clickable and jump the calendar to that month.
- **Charts** (SVG):
  - Bars for the last 12 weeks or months: count of done days, or sum of values for numeric habits
  - Score line over the last 180 days
  - Done rate by weekday
- **Notes list:** entries that have notes, newest first.
- **Pauses:** a list, plus "Add pause" (from and to dates; to can be left empty).
- **Actions:** Edit, Archive/Unarchive, Export reminders (.ics), Delete (confirm dialog).

### 5.4 Stats

- Aggregate year heatmap.
- "Perfect days: N this month · M total".
- A per-habit table sorted by score: emoji+name, score %, current/best, 30-day rate. Each row links to the habit's detail page.
- A global pause control: "Vacation mode" adds a `'*'` pause starting today, with an end date.

---

## 6. Backup file format (JSON, versioned)

```json
{
  "format": "steady-backup",
  "formatVersion": 1,
  "schemaVersion": 1,
  "appVersion": "1.0.0",
  "exportedAt": "2026-11-28T09:15:00.123Z",
  "deviceId": "uuid",
  "counts": { "habits": 6, "entries": 412, "pauses": 1, "tombstones": 3 },
  "data": {
    "habits":     [ /* Habit records, verbatim */ ],
    "entries":    [ /* Entry records; fields equal to default ('' note, null state) MAY be omitted */ ],
    "pauses":     [ /* Pause records */ ],
    "tombstones": [ /* Tombstone records */ ],
    "settings":   { /* Settings minus device-local keys: googleClientId is EXCLUDED */ }
  }
}
```

Validation (`validateBackup`):

- `format` must equal `"steady-backup"`.
- `formatVersion` must be an integer ≤ `FORMAT_VERSION`. A newer file is rejected with "Created by a newer version of Steady; please update".
- Every record is normalised. A record with an invalid type is dropped and counted in `warnings`.
- Entries whose `habitId` is unknown are dropped as orphans.
- The result is `{ ok, errors[], warnings[], backup }`. `backup` is the migrated, normalised object.

The file name for local export is `steady-backup-YYYY-MM-DD.json`. CSV export (`steady-entries-YYYY-MM-DD.csv`) has a header row and one row per entry:

`habit,habit_id,date,status,value,unit,note`

`status` is the result of `entryOutcome`. CSV escaping follows RFC 4180, and the file starts with a UTF-8 BOM so Excel reads it correctly.

---

## 7. Google Drive backup and restore

### 7.1 Auth

- **Scope:** `https://www.googleapis.com/auth/drive.appdata` only.
- **Client ID:** `settings.googleClientId || config.DEFAULT_GOOGLE_CLIENT_ID`. It is checked against `/^[0-9A-Za-z-]+\.apps\.googleusercontent\.com$/`. Without one, the Drive section shows only the setup guide and the Client ID input.
- **Loading GIS lazily:**
  - `loadGis()` injects `<script src="https://accounts.google.com/gsi/client" async>` once and resolves when `google.accounts.oauth2` exists. It times out after 15 seconds with the error "Couldn't reach Google (offline?)".
  - It is called **only** when the Backup view is rendered, or when the "Back up now" banner is shown, and only if a client ID is set and `navigator.onLine`.
  - It is never called at boot. The Drive buttons stay disabled ("Preparing…") until it resolves. This is needed because `requestAccessToken()` must run synchronously inside the tap.
- **Choosing the flow** (`gdrive-auth.js`):
  - On iOS in standalone mode (`isIOS && isStandalone`, using the detection in research §2), use the **redirect flow**.
  - Everywhere else, use the **popup flow**: GIS `initTokenClient({client_id, scope, prompt: '', callback, error_callback})`.
    - On `popup_failed_to_open`, fall back to the redirect flow.
    - On `popup_closed`, reject with the message "Sign-in cancelled".
    - Check `hasGrantedAllScopes`.
- **Redirect flow:**
  - Navigate to `https://accounts.google.com/o/oauth2/v2/auth` with `response_type=token`, `redirect_uri = REDIRECT_URI`, `scope`, `state` (a random UUID kept in `sessionStorage`), `include_granted_scopes=true`, and `login_hint` if the email is known.
  - `prompt=none` is used when `drive.connected` is set ("silent"). On the errors `interaction_required`, `login_required` or `consent_required`, the app retries once interactively, with `prompt=select_account`.
  - The intent (`'connect' | 'backup' | 'restore' | 'delete'`) is saved in `sessionStorage['steady.oauthIntent']` before leaving.
- **`REDIRECT_URI`** = `new URL('./', location.href).href`, i.e. the app's base URL with a trailing slash. It is inside the manifest scope. The Backup view shows it with a Copy button.
- **Return handling** happens in `main.js` before the router starts:
  - `handleRedirectResult(location.hash)` parses the fragment.
  - It removes the fragment with `history.replaceState`.
  - It checks `state` and that the scope was granted.
  - It stores the token, then resumes the intent: `backup` runs `backupNow()`; `restore` opens the restore list (it **never** applies a restore automatically); `delete` opens the "Delete Drive backups" confirmation (never deletes automatically); `connect` shows a toast.
- **Token storage:** `sessionStorage['steady.gtoken'] = {token, exp}`, where `exp = now + (expires_in − 60)s`. It is never written to localStorage or IDB. A 401 from Drive clears it and sets the UI to "Reconnect".
- **Email (optional):** after connecting, try `GET /drive/v3/about?fields=user(emailAddress)`. If it fails, ignore it. If it succeeds, store the email in `meta.drive.email` and use it as `login_hint`. (Not verified for the appdata scope, so the code must tolerate failure.)
- **Disconnect:** `google.accounts.oauth2.revoke(token)` if GIS is loaded, then clear the token and set `drive.connected = false`. Backups on Drive are not deleted. A separate "Delete Drive backups" button lists the backup files and deletes them after confirmation.

### 7.2 Drive files

These live in `appDataFolder`:

- `steady-backup.json`: the main file, upserted on every backup.
- `steady-backup-YYYY-MM-DD.json`: a daily snapshot, created on the first successful backup of each logical day. Only the 7 newest are kept; older ones are deleted with `DELETE /files/{id}`.

REST calls use `fetch` with `Authorization: Bearer`:

| Operation | Request |
|---|---|
| list | `GET https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name contains 'steady-backup' and trashed=false&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc&pageSize=50` |
| create | `POST https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime`, body `multipart/related` with metadata `{name, parents:['appDataFolder'], mimeType:'application/json'}` |
| update | `PATCH https://www.googleapis.com/upload/drive/v3/files/{id}?uploadType=media&fields=id,modifiedTime`, body JSON |
| download | `GET https://www.googleapis.com/drive/v3/files/{id}?alt=media` |
| delete | `DELETE https://www.googleapis.com/drive/v3/files/{id}` |

If the serialized backup is larger than 5 MB, use `uploadType=resumable`: a POST or PATCH with the metadata, read the `Location` header, then PUT the body. This path is not verified in the research and is not exercised in normal use.

### 7.3 Backup algorithm (`backupNow({ reason })`)

This is single-flight: a second call while one is running returns the same promise.

1. Make sure a valid token exists. If none does, throw `NeedsAuth`. The UI calls `backupNow` only after getting a token in a gesture.
2. List the files and find the main one.
3. **Remote changed since this device last synced** (`remote && remote.modifiedTime !== drive.lastRemoteModifiedTime`):
   - **This device has synced with this file before** (`drive.lastRemoteModifiedTime != null`): download, validate, and **merge** into the local data (section 7.5). This is automatic.
   - **First sync on this device, and local data exists** (at least one habit): if `reason === 'manual'`, show a dialog: "A backup from <date> (<n> habits) already exists in Drive." The choices are **Merge (recommended)**, **Replace Drive with this device** and Cancel. If `reason === 'auto'`, set `drive.needsDecision = true` and stop. A banner asks the user to decide.
   - **First sync, no local data:** offer **Restore from Drive** (a replace) instead of uploading.
4. Build the backup from the local snapshot, then upload: PATCH if the file exists, otherwise create. Set `drive.fileId`, `drive.lastRemoteModifiedTime = response.modifiedTime`, `drive.lastBackupAt = now`, and `drive.lastError = null`.
5. If `drive.lastDailySnapshotDate !== today`, create the dated snapshot, delete the older ones, and set `lastDailySnapshotDate`.
6. Emit `backup-status`.

Errors are stored in `drive.lastError` and shown in the Backup view. A 401 → NeedsAuth. A 403 or 429 → "Google is busy, try later". When offline (`!navigator.onLine` or a TypeError from fetch) → "Offline — will retry".

### 7.4 Auto-backup policy

Browsers do not allow a token popup without a gesture, and iOS has no background sync, so auto-backup is **opportunistic**.

- **Trigger:** any data mutation sets `meta.lastChangeAt`. If `settings.autoBackup` is on, `drive.connected` is set and a **valid token is in memory or sessionStorage**, `auto-backup.js` schedules `backupNow({reason:'auto'})`:
  - It is debounced by 30 seconds.
  - At most one auto-backup runs every 5 minutes.
  - It flushes at once on `visibilitychange → hidden` and on `pagehide` (best effort).
- **No token:** nothing happens in the background. Instead:
  - The Today banner "Last backup: 3 days ago · Back up now" appears when `lastChangeAt > lastBackupAt` and `now − lastBackupAt > staleBackupHours`, or when the app has never backed up and has at least one habit.
  - Tapping it does a token request (popup, or redirect on iOS) and then a backup.
- **On app open:** if a valid token survived in sessionStorage (for example after the iOS redirect) and there are unsaved changes, run an auto-backup.
- **Status line** in Backup view and Settings: "Backed up 10:42 · all changes saved" / "Changes not yet backed up" / an error.

### 7.5 Restore and merge semantics

The data being imported comes from Drive or from a local file.

**Before any restore or import**, the current snapshot is saved to `meta.preRestore`. Settings then offers "Undo last restore", which replaces the data with that snapshot, until the next restore.

**Replace:** in a single transaction, clear `habits`, `entries`, `pauses` and `tombstones`, then put every incoming record. Settings are replaced too, but `googleClientId` and device-local meta (deviceId, drive, remindersFired) are kept.

**Merge** (`mergeSnapshots(local, incoming)`, pure):

1. Tombstones: take the union by `id`, keeping the larger `deletedAt`.
2. For each store (`habits`, `entries`, `pauses`), take the union by `id`:
   - The record exists only on one side → keep it.
   - It exists on both sides → keep the one with the greater `updatedAt`. **On a tie, keep the local one.**
3. Apply tombstones: drop any record whose tombstone has `deletedAt >= record.updatedAt`. A newer edit wins over an older delete and resurrects the record.
4. Drop orphan entries and pauses, i.e. those whose habit no longer exists. Pauses for `'*'` are never orphaned.
5. Settings: keep whichever object has the greater `updatedAt`, and always keep the local `googleClientId`.
6. Prune tombstones older than 400 days.
7. Return `{ merged, stats: { added, updated, deleted, unchanged } }`. The UI shows: "Restored: 3 added, 10 updated, 1 removed".

The restore UI:
1. List the Drive files (main and dated), showing their date and size.
2. Pick one, download it, validate it, and show a preview: counts, exported date, whether it came from this device.
3. Choose **Merge** (the default) or **Replace** (red, with a confirmation).

Local import follows the same steps from an `<input type="file" accept=".json,application/json">`.

**Deletion bookkeeping:** `repo.deleteHabit(id)` deletes the habit, its entries and its pauses, and writes a tombstone for each one. `repo.deleteEntry` and `repo.deletePause` also write tombstones.

### 7.6 Setup guide (shown in the Backup view, collapsible, numbered)

1. Open https://console.cloud.google.com/ → create a project (for example "Steady backup").
2. APIs & Services → Library → **Google Drive API** → Enable.
3. Google Auth Platform → Branding: enter an app name and support email. Audience: **External**. Data access → Add scope `.../auth/drive.appdata`.
4. Audience: either add yourself as a **Test user**, or click **Publish app**. `drive.appdata` is non-sensitive, so it needs no verification. In Testing mode, consent expires every 7 days.
5. Clients → Create client → **Web application**.
   - **Authorized JavaScript origins**: `<shown: location.origin>` (Copy button).
   - **Authorized redirect URIs**: `<shown: REDIRECT_URI>` (Copy button). This is needed for iPhone home-screen installs.
6. Copy the Client ID (`….apps.googleusercontent.com`), paste it above, and Save. No client secret is needed. Never paste one.
7. Tap **Connect Google Drive**.

The guide also notes:
- The origin must be HTTPS, or `http://localhost:<port>`.
- Changes can take a few minutes to take effect.
- On iPhone, Google sign-in happens inside the app. Expect to approve again about once an hour when backing up manually.

---

## 8. Reminders (honest)

UI copy in Settings → Reminders:

> "Steady can remind you **while it is open** (or recently opened). Browsers can't wake a web app at a set time without a server, so for reliable alerts when Steady is closed, add your reminders to your calendar with **Export to Calendar (.ics)**. On iPhone, notifications need iOS 16.4+ and Steady installed on the Home Screen."

How it works (`reminders.js`):

- `start()` checks every 20 seconds, and also on `visibilitychange → visible`.
- For each active habit that has reminders, a reminder `r` is **due to fire** when all of these hold:
  - `settings.remindersEnabled` is on.
  - The habit is due today: a date-based habit is due, or a period habit's period is not yet met.
  - Today's status is not done, skipped or paused.
  - The local time is at or after `r.time` and **within 3 hours** after it.
  - `habitId|r.id` is not in `remindersFired` for today.
- When it fires: if `Notification.permission === 'granted'`, use `registration.showNotification(name, {body: '<emoji> Time for <name>', tag: habitId, data: {url: './#/today'}, icon})`. Otherwise show an in-app toast. Then record the reminder as fired.
- `sw.js` handles `notificationclick` by focusing an existing client or opening `data.url`.
- **Catch-up:** when the app opens, reminders whose time has passed today and whose habit is not yet done are listed in a Today banner: "Reminders: Read (08:00), Walk (12:00)".
- **Badge:** `navigator.setAppBadge(n)`, where `n` is the number of due habits not done today. It is cleared when n = 0. Only feature-detected, and updated after every data change and on each tick.
- **Permission:** requested only from the "Enable notifications" button, which runs `Notification.requestPermission()` inside the tap. On iOS in a Safari tab, the button is replaced by "Install Steady to enable notifications".
- **.ics export** (from Settings for all habits, or from Habit detail for one habit):
  - `ics.js#remindersToIcs` creates one `VEVENT` per reminder with:
    - `UID: <habitId>-<reminderId>@steady.local`
    - `DTSTART` in floating local time (`YYYYMMDDTHHMMSS`, no `Z`) on the next due date on or after today
    - `DURATION:PT5M`
    - `RRULE`:
      - daily → `FREQ=DAILY`
      - weekdays → `FREQ=WEEKLY;BYDAY=MO,WE,FR`
      - interval → `FREQ=DAILY;INTERVAL=n`, with DTSTART aligned to the anchor
      - monthDays → `FREQ=MONTHLY;BYMONTHDAY=...`. For days 29–31, a second `VEVENT` (UID suffix `-eom`) with `FREQ=MONTHLY;BYMONTH=<months too short for that day>;BYMONTHDAY=-1` covers the clamping of §4.2. A plain `-1` in every month would fire on days that are not due. Known approximation: in leap years the February alarm falls on the 29th.
      - perPeriod → `FREQ=DAILY`
    - A `VALARM` with `TRIGGER:PT0M`
  - Lines use CRLF and are folded at 75 octets. Text is escaped (`\\ \; \, \n`).
  - The download uses an anchor with `download`. On iOS, the user taps it and the Calendar import sheet opens.
  - Documented limitation: the user re-exports after changing reminders. Stale events have to be removed in the calendar app.

---

## 9. PWA, offline, install, storage

- **`manifest.webmanifest`:**
  ```json
  {"id":"./","name":"Steady – Habit Tracker","short_name":"Steady","start_url":"./?source=pwa","scope":"./","display":"standalone","background_color":"#ffffff","theme_color":"#4f46e5","icons":[{"src":"icons/icon-192.png","sizes":"192x192","type":"image/png"},{"src":"icons/icon-512.png","sizes":"512x512","type":"image/png"},{"src":"icons/icon-maskable-512.png","sizes":"512x512","type":"image/png","purpose":"maskable"},{"src":"icons/icon.svg","sizes":"any","type":"image/svg+xml"}]}
  ```
- **`index.html` head:**
  - viewport with `viewport-fit=cover`
  - two `theme-color` metas (light and dark)
  - `apple-touch-icon` at 180px (opaque)
  - `apple-mobile-web-app-title`
  - `apple-mobile-web-app-status-bar-style=black-translucent`
  - `mobile-web-app-capable`
  - `<meta name="color-scheme" content="light dark">`
  - the CSP below
  - a `<noscript>` message
- **Content Security Policy**, via a meta tag, with no inline scripts allowed:
  ```
  default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: https://*.googleusercontent.com; manifest-src 'self'; base-uri 'self'; form-action 'self'
  ```
- **`sw.js`:** a classic script, with no modules.
  - `const VERSION = '1.0.0'` must equal `config.APP_VERSION`, and a test checks this.
  - `CACHE = 'steady-' + VERSION`.
  - `SHELL` is an explicit list of **every** static file, as relative URLs: `./`, `index.html`, `config.js`, `css/app.css`, all `js/**` files, the manifest and the icons. A test checks that each entry exists on disk.
  - install: `cache.addAll(SHELL)`. It does **not** call `skipWaiting` automatically.
  - activate: delete old `steady-*` caches, then `clients.claim()`.
  - fetch: only same-origin GET requests.
    - Navigations → `caches.match('./index.html')`, falling back to the network.
    - Other requests → cache first, then the network, and successful responses are put into the cache.
    - Cross-origin requests (Google) are never intercepted.
  - `message 'SKIP_WAITING'` → `skipWaiting()`.
  - `notificationclick` as described in section 8.
- **Updates (`pwa.js`):**
  - Register `./sw.js`.
  - When a waiting worker exists, show the toast "Update available · Reload". Reload posts `SKIP_WAITING`, and `controllerchange` reloads the page.
  - Call `registration.update()` on `visibilitychange → visible`, at most once an hour.
- **Install UX:**
  - Chromium: capture `beforeinstallprompt` and show an "Install app" button (Today banner and Settings).
  - iOS (not standalone): a sheet with steps (Share → Add to Home Screen → turn on "Open as Web App" → Add). It warns: "**Data in Safari and in the installed app are separate.** If you've already added habits here, export them (Settings → Export) or back up to Drive first, then restore inside the installed app."
  - macOS Safari: "File → Add to Dock".
  - Firefox: no install. Steady works in the tab.
- **Storage persistence:**
  - Call `ensurePersistence()` after the first habit is created and at every standalone launch.
  - Settings → Storage shows: persisted yes/no, `usage/quota` from `navigator.storage.estimate()`, and installed yes/no.
  - When not persisted and not installed, it explains the risk of eviction and recommends installing and backing up.
- **IndexedDB robustness:**
  - `db.js` wraps requests in promises.
  - On `InvalidStateError` or `UnknownError` (iOS connection dropped after backgrounding), it reopens the connection and retries once.
  - On `QuotaExceededError`, it shows the toast "Storage full — export your data".
  - The database is reopened on `visibilitychange → visible` if it was closed.

---

## 10. File and module layout, with exported APIs

All paths are relative to `habit-app/`. "→" means "returns". Types use the shapes in section 3. `ctx` is a **CalcContext**:

```js
/** @typedef {{ today: string, weekStart: 0|1, entries: Map<string, Entry> /* date → entry for THIS habit */,
 *              pauses: Pause[] /* this habit's + '*' */ }} CalcContext */
```

### 10.1 Root

| File | Purpose / exports |
|---|---|
| `index.html` | App shell: header slot, `<main id="view">`, `<nav class="tabbar">` with 4 tabs, `<div id="toasts" aria-live="polite">`, `<dialog id="sheet">`, `<dialog id="confirm">`. Loads `js/main.js` as `type="module"`, plus `css/app.css` |
| `manifest.webmanifest` | Section 9 |
| `sw.js` | Section 9 |
| `config.js` | `export const APP_VERSION = '1.0.0'; export const DEFAULT_GOOGLE_CLIENT_ID = ''; export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata'; export const BACKUP_FILE = 'steady-backup.json'; export const DAILY_SNAPSHOTS_KEEP = 7;` |
| `package.json` | `{"name":"steady","private":true,"type":"module","scripts":{"test":"node --test tests/","icons":"node tools/make-icons.mjs","serve":"python3 -m http.server 8080"}}`, with no dependencies |
| `README.md` | What Steady is; how to run it (`python3 -m http.server`, or any static host); how to deploy (GitHub Pages, Netlify); Drive setup (a link to the guide); how to run tests; privacy statement |
| `css/app.css` | Design tokens and all styles (section 12) |
| `icons/icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon-180.png` | Generated by `tools/make-icons.mjs` and committed |
| `tools/make-icons.mjs` | Node script with no dependencies (uses `node:zlib` and `node:fs`). Draws an indigo rounded square with a white check mark into an RGBA buffer, writes PNG files (CRC32 and IHDR/IDAT/IEND chunks), and writes `icon.svg`. The maskable icon uses a 20% safe zone. The apple-touch icon is opaque |
| `tests/logic.test.mjs` | Section 14 |

### 10.2 `js/logic/` (pure, imported by tests)

**`dates.js`**
```js
export function toKey(y, m /*1-12*/, d)            // → 'YYYY-MM-DD'
export function keyFromLocalDate(date /*Date*/)     // local components → key
export function parseKey(key)                       // → {y, m, d}; throws on invalid
export function isValidKey(key)                     // → boolean
export function addDays(key, n)                     // → key
export function diffDays(a, b)                      // → integer b − a
export function compareKeys(a, b)                   // → -1|0|1
export function minKey(a, b), maxKey(a, b)
export function weekday(key)                        // → 0..6 (0 = Sunday)
export function daysInMonth(y, m)
export function startOfWeek(key, weekStart)        // → key
export function endOfWeek(key, weekStart)
export function startOfMonth(key), endOfMonth(key)
export function rangeKeys(from, to)                 // → key[] inclusive; [] if from > to
export function logicalToday(now /*Date*/, dayStartHour) // → key
export function logicalDayOfIso(iso, dayStartHour)  // → key (for archivedAt)
export function monthKey(key)                       // → 'YYYY-MM'
```

**`schedule.js`**
```js
export const SCHEDULE_KINDS = ['daily','weekdays','interval','monthDays','perPeriod']
export function validateSchedule(schedule)            // → string[] errors (empty = ok)
export function normalizeSchedule(schedule, startDate)// → schedule with sorted/unique days, default anchor
export function isPeriodic(schedule)                  // → boolean
export function isDue(schedule, key)                  // → boolean (false for perPeriod)
export function periodBounds(schedule, key, weekStart)// → {start, end} (perPeriod only)
export function dueDatesBetween(schedule, from, to)   // → key[] (date-based only)
export function nextDueDate(schedule, fromKey)        // → key|null (searches ≤ 400 days; perPeriod → fromKey)
export function expectedPer30(schedule)               // → number (§4.8)
export function describeSchedule(schedule, weekStart) // → 'Every day' | 'Mon, Wed, Fri' | 'Every 3 days' | 'On the 1st, 15th' | '3× a week'
```

**`habits.js`**
```js
export const COLORS = ['indigo','blue','teal','green','lime','amber','orange','red','pink','purple']
export const SECTIONS = ['anytime','morning','afternoon','evening']
export function newHabit(partial, { now /*ISO*/, today, id }) // → Habit with defaults
export function normalizeHabit(raw)                   // → Habit (fills defaults, coerces types); null if unusable
export function validateHabit(habit)                  // → { [field]: message }   (empty = valid)
export function habitEnd(habit, today, dayStartHour)  // → key  min(today, archived day)
export function isActive(habit)                       // → !archivedAt
export function sortHabits(habits)                    // → by section order then .order then name
export const TEMPLATES                                 // 3 starter habit partials
```

**`entries.js`**
```js
export function entryId(habitId, date)                // → 'habitId:date'
export function normalizeEntry(raw)                   // → Entry|null
export function isEmptyEntry(e)                       // value null, state null, note ''
export function entryOutcome(habit, entry)            // → 'done'|'partial'|'failed'|'skipped'|'none' (§4.3)
export function toggleBoolean(habit, entry, date, now)// → Entry|null  (null = delete)
export function incrementEntry(habit, entry, date, delta, now) // → Entry (clears state; value floor 0)
export function setEntry(habit, entry, date, { state, value, note }, now) // → Entry|null
export function indexByDate(entries)                  // → Map<date, Entry>
export function isPaused(pauses, habitId, key)        // → boolean
```

**`streaks.js`**
```js
export function dayStatus(habit, key, ctx)
  // → 'out'|'future'|'paused'|'done'|'skipped'|'failed'|'partial'|'missed'|'pending'|'unscheduled'|'open'
  //   (+ for done: {extra:boolean} via dayInfo)
export function dayInfo(habit, key, ctx)              // → { status, extra, value, note, outcome }
export function occurrences(habit, ctx)
  // → [{ start, end, status: 'met'|'missed'|'neutral'|'pending', doneDays?, required? }]  oldest first
export function currentStreak(occs)                   // → number
export function bestStreak(occs)                      // → { count, start, end } (start/end null if 0)
export function streakUnit(schedule)                  // → 'days'|'times'|'weeks'|'months'
export function computeStreaks(habit, ctx)            // → { current, best, unit }
export function periodProgress(habit, key, ctx)       // → { doneDays, times, required, start, end, status } (perPeriod)
export function crossedMilestone(prev, next, unit)    // → number|null
```

**`stats.js`**
```js
export function completionRate(occs, from, to)        // → { met, missed, rate: number|null }
export function rateWindows(habit, ctx)               // → { d7, d30, d90, d365, all } each {met, missed, rate}
export function strengthScore(habit, occs)            // → 0..1
export function scoreSeries(habit, occs, from)        // → [{ key, score }]
export function totals(habit, ctx)                    // → { completions, skipped, failed, sum, firstDate, daysSinceLastSlip|null }
export function weekdayBreakdown(habit, ctx)          // → 7×{ met, missed, rate } indexed by weekday (date-based via occurrences; perPeriod via done days / 'open' days)
export function periodBars(habit, ctx, 'week'|'month', count) // → [{ start, end, label, value }] value = done days or sum
export function monthGrid(habit, ctx, y, m, weekStart)// → { weeks: (cell|null)[][] } cell = { key, ...dayInfo }
export function yearGrid(endKey, weekStart, valueFn)  // → 53 columns × 7 cells { key, value } (generic, used for habit + aggregate)
export function aggregateDay(habits, ctxById, key)    // → { active, done, level 0..4, perfect: boolean }
export function perfectDays(habits, ctxById, from, to)// → number
export function buildCtx(habit, allEntries, allPauses, today, weekStart) // → CalcContext
```

**`backup-format.js`**
```js
export const FORMAT_ID = 'steady-backup', FORMAT_VERSION = 1
export function buildBackup(snapshot, { appVersion, schemaVersion, deviceId, now }) // → backup object (§6)
export function migrateBackup(obj)                    // → obj at FORMAT_VERSION (throws if newer)
export function validateBackup(obj)                   // → { ok, errors, warnings, backup }
export function mergeSnapshots(local, incoming, { now }) // → { merged: Snapshot, stats } (§7.5)
export function pruneTombstones(tombstones, now, days = 400)
export function summarize(backup)                     // → { habits, entries, pauses, exportedAt, deviceId }
/** @typedef {{habits: Habit[], entries: Entry[], pauses: Pause[], tombstones: Tombstone[], settings: Settings}} Snapshot */
```

**`csv.js`**: `export function csvEscape(v)`, `export function entriesToCsv(habits, entries)` → string with BOM.

**`ics.js`**: `export function icsEscape(text)`, `export function foldLine(line)`, `export function buildRRule(schedule)`, `export function remindersToIcs(habits, { today, nowIso })` → string, or `''` if there are no reminders.

### 10.3 `js/` (browser)

**`events.js`**: a tiny bus. `on(type, fn) → off`, `emit(type, detail)`. Event types: `data-changed` `{stores: string[]}`, `settings-changed` `{settings}`, `backup-status` `{drive}`, `route` `{route}`.

**`db.js`**
```js
export const DB_NAME = 'steady', DB_VERSION = 1, STORES = ['habits','entries','pauses','tombstones','meta']
export const MIGRATIONS
export async function openDB()                         // → IDBDatabase (cached; reopens if closed)
export async function get(store, key)
export async function getAll(store, { index, query } = {})
export async function put(store, value)
export async function putMany(store, values)
export async function del(store, key)
export async function clear(store)
export async function count(store)
export async function tx(storeNames, mode, fn /* (stores: {[name]: IDBObjectStore}) => any */) // single transaction; resolves on complete
```

**`repo.js`**: all writes set `updatedAt`, write tombstones on delete, update `meta.lastChangeAt`, and emit `data-changed`.
```js
export async function init()                           // open DB, ensure deviceId + settings
export async function getSettings() / saveSettings(patch) // merge + updatedAt; emits settings-changed
export async function getMeta(key) / setMeta(key, value)
export async function listHabits({ includeArchived = true } = {}) // normalized, sorted
export async function getHabit(id)
export async function saveHabit(habit)                 // create or update; new habits get order = max+1
export async function archiveHabit(id, archived)
export async function deleteHabit(id)                  // cascade + tombstones
export async function reorderHabits(idsInOrder)        // rewrites .order = index
export async function listEntries({ habitId, from, to } = {})
export async function getEntry(habitId, date)
export async function saveEntry(entryOrNull, { habitId, date }) // null/empty → delete (+ tombstone)
export async function listPauses() / savePause(p) / deletePause(id)
export async function loadAll()                        // → { habits, entries, pauses, settings } for views
export async function exportSnapshot()                 // → Snapshot (settings without googleClientId)
export async function replaceAll(snapshot)             // §7.5 replace, single tx; keeps device meta + clientId
export async function applyMerge(incoming)             // runs mergeSnapshots, writes result in one tx → stats
export async function savePreRestore() / undoRestore()
```

**`router.js`**: `export function start(routes, outlet)`, `export function navigate(path)`, `export function current()` → `{ name, params, path }`. A route table entry looks like `{ pattern: '#/habits/:id', view: () => import('./views/habit-detail.js') }`. Each view module exports `render(outlet, params, app)`, which returns a cleanup function or nothing, plus `export const title`. The router re-renders the current view on `data-changed` and keeps the scroll position, and it moves focus to the view's `h1` after navigation.

**`main.js`**: the boot sequence:
1. Apply the theme from a quick localStorage mirror to avoid a flash.
2. `gdriveAuth.handleRedirectResult()`.
3. `repo.init()`.
4. Apply settings.
5. `pwa.init()`.
6. `reminders.start()`.
7. `autoBackup.start()`.
8. Start the router.
9. Resume the OAuth intent.
10. Bind global keyboard shortcuts.

It builds the `app` object `{ repo, events, navigate, toast, sheet, confirm, settings }`.

**`pwa.js`**
```js
export const isIOS, isStandalone                        // computed once (research §2)
export function init()                                  // register SW, update flow, beforeinstallprompt capture
export function canPromptInstall() / promptInstall()
export async function ensurePersistence()               // → boolean
export async function storageInfo()                     // → { persisted, usage, quota, installed }
export function setBadge(n)
```

**`reminders.js`**: `export function start()`, `export function stop()`, `export async function requestPermission()` → `'granted'|'denied'|'default'|'unsupported'`, `export function permissionState()`, `export async function missedToday()` → `[{habit, time}]`, `export function downloadIcs(habits)`.

**`backup/local.js`**: `export async function exportJson()` (download or share the file), `export async function exportCsv()`, `export async function readBackupFile(file)` → validate result, `export function downloadBlob(blob, filename)`.

**`backup/gdrive-auth.js`**
```js
export function getClientId(settings)                   // settings || config default, '' if none
export function isValidClientId(id)
export function redirectUri()                           // new URL('./', location.href).href
export function loadGis()                               // → Promise (lazy, single)
export function isGisReady()
export function hasValidToken() / getToken()
export function requestTokenInGesture({ intent })       // MUST be called synchronously in a click handler;
                                                        // popup (GIS) or redirect (iOS standalone / popup failure) → Promise<token>
export function startRedirect({ intent, silent })
export function handleRedirectResult()                  // → { intent }|{ error }|null ; strips fragment
export function consumeIntent()                         // → 'connect'|'backup'|'restore'|'delete'|null
export async function revoke()
export class NeedsAuthError extends Error {}
```

**`backup/gdrive.js`**: `listBackups()` → `[{id, name, modifiedTime, size}]`, `findMain()`, `createFile(name, json)`, `updateFile(id, json)`, `download(id)` → object, `deleteFile(id)`, `fetchEmail()`, `backupNow({ reason })`, `restoreFrom(fileId, mode /*'merge'|'replace'*/)` → stats, `deleteAllBackups()`.

**`backup/auto-backup.js`**: `start()`, `schedule()`, `flush()`, `status()` → `{ state: 'saved'|'pending'|'error'|'off'|'needs-auth', lastBackupAt, error }`, `isStale(settings, drive, lastChangeAt, now)`. The last one is pure-ish: it takes `now` as a parameter.

**`ui/dom.js`**: `h(tag, attrs, ...children)` (escapes text, attaches `on*` handlers, sets `aria-*`), `clear(el)`, `$(sel, root)`, `$$(sel, root)`, `svg(tag, attrs, ...children)`. **No `innerHTML` with user data, ever.**

**`ui/components.js`**: `toast(msg, {action, timeout})`, `openSheet({title, content, actions}) → Promise`, `confirmDialog({title, body, confirmText, danger}) → Promise<boolean>`, `emojiPicker(current) → Promise<string|null>`, `colorSwatches(name, value)`, `segmented(name, options, value)`, `entrySheet(habit, date, entry) → Promise<{state, value, note}|null>`, `banner({text, action, onDismiss})`, `celebrate(el)`, `icon(name)` (inline SVG icons: today, list, chart, gear, check, x, skip, plus, more, drag, chevron, flame, pause, bell, cloud).

**`ui/charts.js`**: `monthCalendar(grid, {onPick, color})`, `yearHeatmap(grid, {color, label, onPick})`, `barChart(bars, {color, unit})`, `lineChart(series, {color})`, `weekdayChart(rows, weekStart)`. All return SVG or DOM with `role="img"` and an `aria-label` summary, plus a visually hidden data table for screen readers.

**`ui/format.js`**: `formatDateLabel(key, today)` (Today/Yesterday/"Tue 3 Nov" via `Intl.DateTimeFormat`), `formatNumber(n)`, `formatRelative(iso, now)` ("3 days ago"), `formatPercent(r)`, `pluralUnit(n, unit)`.

**Views** (`js/views/*.js`): `today.js`, `habits.js`, `habit-edit.js`, `habit-detail.js`, `stats.js`, `settings.js`, `backup.js`. Each exports `title` and `render(outlet, params, app)`.

---

## 11. Accessibility

- Semantic HTML. Each view has one `h1`. Navigation is a `<nav aria-label="Main">`, and the current tab has `aria-current="page"`.
- Every interactive target is at least 44×44 CSS px. Focus is visible (`:focus-visible` outline with at least 3:1 contrast).
- Check buttons use `aria-pressed` and an `aria-label` such as "Mark Read done for Today". Numeric `+` buttons say "Add 1 page to Read".
- **States are never shown by color alone.** Each state has a glyph or pattern:

  | State | Look |
  |---|---|
  | done | filled ✓ |
  | partial | half fill with a ◐ glyph |
  | skipped | hatched with "–" |
  | failed | ✕ |
  | missed | outlined with a small dot |
  | paused | "‖" |
  | pending | dashed outline |

  A legend is shown under the calendar.
- Text and UI contrast meets WCAG 2.2 AA in both themes. Habit colors are tuned for each theme.
- Dialogs use `<dialog>` with `showModal()`, which provides the focus trap. Esc closes them, and focus returns to the control that opened them.
- Toasts use `role="status"`. Errors use `role="alert"`.
- Reorder: besides dragging, each row in edit mode has "Move up/down" buttons, and Alt+↑/↓ works on a focused row. Each move is announced: "Read moved to position 2 of 6".
- **Keyboard shortcuts** (ignored while typing in an input):

  | Key | Action |
  |---|---|
  | 1–4 | Switch tab |
  | `n` | New habit |
  | `j` / `k` | Move focus between Today rows |
  | Space / Enter | Toggle |
  | `+` | Increment |
  | `s` | Skip |
  | `f` | Fail |
  | `e` | Open the entry sheet |
  | `[` / `]` | Previous / next day |
  | `?` | Shortcuts help |

- `prefers-reduced-motion: reduce` turns off the check animation and the confetti. Vibration only happens when `celebrate` is on.
- Text sizes use rem and respect browser zoom and Dynamic Type (`font: -apple-system-body` on iOS for body text). The layout works at 200% zoom and at 320px width.
- `lang="en"`. All strings live in each view module, collected in a `STRINGS` object, so they can be translated later.

---

## 12. Visual design and dark mode

- **Tokens and components** follow the "Liquid Glass" design system in `docs/DESIGN.md` (§2 tokens, with the legacy names `--bg`, `--surface`, `--text`, `--accent`, … kept as aliases). Habit colors `--c-indigo` … `--c-purple` each have a `-soft` variant.
- **Theme selection:**
  - `html[data-theme="dark"]` and `html[data-theme="light"]` set the tokens explicitly.
  - `@media (prefers-color-scheme: dark) { html:not([data-theme="light"]) { …dark tokens… } }` handles the "system" setting.
  - `main.js` sets `data-theme` only when the setting is not "system". It also updates the `theme-color` meta content to `--bg`.
  - The theme is mirrored into `localStorage['steady.theme']` so the first paint has the right colors. This is a convenience only.
- **Typography:** the system font stack (`-apple-system, BlinkMacSystemFont, system-ui, "Helvetica Neue", "Segoe UI", Roboto, Arial, sans-serif`), with `-apple-system-body` on `html` so rem sizes follow Dynamic Type. Numbers use `font-variant-numeric: tabular-nums`.
- **Layout:**
  - `body` gets `min-height: 100dvh`.
  - The header pads with `--sat`, and the tab bar pads with `max(8px, var(--sab))`.
  - The content gets bottom padding equal to the tab bar height plus `--sab`.
- **Motion:** spring easings (DESIGN.md §2.1, §6): the check-in pops 0.82 → 1 on a bouncy spring with a drawn checkmark and a progress arc; the tab pill slides with a squish; the large title collapses into an inline nav-bar title. Celebration is a CSS-only burst of emoji particles (5 spans). Both are disabled under reduced motion.

---

## 13. Error handling and edge cases

- **Clock or timezone changes:** everything is keyed by logical date, so travelling only changes what "today" means.
- **Changing `dayStartHour` or `weekStart`:** recalculation is immediate, because nothing is cached in the database.
- **Clamping:** `startDate` cannot be after today, and a future start date is treated as `out` until it arrives. Entries before `startDate` are kept but ignored. If the editor moves `startDate` later than existing entries, it warns.
- **Numeric input:** finite and ≥ 0, with at most 2 decimal places stored. Increments never go below 0.
- **Very large histories:** calculations are O(days) per habit. Views compute stats only for the habits they show. The Stats tab computes lazily in an idle callback per row.
- **Multiple tabs:** `BroadcastChannel('steady')` posts `data-changed`, and other tabs re-render.
- **Import of a malformed file:** show the errors and change nothing.

---

## 14. Test plan

### 14.1 Automated: `tests/logic.test.mjs`

Run it with `node --test tests/` (Node ≥ 18; uses `node:test` and `node:assert/strict`, with no dependencies). It imports only `../js/logic/*.js` and `../config.js`, and reads `../sw.js` as text. Fixtures are built with a helper:
`H(partial)` → `normalizeHabit({id:'h1', startDate:'2026-11-01', ...partial})`, and `ctx(entries, {today:'2026-11-28', weekStart:1, pauses:[]})`.

Required cases (each one is a `test()` or `describe()` block):

1. **dates**
   - `addDays` across month, year and leap boundaries (`2028-02-28 + 1 = 2028-02-29`)
   - `diffDays` around the DST weeks (`2026-03-29`, `2026-10-25`, `2026-03-08`, `2026-11-01`) all give exact integers
   - `weekday('2026-11-28') === 6`
   - `startOfWeek('2026-11-28', 1) === '2026-11-23'`, and with weekStart 0 it is `'2026-11-22'`
   - `logicalToday(new Date(2026,10,28,1,30), 3) === '2026-11-27'`
   - `daysInMonth(2026, 2) === 28`
   - `parseKey` throws on `'2026-13-01'`
2. **schedule**
   - `isDue` for each kind
   - Interval anchor arithmetic, including negative offsets → false
   - monthDays clamping: `[31]` is due on `2026-11-30` and `2027-02-28`, `[30,31]` gives a single date in Nov
   - `dueDatesBetween` counts
   - `nextDueDate`
   - `validateSchedule` rejects an empty weekdays list, `every: 1`, `times: 8` per week and `days: [0]`
   - `describeSchedule` strings
3. **entryOutcome**: boolean, atLeast (none, partial, done), atMost (done at the boundary `value === target`, failed above it), skip and fail overrides.
4. **dayStatus**:
   - pending today
   - missed in the past
   - unscheduled
   - extra done on a non-due day
   - paused (habit pause and `'*'` pause, an open-ended pause)
   - out before `startDate` and after `archivedAt`
   - autoMeet
5. **Streaks: all 10 worked examples in §4.7**, asserted exactly (current, best, unit).
6. **Streak extras:**
   - A skip in the middle bridges the gap but does not add to the count.
   - Consecutive skips at the start.
   - Best ≥ current.
   - A habit with no occurrences → 0/0.
   - Archived habit: the streak ends at the archive day.
   - Changing `weekStart` alters week periods.
7. **periodProgress:** the current week shows `doneDays` and `required` correctly with skips and clipping at the start date.
8. **Rates:**
   - Neutral and pending are excluded.
   - A current period counts only when met.
   - `rate: null` when there is no data.
   - The window boundaries are inclusive.
9. **Score:**
   - 30 perfect days on a daily habit → 0.79–0.81.
   - 0 for all misses.
   - Skips leave it unchanged.
   - Monotone increase over met occurrences.
   - A weekly perPeriod habit with ~4 met periods gives ≈ 0.8.
10. **Totals:** completions include extras; `sum`; `daysSinceLastSlip`.
11. **Aggregate:** `perfectDays` and `aggregateDay` levels.
12. **Entries helpers:**
    - `toggleBoolean` none → done → null.
    - `toggleBoolean` keeps a note (value null instead of deletion).
    - `incrementEntry` clears skip and never goes below 0.
    - `setEntry` with an empty result → null.
13. **Backup format:**
    - A `buildBackup` → JSON → `validateBackup` round trip.
    - Rejects the wrong `format` and a newer `formatVersion`.
    - Drops orphan entries and reports a warning.
    - `googleClientId` is never present in the output.
14. **Merge:**
    - Newer `updatedAt` wins on both sides.
    - A tie keeps the local record.
    - A tombstone deletes an older record.
    - A newer edit beats an older tombstone.
    - Union of records that exist on one side only.
    - Orphan cleanup after a habit tombstone.
    - Settings with the newer `updatedAt` win and the local clientId is preserved.
    - Stats counts are correct.
    - Merge is idempotent: merging the same input twice gives the same result.
    - Tombstones are pruned after 400 days.
15. **CSV:** escaping of commas, quotes and newlines; the BOM is present; the header is correct.
16. **ICS:**
    - `buildRRule` for each kind, and the month-end clamp rule for day 31 (`BYMONTH=2,4,6,9,11;BYMONTHDAY=-1`).
    - CRLF line endings.
    - Lines are at most 75 octets after folding, including for multi-byte emoji.
    - Escaping.
    - A habit without reminders → no VEVENT.
17. **Habits:** `validateHabit` messages; `normalizeHabit` fills defaults and coerces bad types; `sortHabits` order.
18. **Packaging guard:**
    - Parse `SHELL` and `VERSION` out of `sw.js` with a regex.
    - Assert `VERSION === APP_VERSION`.
    - Assert every SHELL path except `./` exists (`fs.existsSync`).
    - Assert every `.js` file under `js/` is listed in SHELL.

### 14.2 Manual QA checklist (on a real iPhone, desktop Chrome, desktop Safari, Firefox and Android Chrome)

1. First load online → reload offline (DevTools offline or airplane mode): the app works fully.
2. iPhone: Safari → Share → Add to Home Screen → open. Check the standalone mode, that there is no layout under the notch or home indicator, and that the install banner is hidden.
3. Create one habit of each schedule kind. Check them off, backfill yesterday, skip, fail, add a note. Verify the streaks match §4.7-style expectations.
4. Reorder by drag and by keyboard. Archive and unarchive. Delete.
5. Change the theme. Change `dayStartHour` to 4 and check off at 01:00: it counts for yesterday.
6. Export JSON → clear site data → import (Replace) → the data is identical. Then import with Merge → no duplicates.
7. Drive on desktop: enter a Client ID → Connect (popup) → Back up → check the status. Make an edit, wait 30 seconds, and see that it auto-saved. Restore Merge and Replace. Undo restore.
8. Drive in iPhone standalone: Connect → redirect to Google → return to the app with the intent resumed. Back up. After an hour → "Back up now" → a silent redirect.
9. Second device: Connect → the "A backup exists" dialog → Merge. Edit on both devices → back up on both → they converge.
10. Reminders: enable notifications (Chrome desktop, iPhone installed). A reminder 1 minute ahead fires while the app is open. Close and reopen the app → the catch-up banner appears. Export the `.ics` → it imports into Calendar with an alarm.
11. Turn on VoiceOver or NVDA and complete a Today check-off and a calendar backfill. Run Lighthouse PWA and accessibility audits (≥ 95 accessibility).
12. Release a new version (bump `VERSION` and `APP_VERSION`) → the "Update available" toast appears → reload → the new version is running.

---

## 15. Build order (suggested)

1. `config.js`, `package.json`, `js/logic/*`, then `tests/logic.test.mjs`. Get the tests green.
2. `db.js`, `repo.js`, `events.js`.
3. `ui/*`, `router.js`, `main.js`, `index.html`, `css/app.css`.
4. Views: Today → Habit editor → Habit detail → Habits → Stats → Settings.
5. `backup/local.js`, then `backup/gdrive-auth.js`, `backup/gdrive.js`, `backup/auto-backup.js` and `views/backup.js`.
6. `reminders.js`, `pwa.js`, `sw.js`, the manifest, `tools/make-icons.mjs` and the icons.
7. README and the manual QA pass.

---

## 16. Files the build must produce

```
habit-app/
├── index.html
├── manifest.webmanifest
├── sw.js
├── config.js
├── package.json
├── README.md
├── css/app.css
├── icons/icon.svg
├── icons/icon-192.png
├── icons/icon-512.png
├── icons/icon-maskable-512.png
├── icons/apple-touch-icon-180.png
├── tools/make-icons.mjs
├── js/main.js
├── js/router.js
├── js/events.js
├── js/db.js
├── js/repo.js
├── js/pwa.js
├── js/reminders.js
├── js/logic/dates.js
├── js/logic/schedule.js
├── js/logic/habits.js
├── js/logic/entries.js
├── js/logic/streaks.js
├── js/logic/stats.js
├── js/logic/backup-format.js
├── js/logic/csv.js
├── js/logic/ics.js
├── js/backup/local.js
├── js/backup/gdrive-auth.js
├── js/backup/gdrive.js
├── js/backup/auto-backup.js
├── js/ui/dom.js
├── js/ui/components.js
├── js/ui/charts.js
├── js/ui/format.js
├── js/views/today.js
├── js/views/habits.js
├── js/views/habit-edit.js
├── js/views/habit-detail.js
├── js/views/stats.js
├── js/views/settings.js
├── js/views/backup.js
├── tests/logic.test.mjs
└── docs/ (SPEC.md, research-*.md — already present)
```
