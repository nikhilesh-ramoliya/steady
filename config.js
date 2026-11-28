// Steady build-time configuration. APP_VERSION must equal VERSION in sw.js (checked by tests).
export const APP_VERSION = '1.1.3';
// Optional: put your own Google OAuth Web client ID here to ship a default.
// Users can also enter one in Settings → Backup. Never put a client secret here.
export const DEFAULT_GOOGLE_CLIENT_ID = '';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const BACKUP_FILE = 'steady-backup.json';
export const DAILY_SNAPSHOTS_KEEP = 7;
