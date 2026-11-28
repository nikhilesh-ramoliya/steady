// Backup: Google Drive (appDataFolder) + local JSON export/import (§7).
import { h, clear } from '../ui/dom.js';
import { icon, banner, collapsible, confirmDialog, openSheet, copyText } from '../ui/components.js';
import { formatDateTime, formatRelative, formatTime, formatBytes } from '../ui/format.js';
import * as gauth from '../backup/gdrive-auth.js';
import * as gdrive from '../backup/gdrive.js';
import * as autoBackup from '../backup/auto-backup.js';
import { exportJson, readBackupFile, applyBackup, describeStats } from '../backup/local.js';
import { summarize } from '../logic/backup-format.js';
import { on } from '../events.js';
import { rerender } from '../router.js';

export const title = 'Backup';

const STRINGS = {
  title: 'Backup',
  back: 'Settings',
  drive: 'Google Drive',
  driveIntro: 'Backups go to a hidden app folder in your own Google Drive. Steady can only see the files it created there, nothing else in your Drive.',
  clientId: 'Google OAuth Client ID',
  clientIdHint: 'Looks like 1234-abc.apps.googleusercontent.com. Never paste a client secret.',
  clientIdInvalid: 'That doesn’t look like a Web client ID ending in .apps.googleusercontent.com',
  save: 'Save',
  connect: 'Connect Google Drive',
  backupNow: 'Back up now',
  restore: 'Restore from Drive',
  disconnect: 'Disconnect',
  deleteAll: 'Delete Drive backups',
  auto: 'Auto-backup while signed in',
  autoHint: 'Backs up 30 seconds after a change while your Google sign-in (about an hour) is still valid. Otherwise Today shows a “Back up now” reminder.',
  preparing: 'Preparing…',
  local: 'Local file',
  localIntro: 'Export a JSON file you can keep anywhere (Files, iCloud Drive, email) and import it later on any device.',
  exportJson: 'Export JSON',
  importJson: 'Import JSON…',
  undo: 'Undo last restore',
  guide: 'How to get a Client ID (5 minutes)',
};

// ---------- gesture-safe Drive button ----------
/**
 * Button that obtains a Google token *synchronously inside the tap* and then runs the intent.
 * intent: 'connect' | 'backup' | 'restore' | 'delete'. onToken(token) runs for 'restore' and 'delete'.
 */
export function driveButton(app, { intent, label, className = 'btn btn-primary', onToken, iconName } = {}) {
  const clientId = gauth.getClientId(app.settings);
  const btn = h('button', { type: 'button', class: className }, iconName ? icon(iconName, { size: 18 }) : null, h('span', null, label));
  const setLabel = (t) => { btn.lastChild.textContent = t; };
  if (!gauth.isValidClientId(clientId)) {
    btn.addEventListener('click', () => app.navigate('/settings/backup'));
    return btn;
  }
  gauth.setHint({ clientId });
  const popupFlow = !gauth.usesRedirectFlow();
  const needsGis = popupFlow && !gauth.hasValidToken();
  if (popupFlow && !needsGis && !gauth.isGisReady() && navigator.onLine) {
    // A token exists now but may expire (or be cleared by a 401) before the tap: preload GIS
    // in the background so the next token request can open the popup.
    gauth.loadGis().catch(() => {});
  }
  if (needsGis && !gauth.isGisReady()) {
    btn.disabled = true;
    setLabel(STRINGS.preparing);
    if (!navigator.onLine) {
      setLabel('Offline');
    } else {
      gauth.loadGis().then(() => { btn.disabled = false; setLabel(label); })
        .catch((err) => { setLabel('Google unavailable'); btn.title = err.message; });
    }
  }
  btn.addEventListener('click', () => {
    // No awaits before requestTokenInGesture: popups must open inside the tap.
    const p = gauth.requestTokenInGesture({ intent, clientId });
    btn.disabled = true;
    p.then(async () => {
      if (intent === 'connect') {
        await gdrive.connect();
        app.toast('Google Drive connected');
        const r = await gdrive.backupNow({ reason: 'manual' });
        reportBackup(app, r);
      } else if (intent === 'backup') {
        const r = await gdrive.backupNow({ reason: 'manual' });
        reportBackup(app, r);
      } else if (intent === 'restore' || intent === 'delete') {
        await onToken?.();
      }
    }).catch((err) => {
      if (err?.type === 'popup_failed_to_open') return; // redirecting
      if (err instanceof gauth.NeedsAuthError) app.toast('Google sign-in expired. Tap again to reconnect.', { kind: 'error' });
      else app.toast(err?.message || String(err), { kind: 'error', timeout: 8000 });
    }).finally(() => { btn.disabled = false; });
  });
  return btn;
}

function reportBackup(app, r) {
  if (!r) return;
  if (r.status === 'uploaded') {
    app.toast(r.stats && (r.stats.added || r.stats.updated || r.stats.deleted)
      ? `Backed up · merged from Drive: ${r.stats.added} added, ${r.stats.updated} updated, ${r.stats.deleted} removed`
      : 'Backed up to Google Drive');
  } else if (r.status === 'restored') app.toast('Restored from Google Drive');
}

function statusText(st) {
  switch (st.state) {
    case 'off': return 'Not connected';
    case 'saved': return st.lastBackupAt ? `Backed up ${formatTime(st.lastBackupAt)} · all changes saved` : 'Connected';
    case 'pending': return 'Changes not yet backed up';
    case 'needs-auth': return `Changes not yet backed up · sign in again to back up${st.lastBackupAt ? ` (last ${formatRelative(st.lastBackupAt)})` : ''}`;
    case 'error': return `Last backup failed: ${st.error}`;
    default: return '';
  }
}

export { statusText };

function setupGuide() {
  const origin = location.origin;
  const redirect = gauth.redirectUri();
  const copyRow = (label, value) => h('div', { class: 'copy-row' },
    h('code', { class: 'copy-val' }, value),
    h('button', { type: 'button', class: 'btn btn-small', 'aria-label': `Copy ${label}`, onclick: () => copyText(value) }, icon('copy', { size: 16 }), 'Copy'));
  return h('ol', { class: 'guide' },
    h('li', null, 'Open ', h('a', { href: 'https://console.cloud.google.com/', target: '_blank', rel: 'noopener' }, 'console.cloud.google.com'), ' and create a project (for example “Steady backup”).'),
    h('li', null, 'Go to ', h('strong', null, 'APIs & Services → Library'), ', search for ', h('strong', null, 'Google Drive API'), ' and click ', h('strong', null, 'Enable'), '.'),
    h('li', null, 'Open ', h('strong', null, 'Google Auth Platform'), ' (OAuth consent screen). Under ', h('strong', null, 'Branding'), ' enter an app name and your support email. Under ', h('strong', null, 'Audience'), ' choose ', h('strong', null, 'External'), '. Under ', h('strong', null, 'Data access'), ' add the scope ', h('code', null, '…/auth/drive.appdata'), '.'),
    h('li', null, 'In ', h('strong', null, 'Audience'), ', either add your Google account as a ', h('strong', null, 'Test user'), ', or click ', h('strong', null, 'Publish app'), '. The drive.appdata scope is non-sensitive, so no verification is needed. In Testing mode you must approve again every 7 days.'),
    h('li', null, 'Go to ', h('strong', null, 'Clients → Create client → Web application'), '.',
      h('div', { class: 'guide-sub' }, h('strong', null, 'Authorized JavaScript origins:'), copyRow('origin', origin)),
      h('div', { class: 'guide-sub' }, h('strong', null, 'Authorized redirect URIs'), ' (needed for iPhone home-screen installs):', copyRow('redirect URI', redirect))),
    h('li', null, 'Copy the ', h('strong', null, 'Client ID'), ' (', h('code', null, '….apps.googleusercontent.com'), '), paste it above and tap Save. No client secret is needed — never paste one.'),
    h('li', null, 'Tap ', h('strong', null, 'Connect Google Drive'), '.'),
    h('li', { class: 'guide-notes' }, h('ul', null,
      h('li', null, 'The address must be HTTPS, or http://localhost:<port> while testing.'),
      h('li', null, 'Changes in Google Cloud can take a few minutes to take effect.'),
      h('li', null, 'On iPhone (installed app) Google sign-in opens inside Steady and returns here. Expect to approve again about once an hour when backing up manually.'))));
}

export async function previewAndApply(app, { load, sourceLabel, onApply }) {
  let preview;
  try {
    preview = await load();
  } catch (err) {
    app.toast(err.message || String(err), { kind: 'error', timeout: 8000 });
    return;
  }
  const deviceId = await app.repo.getMeta('deviceId');
  const s = preview.summary;
  const content = h('div', null,
    h('dl', { class: 'kv' },
      h('dt', null, 'Source'), h('dd', null, sourceLabel),
      h('dt', null, 'Exported'), h('dd', null, s.exportedAt ? formatDateTime(s.exportedAt) : '—'),
      h('dt', null, 'Habits'), h('dd', null, String(s.habits)),
      h('dt', null, 'Check-ins'), h('dd', null, String(s.entries)),
      h('dt', null, 'From'), h('dd', null, s.deviceId && s.deviceId === deviceId ? 'This device' : 'Another device')),
    preview.warnings?.length ? h('p', { class: 'warn-text' }, preview.warnings.join('. ')) : null,
    h('p', { class: 'muted' }, h('strong', null, 'Merge'), ' keeps everything from both, using the newest edit of each record. ', h('strong', null, 'Replace'), ' deletes this device’s data and uses the backup only. You can undo either once from Settings.'));
  const choice = await openSheet({
    title: 'Restore backup',
    content,
    actions: [
      { label: 'Replace', value: 'replace', variant: 'danger' },
      { label: 'Merge', value: 'merge', variant: 'primary' },
    ],
  });
  if (!choice) return;
  if (choice === 'replace') {
    const ok = await confirmDialog({ title: 'Replace all data?', body: 'All habits and check-ins on this device will be replaced by the backup.', confirmText: 'Replace', danger: true });
    if (!ok) return;
  }
  try {
    const stats = await onApply(preview, choice);
    app.toast(describeStats(stats), {
      timeout: 8000,
      action: { label: 'Undo', onClick: async () => { await app.repo.undoRestore(); app.toast('Restore undone'); } },
    });
  } catch (err) {
    app.toast(err.message || String(err), { kind: 'error', timeout: 8000 });
  }
}

export async function render(outlet, params, app) {
  const settings = app.settings;
  const clientId = gauth.getClientId(settings);
  const validId = gauth.isValidClientId(clientId);
  const drive = await gdrive.syncHints();
  const st = await autoBackup.status();
  const hasPre = await app.repo.hasPreRestore();

  outlet.appendChild(h('header', { class: 'view-head back-head' },
    h('a', { href: '#/settings', class: 'back-link' }, icon('back', { size: 20 }), STRINGS.back),
    h('h1', null, STRINGS.title)));

  // ---- Drive ----
  const statusEl = h('p', { class: `status-line status-${st.state}`, role: st.state === 'error' ? 'alert' : 'status' }, statusText(st));
  const driveCard = h('section', { class: 'card', 'aria-labelledby': 'drive-h' },
    h('h2', { id: 'drive-h' }, icon('cloud', { size: 20 }), STRINGS.drive),
    h('p', { class: 'muted' }, STRINGS.driveIntro),
    statusEl);
  outlet.appendChild(driveCard);
  const offStatus = on('backup-status', async ({ drive: d } = {}) => {
    // Connect / Disconnect / a resolved decision change which controls are shown: rebuild the view.
    if (d && (!!d.connected !== !!drive.connected || !!d.needsDecision !== !!drive.needsDecision)) { rerender(); return; }
    const s2 = await autoBackup.status();
    statusEl.textContent = statusText(s2);
    statusEl.className = `status-line status-${s2.state}`;
  });

  if (drive.connected && drive.email) driveCard.appendChild(h('p', { class: 'muted small' }, `Signed in as ${drive.email}`));
  if (drive.connected && drive.lastBackupAt) driveCard.appendChild(h('p', { class: 'muted small' }, `Last backup: ${formatDateTime(drive.lastBackupAt)}`));

  // Client ID
  const idInput = h('input', { type: 'text', class: 'input', id: 'client-id', value: settings.googleClientId || '', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    placeholder: '1234567890-abc.apps.googleusercontent.com', 'aria-describedby': 'client-id-hint client-id-err' });
  const idErr = h('p', { class: 'field-error', id: 'client-id-err', role: 'alert' });
  const saveId = h('button', { type: 'button', class: 'btn', onclick: async () => {
    const v = idInput.value.trim();
    if (v && !gauth.isValidClientId(v)) { idErr.textContent = STRINGS.clientIdInvalid; idInput.setAttribute('aria-invalid', 'true'); return; }
    if (/secret|GOCSPX/i.test(v)) { idErr.textContent = 'That looks like a client secret. Paste the Client ID instead.'; return; }
    await app.repo.saveSettings({ googleClientId: v });
    app.toast(v ? 'Client ID saved' : 'Client ID removed');
  } }, STRINGS.save);
  driveCard.appendChild(h('div', { class: 'field' },
    h('label', { class: 'field-label', for: 'client-id' }, STRINGS.clientId),
    h('div', { class: 'input-row' }, idInput, saveId),
    h('p', { class: 'field-hint', id: 'client-id-hint' }, settings.googleClientId ? STRINGS.clientIdHint : (clientId ? 'Using the default Client ID from config.js. ' + STRINGS.clientIdHint : STRINGS.clientIdHint)),
    idErr));

  driveCard.appendChild(collapsible(STRINGS.guide, setupGuide(), { open: !validId }));

  const restoreHost = h('div', { class: 'restore-list', 'aria-live': 'polite' });

  const showRestoreList = async () => {
    clear(restoreHost).appendChild(h('p', { class: 'muted' }, 'Loading backups…'));
    try {
      const files = await gdrive.listBackups();
      clear(restoreHost);
      if (!files.length) { restoreHost.appendChild(h('p', { class: 'muted' }, 'No backups found in your Drive.')); return; }
      restoreHost.appendChild(h('h3', null, 'Backups in Drive'));
      restoreHost.appendChild(h('ul', { class: 'file-list' }, files.map((f) => h('li', null,
        h('button', { type: 'button', class: 'file-btn', onclick: () => previewAndApply(app, {
          sourceLabel: f.name === 'steady-backup.json' ? 'Google Drive (latest)' : `Google Drive (${f.name.slice(14, 24)})`,
          load: () => gdrive.previewBackup(f.id, { modifiedTime: f.modifiedTime }),
          onApply: (p, mode) => gdrive.restoreFrom(f.id, mode, p),
        }) },
        h('span', { class: 'file-name' }, f.name === 'steady-backup.json' ? 'Latest backup' : `Daily copy ${f.name.slice(14, 24)}`),
        h('span', { class: 'muted small' }, `${formatDateTime(f.modifiedTime)} · ${formatBytes(f.size)}`))))));
    } catch (err) {
      clear(restoreHost).appendChild(h('p', { class: 'field-error', role: 'alert' }, err.message || String(err)));
    }
  };

  const confirmDeleteAll = async () => {
    try {
      const files = await gdrive.listBackups();
      if (!files.length) { app.toast('No backups in Drive'); return; }
      const ok = await confirmDialog({ title: 'Delete Drive backups?', body: `This permanently deletes ${files.length} backup file${files.length === 1 ? '' : 's'} from your Google Drive. Data on this device is not affected.`, confirmText: 'Delete', danger: true });
      if (!ok) return;
      const n = await gdrive.deleteAllBackups();
      app.toast(`Deleted ${n} file${n === 1 ? '' : 's'} from Drive`);
    } catch (err) {
      app.toast(err.message || String(err), { kind: 'error', timeout: 8000 });
    }
  };

  if (validId) {
    if (drive.connected && drive.needsDecision) {
      driveCard.appendChild(banner({ kind: 'warn', iconName: 'cloud', text: 'Google Drive already has a backup from another device or install. Tap “Back up now” to choose Merge or Replace.' }));
    }
    const actions = h('div', { class: 'btn-row' });
    if (!drive.connected) {
      actions.appendChild(driveButton(app, { intent: 'connect', label: STRINGS.connect, iconName: 'cloud' }));
    } else {
      actions.appendChild(driveButton(app, { intent: 'backup', label: STRINGS.backupNow, iconName: 'upload' }));
      actions.appendChild(driveButton(app, { intent: 'restore', label: STRINGS.restore, className: 'btn', iconName: 'download', onToken: showRestoreList }));
    }
    driveCard.appendChild(actions);
    driveCard.appendChild(restoreHost);

    if (drive.connected) {
      const auto = h('input', { type: 'checkbox', id: 'auto-backup', checked: settings.autoBackup, role: 'switch',
        onchange: (e) => app.repo.saveSettings({ autoBackup: e.target.checked }) });
      driveCard.appendChild(h('div', { class: 'toggle-row' },
        h('label', { for: 'auto-backup' }, h('span', null, STRINGS.auto), h('span', { class: 'field-hint' }, STRINGS.autoHint)),
        auto));
      if (gauth.hasValidToken()) {
        const exp = gauth.tokenExpiresAt();
        driveCard.appendChild(h('p', { class: 'muted small' }, `Signed in until about ${formatTime(new Date(exp).toISOString())}.`));
      }
      const more = h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: async () => {
          const ok = await confirmDialog({ title: 'Disconnect Google Drive?', body: 'Backups already in Drive are kept. You can reconnect any time.', confirmText: 'Disconnect' });
          if (!ok) return;
          await gdrive.disconnect();
          app.toast('Disconnected from Google Drive');
          app.navigate('/settings/backup');
        } }, STRINGS.disconnect));
      const delBtn = driveButton(app, { intent: 'delete', label: STRINGS.deleteAll, className: 'btn btn-ghost danger-text', onToken: confirmDeleteAll });
      more.appendChild(delBtn);
      driveCard.appendChild(more);
    }
  }

  // ---- Local ----
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'import-file', onchange: async (e) => {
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
  outlet.appendChild(h('section', { class: 'card', 'aria-labelledby': 'local-h' },
    h('h2', { id: 'local-h' }, icon('download', { size: 20 }), STRINGS.local),
    h('p', { class: 'muted' }, STRINGS.localIntro),
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn', onclick: () => exportJson().catch((err) => app.toast(err.message, { kind: 'error' })) }, icon('download', { size: 18 }), STRINGS.exportJson),
      h('label', { class: 'btn', for: 'import-file', tabindex: 0, role: 'button',
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } } }, icon('upload', { size: 18 }), STRINGS.importJson),
      fileInput),
    hasPre ? h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-ghost', onclick: async () => {
      const ok = await confirmDialog({ title: 'Undo last restore?', body: 'Your data goes back to how it was right before the last restore or import.', confirmText: 'Undo restore' });
      if (!ok) return;
      await app.repo.undoRestore();
      app.toast('Restore undone');
    } }, STRINGS.undo)) : null));

  if (app.flags.openRestore && gauth.hasValidToken()) {
    app.flags.openRestore = false;
    showRestoreList();
  }
  if (app.flags.openDelete && gauth.hasValidToken()) {
    app.flags.openDelete = false; // resumed after the iOS redirect sign-in
    setTimeout(confirmDeleteAll, 0);
  }
  return () => offStatus();
}
