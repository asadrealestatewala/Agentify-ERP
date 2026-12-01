import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-signup-limit-'));
process.env.ERP_DATA_DIR = dir;
process.env.ERP_UPLOAD_DIR = path.join(dir, 'uploads');
process.env.ERP_DB = path.join(dir, 'legacy.db');
process.env.ERP_PLATFORM_DB = path.join(dir, 'platform.db');
process.env.ERP_BASE_DOMAIN = 'erp.test';
process.env.ERP_DEMO = '0';
process.env.ADMIN_EMAIL = 'owner@legacy.test';
process.env.ADMIN_PASSWORD = 'Legacy@12345';
process.env.LOGIN_LIMIT = '1000';
process.env.SIGNUP_LIMIT = '2';
process.env.ERP_MAIL_QUIET = '1';

const { createApp } = await import('../src/index.js');
let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); const { closeDbs } = await import('../src/db.js'); closeDbs(); });

const call = (body) => new Promise((resolve, reject) => {
  const data = JSON.stringify(body);
  const req = http.request({ host: '127.0.0.1', port, path: '/api/platform/signup', method: 'POST', headers: { Host: 'erp.test', 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
    let t = ''; res.on('data', (c) => { t += c; });
    res.on('end', () => { let d; try { d = JSON.parse(t); } catch { d = t; } resolve({ status: res.statusCode, data: d }); });
  });
  req.on('error', reject); req.write(data); req.end();
});
const signup = (slug, extra = {}) => call({ accept_terms: true, slug, company_name: `${slug} Realty`, admin_name: 'Owner', admin_email: `${slug}@example.test`, admin_password: 'Tenant@12345', ...extra });

test('failed signup attempts do not use up the hourly signup limit', async () => {
  for (let i = 0; i < 4; i++) {
    const bad = await signup(`typo${i}`, { accept_terms: false });
    assert.ok(bad.status >= 400 && bad.status < 500 && bad.status !== 429, `attempt ${i} should fail on validation, got ${bad.status}`);
  }
  assert.ok([200, 201].includes((await signup('first-co')).status));
  assert.ok([200, 201].includes((await signup('second-co')).status));
  const third = await signup('third-co');
  assert.equal(third.status, 429);
  assert.match(third.data.error, /Too many signups/);
});
