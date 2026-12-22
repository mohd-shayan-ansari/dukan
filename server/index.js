import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  query,
  initSchema,
  seedIfEmpty,
  getSettings,
  setSetting,
  hashPassword,
  verifyPassword,
  localToday,
  localMonth,
  withTransaction,
} from './db.js';
import {
  createSession,
  deleteSession,
  setSessionCookie,
  clearSessionCookie,
  getTokenFromRequest,
  getUserFromRequest,
  requireAuth,
  requireAdmin,
} from './auth.js';
import {
  getMonthDateRange,
  computePeriodSummary,
  computeDailySeriesForMonth,
  computeProductBreakdown,
  computeUnpaidSummary,
} from './analytics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

let readyPromise = null;
export function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await initSchema();
      await seedIfEmpty();
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

// Ensure database schema is ready on serverless cold starts
app.use('/api', async (_req, _res, next) => {
  try {
    await ensureReady();
    next();
  } catch (err) {
    next(err);
  }
});

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function toFiniteNumber(val, fallback = null) {
  if (val === '' || val === null || val === undefined) return fallback;
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

function isValidYMD(str) {
  return typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str);
}

function csvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

function sanitizeItemForRole(row, role) {
  const base = {
    id: Number(row.id),
    sku: row.sku || '',
    name: row.name,
    category: row.category,
    unit: row.unit,
    stock_qty: round2(row.stock_qty),
    low_stock_threshold: round2(row.low_stock_threshold),
    default_sell_price: row.default_sell_price !== null && row.default_sell_price !== undefined ? Number(row.default_sell_price) : null,
    active: Boolean(row.active),
    pending_review: Boolean(row.pending_review),
    is_low_stock: Boolean(row.active) && Number(row.stock_qty) <= Number(row.low_stock_threshold),
    updated_at: row.updated_at,
  };
  if (role === 'admin') {
    const cost = row.purchase_price !== null && row.purchase_price !== undefined ? Number(row.purchase_price) : null;
    base.purchase_price = cost;
    base.inventory_value = cost != null ? round2(Number(row.stock_qty) * cost) : null;
    base.unpriced_sales_count = Number(row.unpriced_sales_count || 0);
    base.requested_by_name = row.requested_by_name || '';
    base.request_note = row.request_note || '';
  }
  return base;
}

function sanitizeTxForRole(row, role) {
  const isUnpaidSale = row.tx_type === 'sale' && row.payment_status === 'unpaid';
  const base = {
    id: Number(row.id),
    tx_type: row.tx_type,
    item_id: Number(row.item_id),
    item_name: row.item_name,
    item_sku: row.item_sku || '',
    item_unit: row.item_unit,
    quantity: round2(row.quantity),
    unit_rate: row.unit_rate !== null && row.unit_rate !== undefined ? Number(row.unit_rate) : null,
    total_amount: round2(row.total_amount),
    payment_status: row.payment_status || 'paid',
    paid_date: row.paid_date || null,
    party_name: row.party_name || '',
    note: row.note || '',
    tx_date: row.tx_date,
    created_by: row.created_by !== null && row.created_by !== undefined ? Number(row.created_by) : null,
    created_by_name: row.created_by_name || 'Unknown',
    voided: Boolean(row.voided),
    void_reason: row.void_reason || '',
    created_at: row.created_at,
  };

  if (role === 'admin') {
    const hasCost = row.unit_cost_snapshot !== null && row.unit_cost_snapshot !== undefined;
    base.unit_cost_snapshot = hasCost ? Number(row.unit_cost_snapshot) : null;
    if (row.tx_type === 'sale') {
      if (isUnpaidSale) {
        base.cost_total = null;
        base.profit = null;
        base.pending_profit = hasCost
          ? round2(Number(row.total_amount) - Number(row.quantity) * Number(row.unit_cost_snapshot))
          : null;
      } else {
        base.cost_total = hasCost ? round2(Number(row.quantity) * Number(row.unit_cost_snapshot)) : null;
        base.profit = hasCost ? round2(Number(row.total_amount) - base.cost_total) : null;
      }
    } else if (row.tx_type === 'return_sale') {
      base.cost_total = hasCost ? round2(-(Number(row.quantity) * Number(row.unit_cost_snapshot))) : null;
      base.profit = hasCost
        ? round2(-(Number(row.total_amount) - Number(row.quantity) * Number(row.unit_cost_snapshot)))
        : null;
    } else {
      base.cost_total = null;
      base.profit = null;
    }
  }
  return base;
}

function stockDeltaForTx(txType, quantity) {
  const q = Number(quantity) || 0;
  switch (txType) {
    case 'sale':
    case 'site_out':
      return -q;
    case 'return_sale':
    case 'return_site':
    case 'purchase':
    case 'adjustment':
      return q;
    default:
      return 0;
  }
}

const nowKolkataSql = "to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')";

// --- Public & Health ---
app.get('/api/health', async (req, res, next) => {
  try {
    await query('SELECT 1');
    res.json({ ok: true, db: 'supabase', today: localToday() });
  } catch (err) {
    next(err);
  }
});

app.get('/api/public/info', async (req, res, next) => {
  try {
    const s = await getSettings();
    res.json({
      shop_name: s.shop_name,
      site_name: s.site_name,
      currency: s.currency,
    });
  } catch (err) {
    next(err);
  }
});

// --- Auth ---
app.get('/api/auth/me', async (req, res, next) => {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return res.status(401).json({ error: 'Not authenticated' });
    const settings = await getSettings();
    res.json({ user, settings, today: localToday(), currentMonth: localMonth() });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }
    const { rows } = await query(
      'SELECT id, name, username, password_hash, role, active FROM users WHERE LOWER(username) = $1',
      [username]
    );
    const row = rows[0];
    if (!row || !row.active || !verifyPassword(password, row.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }
    const { token } = await createSession(row.id);
    setSessionCookie(res, token);
    const settings = await getSettings();
    res.json({
      user: {
        id: Number(row.id),
        name: row.name,
        username: row.username,
        role: row.role,
        active: Boolean(row.active),
      },
      settings,
      today: localToday(),
      currentMonth: localMonth(),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/logout', async (req, res, next) => {
  try {
    const token = getTokenFromRequest(req);
    await deleteSession(token);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// --- Settings ---
app.get('/api/settings', requireAuth, async (req, res, next) => {
  try {
    res.json(await getSettings());
  } catch (err) {
    next(err);
  }
});

app.patch('/api/settings', requireAdmin, async (req, res, next) => {
  try {
    const allowed = ['shop_name', 'site_name', 'currency'];
    for (const key of allowed) {
      if (req.body?.[key] !== undefined) {
        const val = String(req.body[key]).trim();
        if (val) await setSetting(key, val);
      }
    }
    res.json(await getSettings());
  } catch (err) {
    next(err);
  }
});

// --- Items / Inventory ---
app.get('/api/items', requireAuth, async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();
    const includeInactive = req.user.role === 'admin' && req.query.includeInactive === 'true';
    const lowStockOnly = req.query.lowStockOnly === 'true';

    const where = [];
    const params = [];

    if (!includeInactive) where.push('i.active = 1');
    if (category && category !== 'All') {
      params.push(category);
      where.push(`i.category = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      where.push(`(LOWER(i.name) LIKE $${idx} OR LOWER(COALESCE(i.sku, '')) LIKE $${idx} OR LOWER(i.category) LIKE $${idx})`);
    }
    if (lowStockOnly) {
      where.push('i.stock_qty <= i.low_stock_threshold');
    }

    const sql = `
      SELECT i.*,
        u.name AS requested_by_name,
        (SELECT COUNT(*)::int FROM transactions t
         WHERE t.item_id = i.id AND t.voided = 0 AND t.tx_type = 'sale' AND t.unit_cost_snapshot IS NULL) AS unpriced_sales_count
      FROM items i
      LEFT JOIN users u ON u.id = i.requested_by
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY i.active DESC, i.pending_review DESC, i.name ASC
    `;
    const { rows } = await query(sql, params);
    res.json(rows.map((r) => sanitizeItemForRole(r, req.user.role)));
  } catch (err) {
    next(err);
  }
});

// Staff (or Admin) can quickly add a missing product so selling never stops,
// flagging it with pending_review = 1 so Admin can review & add purchase price/details later.
app.post('/api/items/request', requireAuth, async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Item name is required.' });
    const unit = String(req.body?.unit || 'pcs').trim() || 'pcs';
    const note = String(req.body?.note || '').trim();

    // Reuse existing active item if an exact case-insensitive match already exists
    const { rows: existing } = await query(
      `SELECT i.*, u.name AS requested_by_name, 0 AS unpriced_sales_count
       FROM items i
       LEFT JOIN users u ON u.id = i.requested_by
       WHERE i.active = 1 AND LOWER(TRIM(i.name)) = LOWER($1)
       LIMIT 1`,
      [name]
    );
    if (existing[0]) {
      return res.json({ item: sanitizeItemForRole(existing[0], req.user.role), existed: true });
    }

    const { rows } = await query(
      `INSERT INTO items (sku, name, category, unit, stock_qty, low_stock_threshold, default_sell_price, purchase_price, active, pending_review, requested_by, request_note)
       VALUES ('', $1, 'Requested', $2, 0, 5, NULL, NULL, 1, 1, $3, $4)
       RETURNING *, 0 AS unpriced_sales_count`,
      [name, unit, req.user.id, note]
    );
    const created = { ...rows[0], requested_by_name: req.user.name };
    res.status(201).json({ item: sanitizeItemForRole(created, req.user.role), existed: false });
  } catch (err) {
    next(err);
  }
});

app.get('/api/items/categories', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query(
      'SELECT DISTINCT category FROM items WHERE active = 1 ORDER BY category ASC'
    );
    res.json(rows.map((r) => r.category));
  } catch (err) {
    next(err);
  }
});

app.post('/api/items', requireAdmin, async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Item name is required.' });

    const sku = String(req.body?.sku || '').trim();
    const category = String(req.body?.category || 'General').trim() || 'General';
    const unit = String(req.body?.unit || 'pcs').trim() || 'pcs';
    const stockQty = toFiniteNumber(req.body?.stock_qty, 0);
    const lowThreshold = toFiniteNumber(req.body?.low_stock_threshold, 5);
    const defaultSell = toFiniteNumber(req.body?.default_sell_price, null);
    const purchasePrice = toFiniteNumber(req.body?.purchase_price, null);

    if (stockQty < 0) return res.status(400).json({ error: 'Opening stock cannot be negative.' });
    if (purchasePrice !== null && purchasePrice < 0) {
      return res.status(400).json({ error: 'Purchase price cannot be negative.' });
    }
    if (defaultSell !== null && defaultSell < 0) {
      return res.status(400).json({ error: 'Selling price cannot be negative.' });
    }

    const { rows } = await query(
      `INSERT INTO items (sku, name, category, unit, stock_qty, low_stock_threshold, default_sell_price, purchase_price, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1)
       RETURNING *, 0 AS unpriced_sales_count`,
      [sku, name, category, unit, stockQty, Math.max(0, lowThreshold), defaultSell, purchasePrice]
    );
    res.status(201).json(sanitizeItemForRole(rows[0], 'admin'));
  } catch (err) {
    next(err);
  }
});

app.patch('/api/items/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { rows: exRows } = await query('SELECT * FROM items WHERE id = $1', [id]);
    const existing = exRows[0];
    if (!existing) return res.status(404).json({ error: 'Item not found.' });

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    if (!name) return res.status(400).json({ error: 'Item name is required.' });

    const sku = req.body?.sku !== undefined ? String(req.body.sku).trim() : existing.sku;
    const category =
      req.body?.category !== undefined ? String(req.body.category).trim() || 'General' : existing.category;
    const unit = req.body?.unit !== undefined ? String(req.body.unit).trim() || 'pcs' : existing.unit;
    const lowThreshold =
      req.body?.low_stock_threshold !== undefined
        ? Math.max(0, toFiniteNumber(req.body.low_stock_threshold, existing.low_stock_threshold))
        : existing.low_stock_threshold;
    const defaultSell =
      req.body?.default_sell_price !== undefined
        ? toFiniteNumber(req.body.default_sell_price, null)
        : existing.default_sell_price;
    const purchasePrice =
      req.body?.purchase_price !== undefined
        ? toFiniteNumber(req.body.purchase_price, null)
        : existing.purchase_price;
    const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : existing.active;
    const clearReview = req.body?.clear_review === true || req.body?.pending_review === false;
    const pendingReview = clearReview ? 0 : (req.body?.pending_review !== undefined ? (req.body.pending_review ? 1 : 0) : existing.pending_review);
    const backfillMode = req.body?.backfill_mode || 'none';

    if (purchasePrice !== null && purchasePrice < 0) {
      return res.status(400).json({ error: 'Purchase price cannot be negative.' });
    }
    if (defaultSell !== null && defaultSell < 0) {
      return res.status(400).json({ error: 'Selling price cannot be negative.' });
    }

    const result = await withTransaction(async (client) => {
      let backfilledCount = 0;
      await client.query(
        `UPDATE items
         SET sku = $1, name = $2, category = $3, unit = $4, low_stock_threshold = $5,
             default_sell_price = $6, purchase_price = $7, active = $8, pending_review = $9, updated_at = ${nowKolkataSql}
         WHERE id = $10`,
        [sku, name, category, unit, lowThreshold, defaultSell, purchasePrice, active, pendingReview, id]
      );

      if (purchasePrice !== null) {
        if (backfillMode === 'missing') {
          const r = await client.query(
            `UPDATE transactions
             SET unit_cost_snapshot = $1
             WHERE item_id = $2 AND voided = 0 AND tx_type IN ('sale', 'return_sale') AND unit_cost_snapshot IS NULL`,
            [purchasePrice, id]
          );
          backfilledCount = Number(r.rowCount || 0);
        } else if (backfillMode === 'all') {
          const r = await client.query(
            `UPDATE transactions
             SET unit_cost_snapshot = $1
             WHERE item_id = $2 AND voided = 0 AND tx_type IN ('sale', 'return_sale')`,
            [purchasePrice, id]
          );
          backfilledCount = Number(r.rowCount || 0);
        }
      }

      const { rows } = await client.query(
        `SELECT i.*,
          u.name AS requested_by_name,
          (SELECT COUNT(*)::int FROM transactions t
           WHERE t.item_id = i.id AND t.voided = 0 AND t.tx_type = 'sale' AND t.unit_cost_snapshot IS NULL) AS unpriced_sales_count
         FROM items i
         LEFT JOIN users u ON u.id = i.requested_by
         WHERE i.id = $1`,
        [id]
      );
      return { item: rows[0], backfilledCount };
    });

    res.json({
      ...sanitizeItemForRole(result.item, 'admin'),
      backfilled_count: result.backfilledCount,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/items/:id/adjust-stock', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const newQty = toFiniteNumber(req.body?.stock_qty, null);
  const reason = String(req.body?.reason || 'Manual stock count adjustment').trim();
  if (newQty === null || newQty < 0) {
    return res.status(400).json({ error: 'Valid non-negative stock quantity is required.' });
  }

  try {
    const result = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM items WHERE id = $1 FOR UPDATE', [id]);
      const item = rows[0];
      if (!item) throw Object.assign(new Error('Item not found.'), { status: 404 });
      const delta = round2(newQty - Number(item.stock_qty));
      if (delta === 0) return { ...item, unpriced_sales_count: 0 };

      await client.query(`UPDATE items SET stock_qty = $1, updated_at = ${nowKolkataSql} WHERE id = $2`, [
        newQty,
        id,
      ]);
      await client.query(
        `INSERT INTO transactions (tx_type, item_id, quantity, unit_rate, unit_cost_snapshot, total_amount, payment_status, paid_date, party_name, note, tx_date, created_by)
         VALUES ('adjustment', $1, $2, NULL, NULL, 0, 'paid', $3, 'Stock Count', $4, $3, $5)`,
        [id, delta, localToday(), `${reason} (${round2(item.stock_qty)} → ${round2(newQty)})`, req.user.id]
      );

      const { rows: updated } = await client.query('SELECT *, 0 AS unpriced_sales_count FROM items WHERE id = $1', [id]);
      return updated[0];
    });
    res.json(sanitizeItemForRole(result, 'admin'));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// --- Transactions ---
app.get('/api/transactions', requireAuth, async (req, res, next) => {
  try {
    const typeParam = String(req.query.type || '').trim();
    const paymentFilter = String(req.query.payment || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const itemId = toFiniteNumber(req.query.itemId, null);
    const search = String(req.query.search || '').trim().toLowerCase();
    const includeVoided = req.query.includeVoided === 'true';
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);

    const where = [];
    const params = [];

    if (!includeVoided) where.push('t.voided = 0');

    if (req.user.role === 'staff') {
      where.push("t.tx_type IN ('sale', 'site_out', 'return_sale', 'return_site')");
    }

    if (paymentFilter === 'unpaid') {
      where.push("t.tx_type = 'sale' AND t.payment_status = 'unpaid'");
    } else if (paymentFilter === 'paid') {
      where.push("t.payment_status = 'paid'");
    }

    if (typeParam && typeParam !== 'all') {
      const allowed =
        req.user.role === 'admin'
          ? ['sale', 'site_out', 'return_sale', 'return_site', 'purchase', 'adjustment']
          : ['sale', 'site_out', 'return_sale', 'return_site'];
      const requested = typeParam
        .split(',')
        .map((s) => s.trim())
        .filter((s) => allowed.includes(s));
      if (requested.length) {
        params.push(requested);
        where.push(`t.tx_type = ANY($${params.length}::text[])`);
      } else {
        return res.json([]);
      }
    }

    if (isValidYMD(from)) {
      params.push(from);
      where.push(`t.tx_date >= $${params.length}`);
    }
    if (isValidYMD(to)) {
      params.push(to);
      where.push(`t.tx_date <= $${params.length}`);
    }
    if (itemId !== null) {
      params.push(itemId);
      where.push(`t.item_id = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      where.push(
        `(LOWER(i.name) LIKE $${idx} OR LOWER(COALESCE(i.sku, '')) LIKE $${idx} OR LOWER(t.party_name) LIKE $${idx} OR LOWER(t.note) LIKE $${idx})`
      );
    }

    params.push(limit);

    const sql = `
      SELECT
        t.*,
        i.name AS item_name,
        i.sku AS item_sku,
        i.unit AS item_unit,
        u.name AS created_by_name
      FROM transactions t
      JOIN items i ON i.id = t.item_id
      LEFT JOIN users u ON u.id = t.created_by
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY t.tx_date DESC, t.id DESC
      LIMIT $${params.length}
    `;

    const { rows } = await query(sql, params);
    res.json(rows.map((r) => sanitizeTxForRole(r, req.user.role)));
  } catch (err) {
    next(err);
  }
});

app.post('/api/transactions', requireAuth, async (req, res) => {
  const txType = String(req.body?.tx_type || '').trim();
  const validTypes = ['sale', 'site_out', 'return_sale', 'return_site', 'purchase'];
  if (!validTypes.includes(txType)) {
    return res.status(400).json({ error: 'Invalid transaction type.' });
  }
  if (txType === 'purchase' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only Admin can enter stock purchases.' });
  }

  const itemId = toFiniteNumber(req.body?.item_id, null);
  const qty = toFiniteNumber(req.body?.quantity, null);
  if (itemId === null) return res.status(400).json({ error: 'Please select an item.' });
  if (qty === null || qty <= 0) {
    return res.status(400).json({ error: 'Quantity must be greater than zero.' });
  }

  const txDate = isValidYMD(req.body?.tx_date) ? req.body.tx_date : localToday();
  const note = String(req.body?.note || '').trim();
  const settings = await getSettings();
  let partyName = String(req.body?.party_name || '').trim();

  const paymentStatus =
    txType === 'sale' && req.body?.payment_status === 'unpaid' ? 'unpaid' : 'paid';
  const paidDate = paymentStatus === 'paid' ? txDate : null;
  const paidBy = paymentStatus === 'paid' ? req.user.id : null;

  let unitRate = null;
  if (txType === 'sale' || txType === 'return_sale' || txType === 'purchase') {
    unitRate = toFiniteNumber(req.body?.unit_rate, null);
    if (unitRate === null || unitRate < 0) {
      return res.status(400).json({ error: 'Please enter a valid rate (0 or more).' });
    }
  } else {
    if (!partyName) partyName = settings.site_name;
  }

  const priceMode = req.body?.price_mode || 'latest';
  const backfillMissing = req.body?.backfill_missing === true;

  try {
    const created = await withTransaction(async (client) => {
      const { rows: itemRows } = await client.query(
        'SELECT * FROM items WHERE id = $1 AND active = 1 FOR UPDATE',
        [itemId]
      );
      const item = itemRows[0];
      if (!item) {
        throw Object.assign(new Error('Selected item was not found or is inactive.'), { status: 404 });
      }

      // Allow selling / site transfers even when stock is 0 (stock can go negative)
      const delta = stockDeltaForTx(txType, qty);
      const nextStock = round2(Number(item.stock_qty) + delta);

      let unitCostSnapshot = null;
      if (txType === 'sale' || txType === 'return_sale') {
        unitCostSnapshot =
          item.purchase_price !== null && item.purchase_price !== undefined
            ? Number(item.purchase_price)
            : null;
      }

      const totalAmount = unitRate !== null ? round2(qty * unitRate) : 0;

      let nextPurchasePrice = item.purchase_price;
      if (txType === 'purchase') {
        if (priceMode === 'latest') {
          nextPurchasePrice = unitRate;
        } else if (priceMode === 'weighted_avg') {
          const oldStock = Math.max(0, Number(item.stock_qty));
          const oldCost = item.purchase_price !== null ? Number(item.purchase_price) : unitRate;
          const totalQty = oldStock + qty;
          nextPurchasePrice = totalQty > 0 ? round2((oldStock * oldCost + qty * unitRate) / totalQty) : unitRate;
        }
        await client.query(
          `UPDATE items
           SET stock_qty = $1, purchase_price = $2, updated_at = ${nowKolkataSql}
           WHERE id = $3`,
          [nextStock, nextPurchasePrice, itemId]
        );

        if (backfillMissing && nextPurchasePrice !== null) {
          await client.query(
            `UPDATE transactions
             SET unit_cost_snapshot = $1
             WHERE item_id = $2 AND voided = 0 AND tx_type IN ('sale', 'return_sale') AND unit_cost_snapshot IS NULL`,
            [nextPurchasePrice, itemId]
          );
        }
      } else {
        await client.query(
          `UPDATE items SET stock_qty = $1, updated_at = ${nowKolkataSql} WHERE id = $2`,
          [nextStock, itemId]
        );
      }

      const { rows: insRows } = await client.query(
        `INSERT INTO transactions (tx_type, item_id, quantity, unit_rate, unit_cost_snapshot, total_amount, payment_status, paid_date, paid_by, paid_at, party_name, note, tx_date, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $7 = 'paid' THEN ${nowKolkataSql} ELSE NULL END, $10, $11, $12, $13)
         RETURNING id`,
        [
          txType,
          itemId,
          qty,
          unitRate,
          unitCostSnapshot,
          totalAmount,
          paymentStatus,
          paidDate,
          paidBy,
          partyName,
          note,
          txDate,
          req.user.id,
        ]
      );

      const { rows: fullRows } = await client.query(
        `SELECT t.*, i.name AS item_name, i.sku AS item_sku, i.unit AS item_unit, u.name AS created_by_name
         FROM transactions t
         JOIN items i ON i.id = t.item_id
         LEFT JOIN users u ON u.id = t.created_by
         WHERE t.id = $1`,
        [insRows[0].id]
      );
      return fullRows[0];
    });

    res.status(201).json(sanitizeTxForRole(created, req.user.role));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Mark an unpaid sale as paid — does NOT deduct stock again; adds amount & profit on paid_date
app.post('/api/transactions/:id/mark-paid', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const paidDate = isValidYMD(req.body?.paid_date) ? req.body.paid_date : localToday();
  const noteAppend = String(req.body?.note || '').trim();

  try {
    const updated = await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM transactions WHERE id = $1 FOR UPDATE', [id]);
      const tx = rows[0];
      if (!tx) throw Object.assign(new Error('Transaction not found.'), { status: 404 });
      if (tx.voided) throw Object.assign(new Error('Cannot mark a voided entry as paid.'), { status: 400 });
      if (tx.tx_type !== 'sale') {
        throw Object.assign(new Error('Only sale entries can be marked as paid.'), { status: 400 });
      }
      if (tx.payment_status === 'paid') {
        throw Object.assign(new Error('This sale is already marked as paid.'), { status: 400 });
      }

      let nextRate = Number(tx.unit_rate);
      if (req.user.role === 'admin' && req.body?.unit_rate !== undefined && req.body?.unit_rate !== '') {
        const parsed = toFiniteNumber(req.body.unit_rate, null);
        if (parsed === null || parsed < 0) {
          throw Object.assign(new Error('Please enter a valid settled rate.'), { status: 400 });
        }
        nextRate = parsed;
      }

      const nextTotal = round2(Number(tx.quantity) * nextRate);
      const nextNote = noteAppend ? (tx.note ? `${tx.note} | Paid: ${noteAppend}` : `Paid: ${noteAppend}`) : tx.note;

      await client.query(
        `UPDATE transactions
         SET payment_status = 'paid',
             paid_date = $1,
             paid_by = $2,
             paid_at = ${nowKolkataSql},
             unit_rate = $3,
             total_amount = $4,
             note = $5
         WHERE id = $6`,
        [paidDate, req.user.id, nextRate, nextTotal, nextNote, id]
      );

      const { rows: fullRows } = await client.query(
        `SELECT t.*, i.name AS item_name, i.sku AS item_sku, i.unit AS item_unit, u.name AS created_by_name
         FROM transactions t
         JOIN items i ON i.id = t.item_id
         LEFT JOIN users u ON u.id = t.created_by
         WHERE t.id = $1`,
        [id]
      );
      return fullRows[0];
    });

    res.json(sanitizeTxForRole(updated, req.user.role));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.patch('/api/transactions/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  try {
    const updated = await withTransaction(async (client) => {
      const { rows: exRows } = await client.query('SELECT * FROM transactions WHERE id = $1 FOR UPDATE', [id]);
      const existing = exRows[0];
      if (!existing) throw Object.assign(new Error('Transaction not found.'), { status: 404 });
      if (existing.voided) throw Object.assign(new Error('Cannot edit a voided transaction.'), { status: 400 });
      if (existing.tx_type === 'adjustment') {
        throw Object.assign(new Error('Stock count adjustments cannot be edited.'), { status: 400 });
      }

      const { rows: itemRows } = await client.query('SELECT * FROM items WHERE id = $1 FOR UPDATE', [
        existing.item_id,
      ]);
      const item = itemRows[0];
      const nextQty =
        req.body?.quantity !== undefined ? toFiniteNumber(req.body.quantity, null) : Number(existing.quantity);
      if (nextQty === null || nextQty <= 0) {
        throw Object.assign(new Error('Quantity must be greater than zero.'), { status: 400 });
      }

      let nextRate = existing.unit_rate !== null ? Number(existing.unit_rate) : null;
      if (['sale', 'return_sale', 'purchase'].includes(existing.tx_type) && req.body?.unit_rate !== undefined) {
        nextRate = toFiniteNumber(req.body.unit_rate, null);
        if (nextRate === null || nextRate < 0) {
          throw Object.assign(new Error('Rate must be 0 or more.'), { status: 400 });
        }
      }

      const nextCost =
        ['sale', 'return_sale'].includes(existing.tx_type) && req.body?.unit_cost_snapshot !== undefined
          ? toFiniteNumber(req.body.unit_cost_snapshot, null)
          : existing.unit_cost_snapshot;

      const nextDate = req.body?.tx_date && isValidYMD(req.body.tx_date) ? req.body.tx_date : existing.tx_date;
      const nextParty = req.body?.party_name !== undefined ? String(req.body.party_name).trim() : existing.party_name;
      const nextNote = req.body?.note !== undefined ? String(req.body.note).trim() : existing.note;

      const oldDelta = stockDeltaForTx(existing.tx_type, existing.quantity);
      const newDelta = stockDeltaForTx(existing.tx_type, nextQty);
      const stockChange = round2(newDelta - oldDelta);
      const nextStock = round2(Number(item.stock_qty) + stockChange);

      const nextTotal = nextRate !== null ? round2(nextQty * nextRate) : 0;

      await client.query(`UPDATE items SET stock_qty = $1, updated_at = ${nowKolkataSql} WHERE id = $2`, [
        nextStock,
        existing.item_id,
      ]);
      await client.query(
        `UPDATE transactions
         SET quantity = $1, unit_rate = $2, unit_cost_snapshot = $3, total_amount = $4, party_name = $5, note = $6, tx_date = $7
         WHERE id = $8`,
        [nextQty, nextRate, nextCost, nextTotal, nextParty, nextNote, nextDate, id]
      );

      const { rows: fullRows } = await client.query(
        `SELECT t.*, i.name AS item_name, i.sku AS item_sku, i.unit AS item_unit, u.name AS created_by_name
         FROM transactions t
         JOIN items i ON i.id = t.item_id
         LEFT JOIN users u ON u.id = t.created_by
         WHERE t.id = $1`,
        [id]
      );
      return fullRows[0];
    });
    res.json(sanitizeTxForRole(updated, 'admin'));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/transactions/:id/void', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const reason = String(req.body?.reason || 'Voided by admin').trim();

  try {
    const result = await withTransaction(async (client) => {
      const { rows: txRows } = await client.query('SELECT * FROM transactions WHERE id = $1 FOR UPDATE', [id]);
      const tx = txRows[0];
      if (!tx) throw Object.assign(new Error('Transaction not found.'), { status: 404 });
      if (tx.voided) throw Object.assign(new Error('Transaction is already voided.'), { status: 400 });

      const { rows: itemRows } = await client.query('SELECT * FROM items WHERE id = $1 FOR UPDATE', [tx.item_id]);
      const item = itemRows[0];
      const originalDelta = stockDeltaForTx(tx.tx_type, tx.quantity);
      const nextStock = round2(Number(item.stock_qty) - originalDelta);

      await client.query(`UPDATE items SET stock_qty = $1, updated_at = ${nowKolkataSql} WHERE id = $2`, [
        nextStock,
        tx.item_id,
      ]);
      await client.query(
        `UPDATE transactions
         SET voided = 1, void_reason = $1, voided_by = $2, voided_at = ${nowKolkataSql}
         WHERE id = $3`,
        [reason, req.user.id, id]
      );

      return { ok: true, next_stock: nextStock };
    });
    res.json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// --- Dashboard ---
app.get('/api/dashboard/unpaid', requireAuth, async (req, res, next) => {
  try {
    res.json(await computeUnpaidSummary({ role: req.user.role }));
  } catch (err) {
    next(err);
  }
});

app.get('/api/dashboard/staff-summary', requireAuth, async (req, res, next) => {
  try {
    const date = isValidYMD(req.query.date) ? req.query.date : localToday();
    const [txRes, unpaidRes, countRes] = await Promise.all([
      query(
        `SELECT tx_type, quantity, total_amount, payment_status, tx_date, paid_date
         FROM transactions
         WHERE voided = 0
           AND tx_type IN ('sale', 'site_out', 'return_sale', 'return_site')
           AND (tx_date = $1 OR COALESCE(paid_date, tx_date) = $1)`,
        [date]
      ),
      query(
        `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(quantity), 0) AS qty
         FROM transactions
         WHERE voided = 0 AND tx_type = 'sale' AND payment_status = 'unpaid'`
      ),
      query(
        `SELECT COUNT(*)::int AS total_items,
                COALESCE(SUM(CASE WHEN stock_qty <= low_stock_threshold THEN 1 ELSE 0 END), 0)::int AS low_stock_count
         FROM items WHERE active = 1`
      ),
    ]);

    let salesCount = 0;
    let salesTotal = 0;
    let salesQty = 0;
    let unpaidTodayCount = 0;
    let unpaidTodayQty = 0;
    let siteOutCount = 0;
    let siteOutQty = 0;
    let returnsCount = 0;
    let returnsQty = 0;

    for (const r of txRes.rows) {
      if (r.tx_type === 'sale') {
        if (r.payment_status === 'paid' && (r.paid_date || r.tx_date) === date) {
          salesCount += 1;
          salesTotal += Number(r.total_amount) || 0;
          salesQty += Number(r.quantity) || 0;
        } else if (r.payment_status === 'unpaid' && r.tx_date === date) {
          unpaidTodayCount += 1;
          unpaidTodayQty += Number(r.quantity) || 0;
        }
      } else if (r.tx_type === 'site_out' && r.tx_date === date) {
        siteOutCount += 1;
        siteOutQty += Number(r.quantity) || 0;
      } else if ((r.tx_type === 'return_sale' || r.tx_type === 'return_site') && r.tx_date === date) {
        returnsCount += 1;
        returnsQty += Number(r.quantity) || 0;
      }
    }

    res.json({
      date,
      salesCount,
      salesQty: round2(salesQty),
      salesTotal: round2(salesTotal),
      unpaidTodayCount,
      unpaidTodayQty: round2(unpaidTodayQty),
      unpaidTotalCount: Number(unpaidRes.rows[0].cnt || 0),
      unpaidTotalQty: round2(unpaidRes.rows[0].qty || 0),
      siteOutCount,
      siteOutQty: round2(siteOutQty),
      returnsCount,
      returnsQty: round2(returnsQty),
      totalItems: Number(countRes.rows[0].total_items || 0),
      lowStockCount: Number(countRes.rows[0].low_stock_count || 0),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/dashboard/summary', requireAdmin, async (req, res, next) => {
  try {
    const date = isValidYMD(req.query.date) ? req.query.date : localToday();
    const monthInfo = getMonthDateRange(req.query.month || date.slice(0, 7));

    const [todaySummary, monthSummary, dailySeries, productsMonth, productsToday, unpaid, itemsRes] =
      await Promise.all([
        computePeriodSummary(date, date),
        computePeriodSummary(monthInfo.from, monthInfo.to),
        computeDailySeriesForMonth(monthInfo.month),
        computeProductBreakdown({ from: monthInfo.from, to: monthInfo.to }),
        computeProductBreakdown({ from: date, to: date }),
        computeUnpaidSummary({ role: 'admin' }),
        query(
          `SELECT i.*, u.name AS requested_by_name
           FROM items i
           LEFT JOIN users u ON u.id = i.requested_by
           WHERE i.active = 1`
        ),
      ]);

    const allItems = itemsRes.rows;
    let totalUnits = 0;
    let totalStockValue = 0;
    const lowStockItems = [];
    const unpricedItems = [];
    const pendingReviewItems = [];

    for (const it of allItems) {
      totalUnits += Number(it.stock_qty) || 0;
      if (it.pending_review) {
        pendingReviewItems.push({
          id: Number(it.id),
          name: it.name,
          unit: it.unit,
          stock_qty: round2(it.stock_qty),
          requested_by_name: it.requested_by_name || 'Staff',
          request_note: it.request_note || '',
        });
      }
      if (it.purchase_price !== null && it.purchase_price !== undefined) {
        totalStockValue += Number(it.stock_qty) * Number(it.purchase_price);
      } else {
        unpricedItems.push({
          id: Number(it.id),
          name: it.name,
          sku: it.sku || '',
          stock_qty: round2(it.stock_qty),
          unit: it.unit,
        });
      }
      if (Number(it.stock_qty) <= Number(it.low_stock_threshold)) {
        lowStockItems.push({
          id: Number(it.id),
          name: it.name,
          sku: it.sku || '',
          stock_qty: round2(it.stock_qty),
          low_stock_threshold: round2(it.low_stock_threshold),
          unit: it.unit,
        });
      }
    }

    const topProducts = [...productsMonth]
      .filter((p) => p.net_qty_sold > 0 || p.site_net_qty > 0)
      .sort((a, b) => b.actual_profit - a.actual_profit);

    res.json({
      date,
      month: monthInfo.month,
      today: todaySummary,
      monthSummary,
      dailySeries,
      topProducts,
      productsToday: productsToday.filter((p) => p.tx_count > 0),
      unpaid,
      inventoryTotals: {
        totalItems: allItems.length,
        totalUnits: round2(totalUnits),
        totalStockValue: round2(totalStockValue),
        lowStockCount: lowStockItems.length,
        unpricedCount: unpricedItems.length,
        pendingReviewCount: pendingReviewItems.length,
      },
      alerts: {
        lowStockItems,
        unpricedItems,
        pendingReviewItems,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/dashboard/products', requireAdmin, async (req, res, next) => {
  try {
    const from = isValidYMD(req.query.from) ? req.query.from : undefined;
    const to = isValidYMD(req.query.to) ? req.query.to : undefined;
    const search = String(req.query.search || '').trim();
    const rows = await computeProductBreakdown({ from, to, search });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// --- Users ---
app.get('/api/users', requireAdmin, async (req, res, next) => {
  try {
    const { rows } = await query(
      'SELECT id, name, username, role, active, created_at FROM users ORDER BY role ASC, name ASC'
    );
    res.json(rows.map((u) => ({ ...u, id: Number(u.id), active: Boolean(u.active) })));
  } catch (err) {
    next(err);
  }
});

app.post('/api/users', requireAdmin, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const role = req.body?.role === 'admin' ? 'admin' : 'staff';

  if (!name || !username || password.length < 4) {
    return res.status(400).json({ error: 'Name, username, and password (min 4 chars) are required.' });
  }
  if (!/^[a-z0-9._-]+$/.test(username)) {
    return res.status(400).json({ error: 'Username can only contain letters, numbers, dot, dash, or underscore.' });
  }
  try {
    const { rows } = await query(
      `INSERT INTO users (name, username, password_hash, role, active)
       VALUES ($1, $2, $3, $4, 1)
       RETURNING id, name, username, role, active, created_at`,
      [name, username, hashPassword(password), role]
    );
    const created = rows[0];
    res.status(201).json({ ...created, id: Number(created.id), active: Boolean(created.active) });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'That username is already taken.' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/users/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { rows: exRows } = await query('SELECT * FROM users WHERE id = $1', [id]);
    const existing = exRows[0];
    if (!existing) return res.status(404).json({ error: 'User not found.' });

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    const role = req.body?.role === 'admin' || req.body?.role === 'staff' ? req.body.role : existing.role;
    const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : existing.active;
    const newPassword = req.body?.password ? String(req.body.password) : null;

    if (Number(existing.id) === req.user.id && (!active || role !== 'admin')) {
      return res.status(400).json({ error: 'You cannot deactivate or demote your own admin account.' });
    }
    if (newPassword !== null && newPassword.length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters.' });
    }

    if (newPassword) {
      await query(
        'UPDATE users SET name = $1, role = $2, active = $3, password_hash = $4 WHERE id = $5',
        [name, role, active, hashPassword(newPassword), id]
      );
    } else {
      await query('UPDATE users SET name = $1, role = $2, active = $3 WHERE id = $4', [
        name,
        role,
        active,
        id,
      ]);
    }
    if (!active) {
      await query('DELETE FROM sessions WHERE user_id = $1', [id]);
    }

    const { rows } = await query(
      'SELECT id, name, username, role, active, created_at FROM users WHERE id = $1',
      [id]
    );
    const updated = rows[0];
    res.json({ ...updated, id: Number(updated.id), active: Boolean(updated.active) });
  } catch (err) {
    next(err);
  }
});

// --- Pickup Vehicle (Bhada Income & Expenses — strictly separate from shop profit/revenue) ---
const VEHICLE_EXPENSE_CATEGORIES = ['driver_salary', 'fuel', 'maintenance', 'insurance', 'other'];

function sanitizeVehicleRow(r) {
  return {
    id: Number(r.id),
    entry_type: r.entry_type,
    expense_category: r.expense_category || '',
    trip_for: r.trip_for || 'customer',
    amount: round2(r.amount),
    payment_status: r.payment_status || 'paid',
    paid_date: r.paid_date || null,
    party_name: r.party_name || '',
    note: r.note || '',
    entry_date: r.entry_date,
    created_by: r.created_by !== null && r.created_by !== undefined ? Number(r.created_by) : null,
    created_by_name: r.created_by_name || 'Unknown',
    voided: Boolean(r.voided),
    void_reason: r.void_reason || '',
    created_at: r.created_at,
  };
}

// Staff-safe endpoint: Bhada only (NEVER exposes vehicle expenses or profit/loss)
app.get('/api/vehicle/staff-bhada', requireAuth, async (req, res, next) => {
  try {
    const date = isValidYMD(req.query.date) ? req.query.date : localToday();
    const [todayRes, unpaidRes] = await Promise.all([
      query(
        `SELECT v.*, u.name AS created_by_name
         FROM vehicle_entries v
         LEFT JOIN users u ON u.id = v.created_by
         WHERE v.voided = 0 AND v.entry_type = 'bhada' AND (v.entry_date = $1 OR COALESCE(v.paid_date, v.entry_date) = $1)
         ORDER BY v.id DESC`,
        [date]
      ),
      query(
        `SELECT v.*, u.name AS created_by_name
         FROM vehicle_entries v
         LEFT JOIN users u ON u.id = v.created_by
         WHERE v.voided = 0 AND v.entry_type = 'bhada' AND v.payment_status = 'unpaid'
         ORDER BY v.entry_date ASC, v.id ASC`
      ),
    ]);

    let todayPaidTotal = 0;
    let todayPaidCount = 0;
    for (const r of todayRes.rows) {
      if (r.payment_status === 'paid' && (r.paid_date || r.entry_date) === date) {
        todayPaidTotal += Number(r.amount) || 0;
        todayPaidCount += 1;
      }
    }

    const unpaidEntries = unpaidRes.rows.map(sanitizeVehicleRow);
    res.json({
      date,
      todayPaidTotal: round2(todayPaidTotal),
      todayPaidCount,
      todayEntries: todayRes.rows.map(sanitizeVehicleRow),
      unpaidCount: unpaidEntries.length,
      unpaidTotal: round2(unpaidEntries.reduce((s, x) => s + x.amount, 0)),
      unpaidEntries,
    });
  } catch (err) {
    next(err);
  }
});

// Add Bhada (Staff & Admin) or Vehicle Expense (Admin only)
app.post('/api/vehicle', requireAuth, async (req, res, next) => {
  try {
    const entryType = req.body?.entry_type === 'expense' ? 'expense' : 'bhada';
    if (entryType === 'expense' && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Only Admin can enter vehicle expenses.' });
    }

    const amount = toFiniteNumber(req.body?.amount, null);
    if (amount === null || amount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than zero.' });
    }

    const entryDate = isValidYMD(req.body?.entry_date) ? req.body.entry_date : localToday();
    const partyName = String(req.body?.party_name || '').trim();
    const note = String(req.body?.note || '').trim();

    let expenseCategory = '';
    let tripFor = 'customer';
    let paymentStatus = 'paid';
    let paidDate = entryDate;
    let paidBy = req.user.id;

    if (entryType === 'expense') {
      const rawCat = String(req.body?.expense_category || 'other').trim();
      expenseCategory = VEHICLE_EXPENSE_CATEGORIES.includes(rawCat) ? rawCat : 'other';
      tripFor = 'other';
    } else {
      const rawTrip = String(req.body?.trip_for || 'customer').trim();
      tripFor = ['customer', 'site', 'other'].includes(rawTrip) ? rawTrip : 'customer';
      paymentStatus = req.body?.payment_status === 'unpaid' ? 'unpaid' : 'paid';
      paidDate = paymentStatus === 'paid' ? entryDate : null;
      paidBy = paymentStatus === 'paid' ? req.user.id : null;
    }

    const { rows } = await query(
      `INSERT INTO vehicle_entries (
         entry_type, expense_category, trip_for, amount, payment_status,
         paid_date, paid_by, paid_at, party_name, note, entry_date, created_by
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         CASE WHEN $5 = 'paid' THEN ${nowKolkataSql} ELSE NULL END,
         $8, $9, $10, $11
       ) RETURNING id`,
      [entryType, expenseCategory, tripFor, amount, paymentStatus, paidDate, paidBy, partyName, note, entryDate, req.user.id]
    );

    const { rows: fullRows } = await query(
      `SELECT v.*, u.name AS created_by_name
       FROM vehicle_entries v
       LEFT JOIN users u ON u.id = v.created_by
       WHERE v.id = $1`,
      [rows[0].id]
    );

    res.status(201).json(sanitizeVehicleRow(fullRows[0]));
  } catch (err) {
    next(err);
  }
});

// Mark an unpaid Bhada entry as paid
app.post('/api/vehicle/:id/mark-paid', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const paidDate = isValidYMD(req.body?.paid_date) ? req.body.paid_date : localToday();
    const noteAppend = String(req.body?.note || '').trim();

    const { rows } = await query('SELECT * FROM vehicle_entries WHERE id = $1', [id]);
    const entry = rows[0];
    if (!entry) return res.status(404).json({ error: 'Vehicle entry not found.' });
    if (entry.voided) return res.status(400).json({ error: 'Cannot mark a voided entry as paid.' });
    if (entry.entry_type !== 'bhada') return res.status(400).json({ error: 'Only Bhada entries can be marked paid.' });
    if (entry.payment_status === 'paid') return res.status(400).json({ error: 'Already marked as paid.' });

    const nextNote = noteAppend ? (entry.note ? `${entry.note} | Paid: ${noteAppend}` : `Paid: ${noteAppend}`) : entry.note;
    await query(
      `UPDATE vehicle_entries
       SET payment_status = 'paid', paid_date = $1, paid_by = $2, paid_at = ${nowKolkataSql}, note = $3
       WHERE id = $4`,
      [paidDate, req.user.id, nextNote, id]
    );

    const { rows: fullRows } = await query(
      `SELECT v.*, u.name AS created_by_name
       FROM vehicle_entries v
       LEFT JOIN users u ON u.id = v.created_by
       WHERE v.id = $1`,
      [id]
    );
    res.json(sanitizeVehicleRow(fullRows[0]));
  } catch (err) {
    next(err);
  }
});

// Admin-only full vehicle profit/loss summary
app.get('/api/vehicle/summary', requireAdmin, async (req, res, next) => {
  try {
    const date = isValidYMD(req.query.date) ? req.query.date : localToday();
    const monthInfo = getMonthDateRange(req.query.month || date.slice(0, 7));

    const { rows } = await query(
      `SELECT v.*, u.name AS created_by_name
       FROM vehicle_entries v
       LEFT JOIN users u ON u.id = v.created_by
       WHERE v.voided = 0
       ORDER BY v.entry_date DESC, v.id DESC`
    );

    const makeBucket = () => ({
      bhadaReceived: 0,
      bhadaCount: 0,
      customerBhada: 0,
      siteBhada: 0,
      expensesTotal: 0,
      expenseCount: 0,
      expenseByCategory: {
        driver_salary: 0,
        fuel: 0,
        maintenance: 0,
        insurance: 0,
        other: 0,
      },
      netProfit: 0,
      isProfitable: true,
    });

    const todayBucket = makeBucket();
    const monthBucket = makeBucket();
    const allTimeBucket = makeBucket();

    const byDay = new Map();
    for (let d = 1; d <= monthInfo.daysInMonth; d++) {
      const key = `${monthInfo.month}-${String(d).padStart(2, '0')}`;
      byDay.set(key, { date: key, day: String(d).padStart(2, '0'), bhada: 0, expenses: 0, net: 0 });
    }

    const unpaidEntries = [];
    const monthEntries = [];

    const addToBucket = (b, r, amt) => {
      if (r.entry_type === 'bhada') {
        b.bhadaReceived += amt;
        b.bhadaCount += 1;
        if (r.trip_for === 'site') b.siteBhada += amt;
        else b.customerBhada += amt;
      } else {
        b.expensesTotal += amt;
        b.expenseCount += 1;
        const cat = VEHICLE_EXPENSE_CATEGORIES.includes(r.expense_category) ? r.expense_category : 'other';
        b.expenseByCategory[cat] += amt;
      }
    };

    for (const r of rows) {
      const amt = Number(r.amount) || 0;
      const isPaidBhada = r.entry_type === 'bhada' && r.payment_status === 'paid';
      const isUnpaidBhada = r.entry_type === 'bhada' && r.payment_status === 'unpaid';
      const effDate = r.entry_type === 'bhada' ? (r.paid_date || r.entry_date) : r.entry_date;

      if (isUnpaidBhada) {
        unpaidEntries.push(sanitizeVehicleRow(r));
        if (r.entry_date >= monthInfo.from && r.entry_date <= monthInfo.to) {
          monthEntries.push(sanitizeVehicleRow(r));
        }
        continue;
      }

      if (isPaidBhada || r.entry_type === 'expense') {
        addToBucket(allTimeBucket, r, amt);
        if (effDate === date) addToBucket(todayBucket, r, amt);
        if (effDate >= monthInfo.from && effDate <= monthInfo.to) {
          addToBucket(monthBucket, r, amt);
          monthEntries.push(sanitizeVehicleRow(r));
          const dayRow = byDay.get(effDate);
          if (dayRow) {
            if (r.entry_type === 'bhada') dayRow.bhada += amt;
            else dayRow.expenses += amt;
          }
        }
      }
    }

    const finalize = (b) => {
      b.bhadaReceived = round2(b.bhadaReceived);
      b.customerBhada = round2(b.customerBhada);
      b.siteBhada = round2(b.siteBhada);
      b.expensesTotal = round2(b.expensesTotal);
      for (const k of Object.keys(b.expenseByCategory)) {
        b.expenseByCategory[k] = round2(b.expenseByCategory[k]);
      }
      b.netProfit = round2(b.bhadaReceived - b.expensesTotal);
      b.isProfitable = b.netProfit >= 0;
      return b;
    };

    const dailySeries = Array.from(byDay.values()).map((d) => ({
      ...d,
      bhada: round2(d.bhada),
      expenses: round2(d.expenses),
      net: round2(d.bhada - d.expenses),
    }));

    const unpaidTotal = round2(unpaidEntries.reduce((s, e) => s + e.amount, 0));

    res.json({
      date,
      month: monthInfo.month,
      today: finalize(todayBucket),
      monthSummary: finalize(monthBucket),
      allTime: finalize(allTimeBucket),
      dailySeries,
      unpaidBhada: {
        count: unpaidEntries.length,
        totalAmount: unpaidTotal,
        entries: unpaidEntries,
      },
      entries: monthEntries,
      allEntriesCount: rows.length,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/vehicle/:id/void', requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const reason = String(req.body?.reason || 'Voided by admin').trim();
    const { rowCount } = await query(
      `UPDATE vehicle_entries
       SET voided = 1, void_reason = $1, voided_by = $2, voided_at = ${nowKolkataSql}
       WHERE id = $3 AND voided = 0`,
      [reason, req.user.id, id]
    );
    if (!rowCount) return res.status(404).json({ error: 'Entry not found or already voided.' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/export/vehicle.csv', requireAdmin, async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT v.*, u.name AS created_by_name
       FROM vehicle_entries v
       LEFT JOIN users u ON u.id = v.created_by
       WHERE v.voided = 0
       ORDER BY v.entry_date DESC, v.id DESC`
    );
    const header = ['Date', 'Type', 'Trip For / Category', 'Payment', 'Paid Date', 'Amount', 'Party', 'Note', 'Entered By'];
    const lines = [header.join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.entry_date,
          r.entry_type,
          r.entry_type === 'bhada' ? r.trip_for : r.expense_category,
          r.entry_type === 'bhada' ? r.payment_status : 'paid',
          r.paid_date || '',
          round2(r.amount),
          r.party_name || '',
          r.note || '',
          r.created_by_name || '',
        ]
          .map(csvCell)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ansari-pop-vehicle-${localToday()}.csv"`);
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

// --- CSV Exports (Admin) ---
app.get('/api/export/transactions.csv', requireAdmin, async (req, res, next) => {
  try {
    const from = isValidYMD(req.query.from) ? req.query.from : '';
    const to = isValidYMD(req.query.to) ? req.query.to : '';
    const where = ['t.voided = 0'];
    const params = [];
    if (from) {
      params.push(from);
      where.push(`t.tx_date >= $${params.length}`);
    }
    if (to) {
      params.push(to);
      where.push(`t.tx_date <= $${params.length}`);
    }

    const { rows } = await query(
      `SELECT t.*, i.name AS item_name, i.sku AS item_sku, i.unit AS item_unit, u.name AS created_by_name
       FROM transactions t
       JOIN items i ON i.id = t.item_id
       LEFT JOIN users u ON u.id = t.created_by
       WHERE ${where.join(' AND ')}
       ORDER BY t.tx_date DESC, t.id DESC`,
      params
    );

    const header = [
      'Date', 'Type', 'Payment', 'Paid Date', 'Item', 'SKU', 'Qty', 'Unit', 'Rate',
      'Total Amount', 'Cost/Unit Snapshot', 'Profit', 'Party/Site', 'Note', 'Entered By',
    ];
    const lines = [header.join(',')];
    for (const r of rows) {
      const clean = sanitizeTxForRole(r, 'admin');
      lines.push(
        [
          clean.tx_date,
          clean.tx_type,
          clean.tx_type === 'sale' ? clean.payment_status : '',
          clean.tx_type === 'sale' ? clean.paid_date || '' : '',
          clean.item_name,
          clean.item_sku,
          clean.quantity,
          clean.item_unit,
          clean.unit_rate ?? '',
          clean.total_amount,
          clean.unit_cost_snapshot ?? '',
          clean.profit ?? '',
          clean.party_name,
          clean.note,
          clean.created_by_name,
        ]
          .map(csvCell)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="dukan-transactions-${localToday()}.csv"`);
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

app.get('/api/export/products-profit.csv', requireAdmin, async (req, res, next) => {
  try {
    const from = isValidYMD(req.query.from) ? req.query.from : undefined;
    const to = isValidYMD(req.query.to) ? req.query.to : undefined;
    const products = await computeProductBreakdown({ from, to });

    const header = [
      'Item', 'SKU', 'Category', 'Unit', 'Stock Left', 'Purchase Price', 'Qty Sold (Paid)',
      'Sale Returns', 'Net Qty Sold', 'Unpaid Qty', 'Site Out', 'Site Return', 'Avg Sell Rate',
      'Net Revenue', 'Net Cost', 'Actual Profit', 'Margin %',
    ];
    const lines = [header.join(',')];
    for (const p of products) {
      lines.push(
        [
          p.name, p.sku, p.category, p.unit, p.stock_qty, p.purchase_price ?? '',
          p.qty_sold, p.qty_returned_sale, p.net_qty_sold, p.unpaid_qty,
          p.site_out_qty, p.site_return_qty, p.avg_sell_rate, p.net_revenue,
          p.net_cost, p.actual_profit, p.margin_pct,
        ]
          .map(csvCell)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="dukan-product-profit-${localToday()}.csv"`);
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

// --- Admin Clear Sample Data ---
app.post('/api/admin/reset-data', requireAdmin, async (req, res, next) => {
  try {
    const mode = req.body?.mode || 'transactions';
    await withTransaction(async (client) => {
      await client.query('DELETE FROM transactions');
      if (mode === 'all') {
        await client.query('DELETE FROM items');
      }
    });
    await setSetting('seeded', 'true');
    res.json({ ok: true, mode });
  } catch (err) {
    next(err);
  }
});

// Error handler
app.use((err, req, res, _next) => {
  console.error('API Error:', err.message);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

// --- Serve built frontend in standalone production ---
if (!process.env.VERCEL) {
  const distDir = path.resolve(__dirname, '..', 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^\/(?!api).*/, (req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3001);
  const isDirectRun =
    process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

  if (isDirectRun) {
    ensureReady()
      .then(() => {
        app.listen(PORT, '0.0.0.0', () => {
          console.log(`Ansari POP server running at http://localhost:${PORT} (Supabase PostgreSQL)`);
        });
      })
      .catch((err) => {
        console.error('Failed to start server:', err);
        process.exit(1);
      });
  }
}

export default app;
