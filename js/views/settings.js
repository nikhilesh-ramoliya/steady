// Settings: appearance, week/day start, reminders, install, storage, data, backup link, about (§5).
import { h } from '../ui/dom.js';
import { icon, segmented, confirmDialog, openSheet } from '../ui/components.js';
import { formatBytes, formatRelative } from '../ui/format.js';
import * as pwa from '../pwa.js';
import * as reminders from '../reminders.js';
import * as autoBackup from '../backup/auto-backup.js';
import { exportJson, exportCsv, readBackupFile, applyBackup } from '../backup/local.js';
import { summarize } from '../logic/backup-format.js';
import { previewAndApply, statusText } from './backup.js';
import { readGlassPref, applyGlassPref } from '../ui/chrome.js';

export const title = 'Settings';

const STRINGS = {
  title: 'Settings',
  appearance: 'Appearance',
  theme: 'Theme',
  themes: { system: 'System', light: 'Light', dark: 'Dark' },
  celebrate: 'Celebrations',
  celebrateHint: 'Animations, vibration and milestone toasts.',
  glass: 'Reduce transparency',
  glassHint: 'Solid backgrounds instead of glass. This device only.',
  calendar: 'Calendar',
  weekStart: 'Week starts on',
  dayStart: 'New day starts at',
  dayStartHint: 'Check-ins before this hour count for the previous day — handy for night owls.',
  reminders: 'Reminders',
  remindersCopy: () => [
    'Steady can remind you ', h('strong', null, 'while it is open'), ' (or recently opened). Browsers can’t wake a web app at a set time without a server, so for reliable alerts when Steady is closed, add your reminders to your calendar with ',
    h('strong', null, 'Export to Calendar (.ics)'), '. On iPhone, notifications need iOS 16.4+ and Steady installed on the Home Screen.',
  ],
  enableReminders: 'In-app reminders',
  enableNotifs: 'Enable notifications',
  installForNotifs: 'Install Steady to enable notifications',
  exportIcs: 'Export to Calendar (.ics)',
  install: 'Install',
  storage: 'Storage',
  data: 'Your data',
  exportJson: 'Export JSON',
  exportCsv: 'Export CSV',
  importJson: 'Import JSON…',
  undo: 'Undo last restore',
  clear: 'Clear all data…',
  backup: 'Google Drive backup',
  about: 'About',
};

const hourLabel = (hNum) => (hNum === 0 ? 'Midnight' : `${hNum}:00 AM`);

export async function render(outlet, params, app) {
  const s = app.settings;
  const [info, bStatus, hasPre, lastExport] = await Promise.all([
    pwa.storageInfo(), autoBackup.status(), app.repo.hasPreRestore(), app.repo.getMeta('lastExportAt'),
  ]);

  outlet.appendChild(h('header', { class: 'view-head' }, h('h1', null, STRINGS.title)));

  // Appearance
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'ap-h' },
    h('h2', { id: 'ap-h' }, STRINGS.appearance),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, STRINGS.theme),
      segmented('theme', Object.entries(STRINGS.themes).map(([value, label]) => ({ value, label })), s.theme,
        { label: STRINGS.theme, onChange: (v) => app.repo.saveSettings({ theme: v }) })),
    h('div', { class: 'toggle-row' },
      h('label', { for: 's-celebrate' }, h('span', null, STRINGS.celebrate), h('span', { class: 'field-hint' }, STRINGS.celebrateHint)),
      h('input', { type: 'checkbox', id: 's-celebrate', role: 'switch', checked: s.celebrate, onchange: (e) => app.repo.saveSettings({ celebrate: e.target.checked }) })),
    h('div', { class: 'toggle-row' },
      h('label', { for: 's-glass' }, h('span', null, STRINGS.glass), h('span', { class: 'field-hint' }, STRINGS.glassHint)),
      h('input', { type: 'checkbox', id: 's-glass', role: 'switch', checked: readGlassPref() === 'reduced', onchange: (e) => applyGlassPref(e.target.checked ? 'reduced' : 'full') }))));

  // Calendar
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'cal-h' },
    h('h2', { id: 'cal-h' }, STRINGS.calendar),
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 's-week' }, STRINGS.weekStart),
      h('select', { id: 's-week', class: 'input', onchange: (e) => app.repo.saveSettings({ weekStart: Number(e.target.value) }) },
        h('option', { value: 1, selected: s.weekStart === 1 }, 'Monday'),
        h('option', { value: 0, selected: s.weekStart === 0 }, 'Sunday'))),
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 's-day' }, STRINGS.dayStart),
      h('select', { id: 's-day', class: 'input', 'aria-describedby': 's-day-hint', onchange: (e) => app.repo.saveSettings({ dayStartHour: Number(e.target.value) }) },
        [0, 1, 2, 3, 4, 5, 6].map((n) => h('option', { value: n, selected: s.dayStartHour === n }, hourLabel(n)))),
      h('p', { class: 'field-hint', id: 's-day-hint' }, STRINGS.dayStartHint))));

  // Reminders
  const perm = reminders.permissionState();
  const notifCtl = pwa.isIOS && !pwa.isStandalone
    ? h('p', { class: 'muted small' }, STRINGS.installForNotifs)
    : perm === 'unsupported' ? h('p', { class: 'muted small' }, 'This browser does not support notifications. Reminders show inside the app.')
      : perm === 'granted' ? h('p', { class: 'muted small' }, '✓ Notifications allowed')
        : perm === 'denied' ? h('p', { class: 'muted small' }, 'Notifications are blocked in your browser settings. Reminders will show inside the app.')
          : h('button', { type: 'button', class: 'btn', onclick: async () => {
            const r = await reminders.requestPermission();
            app.toast(r === 'granted' ? 'Notifications enabled' : 'Notifications not allowed');
            if (r === 'granted' && !app.settings.remindersEnabled) await app.repo.saveSettings({ remindersEnabled: true });
            else app.navigate('/settings');
          } }, icon('bell', { size: 18 }), STRINGS.enableNotifs);
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'rem-h' },
    h('h2', { id: 'rem-h' }, icon('bell', { size: 20 }), STRINGS.reminders),
    h('p', { class: 'muted' }, STRINGS.remindersCopy()),
    h('div', { class: 'toggle-row' },
      h('label', { for: 's-rem' }, h('span', null, STRINGS.enableReminders)),
      h('input', { type: 'checkbox', id: 's-rem', role: 'switch', checked: s.remindersEnabled, onchange: (e) => app.repo.saveSettings({ remindersEnabled: e.target.checked }) })),
    notifCtl,
    h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn', onclick: async () => {
      reminders.downloadIcs(await app.repo.listHabits({ includeArchived: false }));
    } }, icon('calendar', { size: 18 }), STRINGS.exportIcs)),
    h('p', { class: 'field-hint' }, 'After changing reminder times, export again and remove the old events in your calendar app.')));

  // Install
  outlet.appendChild(installSection());

  // Storage
  const quotaText = info.usage != null ? `${formatBytes(info.usage)} used of ${formatBytes(info.quota)}` : 'Unknown';
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'st-h' },
    h('h2', { id: 'st-h' }, STRINGS.storage),
    h('dl', { class: 'kv' },
      h('dt', null, 'Persistent'), h('dd', null, info.persisted == null ? 'Unknown' : info.persisted ? 'Yes' : 'No'),
      h('dt', null, 'Usage'), h('dd', null, quotaText),
      h('dt', null, 'Installed'), h('dd', null, info.installed ? 'Yes' : 'No')),
    !info.persisted && !info.installed ? h('p', { class: 'warn-text' }, 'Your browser may delete Steady’s data if storage runs low or (in Safari) if you don’t open it for a while. Install Steady and back up regularly.') : null,
    !info.persisted ? h('button', { type: 'button', class: 'btn btn-small', onclick: async () => {
      const ok = await pwa.ensurePersistence();
      app.toast(ok ? 'Storage is now persistent' : 'The browser declined. Installing the app usually helps.');
      if (ok) app.navigate('/settings');
    } }, 'Request persistent storage') : null));

  // Backup link
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'bk-h' },
    h('h2', { id: 'bk-h' }, icon('cloud', { size: 20 }), STRINGS.backup),
    h('p', { class: `status-line status-${bStatus.state}` }, statusText(bStatus)),
    lastExport ? h('p', { class: 'muted small' }, `Last local export: ${formatRelative(lastExport)}`) : null,
    h('a', { href: '#/settings/backup', class: 'btn' }, 'Backup & restore', icon('chevron', { size: 18 }))));

  // Data
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 's-import', onchange: async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const v = await readBackupFile(file);
    if (!v.ok) {
      await confirmDialog({ title: 'Can’t import this file', body: h('ul', null, v.errors.map((x) => h('li', null, x))), confirmText: 'OK', cancelText: 'Close' });
      return;
    }
    await previewAndApply(app, {
      sourceLabel: file.name,
      load: async () => ({ backup: v.backup, summary: summarize(v.backup), warnings: v.warnings }),
      onApply: (p, mode) => applyBackup(p.backup, mode),
    });
  } });
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'data-h' },
    h('h2', { id: 'data-h' }, STRINGS.data),
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn', onclick: () => exportJson().catch((err) => app.toast(err.message, { kind: 'error' })) }, icon('download', { size: 18 }), STRINGS.exportJson),
      h('button', { type: 'button', class: 'btn', onclick: () => exportCsv().catch((err) => app.toast(err.message, { kind: 'error' })) }, icon('download', { size: 18 }), STRINGS.exportCsv),
      h('label', { class: 'btn', for: 's-import', tabindex: 0, role: 'button', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } } },
        icon('upload', { size: 18 }), STRINGS.importJson),
      fileInput),
    h('div', { class: 'btn-row' },
      hasPre ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: async () => {
        if (!(await confirmDialog({ title: 'Undo last restore?', body: 'Your data goes back to how it was right before the last restore or import.', confirmText: 'Undo restore' }))) return;
        await app.repo.undoRestore();
        app.toast('Restore undone');
      } }, STRINGS.undo) : null,
      h('button', { type: 'button', class: 'btn btn-ghost danger-text', onclick: () => clearData(app) }, icon('trash', { size: 18 }), STRINGS.clear))));

  // About
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'ab-h' },
    h('h2', { id: 'ab-h' }, STRINGS.about),
    h('p', null, `Steady ${app.version} — a private habit tracker.`),
    h('p', { class: 'muted small' }, 'Your data stays on this device. Nothing is sent anywhere unless you connect Google Drive, and then only to a hidden app folder in your own Drive.'),
    h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-small', onclick: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: '?' })) }, 'Keyboard shortcuts'))));

  const off = pwa.onInstallAvailabilityChange(() => app.navigate('/settings'));
  return off;
}

function installSection() {
  const mode = pwa.installMode();
  const sec = h('section', { class: 'card', 'aria-labelledby': 'in-h' }, h('h2', { id: 'in-h' }, STRINGS.install));
  if (mode === 'installed') {
    sec.appendChild(h('p', null, '✓ Steady is installed on this device.'));
  } else if (mode === 'prompt') {
    sec.appendChild(h('p', { class: 'muted' }, 'Install Steady to open it like an app and use it offline.'));
    sec.appendChild(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => pwa.promptInstall() }, icon('download', { size: 18 }), 'Install app'));
  } else if (mode === 'ios') {
    sec.appendChild(h('ol', { class: 'guide' },
      h('li', null, 'Tap the ', h('strong', null, 'Share'), ' button (square with an arrow) in Safari.'),
      h('li', null, 'Choose ', h('strong', null, 'Add to Home Screen'), '.'),
      h('li', null, 'Make sure ', h('strong', null, 'Open as Web App'), ' is on.'),
      h('li', null, 'Tap ', h('strong', null, 'Add'), '.')));
    sec.appendChild(h('p', { class: 'warn-text' }, h('strong', null, 'Data in Safari and in the installed app are separate.'),
      ' If you’ve already added habits here, export them (Settings → Export) or back up to Drive first, then restore inside the installed app.'));
    sec.appendChild(h('button', { type: 'button', class: 'btn', onclick: () => openSheet({ title: 'Install on iPhone', content: h('p', null, 'Share → Add to Home Screen → turn on “Open as Web App” → Add. Then open Steady from your Home Screen.'), actions: [{ label: 'OK', value: null, variant: 'primary' }] }) }, 'Show steps'));
  } else if (mode === 'mac-safari') {
    sec.appendChild(h('p', null, 'In Safari choose ', h('strong', null, 'File → Add to Dock'), ' to install Steady as an app.'));
  } else if (mode === 'firefox') {
    sec.appendChild(h('p', { class: 'muted' }, 'Firefox can’t install web apps on most systems. Steady works fine in this tab — bookmark it, and back up regularly.'));
  } else {
    sec.appendChild(h('p', { class: 'muted' }, 'Use your browser menu’s “Install app” or “Add to Home screen” option to install Steady.'));
  }
  return sec;
}

async function clearData(app) {
  const exportFirst = await confirmDialog({
    title: 'Clear all data?',
    body: h('p', null, 'This deletes every habit, check-in, note and pause on this device. It cannot be undone. Backups in Google Drive are not affected.'),
    confirmText: 'Continue', danger: true, extra: 'Export first',
  });
  if (exportFirst === 'extra') { await exportJson(); return; }
  if (!exportFirst) return;
  const ok = await confirmDialog({ title: 'Are you sure?', body: 'All Steady data on this device will be erased.', confirmText: 'Erase everything', danger: true });
  if (!ok) return;
  await app.repo.clearAllData();
  app.toast('All data cleared');
  app.navigate('/today');
}
