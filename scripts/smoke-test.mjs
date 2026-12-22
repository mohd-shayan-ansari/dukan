import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukan-smoke-'));
const dbPath = path.join(tmpDir, 'test.db');
const PORT = 3457;
const BASE = `http://127.0.0.1:${PORT}`;

const server = spawn(process.execPath, ['--no-warnings', 'server/index.js'], {
  env: { ...process.env, PORT: String(PORT), DB_PATH: dbPath },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stderrBuf = '';
let stdoutBuf = '';
let lastErr = '';
server.stderr.on('data', (d) => { stderrBuf += d.toString(); });
server.stdout.on('data', (d) => { stdoutBuf += d.toString(); });
server.on('error', (e) => { stderrBuf += `SPAWN ERR: ${e.message}\n`; });
server.on('exit', (code) => { if (code) stderrBuf += `EXIT CODE: ${code}\n`; });

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
      lastErr = `HTTP ${r.status}`;
    } catch (e) {
      lastErr = `${e.message} ${e.cause?.message || ''}`;
    }
    await new Promise((res) => setTimeout(res, 150));
  }
  throw new Error(`Server did not start. lastErr=${lastErr} stdout=${stdoutBuf} stderr=${stderrBuf}`);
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
  await waitForHealth();

  // 1. Unauthenticated access blocked
  const unauth = await req('/api/items');
  assert.equal(unauth.status, 401, 'Unauthenticated /api/items should be 401');

  // 2. Staff login & strict RBAC check
  const staffLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'staff', password: 'staff123' },
  });
  assert.equal(staffLogin.status, 200, 'Staff login should succeed');
  const staffCookie = staffLogin.cookie;
  assert.ok(staffCookie, 'Staff session cookie should be set');

  const staffItems = await req('/api/items', { cookie: staffCookie });
  assert.equal(staffItems.status, 200);
  assert.equal(staffItems.data.length, 72, 'Exactly 72 real catalog items expected');
  for (const it of staffItems.data) {
    assert.equal('purchase_price' in it, false, 'Staff must NOT receive purchase_price');
    assert.equal('inventory_value' in it, false, 'Staff must NOT receive inventory_value');
  }

  const staffDash = await req('/api/dashboard/summary', { cookie: staffCookie });
  assert.equal(staffDash.status, 403, 'Staff cannot access admin dashboard');

  const staffCreateItem = await req('/api/items', {
    method: 'POST',
    cookie: staffCookie,
    body: { name: 'Hack' },
  });
  assert.equal(staffCreateItem.status, 403, 'Staff cannot create items');

  // 3. Admin sets opening stock on Mayur (PG-01) and tests full workflow
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin123' },
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = adminLogin.cookie;

  const mayur = staffItems.data.find((i) => i.name === 'Mayur');
  assert.ok(mayur, 'Mayur item must exist');

  const adjRes = await req(`/api/items/${mayur.id}/adjust-stock`, {
    method: 'POST',
    cookie: adminCookie,
    body: { stock_qty: 100, reason: 'Opening stock' },
  });
  assert.equal(adjRes.status, 200);
  assert.equal(adjRes.data.stock_qty, 100);

  // Staff records Sale (unpriced first), Site Out, Sale Return, Site Return
  const saleRes = await req('/api/transactions', {
    method: 'POST',
    cookie: staffCookie,
    body: { tx_type: 'sale', item_id: mayur.id, quantity: 10, unit_rate: 150 },
  });
  assert.equal(saleRes.status, 201);
  assert.equal(saleRes.data.total_amount, 1500);

  const siteOutRes = await req('/api/transactions', {
    method: 'POST',
    cookie: staffCookie,
    body: { tx_type: 'site_out', item_id: mayur.id, quantity: 5 },
  });
  assert.equal(siteOutRes.status, 201);
  assert.equal(siteOutRes.data.unit_rate, null, 'Site transfer requires no rate');
  assert.equal(siteOutRes.data.total_amount, 0);

  const retSaleRes = await req('/api/transactions', {
    method: 'POST',
    cookie: staffCookie,
    body: { tx_type: 'return_sale', item_id: mayur.id, quantity: 2, unit_rate: 150 },
  });
  assert.equal(retSaleRes.status, 201);

  const retSiteRes = await req('/api/transactions', {
    method: 'POST',
    cookie: staffCookie,
    body: { tx_type: 'return_site', item_id: mayur.id, quantity: 1 },
  });
  assert.equal(retSiteRes.status, 201);

  // Stock: 100 - 10 - 5 + 2 + 1 = 88
  const afterItems = await req('/api/items', { cookie: staffCookie });
  const mayurAfter = afterItems.data.find((i) => i.id === mayur.id);
  assert.equal(mayurAfter.stock_qty, 88, 'Stock arithmetic mismatch');

  // Cannot sell more than stock
  const overSell = await req('/api/transactions', {
    method: 'POST',
    cookie: staffCookie,
    body: { tx_type: 'sale', item_id: mayur.id, quantity: 999, unit_rate: 150 },
  });
  assert.equal(overSell.status, 400);

  // Admin verifies Staff tx has no cost/profit fields
  const staffTx = await req('/api/transactions', { cookie: staffCookie });
  assert.equal(staffTx.status, 200);
  for (const tx of staffTx.data) {
    assert.equal('unit_cost_snapshot' in tx, false);
    assert.equal('profit' in tx, false);
    assert.equal('cost_total' in tx, false);
  }

  // Backfill purchase price for Mayur -> 110 (8 net sold * (150 - 110) = 320 profit)
  const setCost = await req(`/api/items/${mayur.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { purchase_price: 110, backfill_mode: 'missing' },
  });
  assert.equal(setCost.status, 200);
  assert.equal(setCost.data.backfilled_count, 2, 'Sale + return_sale backfilled');

  const dashAfter = await req('/api/dashboard/summary', { cookie: adminCookie });
  assert.equal(dashAfter.data.today.actualProfit, 320, 'Net profit should be 8 * (150 - 110) = 320');

  // Void site_out (qty 5) -> stock becomes 88 + 5 = 93
  const voidRes = await req(`/api/transactions/${siteOutRes.data.id}/void`, {
    method: 'POST',
    cookie: adminCookie,
    body: { reason: 'Test void' },
  });
  assert.equal(voidRes.status, 200);
  assert.equal(voidRes.data.next_stock, 93);

  // 4. Paid / Unpaid sale flow:
  // Staff enters UNPAID sale of 4 bags of Mayur @ 150 (= 600; cost 110 -> held profit 160)
  const unpaidSale = await req('/api/transactions', {
    method: 'POST',
    cookie: staffCookie,
    body: {
      tx_type: 'sale',
      item_id: mayur.id,
      quantity: 4,
      unit_rate: 150,
      payment_status: 'unpaid',
      party_name: 'Raju Contractor',
    },
  });
  assert.equal(unpaidSale.status, 201);
  assert.equal(unpaidSale.data.payment_status, 'unpaid');
  assert.equal(unpaidSale.data.paid_date, null);
  assert.equal('profit' in unpaidSale.data, false, 'Staff must not see profit on unpaid sale');

  // Stock MUST deduct immediately: 93 - 4 = 89
  const itemsAfterUnpaid = await req('/api/items', { cookie: staffCookie });
  assert.equal(itemsAfterUnpaid.data.find((i) => i.id === mayur.id).stock_qty, 89);

  // Dashboard profit MUST NOT include the unpaid sale yet (still 320!)
  const dashUnpaid = await req('/api/dashboard/summary', { cookie: adminCookie });
  assert.equal(dashUnpaid.data.today.actualProfit, 320, 'Unpaid sale must NOT be added to profit yet');
  assert.equal(dashUnpaid.data.unpaid.count, 1);
  assert.equal(dashUnpaid.data.unpaid.totalQty, 4);
  assert.equal(dashUnpaid.data.unpaid.totalAmount, 600);
  assert.equal(dashUnpaid.data.unpaid.entries[0].pending_profit, 160);

  // Staff unpaid view strips profit & cost
  const staffUnpaid = await req('/api/dashboard/unpaid', { cookie: staffCookie });
  assert.equal(staffUnpaid.status, 200);
  assert.equal('totalAmount' in staffUnpaid.data, false);
  assert.equal('pending_profit' in staffUnpaid.data.entries[0], false);
  assert.equal('unit_cost_snapshot' in staffUnpaid.data.entries[0], false);

  // Mark unpaid sale as PAID on future date 2026-12-25
  const markPaid = await req(`/api/transactions/${unpaidSale.data.id}/mark-paid`, {
    method: 'POST',
    cookie: staffCookie,
    body: { paid_date: '2026-12-25', note: 'UPI received' },
  });
  assert.equal(markPaid.status, 200);
  assert.equal(markPaid.data.payment_status, 'paid');
  assert.equal(markPaid.data.paid_date, '2026-12-25');

  // Stock must NOT be deducted a second time (stays 89!)
  const itemsAfterPaid = await req('/api/items', { cookie: staffCookie });
  assert.equal(itemsAfterPaid.data.find((i) => i.id === mayur.id).stock_qty, 89);

  // Unpaid list is now empty; profit appears on 2026-12-25 (160) & month total = 480!
  const dashPaidLater = await req('/api/dashboard/summary?date=2026-12-25&month=2026-12', {
    cookie: adminCookie,
  });
  assert.equal(dashPaidLater.data.unpaid.count, 0);
  assert.equal(dashPaidLater.data.today.actualProfit, 160, 'Settled sale profit should appear on paid_date');
  assert.equal(dashPaidLater.data.monthSummary.actualProfit, 480, 'Month profit should be 320 + 160 = 480');

  // Verify CSV exports return 200
  const csv1 = await req('/api/export/transactions.csv', { cookie: adminCookie });
  assert.equal(csv1.status, 200);
  assert.ok(csv1.data.includes('Mayur'));

  const csv2 = await req('/api/export/products-profit.csv', { cookie: adminCookie });
  assert.equal(csv2.status, 200);
  assert.ok(csv2.data.includes('Actual Profit'));

  console.log('ALL SMOKE TESTS PASSED');
} finally {
  server.kill();
  await new Promise((res) => setTimeout(res, 200));
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore Windows file lock during exit
  }
}
