# Habit Tracker Competitive Research Report
*For: single-user, offline, local-only web app. Research date: 2026-11-28.*

> **Confidence note.** Feature claims come from official sites, App Store listings, help centers, changelogs and reviews (sources at the end). Items marked **(unverified)** come from general product knowledge and were not confirmed by a source this session. Check them before relying on them. Store listings change often, and pricing especially varies by region.

---

## 1. Per-App Key Features

### 1.1 Habitica (web, iOS, Android; open source)
- **Model:** A role-playing game wrapped around three task types:
  - **Habits:** Counters with +/− buttons. A habit can be positive, negative or both. There is no schedule. Counters can reset daily, weekly or monthly **(unverified)**.
  - **Dailies:** Recurring tasks you schedule in advance. Missing one costs health (HP). Schedules can be daily, weekly on chosen weekdays, monthly, yearly, or every N days/weeks **(unverified)**.
  - **To-Dos:** One-time tasks. They can have checklists and do not damage health.
- **Streaks:** Each Daily has its own consecutive-days counter. Missing a Daily that is due resets its streak to 0. A Daily that is not due that day does not affect the streak.
- **Skips/freezes:**
  - "Rest in the Inn" pauses damage from missed Dailies, for example during illness or vacation.
  - A "Pause Damage" setting does the same.
  - To pause only some Dailies, you can set their Start Date into the future.
  - Whether these protect streaks as well as health is not documented. Users believe streaks are kept while resting **(unverified)**.
- **Custom Day Start:** The day boundary can be set to something other than midnight (e.g., 3 AM). This matters for night owls.
- **Other features:**
  - Difficulty per task, tags, checklists inside Dailies and To-Dos, notes per task
  - Reminders, widgets, dark/light mode
  - Data export as CSV/JSON/XML from the website **(unverified)**
  - Parties, quests and guilds (social)
- **Pricing:** The core is free with no limit on tasks. A subscription pays for cosmetics.
- **Takeaway:** Good ideas worth borrowing: a custom day start, scheduled-day-only streaks, and a vacation pause. The game layer is outside our scope.

### 1.2 Streaks (iOS, macOS, watchOS, visionOS)
- **Limit:** Up to 24 tasks.
- **Habit types:**
  - Regular check-off
  - **Negative tasks:** for breaking a habit
  - **Timed tasks:** use a built-in timer, which shows on the Lock Screen
  - **Health tasks:** complete themselves from Apple Health data such as steps or mindful minutes
  - Repeated completions per day (e.g., drink water 8×) **(unverified)**
- **Schedules:**
  - Every day, specific weekdays, or a set number of days per week
  - Specific days of the month (reported)
- **Streak rules:**
  - Missing a required day resets the streak to 0. Days the schedule does not require do not break it.
  - **"2-Day Rule":** One miss is allowed. Missing two or more days in a row breaks the streak. The app shows a "2" indicator after an allowed miss.
  - A reviewer complained that non-daily habits still appear on days they are not scheduled, which was confusing.
- **Stats:** Current and best streak, completion rates, and completions by day of week and by time of day.
- **Other features:**
  - A note per task per day
  - 600+ icons and 78 color themes, with a theme per page
  - Reminders, widgets, Siri/Shortcuts
  - iCloud sync and task sharing
  - Export to CSV **(unverified)**
- **Pricing:** One-time purchase **(unverified)**.
- **Takeaway:** A focused design built around streaks. Its forgiving "2-Day Rule" is worth considering as an optional per-habit setting.

### 1.3 Loop Habit Tracker (Android; open source, GPLv3)
- **Philosophy:** Free with no ads, no in-app purchases and no account. Works fully **offline**. This is the closest match to our product.
- **Habit types:**
  - **Yes/No**
  - **Measurable:** A numeric value with a unit and a target. v2.1 added "at-most" targets, e.g., "≤ 2 coffees", alongside the default "at-least".
  - Officially it tracks positive habits only. A negative habit can be modeled with an at-most measurable habit.
- **Schedules:** Daily, or flexible frequencies such as "3 times per week" or "every other day". Internally a frequency is "X times per Y days" **(partly unverified)**.
- **Habit Score:** The headline metric. It is a strength score from 0 to 100% calculated by exponential smoothing, so recent days count more. A perfectly kept daily habit reaches about 80% after one month, 96% after two and 99% after three. A miss lowers the score but does not reset it to zero. This is gentler than a streak.
- **Streaks:** Current and best streak, shown in the history and streaks view.
- **Skips:** A skipped day shows a dash. It leaves the score unchanged and does not break the streak. Skips can be turned off in settings, and v2.1 extended them to measurable habits.
- **History and stats:**
  - A calendar heatmap of history
  - A score-over-time chart
  - A history bar chart by week/month/quarter/year
  - A frequency chart by weekday
  - A streaks list
- **Other features:**
  - Reminders at a chosen time, with check-off from the notification
  - Home-screen widgets
  - Night mode (dark theme)
  - Archiving, drag-and-drop reordering, sorting, and a color per habit **(unverified)**
  - Notes on individual checkmarks in v2.x **(unverified)**
  - Unlimited habits
- **Import/export:**
  - Export to CSV and SQLite, plus full backups
  - Import from Loop backups and some other apps (HabitBull, Rewire, Tickmate) **(unverified)**
  - Automation through Tasker
- **Takeaway:** The best reference model for an offline app. Its score metric, at-most targets, skips and CSV/database export are all directly relevant.

### 1.4 Habitify (iOS, Android, Mac, web)
- **Habit types and goals:**
  - A goal has a target number, a unit and a period (day, week or month).
  - The unit cannot be changed after the habit is created. Units cover counts, time and distance. A good habit can track kilometres or hours.
  - A built-in timer and bad-habit (negative) tracking **(negative unverified)**.
  - Users report that entering extra repetitions is awkward because it needs manual numeric input.
- **Schedules:**
  - Daily, or specific weekdays
  - Set days of the month
  - An interval of every N days (the help article's example is every 5 days)
  - Goals per day, week or month
- **Time of day:** Habits are grouped into morning, afternoon and evening, and one habit can belong to more than one part of the day. "Areas" act as folders.
- **Streak rules:**
  - **Skip:** Takes the habit off for its goal period while keeping the streak.
  - **Fail:** Marking a habit failed starts a new streak.
  - Users complain that streaks only really work for daily habits and have asked for weekly and monthly streaks.
  - There is no streak freeze. The developer points users to Skip.
- **Other features:**
  - Mood tracking and notes
  - A calendar history and a yearly completion view
  - Advanced insights in Pro: completion trends and correlations
  - Apple Health / Google Fit sync and Apple Calendar sync
  - Reminders; CSV export **(unverified)**; dark mode **(unverified)**
- **Pricing:** Freemium. The free tier allows a limited number of habits **(unverified)**.
- **Takeaway:** Clear Skip and Fail semantics, goals tied to a period, and time-of-day grouping.

### 1.5 HabitNow (Android-first)
- **Scope:** One app that combines habits, a to-do list, a routine planner, reminders and a calendar.
- **Habit types:**
  - Yes/No, and numeric with a goal and a custom unit (confirmed)
  - Also reported: numeric comparisons (at least, less than, exactly, any value), **Timer**, and **Checklist** habits **(unverified)**
- **Schedules:**
  - Daily, weekly and monthly goals (confirmed)
  - Also reported: every day, specific days of the week, specific days of the month, specific days of the year, "some times per period", and repeat every N days **(unverified)**
- **Other features:**
  - Streaks, charts and statistics
  - Built-in stopwatch, countdown and interval timers
  - Reminders per habit, which reviewers name as the key feature
  - Widgets
  - Categories with colors and icons, a priority per habit, notes, dark mode **(unverified)**
- **Storage and pricing:**
  - Free users' data stays **on the device**. Cloud backup is a premium feature.
  - Premium is a one-time upgrade. The free tier is capped at 5 to 7 habits, depending on the source.
- **Takeaway:** The widest range of habit types and schedules. Its type list and schedule list make a good checklist for our data model.

### 1.6 Way of Life (iOS, Android)
- **Model:** Each day is marked **Yes (green), No (red), Skip, or Erase**. Good and bad habits form color "chains": runs of green, or runs of red for bad days.
- **Skip:** Marks a day off so it does not hurt the habit's stats in the Trend view.
- **Organization:** Notes about what went well or badly, and tags.
- **Charts and stats:**
  - Pie charts, and bar graphs with trend lines
  - A Frequency Distribution chart by weekday
  - "Trend pills" that flag habits needing attention
  - A scoreboard of weekly and monthly results
- **Other features:**
  - Reminders with flexible schedules and custom messages
  - Themes: Dark, Light, Rose, Serenity, Retro C64
  - Color-blind mode, larger text, reduced motion
- **Export and backup:**
  - Export data to **CSV, Excel or JSON**, and export the journal as JSON
  - Free backup and restore through the user's own cloud storage
- **Pricing:** Premium only unlocks unlimited habits. It has no cross-device sync, which users have asked for.
- **Takeaway:** A simple three-state model (Yes/No/Skip), journaling notes, trend views and generous export. A strong fit for local-only.

### 1.7 Productive – Habit Tracker (iOS; also Android)
- **Habit actions:** Create, complete, stop or **pause** habits, with a name, icon, color and notes.
- **Schedules:**
  - Specific weekdays
  - Weekly goals
  - More than once per day
  - Time of day (morning, afternoon, evening), with notifications for each part of the day
- **Progress:**
  - Chains, and "perfect days" when every habit is done
  - A missed habit is not counted until the day ends
- **Challenges:** Guided programs and competition with users worldwide.
- **Stats:** Included. Premium adds per-habit stats, week-by-week trends, better reminders and location-based reminders.
- **Missing features:** No negative habits (according to a 2022 review). One review says the app has no light theme. No export is mentioned.
- **Pricing:** Subscription.
- **Takeaway:** Time-of-day sections, a "perfect day" measure and pausing a habit are all worth borrowing.

### 1.8 TickTick Habits (part of TickTick; all platforms)
- **Frequency:**
  - Daily on chosen weekdays
  - Weekly, X days per week
  - An interval of every N days **(interval unverified)**
- **Goal and check-in modes:**
  - "Complete it all", or reach a set amount with a unit
  - Three check-in modes: **Auto**, which adds a fixed step on each tap and suits water; **Manual**, where you type the amount and which suits reading; and **Complete all**
- **Habit log:** Can be switched on per habit. After checking in you can add a short reflection or journal entry, with emoji/mood **(mood unverified)**.
- **Streaks and rates:** Both are measured **against the frequency target**, so a 3×/week habit can reach a 100% check-in rate without daily completions. This is the right approach for non-daily schedules.
- **Other features:**
  - Monthly and weekly charts, total check-ins, a calendar view
  - Sections (morning, afternoon, night, others) **(unverified)**
  - Archiving, reminders, links to the Pomodoro focus timer **(unverified)**
- **Takeaway:** Streaks and rates that respect the schedule, flexible amount input, and a per-habit journaling log.

### 1.9 Everyday (iOS, Android, web — everyday.app)
- **Board:** A visual board of habits laid out as a grid of days. Each habit has its own color, and habits can be grouped by type, sorted and categorized.
- **Break-habit tracking:** Habits you want to quit get descending color chains.
- **Skip:** Lets you miss a day without breaking the chain, for example when ill or on holiday.
- **Schedules:** A "no weekends" option. Non-daily habits are mostly handled with skips.
- **Other features:**
  - Current streak and longest streak
  - Reminders and emoji personalization
  - Notes and export **(unverified)**
- **Pricing:** The free tier is limited to about 3 habits. Premium is a subscription or a lifetime purchase.
- **Takeaway:** A "don't break the chain" grid with heavy use of color. Notably, it uses **skips in place of complex schedules**, which is a valid simplification.

### 1.10 Atoms (iOS, Android — by James Clear)
- **Setup:** Habits are tied to an **identity** ("I am someone who…"). The app suggests habits, encourages starting small, and anchors each habit to a time and place.
- **Behavior design:** Built on the Four Laws: make it obvious, attractive, easy and satisfying.
  - Completing a habit plays an animation and vibration.
  - You can change habits that are not sticking and raise their difficulty over time.
  - "Never miss twice" guidance and dot-per-day tracking **(unverified)**
- **Other features:**
  - Reminders: one exact time or several during the day
  - Daily lessons
  - Sharing with an accountability friend
- **Limits:** The free tier is limited to about 3 habits and Pro allows about 6. Pro is a subscription.
- **Missing features:** Few advanced statistics, no complex habit types and no export (none documented).
- **Takeaway:** Identity framing and a satisfying completion moment add a lot of perceived quality at little cost. Optional "why / identity" fields are cheap to add.

---

## 2. Consolidated Feature Matrix

**Legend:** ● = yes, documented · ◐ = partial or limited · ○ = no or not found · ? = unverified or unknown

### 2.1 Habit types, schedules and streaks

| Feature | Habitica | Streaks | Loop | Habitify | HabitNow | Way of Life | Productive | TickTick | Everyday | Atoms |
|---|---|---|---|---|---|---|---|---|---|---|
| Yes/No habit | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |
| Numeric (target + unit) | ◐ (counters) | ◐ (count/day) | ● | ● | ● | ○ | ◐ (multi/day) | ● | ○ | ○ |
| "At most" / limit target | ○ | ? | ● | ? | ● ? | ○ | ○ | ○ | ○ | ○ |
| Timed / timer habit | ○ | ● | ○ | ● | ● ? | ○ | ○ | ◐ (Pomodoro) | ○ | ○ |
| Checklist habit | ● (in Dailies) | ○ | ○ | ○ | ● ? | ○ | ○ | ○ | ○ | ○ |
| Negative / bad habit | ● | ● | ◐ (via at-most) | ? | ? | ● | ○ | ? | ● | ○ |
| Daily | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |
| Specific weekdays | ● | ● | ? | ● | ● | ? | ● | ● | ◐ (no weekends) | ? |
| X times per week | ? | ● | ● | ● | ● ? | ○ | ● | ● | ○ | ? |
| X times per month | ? | ? | ● (X per Y days) | ● | ● ? | ○ | ? | ? | ○ | ○ |
| Every N days | ● ? | ? | ● | ● | ● ? | ○ | ? | ● ? | ○ | ○ |
| Day of month | ● ? | ● | ○ | ● | ● ? | ○ | ? | ○ | ○ | ○ |
| Time-of-day grouping | ○ | ◐ (by-time stats) | ○ | ● | ? | ○ | ● | ● ? | ○ | ● (cue time) |
| Current + best streak | ◐ (current) | ● | ● | ● | ● | ● | ● | ● | ● | ? |
| Streak respects schedule | ● | ● | ● | ◐ (daily-centric) | ? | ◐ (via skip) | ? | ● | ◐ (via skip) | ? |
| Skip day (keeps streak) | ◐ (Inn) | ◐ (2-Day Rule) | ● | ● | ? | ● | ○ | ? | ● | ? |
| Pause / vacation | ● (Inn) | ? | ○ | ○ | ? | ○ | ● | ? | ○ | ○ |
| Alternative score | ○ | ○ | ● (strength %) | ○ | ? | ◐ (trends) | ◐ (perfect days) | ● (check-in rate) | ○ | ○ |

### 2.2 History, organization and data

| Feature | Habitica | Streaks | Loop | Habitify | HabitNow | Way of Life | Productive | TickTick | Everyday | Atoms |
|---|---|---|---|---|---|---|---|---|---|---|
| Calendar / heatmap history | ○ | ◐ | ● | ● | ● | ● (chain) | ◐ | ● | ● (grid) | ◐ |
| Charts / stats | ◐ | ● | ● | ● | ● | ● | ● (Pro) | ● | ◐ | ◐ |
| Reminders | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |
| Archive | ? | ? | ● ? | ● ? | ? | ? | ◐ (stop) | ● ? | ? | ? |
| Reorder | ● | ● ? | ● ? | ● ? | ? | ? | ? | ● ? | ● (sort) | ? |
| Categories / tags | ● (tags) | ◐ (pages) | ○ | ● (areas) | ● ? | ● (tags) | ○ | ● ? | ● (color groups) | ○ |
| Colors / icons | ◐ | ● (600 icons) | ● ? (colors) | ● | ● ? | ◐ | ● | ● | ● | ◐ |
| Per-entry notes | ● (task notes) | ● | ● ? | ● | ● ? | ● | ● | ● (habit log) | ? | ? |
| Journaling / mood | ○ | ○ | ○ | ● (mood) | ? | ● (journal) | ○ | ● (log) | ○ | ○ |
| Dark mode | ● | ● | ● | ● ? | ● ? | ● | ◐ (dark only) | ● | ? | ? |
| Export | ● ? | ● ? | ● (CSV, SQLite) | ● ? | ◐ (backup) | ● (CSV, Excel, JSON) | ○ | ? | ? | ○ |
| Import / restore | ? | ? | ● | ? | ● (backup) | ● (backup) | ○ | ? | ? | ○ |
| Works offline / no account | ○ | ● | ● | ○ | ● (free tier) | ● | ? | ○ | ○ | ○ |

---

## 3. Cross-App Patterns: How Streaks Handle Non-Daily Schedules, Skips and Freezes

1. **Count only scheduled days** (Habitica, Streaks, TickTick):
   - A day the schedule does not require is neutral.
   - The streak is counted in *scheduled occurrences*: "12 scheduled days in a row".
2. **Count frequency-based habits in periods** (TickTick, Habitify; requested by Habitify users):
   - For "3× per week", the streak counts *consecutive weeks in which the target was met*.
   - The current week stays "in progress" and does not break the streak until the week ends.
   - Daily streaks make no sense for these habits, which was a common complaint about Habitify.
3. **Every-N-days habits:** Each due date is one occurrence. A miss on a due date breaks the streak.
4. **Skip, an explicit neutral state** (Loop, Way of Life, Everyday, Habitify):
   - The streak is neither extended nor broken.
   - The day is left out of rate calculations. Loop leaves the score unchanged.
   - Best practice: a skip **does not add to the streak count** but bridges the gap.
5. **Fail, an explicit state** (Habitify, Way of Life "No"):
   - Different from "not logged yet". It also allows marking a past day as a definite miss.
6. **Grace rules** (Streaks' 2-Day Rule, "never miss twice"): One isolated miss is tolerated. Two in a row break the streak.
7. **Pause or vacation** (Habitica Inn, Productive pause):
   - Suspends a date range for one habit or for all habits.
   - Those days are neutral, much like skips.
8. **Today is always pending:** No app breaks a streak because today is unfinished. The streak runs to *yesterday*, or to *today* if today is already done.
9. **Score instead of streak** (Loop's strength %, TickTick's check-in rate): A softer metric that recovers gradually and does not punish a single miss.
10. **Custom day start** (Habitica): "Today" changes at, say, 4 AM, so late-night check-ins count for the right day.

---

## 4. Prioritized Feature List for a Single-User, Offline, Local-Only Web App

### MUST-HAVE (MVP table stakes)

| # | Feature | Notes / implementation guidance |
|---|---|---|
| M1 | **Create, edit and delete habits** with name, color, icon or emoji, and an optional description | Every app has these. An emoji picker is the cheapest way to offer icons. |
| M2 | **Yes/No habit type** | Universal. |
| M3 | **Numeric habit:** target, unit, and comparison **at least / at most** | Done when the value meets the target. Store the actual value, not just a boolean. Loop, Habitify, HabitNow and TickTick all support this. Include "at most" because it covers bad habits cheaply. |
| M4 | **Schedules:** every day; specific weekdays; X times per week | The three most common schedules. Design the data model to be extensible, e.g., `{type: 'daily' \| 'weekdays' \| 'perPeriod' \| 'interval', ...}`. |
| M5 | **Today view:** shows habits due today with one-tap check-off. Numeric habits get quick increment (+1 or +step) plus manual entry. | Avoid the friction Habitify users complain about. Show frequency habits with progress such as "2/3 this week". |
| M6 | **Edit past days:** mark, unmark or change values for earlier dates | Every app allows backfilling, and users forget to log. |
| M7 | **Entry states:** done, not done (empty), **skipped**, and partial (numeric below target) | Skip is a must because users expect it for illness or travel (Loop, Way of Life, Everyday, Habitify). |
| M8 | **Streaks: current and best, aware of the schedule** | Count only scheduled days. Count perPeriod habits in periods (weeks met). Skips bridge the gap without adding to the count. Today counts as pending. Wrong streak logic is the most common complaint in reviews. |
| M9 | **Per-habit calendar / history view:** month grid colored by state | The grid is the core of "don't break the chain". |
| M10 | **Basic stats per habit:** completion rate over 7/30/90 days or all time, total completions, current and best streak | Rates must exclude unscheduled days and skips, as TickTick does. |
| M11 | **Archive** (hide while keeping history) and delete with confirmation | Archive in place of delete keeps the user's data. |
| M12 | **Reorder habits** with drag-and-drop, plus keyboard up/down for accessibility | Users expect it. |
| M13 | **Local persistence:** IndexedDB (or localStorage for small data), with versioned schema migrations | This *is* the product's promise. Ask for persistent storage with `navigator.storage.persist()`. |
| M14 | **Export and import as JSON** (full backup and restore) | Critical for local-only. It is the only protection against cleared browser data. Way of Life and Loop treat export as a core feature. Include a schema version in the file. |
| M15 | **Dark mode:** follows the system setting, with a manual toggle | Nearly universal and cheap to build. |
| M16 | **Responsive and mobile-friendly**, installable as a PWA, and working offline through a service worker | "Offline" on the web means a PWA with cached assets. |

### SHOULD-HAVE (strong v1.x)

| # | Feature | Notes |
|---|---|---|
| S1 | **More schedules:** every N days; X times per month; specific days of the month | Completes the schedule set offered by HabitNow and Habitify. |
| S2 | **Year heatmap** (GitHub-style), per habit and in aggregate | A popular visual, and part of what users expect from Loop and Habitify. |
| S3 | **Per-entry notes** (a short text on any day's check-in) | Streaks, Way of Life, TickTick and Habitify all have them. Store them on the entry record. |
| S4 | **Reminders:** a time per habit, shown as a notification while the app/PWA is open | Background notifications for a web app without a server are unreliable. Offer in-app reminders and be honest that they have limits. If someone wants more, consider exporting an .ics calendar feed of reminders. |
| S5 | **Categories / groups** (or time-of-day sections: morning, afternoon, evening) with a filter on the Today view | Habitify, Productive and TickTick. |
| S6 | **Timed habit type:** a target duration with a built-in start/stop timer that logs minutes | Streaks, Habitify, HabitNow. Can be a numeric habit with the unit "minutes" plus a timer UI. |
| S7 | **Strength / consistency score** (exponential smoothing, as in Loop) next to streaks | A gentler motivator than a streak. Clear formula: `score = score·(1−α) + α·(done?1:0)` on scheduled days, skips leave the score unchanged. |
| S8 | **Charts:** completions by week/month (bar), numeric values over time (line), success by weekday | Loop, Way of Life, Streaks. |
| S9 | **Pause / vacation mode:** a date range for one habit or for all habits, where days count as skipped | Habitica Inn, Productive pause. |
| S10 | **CSV export** (one row per habit per date) | For spreadsheets. Loop and Way of Life. |
| S11 | **Custom start of day** (e.g., 3 AM) and **first day of the week** setting | Habitica. Needed for night owls and for correct weekly periods in different regions. |
| S12 | **Negative / "break a habit" type**, or at least clear "at most 0" and "avoid" framing, with an optional "days since last slip" counter | Streaks, Way of Life, Everyday, Habitica. |
| S13 | **Explicit "Failed" state**, separate from empty | Habitify, Way of Life. Helps with honest backfilling. |
| S14 | **Habit start date** (no history or penalty before it) and a schedule history so that changing a schedule does not rewrite past stats | Avoids surprising stats changes. |
| S15 | **Keyboard shortcuts** and good accessibility: color-blind-safe states that do not rely on color alone | Way of Life's color-blind mode. |
| S16 | **Completion feedback:** a small animation when checking off, and celebration of milestones (7/30/100-day streaks) | Atoms and Streaks show this strongly affects how the app feels. |

### NICE-TO-HAVE (later or optional)

| # | Feature | Notes |
|---|---|---|
| N1 | **Daily journal / mood entry** (a separate note per day, not per habit, with a mood scale) | Habitify (mood), Way of Life (journal). |
| N2 | **Checklist habit type** (sub-items; done when all, or N, are complete) | HabitNow, Habitica. |
| N3 | **Grace rules:** "Never miss twice" / 2-day rule (optional per habit) and earnable streak freezes | Streaks' 2-Day Rule. Freezes are gamification. Keep it optional. |
| N4 | **Multiple completions per day** (count habits such as 8 glasses), with time-stamped entries | Streaks, Productive. Can also be modeled as numeric. |
| N5 | **Overview dashboard:** all habits × last N days grid; "perfect days" count | Everyday board, Productive perfect days. |
| N6 | **Identity / "why" field and cue** ("After I [X], I will [Y]") on each habit | Atoms. Cheap and motivating. |
| N7 | **Templates / suggested habits** | Atoms, HabitNow. |
| N8 | **Import from other apps** (Loop CSV/SQLite, Way of Life CSV, Streaks CSV) | Helps people switch apps. Loop already imports from other trackers. |
| N9 | **Correlation insights** (e.g., mood vs. habits; which weekdays fail most) | Habitify Pro. |
| N10 | **Themes and accent colors**, plus a compact or comfortable density setting | Streaks (78 themes), Way of Life. |
| N11 | **Optional sync with no backend:** a file in a user-chosen folder (File System Access API), or an encrypted backup file | Keeps the app local-first while making it possible to use several devices. |
| N12 | **Optional passcode / data encryption at rest** | For privacy-minded users. |
| N13 | **Printable / shareable summary** (an image of the year heatmap) | A pleasant extra. |
| N14 | **Gamification** (XP, levels, rewards in the style of Habitica) | Explicitly last. It needs a separate design and divides users. |

### Explicitly out of scope (single-user, local-only)
- Accounts, cloud sync, social features, parties, challenges against other users, sharing
- Apple Health / Google Fit automatic tracking
- Location-based reminders
- Native widgets and watch apps

---

## 5. Suggested Minimal Data Model (supports MUST and SHOULD items)

```ts
Habit {
  id, name, emoji, color, description?, why?,
  type: 'boolean' | 'numeric' | 'timed' | 'checklist',
  target?: number, unit?: string, comparison?: 'atLeast' | 'atMost',
  schedule:
    | { kind: 'daily' }
    | { kind: 'weekdays', days: number[] }
    | { kind: 'perPeriod', times: number, period: 'week' | 'month' }
    | { kind: 'interval', everyNDays: number, anchorDate: string }
    | { kind: 'monthDays', days: number[] },
  categoryId?, order: number, archivedAt?, createdAt, startDate,
  reminders?: { time: string, days?: number[] }[]
}

Entry {
  habitId, date /* YYYY-MM-DD in local "logical day" */,
  status: 'done' | 'skipped' | 'failed' | 'partial',
  value?: number, note?: string, updatedAt
}

Pause { habitId | 'all', from, to }

Settings { theme, weekStart, dayStartHour, schemaVersion }
```

Streak and stats calculation:
1. Turn the schedule into the habit's *occurrences*: dates, or periods for perPeriod habits.
2. Label each occurrence met, missed, neutral (a skip or pause) or pending (today or the current period).
3. The current streak is the run of consecutive met occurrences, ignoring neutral ones and counting back from the most recent occurrence that is not pending.
4. The best streak is the longest such run in the whole history.

---

## Sources
- [Loop Habit Tracker – GitHub](https://github.com/iSoron/uhabits) · [F-Droid listing / changelog](https://f-droid.org/packages/org.isoron.uhabits/) · [IzzySoft listing](https://apt.izzysoft.de/fdroid/index/apk/org.isoron.uhabits?repo=main) · [uhabits discussion #689](https://github.com/iSoron/uhabits/discussions/689)
- [Streaks official site](https://streaks.app) · [Streaks – App Store](https://apps.apple.com/ca/app/streaks/id963034692)
- [Habitify site](https://habitify.me) · [Habitify help – good habit goals](https://intercom.help/habitify-app/en/articles/6113506-good-habit-settings-up-and-track-progress) · [Habitify – App Store](https://apps.apple.com/us/app/habitify-routine-habit-tracker/id1111447047) · [Habitify feedback board](https://feedback.habitify.me/)
- [HabitNow site](https://habitnow.app) · [Tampere PlayLab review of HabitNow](https://blogs.tuni.fi/playlab/toys-and-gadgets/simplistic-habit-tracking-for-beginners-habitnow-the-free-and-thus-limited-version/) · [Freedom251 HabitNow](https://freedom251.com/apps/habitnow/) · [TechBloat HabitNow](https://www.techbloat.com/software/habitnow/) · [AlternativeTo HabitNow](https://www.alternativeto.net/software/habitnow/about/) · [Zapier best habit trackers](https://zapier.com/blog/best-habit-tracker-app.md)
- [Habitica – Wikipedia](https://en.wikipedia.org/wiki/Habitica) · [Habitica Wiki – Rest in the Inn](https://habitica.fandom.com/wiki/Rest_in_the_Inn) · [Habitica Wiki – FAQ](https://habitica.fandom.com/wiki/FAQ) · [Internet Matters – Habitica](https://www.internetmatters.org/advice/apps-and-platforms/wellbeing/habitica/)
- [Way of Life – App Store](https://apps.apple.com/us/app/way-of-life-habit-tracker/id393159800) · [wayoflifeapp.com](https://wayoflifeapp.com)
- [Productive – App Store](https://apps.apple.com/us/app/productive-habit-tracker/id983826477)
- [TickTick blog – Evolved TickTick Habit](https://blog.ticktick.com/2020/05/22/a-healthier-life-with-ticktick-habit/) · [TickTick blog – Going Digital](https://blog.ticktick.com/2020/11/06/stuck-to-habits-by-going-digital/)
- [everyday – App Store](https://apps.apple.com/am/app/everyday-habit-tracker/id1394150432)
- [Atoms official site](https://atoms.jamesclear.com) · [Atoms – App Store](https://apps.apple.com/us/app/-/id6474421906) · [Fortune on Atoms](https://fortune.com/well/2024/02/14/atomic-habits-james-clear-app-goals-atoms/) · [Entrepreneur on Atoms](https://entrepreneur.com/business-news/james-clears-atoms-app-helps-build-atomic-habits/473491)
