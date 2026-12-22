import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { pool, initSchema, withTransaction } from '../server/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sqlitePath = path.resolve(__dirname, '..', 'data', 'dukan.db');

if (!fs.existsSync(sqlitePath)) {
  throw new Error(`Local SQLite backup not found at ${sqlitePath}`);
}

const sqlite = new DatabaseSync(sqlitePath);

const settings = sqlite.prepare('SELECT key, value FROM settings').all();
const users = sqlite.prepare('SELECT * FROM users ORDER BY id ASC').all();
const items = sqlite.prepare('SELECT * FROM items ORDER BY id ASC').all();
const txs = sqlite.prepare('SELECT * FROM transactions ORDER BY id ASC').all();

const localStockSum = Math.round(items.reduce((s, i) => s + Number(i.stock_qty || 0), 0) * 100) / 100;
const localSalesTotal =
  Math.round(
    txs
      .filter((t) => !t.voided && t.tx_type === 'sale')
      .reduce((s, t) => s + Number(t.total_amount || 0), 0) * 100
  ) / 100;

await initSchema();

await withTransaction(async (client) => {
  // Wipe target tables only when running explicit migration from local DB
  await client.query('TRUNCATE TABLE sessions, transactions, items, users, settings RESTART IDENTITY CASCADE');

  for (const s of settings) {
    await client.query('INSERT INTO settings (key, value) VALUES ($1, $2)', [s.key, s.value]);
  }

  for (const u of users) {
    await client.query(
      `INSERT INTO users (id, name, username, password_hash, role, active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [u.id, u.name, u.username, u.password_hash, u.role, u.active, u.created_at]
    );
  }

  for (const it of items) {
    await client.query(
      `INSERT INTO items (id, sku, name, category, unit, stock_qty, low_stock_threshold, default_sell_price, purchase_price, active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        it.id,
        it.sku || '',
        it.name,
        it.category || 'General',
        it.unit || 'pcs',
        Number(it.stock_qty) || 0,
        Number(it.low_stock_threshold) || 0,
        it.default_sell_price ?? null,
        it.purchase_price ?? null,
        it.active,
        it.created_at,
        it.updated_at,
      ]
    );
  }

  for (const t of txs) {
    await client.query(
      `INSERT INTO transactions (
         id, tx_type, item_id, quantity, unit_rate, unit_cost_snapshot, total_amount,
         payment_status, paid_date, paid_by, paid_at, party_name, note, tx_date,
         created_by, voided, void_reason, voided_by, voided_at, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
      [
        t.id,
        t.tx_type,
        t.item_id,
        Number(t.quantity),
        t.unit_rate ?? null,
        t.unit_cost_snapshot ?? null,
        Number(t.total_amount) || 0,
        t.payment_status || 'paid',
        t.paid_date ?? (t.payment_status === 'unpaid' ? null : t.tx_date),
        t.paid_by ?? null,
        t.paid_at ?? null,
        t.party_name || '',
        t.note || '',
        t.tx_date,
        t.created_by ?? null,
        t.voided || 0,
        t.void_reason ?? null,
        t.voided_by ?? null,
        t.voided_at ?? null,
        t.created_at,
      ]
    );
  }

  // Advance sequences past migrated max IDs
  await client.query("SELECT setval(pg_get_serial_sequence('users','id'), COALESCE((SELECT MAX(id) FROM users), 1), (SELECT COUNT(*) > 0 FROM users))");
  await client.query("SELECT setval(pg_get_serial_sequence('items','id'), COALESCE((SELECT MAX(id) FROM items), 1), (SELECT COUNT(*) > 0 FROM items))");
  await client.query("SELECT setval(pg_get_serial_sequence('transactions','id'), COALESCE((SELECT MAX(id) FROM transactions), 1), (SELECT COUNT(*) > 0 FROM transactions))");
});

// Verify parity
const [sCnt, uCnt, iCnt, tCnt, stockRes, salesRes] = await Promise.all([
  pool.query('SELECT COUNT(*)::int AS c FROM settings'),
  pool.query('SELECT COUNT(*)::int AS c FROM users'),
  pool.query('SELECT COUNT(*)::int AS c FROM items'),
  pool.query('SELECT COUNT(*)::int AS c FROM transactions'),
  pool.query('SELECT COALESCE(SUM(stock_qty), 0) AS s FROM items'),
  pool.query("SELECT COALESCE(SUM(total_amount), 0) AS s FROM transactions WHERE voided = 0 AND tx_type = 'sale'"),
]);

const remoteStockSum = Math.round(Number(stockRes.rows[0].s) * 100) / 100;
const remoteSalesTotal = Math.round(Number(salesRes.rows[0].s) * 100) / 100;

console.log('MIGRATION PARITY CHECK:');
console.log(`  settings:     local=${settings.length} supabase=${sCnt.rows[0].c}`);
console.log(`  users:        local=${users.length} supabase=${uCnt.rows[0].c}`);
console.log(`  items:        local=${items.length} supabase=${iCnt.rows[0].c}`);
console.log(`  transactions: local=${txs.length} supabase=${tCnt.rows[0].c}`);
console.log(`  total stock:  local=${localStockSum} supabase=${remoteStockSum}`);
console.log(`  sales total:  local=${localSalesTotal} supabase=${remoteSalesTotal}`);

if (
  settings.length !== sCnt.rows[0].c ||
  users.length !== uCnt.rows[0].c ||
  items.length !== iCnt.rows[0].c ||
  txs.length !== tCnt.rows[0].c ||
  localStockSum !== remoteStockSum ||
  localSalesTotal !== remoteSalesTotal
) {
  throw new Error('Parity mismatch detected after migration!');
}

await pool.end();
console.log('MIGRATION COMPLETE AND VERIFIED!');
