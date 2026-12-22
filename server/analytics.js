import { query, localToday } from './db.js';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function getMonthDateRange(monthStr) {
  const safe = /^\d{4}-\d{2}$/.test(monthStr || '') ? monthStr : localToday().slice(0, 7);
  const [y, m] = safe.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    month: safe,
    from: `${safe}-01`,
    to: `${safe}-${String(lastDay).padStart(2, '0')}`,
    daysInMonth: lastDay,
  };
}

// Income, cost, and profit are counted ONLY when payment_status = 'paid',
// attributed to COALESCE(paid_date, tx_date) so collecting an unpaid sale later
// adds its amount and profit on the day it is paid.
export async function computePeriodSummary(from, to) {
  const [finRes, movRes] = await Promise.all([
    query(
      `SELECT tx_type, quantity, unit_rate, unit_cost_snapshot, total_amount, payment_status
       FROM transactions
       WHERE voided = 0
         AND tx_type IN ('sale', 'return_sale')
         AND payment_status = 'paid'
         AND COALESCE(paid_date, tx_date) >= $1
         AND COALESCE(paid_date, tx_date) <= $2`,
      [from, to]
    ),
    query(
      `SELECT tx_type, quantity, total_amount, payment_status
       FROM transactions
       WHERE voided = 0
         AND tx_date >= $1
         AND tx_date <= $2`,
      [from, to]
    ),
  ]);

  let salesCount = 0;
  let unitsSold = 0;
  let unitsReturnedSale = 0;
  let grossRevenue = 0;
  let returnsRevenue = 0;
  let pricedRevenue = 0;
  let netCost = 0;
  let unpricedSalesCount = 0;
  let unpricedRevenue = 0;

  for (const r of finRes.rows) {
    const qty = Number(r.quantity) || 0;
    const amt = Number(r.total_amount) || 0;
    const hasCost = r.unit_cost_snapshot !== null && r.unit_cost_snapshot !== undefined;
    const costAmt = hasCost ? qty * Number(r.unit_cost_snapshot) : null;

    if (r.tx_type === 'sale') {
      salesCount += 1;
      unitsSold += qty;
      grossRevenue += amt;
      if (hasCost) {
        pricedRevenue += amt;
        netCost += costAmt;
      } else {
        unpricedSalesCount += 1;
        unpricedRevenue += amt;
      }
    } else if (r.tx_type === 'return_sale') {
      unitsReturnedSale += qty;
      returnsRevenue += amt;
      if (hasCost) {
        pricedRevenue -= amt;
        netCost -= costAmt;
      } else {
        unpricedRevenue -= amt;
      }
    }
  }

  let siteOutCount = 0;
  let siteOutQty = 0;
  let siteReturnCount = 0;
  let siteReturnQty = 0;
  let purchaseCount = 0;
  let purchaseTotal = 0;
  let periodUnpaidCount = 0;
  let periodUnpaidQty = 0;

  for (const r of movRes.rows) {
    const qty = Number(r.quantity) || 0;
    if (r.tx_type === 'site_out') {
      siteOutCount += 1;
      siteOutQty += qty;
    } else if (r.tx_type === 'return_site') {
      siteReturnCount += 1;
      siteReturnQty += qty;
    } else if (r.tx_type === 'purchase') {
      purchaseCount += 1;
      purchaseTotal += Number(r.total_amount) || 0;
    } else if (r.tx_type === 'sale' && r.payment_status === 'unpaid') {
      periodUnpaidCount += 1;
      periodUnpaidQty += qty;
    }
  }

  const netRevenue = grossRevenue - returnsRevenue;
  const actualProfit = pricedRevenue - netCost;
  const marginPct = pricedRevenue > 0 ? (actualProfit / pricedRevenue) * 100 : 0;

  return {
    from,
    to,
    salesCount,
    unitsSold: round2(unitsSold),
    unitsReturnedSale: round2(unitsReturnedSale),
    netUnitsSold: round2(unitsSold - unitsReturnedSale),
    grossRevenue: round2(grossRevenue),
    returnsRevenue: round2(returnsRevenue),
    netRevenue: round2(netRevenue),
    pricedRevenue: round2(pricedRevenue),
    netCost: round2(netCost),
    actualProfit: round2(actualProfit),
    marginPct: round2(marginPct),
    unpricedSalesCount,
    unpricedRevenue: round2(unpricedRevenue),
    periodUnpaidCount,
    periodUnpaidQty: round2(periodUnpaidQty),
    siteOutCount,
    siteOutQty: round2(siteOutQty),
    siteReturnCount,
    siteReturnQty: round2(siteReturnQty),
    siteNetQty: round2(siteOutQty - siteReturnQty),
    purchaseCount,
    purchaseTotal: round2(purchaseTotal),
  };
}

export async function computeDailySeriesForMonth(monthStr) {
  const { month, from, to, daysInMonth } = getMonthDateRange(monthStr);

  const [finRes, siteRes] = await Promise.all([
    query(
      `SELECT COALESCE(paid_date, tx_date) AS eff_date, tx_type, quantity, unit_cost_snapshot, total_amount
       FROM transactions
       WHERE voided = 0
         AND tx_type IN ('sale', 'return_sale')
         AND payment_status = 'paid'
         AND COALESCE(paid_date, tx_date) >= $1
         AND COALESCE(paid_date, tx_date) <= $2`,
      [from, to]
    ),
    query(
      `SELECT tx_date, tx_type, quantity
       FROM transactions
       WHERE voided = 0
         AND tx_type IN ('site_out', 'return_site')
         AND tx_date >= $1
         AND tx_date <= $2`,
      [from, to]
    ),
  ]);

  const byDay = new Map();
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${month}-${String(d).padStart(2, '0')}`;
    byDay.set(key, {
      date: key,
      day: String(d).padStart(2, '0'),
      revenue: 0,
      pricedRevenue: 0,
      cost: 0,
      profit: 0,
      siteOutQty: 0,
      unpricedSalesCount: 0,
    });
  }

  for (const r of finRes.rows) {
    const bucket = byDay.get(r.eff_date);
    if (!bucket) continue;
    const qty = Number(r.quantity) || 0;
    const amt = Number(r.total_amount) || 0;
    const hasCost = r.unit_cost_snapshot !== null && r.unit_cost_snapshot !== undefined;
    const costAmt = hasCost ? qty * Number(r.unit_cost_snapshot) : 0;

    if (r.tx_type === 'sale') {
      bucket.revenue += amt;
      if (hasCost) {
        bucket.pricedRevenue += amt;
        bucket.cost += costAmt;
      } else {
        bucket.unpricedSalesCount += 1;
      }
    } else if (r.tx_type === 'return_sale') {
      bucket.revenue -= amt;
      if (hasCost) {
        bucket.pricedRevenue -= amt;
        bucket.cost -= costAmt;
      }
    }
  }

  for (const r of siteRes.rows) {
    const bucket = byDay.get(r.tx_date);
    if (!bucket) continue;
    const qty = Number(r.quantity) || 0;
    if (r.tx_type === 'site_out') bucket.siteOutQty += qty;
    else if (r.tx_type === 'return_site') bucket.siteOutQty -= qty;
  }

  return Array.from(byDay.values()).map((b) => ({
    date: b.date,
    day: b.day,
    revenue: round2(b.revenue),
    cost: round2(b.cost),
    profit: round2(b.pricedRevenue - b.cost),
    siteOutQty: round2(b.siteOutQty),
    unpricedSalesCount: b.unpricedSalesCount,
  }));
}

export async function computeProductBreakdown({ from, to, search = '' } = {}) {
  const finParams = [];
  let finDateClause = '';
  if (from) {
    finParams.push(from);
    finDateClause += ` AND COALESCE(t.paid_date, t.tx_date) >= $${finParams.length}`;
  }
  if (to) {
    finParams.push(to);
    finDateClause += ` AND COALESCE(t.paid_date, t.tx_date) <= $${finParams.length}`;
  }

  const movParams = [];
  let movDateClause = '';
  if (from) {
    movParams.push(from);
    movDateClause += ` AND t.tx_date >= $${movParams.length}`;
  }
  if (to) {
    movParams.push(to);
    movDateClause += ` AND t.tx_date <= $${movParams.length}`;
  }

  let searchClause = '';
  const searchParams = [];
  if (search && search.trim()) {
    const like = `%${search.trim().toLowerCase()}%`;
    searchParams.push(like);
    searchClause = ` AND (LOWER(i.name) LIKE $1 OR LOWER(COALESCE(i.sku, '')) LIKE $1 OR LOWER(i.category) LIKE $1)`;
  }

  const [itemsRes, finRes, siteRes, unpaidRes] = await Promise.all([
    query(
      `SELECT i.id, i.sku, i.name, i.category, i.unit, i.stock_qty, i.low_stock_threshold,
              i.default_sell_price, i.purchase_price, i.active
       FROM items i
       WHERE 1 = 1 ${searchClause}
       ORDER BY i.active DESC, i.name ASC`,
      searchParams
    ),
    query(
      `SELECT t.item_id, t.tx_type, t.quantity, t.unit_cost_snapshot, t.total_amount
       FROM transactions t
       WHERE t.voided = 0
         AND t.tx_type IN ('sale', 'return_sale')
         AND t.payment_status = 'paid'
         ${finDateClause}`,
      finParams
    ),
    query(
      `SELECT t.item_id, t.tx_type, t.quantity
       FROM transactions t
       WHERE t.voided = 0
         AND t.tx_type IN ('site_out', 'return_site')
         ${movDateClause}`,
      movParams
    ),
    query(
      `SELECT item_id, quantity, total_amount
       FROM transactions
       WHERE voided = 0 AND tx_type = 'sale' AND payment_status = 'unpaid'`
    ),
  ]);

  const map = new Map();
  for (const r of itemsRes.rows) {
    map.set(Number(r.id), {
      id: Number(r.id),
      sku: r.sku || '',
      name: r.name,
      category: r.category,
      unit: r.unit,
      stock_qty: round2(r.stock_qty),
      low_stock_threshold: round2(r.low_stock_threshold),
      default_sell_price: r.default_sell_price !== null ? Number(r.default_sell_price) : null,
      purchase_price: r.purchase_price !== null ? Number(r.purchase_price) : null,
      active: Boolean(r.active),
      qty_sold: 0,
      qty_returned_sale: 0,
      unpaid_qty: 0,
      unpaid_amount: 0,
      site_out_qty: 0,
      site_return_qty: 0,
      gross_revenue: 0,
      returns_revenue: 0,
      priced_revenue: 0,
      net_cost: 0,
      unpriced_sales_count: 0,
      unpriced_revenue: 0,
      tx_count: 0,
    });
  }

  for (const r of finRes.rows) {
    const item = map.get(Number(r.item_id));
    if (!item) continue;
    const qty = Number(r.quantity) || 0;
    const amt = Number(r.total_amount) || 0;
    const hasCost = r.unit_cost_snapshot !== null && r.unit_cost_snapshot !== undefined;
    const costAmt = hasCost ? qty * Number(r.unit_cost_snapshot) : 0;
    item.tx_count += 1;

    if (r.tx_type === 'sale') {
      item.qty_sold += qty;
      item.gross_revenue += amt;
      if (hasCost) {
        item.priced_revenue += amt;
        item.net_cost += costAmt;
      } else {
        item.unpriced_sales_count += 1;
        item.unpriced_revenue += amt;
      }
    } else if (r.tx_type === 'return_sale') {
      item.qty_returned_sale += qty;
      item.returns_revenue += amt;
      if (hasCost) {
        item.priced_revenue -= amt;
        item.net_cost -= costAmt;
      } else {
        item.unpriced_revenue -= amt;
      }
    }
  }

  for (const r of siteRes.rows) {
    const item = map.get(Number(r.item_id));
    if (!item) continue;
    const qty = Number(r.quantity) || 0;
    item.tx_count += 1;
    if (r.tx_type === 'site_out') item.site_out_qty += qty;
    else if (r.tx_type === 'return_site') item.site_return_qty += qty;
  }

  for (const r of unpaidRes.rows) {
    const item = map.get(Number(r.item_id));
    if (!item) continue;
    item.unpaid_qty += Number(r.quantity) || 0;
    item.unpaid_amount += Number(r.total_amount) || 0;
  }

  return Array.from(map.values()).map((it) => {
    const netQtySold = it.qty_sold - it.qty_returned_sale;
    const netRevenue = it.gross_revenue - it.returns_revenue;
    const actualProfit = it.priced_revenue - it.net_cost;
    const avgSellRate = it.qty_sold > 0 ? it.gross_revenue / it.qty_sold : (it.default_sell_price || 0);
    const marginPct = it.priced_revenue > 0 ? (actualProfit / it.priced_revenue) * 100 : 0;
    return {
      id: it.id,
      sku: it.sku,
      name: it.name,
      category: it.category,
      unit: it.unit,
      stock_qty: it.stock_qty,
      low_stock_threshold: it.low_stock_threshold,
      default_sell_price: it.default_sell_price,
      purchase_price: it.purchase_price,
      active: it.active,
      qty_sold: round2(it.qty_sold),
      qty_returned_sale: round2(it.qty_returned_sale),
      net_qty_sold: round2(netQtySold),
      unpaid_qty: round2(it.unpaid_qty),
      unpaid_amount: round2(it.unpaid_amount),
      site_out_qty: round2(it.site_out_qty),
      site_return_qty: round2(it.site_return_qty),
      site_net_qty: round2(it.site_out_qty - it.site_return_qty),
      gross_revenue: round2(it.gross_revenue),
      returns_revenue: round2(it.returns_revenue),
      net_revenue: round2(netRevenue),
      avg_sell_rate: round2(avgSellRate),
      net_cost: round2(it.net_cost),
      actual_profit: round2(actualProfit),
      margin_pct: round2(marginPct),
      unpriced_sales_count: it.unpriced_sales_count,
      unpriced_revenue: round2(it.unpriced_revenue),
      tx_count: it.tx_count,
      needs_cost: it.purchase_price === null || it.purchase_price === undefined,
      is_low_stock: it.active && it.stock_qty <= it.low_stock_threshold,
    };
  });
}

export async function computeUnpaidSummary({ role = 'admin' } = {}) {
  const { rows } = await query(
    `SELECT
       t.*,
       i.name AS item_name,
       i.sku AS item_sku,
       i.unit AS item_unit,
       u.name AS created_by_name
     FROM transactions t
     JOIN items i ON i.id = t.item_id
     LEFT JOIN users u ON u.id = t.created_by
     WHERE t.voided = 0 AND t.tx_type = 'sale' AND t.payment_status = 'unpaid'
     ORDER BY t.tx_date ASC, t.id ASC`
  );

  let totalQty = 0;
  let totalAmount = 0;
  const byItem = new Map();

  const entries = rows.map((r) => {
    const id = Number(r.id);
    const itemId = Number(r.item_id);
    const qty = Number(r.quantity) || 0;
    const amt = Number(r.total_amount) || 0;
    totalQty += qty;
    totalAmount += amt;

    if (!byItem.has(itemId)) {
      byItem.set(itemId, {
        item_id: itemId,
        item_name: r.item_name,
        item_unit: r.item_unit,
        count: 0,
        quantity: 0,
        total_amount: 0,
      });
    }
    const g = byItem.get(itemId);
    g.count += 1;
    g.quantity = round2(g.quantity + qty);
    g.total_amount = round2(g.total_amount + amt);

    const entry = {
      id,
      item_id: itemId,
      item_name: r.item_name,
      item_sku: r.item_sku || '',
      item_unit: r.item_unit,
      quantity: round2(qty),
      unit_rate: r.unit_rate !== null ? Number(r.unit_rate) : null,
      total_amount: round2(amt),
      party_name: r.party_name || '',
      note: r.note || '',
      tx_date: r.tx_date,
      created_by_name: r.created_by_name || 'Unknown',
      created_at: r.created_at,
    };

    if (role === 'admin') {
      const hasCost = r.unit_cost_snapshot !== null && r.unit_cost_snapshot !== undefined;
      entry.unit_cost_snapshot = hasCost ? Number(r.unit_cost_snapshot) : null;
      entry.pending_profit = hasCost ? round2(amt - qty * Number(r.unit_cost_snapshot)) : null;
    }

    return entry;
  });

  const result = {
    count: entries.length,
    totalQty: round2(totalQty),
    groupedByItem: Array.from(byItem.values()).map((g) =>
      role === 'admin'
        ? g
        : { item_id: g.item_id, item_name: g.item_name, item_unit: g.item_unit, count: g.count, quantity: g.quantity }
    ),
    entries:
      role === 'admin'
        ? entries
        : entries.map(({ pending_profit, unit_cost_snapshot, ...safe }) => safe),
  };

  if (role === 'admin') {
    result.totalAmount = round2(totalAmount);
  }

  return result;
}
