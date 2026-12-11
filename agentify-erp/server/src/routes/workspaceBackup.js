// Full workspace backup and restore for the workspace's own Super Admins (Settings > Backup & Restore).
// Making a backup and uploading a file to restore both need the person's password again (and their 2FA code when on).
import fs from 'node:fs';
import { Router } from 'express';
import multer from 'multer';
import { requireStaff } from '../rbac.js';
import { audit } from '../audit.js';
import { keepContext } from '../context.js';
import { asyncH, HttpError } from '../util.js';
import { listJobs, startBackup, startRestoreCheck, confirmRestore, cancelJob, downloadPath, recheckUser, incomingDir, MAX_UPLOAD_BYTES, KEEP_DAYS, appVersion } from '../services/workspaceBackup.js';

const r = Router();
r.use(requireStaff);
r.use((req, _res, next) => (req.user?.isSuper ? next() : next(new HttpError(403, 'Only a Super Admin can make or restore a full backup'))));

const origin = (req) => `${req.protocol}://${req.get('host')}`;
const tenantOf = (req) => {
  if (!req.tenant) throw new HttpError(400, 'Full backups are made per workspace');
  return req.tenant;
};

r.get('/', (req, res) => res.json({ slug: tenantOf(req).slug, jobs: listJobs(tenantOf(req).id), keep_days: KEEP_DAYS(), max_upload_mb: Math.round(MAX_UPLOAD_BYTES() / 1048576), app_version: appVersion() }));

r.post('/', asyncH((req, res) => {
  const t = tenantOf(req);
  const u = recheckUser(req.user.id, req.body || {});
  const job = startBackup(t, { by: u.email, via: 'workspace', notify: u.email, origin: origin(req) });
  audit(req, 'Started a full workspace backup', 'settings', job.id);
  res.status(202).json(job);
}));

r.get('/:id(\\d+)/download', asyncH((req, res) => {
  const t = tenantOf(req);
  const { file, name } = downloadPath(t.id, req.params.id);
  audit(req, 'Downloaded a full workspace backup', 'settings', req.params.id);
  res.setHeader('Cache-Control', 'private, no-store');
  res.download(file, name);
}));

r.delete('/:id(\\d+)', asyncH((req, res) => {
  const out = cancelJob(tenantOf(req).id, req.params.id);
  audit(req, 'Deleted a backup file', 'settings', req.params.id);
  res.json(out);
}));

// ---- restore: upload (checked in the background), then confirm
const upload = multer({ dest: incomingDir(), limits: { fileSize: MAX_UPLOAD_BYTES(), files: 1, fields: 10 } }).single('file');
r.post('/restore', (req, res, next) => upload(req, res, keepContext((err) => {
  const drop = () => { if (req.file?.path) fs.rmSync(req.file.path, { force: true }); };
  if (err) { drop(); return next(err.code === 'LIMIT_FILE_SIZE' ? new HttpError(413, `The file is larger than ${Math.round(MAX_UPLOAD_BYTES() / 1048576)} MB`) : err); }
  try {
    if (!req.file) throw new HttpError(400, 'Choose the backup file (.zip) to upload');
    const t = tenantOf(req);
    recheckUser(req.user.id, req.body || {});
    const job = startRestoreCheck(t, req.file.path, { by: req.user.email, via: 'workspace' });
    audit(req, 'Uploaded a backup to restore', 'settings', job.id);
    res.status(202).json(job);
  } catch (e) { drop(); next(e); }
})));

r.post('/restore/:id(\\d+)/confirm', asyncH((req, res) => {
  const t = tenantOf(req);
  const u = recheckUser(req.user.id, req.body || {});
  audit(req, 'Restored the workspace from a backup (started)', 'settings', req.params.id);
  const job = confirmRestore(t.id, req.params.id, { confirmSlug: req.body?.confirm_slug, by: u.email, notify: u.email,
    restorer: { email: u.email, name: u.name, password_hash: u.password_hash } });
  res.status(202).json(job);
}));

export default r;
