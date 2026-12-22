import 'dotenv/config';
import crypto from 'node:crypto';
import pg from 'pg';
import { SHOP_CATALOG } from './catalog.js';

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is missing. Add your Supabase connection string to .env');
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: process.env.VERCEL ? 2 : 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000,
});

pool.on('error', (err) => {
  console.error('Unexpected Postgres pool error:', err.message);
});

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

// Always compute shop date in India Standard Time so hosting on a UTC server stays accurate.
export function localToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.SHOP_TZ || 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  return `${y}-${m}-${d}`;
}

export function localMonth() {
  return localToday().slice(0, 7);
}

export async function query(text, params = []) {
  return pool.query(text, params);
}

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at BIGINT NOT NULL,
      created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
    );

    CREATE TABLE IF NOT EXISTS items (
      id SERIAL PRIMARY KEY,
      sku TEXT DEFAULT '',
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      unit TEXT NOT NULL DEFAULT 'pcs',
      stock_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
      low_stock_threshold DOUBLE PRECISION NOT NULL DEFAULT 5,
      default_sell_price DOUBLE PRECISION,
      purchase_price DOUBLE PRECISION,
      active INTEGER NOT NULL DEFAULT 1,
      pending_review INTEGER NOT NULL DEFAULT 0,
      requested_by INTEGER REFERENCES users(id),
      request_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS'),
      updated_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
    );

    -- Safe migrations for existing Supabase databases
    ALTER TABLE items ADD COLUMN IF NOT EXISTS pending_review INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE items ADD COLUMN IF NOT EXISTS requested_by INTEGER REFERENCES users(id);
    ALTER TABLE items ADD COLUMN IF NOT EXISTS request_note TEXT NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS transactions (
      id SERIAL PRIMARY KEY,
      tx_type TEXT NOT NULL CHECK (tx_type IN ('sale', 'site_out', 'return_sale', 'return_site', 'purchase', 'adjustment')),
      item_id INTEGER NOT NULL REFERENCES items(id),
      quantity DOUBLE PRECISION NOT NULL,
      unit_rate DOUBLE PRECISION,
      unit_cost_snapshot DOUBLE PRECISION,
      total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'unpaid')),
      paid_date TEXT,
      paid_by INTEGER REFERENCES users(id),
      paid_at TEXT,
      party_name TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      tx_date TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id),
      voided INTEGER NOT NULL DEFAULT 0,
      void_reason TEXT,
      voided_by INTEGER REFERENCES users(id),
      voided_at TEXT,
      created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
    );

    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(tx_date);
    CREATE INDEX IF NOT EXISTS idx_tx_type ON transactions(tx_type);
    CREATE INDEX IF NOT EXISTS idx_tx_item ON transactions(item_id);
    CREATE INDEX IF NOT EXISTS idx_tx_payment ON transactions(payment_status, paid_date);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS vehicle_entries (
      id SERIAL PRIMARY KEY,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('bhada', 'expense')),
      expense_category TEXT NOT NULL DEFAULT '',
      trip_for TEXT NOT NULL DEFAULT 'customer' CHECK (trip_for IN ('customer', 'site', 'other')),
      amount DOUBLE PRECISION NOT NULL CHECK (amount >= 0),
      payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'unpaid')),
      paid_date TEXT,
      paid_by INTEGER REFERENCES users(id),
      paid_at TEXT,
      party_name TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      entry_date TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id),
      voided INTEGER NOT NULL DEFAULT 0,
      void_reason TEXT,
      voided_by INTEGER REFERENCES users(id),
      voided_at TEXT,
      created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
    );

    CREATE INDEX IF NOT EXISTS idx_vehicle_date ON vehicle_entries(entry_date);
    CREATE INDEX IF NOT EXISTS idx_vehicle_type ON vehicle_entries(entry_type);
    CREATE INDEX IF NOT EXISTS idx_vehicle_payment ON vehicle_entries(payment_status, paid_date);

    -- Enable RLS with no public anon policies so Supabase PostgREST cannot expose shop data publicly.
    -- Our Express backend connects as the database owner via DATABASE_URL.
    ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
    ALTER TABLE users ENABLE ROW LEVEL SECURITY;
    ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE items ENABLE ROW LEVEL SECURITY;
    ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE vehicle_entries ENABLE ROW LEVEL SECURITY;
  `);
}

export async function getSettings() {
  const { rows } = await pool.query('SELECT key, value FROM settings');
  const map = {
    shop_name: 'Ansari POP',
    site_name: 'Sister Firm (Site)',
    currency: '₹',
  };
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

export async function setSetting(key, value) {
  await pool.query(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, String(value)]
  );
}

export async function seedIfEmpty() {
  const { rows: uRows } = await pool.query('SELECT COUNT(*)::int AS c FROM users');
  if (uRows[0].c === 0) {
    await pool.query(
      'INSERT INTO users (name, username, password_hash, role, active) VALUES ($1, $2, $3, $4, 1)',
      ['Shop Owner', 'admin', hashPassword('admin123'), 'admin']
    );
    await pool.query(
      'INSERT INTO users (name, username, password_hash, role, active) VALUES ($1, $2, $3, $4, 1)',
      ['Counter Staff', 'staff', hashPassword('staff123'), 'staff']
    );
  }

  const { rows: sRows } = await pool.query("SELECT value FROM settings WHERE key = 'seeded'");
  if (sRows[0]?.value === 'true') return;

  await setSetting('shop_name', 'Ansari POP');
  await setSetting('site_name', 'Sister Firm (Site)');
  await setSetting('currency', '₹');

  const { rows: iRows } = await pool.query('SELECT COUNT(*)::int AS c FROM items');
  if (iRows[0].c === 0) {
    for (const it of SHOP_CATALOG) {
      await pool.query(
        `INSERT INTO items (sku, name, category, unit, stock_qty, low_stock_threshold, default_sell_price, purchase_price, active)
         VALUES ($1, $2, $3, $4, 0, $5, NULL, NULL, 1)`,
        [it.sku, it.name, it.category, it.unit, it.low]
      );
    }
  }

  await setSetting('seeded', 'true');
}
