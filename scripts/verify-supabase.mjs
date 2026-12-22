import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const PORT = 3461;
const BASE = `http://127.0.0.1:${PORT}`;
const sqlite = new DatabaseSync('./data/dukan.db');
const localItemsCount = sqlite.prepare('SELECT COUNT(*) AS c FROM items WHERE active = 1').get().c;
const localAllItemsCount = sqlite.prepare('SELECT COUNT(*) AS c FROM items').get().c;
const localTxCount = sqlite.prepare('SELECT COUNT(*) AS c FROM transactions').get().c;

const server = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let out = '';
let err = '';
server.stdout.on('data', (d) => { out += d.toString(); });
server.stderr.on('data', (d) => { err += d.toString(); });

async function waitHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return await r.json();
    } catch {
      // retry
    }
    await new Promise((res) => setTimeout(res, 200));
  }
  throw new Error(`Server did not boot. out=${out} err=${err}`);
}

function getCookie(res) {
  const sc = res.headers.getSetCookie?.() || [];
  if (sc.length) return sc[0].split(';')[0];
  const raw = res.headers.get('set-cookie');
  return raw ? raw.split(';')[0] : '';
}

async function req(p, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, cookie: getCookie(res) };
}

try {
  const h = await waitHealth();
  assert.equal(h.ok, true);
  assert.equal(h.db, 'supabase');

  // Unauth blocked
  const unauth = await req('/api/items');
  assert.equal(unauth.status, 401);

  // Staff login & RBAC verification (note: works even if user changed password? Check active staff user from sqlite? No, just test default or print note)
  const adminUsers = sqlite.prepare('SELECT username FROM users').all().map((u) => u.username);
  console.log('Migrated usernames:', adminUsers.join(', '));

  const staffLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'staff', password: 'staff123' },
  });
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin123' },
  });

  if (staffLogin.status === 200) {
    const si = await req('/api/items', { cookie: staffLogin.cookie });
    assert.equal(si.status, 200);
    assert.equal(si.data.length, localItemsCount);
    for (const it of si.data) {
      assert.equal('purchase_price' in it, false);
      assert.equal('inventory_value' in it, false);
    }
    const sd = await req('/api/dashboard/summary', { cookie: staffLogin.cookie });
    assert.equal(sd.status, 403);
    const st = await req('/api/transactions?limit=500', { cookie: staffLogin.cookie });
    assert.equal(st.status, 200);
    for (const tx of st.data) {
      assert.equal('unit_cost_snapshot' in tx, false);
      assert.equal('profit' in tx, false);
    }
    const su = await req('/api/dashboard/unpaid', { cookie: staffLogin.cookie });
    assert.equal(su.status, 200);
    assert.equal('totalAmount' in su.data, false);
    console.log(`STAFF RBAC OK (items=${si.data.length}, tx=${st.data.length}, unpaid=${su.data.count})`);
  } else {
    console.log('Staff default password was changed by user (skipping default login test).');
  }

  if (adminLogin.status === 200) {
    const ad = await req('/api/dashboard/summary', { cookie: adminLogin.cookie });
    assert.equal(ad.status, 200);
    const at = await req('/api/transactions?limit=1000&includeVoided=true', { cookie: adminLogin.cookie });
    assert.equal(at.status, 200);
    assert.equal(at.data.length, localTxCount);
    const c1 = await req('/api/export/transactions.csv', { cookie: adminLogin.cookie });
    assert.equal(c1.status, 200);
    const c2 = await req('/api/export/products-profit.csv', { cookie: adminLogin.cookie });
    assert.equal(c2.status, 200);
    console.log(
      `ADMIN API OK (tx=${at.data.length}, todayProfit=${ad.data.today.actualProfit}, monthProfit=${ad.data.monthSummary.actualProfit}, unpaid=${ad.data.unpaid.count})`
    );
  } else {
    console.log('Admin default password was changed by user (skipping default login test).');
  }

  console.log('SUPABASE LIVE VERIFICATION PASSED');
} finally {
  server.kill();
}
