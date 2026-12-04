import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-rentprice-'));
process.env.ERP_DATA_DIR = dir;
process.env.ERP_UPLOAD_DIR = path.join(dir, 'uploads');
process.env.ERP_DB = path.join(dir, 'test.db');
process.env.LOGIN_LIMIT = '1000';

const { createApp } = await import('../src/index.js');

let server, base;
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });

async function client(identifier, password = 'Demo@12345') {
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const l = await call('POST', '/api/auth/login', { identifier, password });
  assert.equal(l.status, 200, `login failed for ${identifier}`);
  return { post: (u, b) => call('POST', u, b || {}), put: (u, b) => call('PUT', u, b) };
}

test('a property for rent saves without a sale price; the rent is optional and never discounted', async () => {
  const admin = await client('admin@expertdevelopers.pk');
  const noPrice = await admin.post('/api/properties', { title: 'Lower portion H.No 1255', purpose: 'Rent', property_type: 'House', city: 'Islamabad', total_price: '' });
  assert.equal(noPrice.status, 201, JSON.stringify(noPrice.data));
  assert.equal(noPrice.data.net_price, 0);

  const withRent = await admin.post('/api/properties', { title: 'Shop 4 for rent', purpose: 'Rent', property_type: 'Shop', city: 'Islamabad', total_price: 85000, discount: 99999 });
  assert.equal(withRent.status, 201, JSON.stringify(withRent.data));
  assert.equal(withRent.data.net_price, 85000, 'monthly rent kept, discount ignored for rent');
  assert.equal(withRent.data.discount, 0);

  // sale properties keep their price checks
  const bad = await admin.post('/api/properties', { title: 'Plot for sale', purpose: 'Sell', property_type: 'House', city: 'Islamabad', total_price: 1000, discount: 5000 });
  assert.equal(bad.status, 400);

  // publishing a rental without rent explains what is missing
  const pub = await admin.post(`/api/properties/${noPrice.data.id}/publish`);
  assert.equal(pub.status, 400);
  assert.match(pub.data.error, /monthly rent/);
});
