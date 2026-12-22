import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  TrendingUp,
  IndianRupee,
  Truck,
  Boxes,
  AlertTriangle,
  Download,
  Search,
  ArrowRight,
  ChevronUp,
  ChevronDown,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { api, formatMoney, formatQty, formatDateFull, formatDateShort } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { MarkPaidModal } from '../components/MarkPaidModal';

function ProfitTooltip({ active, payload, label, currency }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0]?.payload;
  return (
    <div className="rounded-xl bg-[#18181B] text-white px-3.5 py-2.5 shadow-xl text-xs space-y-1">
      <div className="font-semibold text-white/90">{row?.date || label}</div>
      <div className="flex items-center justify-between gap-4 tabular-nums">
        <span className="text-white/70">Net Sales:</span>
        <span className="font-semibold">{formatMoney(row?.revenue, currency)}</span>
      </div>
      <div className="flex items-center justify-between gap-4 tabular-nums">
        <span className="text-white/70">Cost:</span>
        <span className="font-semibold">{formatMoney(row?.cost, currency)}</span>
      </div>
      <div className="flex items-center justify-between gap-4 tabular-nums pt-1 border-t border-white/15">
        <span className="text-[#7CE4C0]">Actual Profit:</span>
        <span className="font-bold text-[#7CE4C0]">
          {formatMoney(row?.profit, currency, { showSign: true })}
        </span>
      </div>
      {row?.siteOutQty > 0 && (
        <div className="flex items-center justify-between gap-4 tabular-nums text-[#93C5FD]">
          <span>Site Net Qty:</span>
          <span>{formatQty(row.siteOutQty)}</span>
        </div>
      )}
    </div>
  );
}

export function AdminDashboard() {
  const { settings, today, currentMonth } = useAuth();
  const { notify } = useToast();

  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [summary, setSummary] = useState(null);
  const [productPeriod, setProductPeriod] = useState('month'); // 'today' | 'month' | 'all'
  const [productRows, setProductRows] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [sortBy, setSortBy] = useState('actual_profit');
  const [sortDir, setSortDir] = useState('desc');
  const [loading, setLoading] = useState(true);
  const [markPaidTx, setMarkPaidTx] = useState(null);

  const loadSummary = useCallback(async () => {
    try {
      const data = await api(
        `/api/dashboard/summary?date=${selectedDate}&month=${selectedMonth}`
      );
      setSummary(data);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, selectedMonth, notify]);

  const loadProducts = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (productPeriod === 'today') {
        qs.set('from', selectedDate);
        qs.set('to', selectedDate);
      } else if (productPeriod === 'month') {
        const [y, m] = selectedMonth.split('-').map(Number);
        const lastDay = new Date(y, m, 0).getDate();
        qs.set('from', `${selectedMonth}-01`);
        qs.set('to', `${selectedMonth}-${String(lastDay).padStart(2, '0')}`);
      }
      if (productSearch.trim()) qs.set('search', productSearch.trim());
      const rows = await api(`/api/dashboard/products?${qs.toString()}`);
      setProductRows(rows);
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [productPeriod, selectedDate, selectedMonth, productSearch, notify]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const sortedProducts = useMemo(() => {
    const copy = [...productRows];
    copy.sort((a, b) => {
      const av = a[sortBy] ?? -Infinity;
      const bv = b[sortBy] ?? -Infinity;
      if (typeof av === 'string' && typeof bv === 'string') {
        return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      return sortDir === 'asc' ? av - bv : bv - av;
    });
    return copy;
  }, [productRows, sortBy, sortDir]);

  const toggleSort = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  const renderSortIcon = (col) => {
    if (sortBy !== col) return null;
    return sortDir === 'desc' ? (
      <ChevronDown className="w-3.5 h-3.5 inline ml-0.5" />
    ) : (
      <ChevronUp className="w-3.5 h-3.5 inline ml-0.5" />
    );
  };

  const exportProductsUrl = useMemo(() => {
    const qs = new URLSearchParams();
    if (productPeriod === 'today') {
      qs.set('from', selectedDate);
      qs.set('to', selectedDate);
    } else if (productPeriod === 'month') {
      const [y, m] = selectedMonth.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      qs.set('from', `${selectedMonth}-01`);
      qs.set('to', `${selectedMonth}-${String(lastDay).padStart(2, '0')}`);
    }
    return `/api/export/products-profit.csv?${qs.toString()}`;
  }, [productPeriod, selectedDate, selectedMonth]);

  if (loading && !summary) {
    return (
      <div className="py-20 text-center text-sm text-ink-soft">Loading profit dashboard...</div>
    );
  }

  const t = summary?.today || {};
  const m = summary?.monthSummary || {};
  const inv = summary?.inventoryTotals || {};
  const alerts = summary?.alerts || { lowStockItems: [], unpricedItems: [], pendingReviewItems: [] };
  const unpaid = summary?.unpaid || { count: 0, totalQty: 0, totalAmount: 0, groupedByItem: [], entries: [] };

  // Filter chart to show days with activity or up to today if current month for visual clarity, actually show all days in month cleanly
  const chartData = (summary?.dailySeries || []).filter((d, idx, arr) => {
    // Show non-empty days plus nearby context when month has few entries, or full month bars
    return arr.length <= 31;
  });

  const activeProductsForChart = [...sortedProducts]
    .filter((p) => p.actual_profit !== 0 || p.net_revenue > 0)
    .slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Header + Date/Month Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink tracking-tight">
            Profit Dashboard
          </h1>
          <p className="text-sm text-ink-soft mt-1">
            Daily, monthly, and per-product actual profit after sale returns.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-2 bg-surface border border-line rounded-xl px-3 py-1.5 text-xs font-medium text-ink-muted">
            <span>Day</span>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                if (e.target.value) setSelectedMonth(e.target.value.slice(0, 7));
              }}
              className="text-sm font-semibold text-ink bg-transparent outline-none tabular-nums"
            />
          </label>
          <label className="flex items-center gap-2 bg-surface border border-line rounded-xl px-3 py-1.5 text-xs font-medium text-ink-muted">
            <span>Month</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="text-sm font-semibold text-ink bg-transparent outline-none tabular-nums"
            />
          </label>
        </div>
      </div>

      {/* Actionable Alerts */}
      {((alerts.pendingReviewItems?.length || 0) > 0 || alerts.unpricedItems.length > 0 || alerts.lowStockItems.length > 0) && (
        <div className="space-y-3">
          {alerts.pendingReviewItems?.length > 0 && (
            <div className="rounded-2xl bg-site-soft/90 border border-site/30 px-4 py-3.5 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Boxes className="w-4.5 h-4.5 text-site shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <div className="font-bold text-site">
                    {alerts.pendingReviewItems.length} new item request{alerts.pendingReviewItems.length === 1 ? '' : 's'} from Staff
                  </div>
                  <div className="text-ink-muted mt-0.5">
                    {alerts.pendingReviewItems
                      .slice(0, 4)
                      .map((i) => `${i.name} (by ${i.requested_by_name})`)
                      .join(', ')}
                    {' '}— please add category, SKU, and purchase price.
                  </div>
                </div>
              </div>
              <Link
                to="/inventory?filter=pending_review"
                className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-site hover:underline whitespace-nowrap"
              >
                Review items <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-3">
            {alerts.unpricedItems.length > 0 && (
              <div className="rounded-2xl bg-ret-soft/85 border border-ret/25 px-4 py-3.5 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4.5 h-4.5 text-ret shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed">
                    <div className="font-bold text-ret">
                      {alerts.unpricedItems.length} item{alerts.unpricedItems.length === 1 ? '' : 's'} missing purchase price
                    </div>
                    <div className="text-ink-muted mt-0.5">
                      Profit excludes sales without cost price so numbers stay honest (
                      {m.unpricedSalesCount > 0
                        ? `${m.unpricedSalesCount} sale${m.unpricedSalesCount === 1 ? '' : 's'} this month`
                        : 'no sales affected this month'}
                      ).
                    </div>
                  </div>
                </div>
                <Link
                  to="/inventory?filter=missing_cost"
                  className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-ret hover:underline whitespace-nowrap"
                >
                  Set prices <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}

            {alerts.lowStockItems.length > 0 && (
              <div className="rounded-2xl bg-danger-soft/80 border border-danger/20 px-4 py-3.5 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Boxes className="w-4.5 h-4.5 text-danger shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed">
                    <div className="font-bold text-danger">
                      {alerts.lowStockItems.length} item{alerts.lowStockItems.length === 1 ? '' : 's'} running low on stock
                    </div>
                    <div className="text-ink-muted mt-0.5 truncate max-w-xs sm:max-w-sm">
                      {alerts.lowStockItems
                        .slice(0, 3)
                        .map((i) => `${i.name} (${formatQty(i.stock_qty, i.unit)})`)
                        .join(', ')}
                    </div>
                  </div>
                </div>
                <Link
                  to="/inventory?filter=low_stock"
                  className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-danger hover:underline whitespace-nowrap"
                >
                  Restock <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Today's Profit */}
        <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
              Today&apos;s Profit
            </span>
            <div className="w-8 h-8 rounded-xl bg-brand-soft text-brand flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className={`font-display text-3xl font-bold tabular-nums tracking-tight ${t.actualProfit < 0 ? 'text-danger' : 'text-brand'}`}>
              {formatMoney(t.actualProfit, settings.currency, { showSign: t.actualProfit < 0 })}
            </div>
            <div className="flex items-center justify-between text-xs text-ink-soft mt-2 tabular-nums">
              <span>{formatDateFull(selectedDate)}</span>
              <span className="font-semibold text-ink bg-surface-subtle px-2 py-0.5 rounded-full">
                {t.marginPct}% margin
              </span>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-line grid grid-cols-2 gap-2 text-xs tabular-nums">
            <div>
              <div className="text-ink-soft">Net Sales</div>
              <div className="font-semibold text-ink">{formatMoney(t.netRevenue, settings.currency)}</div>
            </div>
            <div className="text-right">
              <div className="text-ink-soft">Cost (COGS)</div>
              <div className="font-semibold text-ink">{formatMoney(t.netCost, settings.currency)}</div>
            </div>
          </div>
        </div>

        {/* Monthly Profit */}
        <div className="bg-[#133A2E] text-white rounded-2xl p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white/75 uppercase tracking-wider">
              Month Profit ({selectedMonth})
            </span>
            <div className="w-8 h-8 rounded-xl bg-white/15 text-[#7CE4C0] flex items-center justify-center">
              <IndianRupee className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="font-display text-3xl font-bold tabular-nums tracking-tight text-white">
              {formatMoney(m.actualProfit, settings.currency)}
            </div>
            <div className="flex items-center justify-between text-xs text-white/70 mt-2 tabular-nums">
              <span>{m.salesCount} sale{m.salesCount === 1 ? '' : 's'} ({formatQty(m.netUnitsSold)} net units)</span>
              <span className="font-semibold text-[#133A2E] bg-[#7CE4C0] px-2 py-0.5 rounded-full">
                {m.marginPct}%
              </span>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-white/15 grid grid-cols-2 gap-2 text-xs tabular-nums">
            <div>
              <div className="text-white/65">Net Sales</div>
              <div className="font-semibold text-white">{formatMoney(m.netRevenue, settings.currency)}</div>
            </div>
            <div className="text-right">
              <div className="text-white/65">Cost (COGS)</div>
              <div className="font-semibold text-white">{formatMoney(m.netCost, settings.currency)}</div>
            </div>
          </div>
        </div>

        {/* Site Transfers */}
        <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
              To {settings.site_name}
            </span>
            <div className="w-8 h-8 rounded-xl bg-site-soft text-site flex items-center justify-center">
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="font-display text-3xl font-bold tabular-nums tracking-tight text-ink">
              {formatQty(m.siteNetQty)}
            </div>
            <div className="text-xs text-ink-soft mt-2">
              Net units sent this month (excluded from profit)
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-line grid grid-cols-2 gap-2 text-xs tabular-nums">
            <div>
              <div className="text-ink-soft">Sent / Returned</div>
              <div className="font-semibold text-site">
                {formatQty(m.siteOutQty)} / {formatQty(m.siteReturnQty)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-ink-soft">Today Net</div>
              <div className="font-semibold text-ink">{formatQty(t.siteNetQty)}</div>
            </div>
          </div>
        </div>

        {/* Inventory Value */}
        <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
              Stock Value (Cost)
            </span>
            <div className="w-8 h-8 rounded-xl bg-surface-subtle text-ink-muted flex items-center justify-center">
              <Boxes className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="font-display text-3xl font-bold tabular-nums tracking-tight text-ink">
              {formatMoney(inv.totalStockValue, settings.currency)}
            </div>
            <div className="text-xs text-ink-soft mt-2 tabular-nums">
              {formatQty(inv.totalUnits)} units across {inv.totalItems} active items
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-line grid grid-cols-2 gap-2 text-xs tabular-nums">
            <div>
              <div className="text-ink-soft">Low Stock</div>
              <div className={`font-semibold ${inv.lowStockCount > 0 ? 'text-danger' : 'text-ink'}`}>
                {inv.lowStockCount} items
              </div>
            </div>
            <div className="text-right">
              <div className="text-ink-soft">No Cost Price</div>
              <div className={`font-semibold ${inv.unpricedCount > 0 ? 'text-ret' : 'text-ink'}`}>
                {inv.unpricedCount} items
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Unpaid Items (Held Aside from Income & Profit) */}
      <div className="bg-surface border border-ret/30 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-ret/20 bg-ret-soft/55 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-ret/15 text-ret flex items-center justify-center shrink-0 mt-0.5">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-ink">
                Unpaid Items <span className="text-ret font-semibold">({unpaid.count})</span>
              </h2>
              <p className="text-xs text-ink-muted">
                Stock is already deducted. Amount &amp; profit are held aside and added to the dashboard only once marked Paid.
              </p>
            </div>
          </div>
          <div className="text-left sm:text-right tabular-nums shrink-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-ret">Pending Amount</div>
            <div className="font-display text-xl font-bold text-ret">
              {formatMoney(unpaid.totalAmount || 0, settings.currency)}
            </div>
            <div className="text-[11px] text-ink-soft">{formatQty(unpaid.totalQty || 0)} total units</div>
          </div>
        </div>

        {unpaid.count === 0 ? (
          <div className="px-5 py-6 text-center text-sm text-ink-soft">
            No unpaid items right now — all sales are paid.
          </div>
        ) : (
          <div className="p-5 space-y-4">
            {/* Grouped by item pills */}
            <div className="flex flex-wrap gap-2">
              {unpaid.groupedByItem.map((g) => (
                <div
                  key={g.item_id}
                  className="inline-flex items-center gap-2 rounded-full bg-canvas border border-line px-3 py-1.5 text-xs tabular-nums"
                >
                  <span className="font-semibold text-ink">{g.item_name}</span>
                  <span className="text-ink-soft">·</span>
                  <span className="font-bold text-ret">{formatQty(g.quantity, g.item_unit)}</span>
                  <span className="text-ink-soft">({formatMoney(g.total_amount, settings.currency)})</span>
                </div>
              ))}
            </div>

            {/* Individual unpaid entries */}
            <div className="overflow-x-auto border border-line rounded-xl">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-canvas/70 border-b border-line text-left text-[11px] font-semibold text-ink-muted uppercase tracking-wider">
                    <th className="py-2.5 px-3.5">Sold Date</th>
                    <th className="py-2.5 px-3.5">Item</th>
                    <th className="py-2.5 px-3.5">Customer / Note</th>
                    <th className="py-2.5 px-3.5 text-right">Qty</th>
                    <th className="py-2.5 px-3.5 text-right">Rate</th>
                    <th className="py-2.5 px-3.5 text-right">Pending Amt</th>
                    <th className="py-2.5 px-3.5 text-right">Held Profit</th>
                    <th className="py-2.5 px-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {unpaid.entries.map((u) => (
                    <tr key={u.id} className="hover:bg-canvas/45">
                      <td className="py-2.5 px-3.5 whitespace-nowrap text-xs text-ink-muted tabular-nums">
                        {formatDateShort(u.tx_date)}
                      </td>
                      <td className="py-2.5 px-3.5 font-semibold text-ink">{u.item_name}</td>
                      <td className="py-2.5 px-3.5 text-xs text-ink-muted max-w-[200px] truncate">
                        {u.party_name || '—'}
                        {u.note ? ` · ${u.note}` : ''}
                      </td>
                      <td className="py-2.5 px-3.5 text-right tabular-nums font-semibold whitespace-nowrap">
                        {formatQty(u.quantity, u.item_unit)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right tabular-nums text-ink-muted whitespace-nowrap">
                        {formatMoney(u.unit_rate, settings.currency)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right tabular-nums font-bold text-ret whitespace-nowrap">
                        {formatMoney(u.total_amount, settings.currency)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right tabular-nums text-xs text-ink-soft whitespace-nowrap">
                        {u.pending_profit != null ? formatMoney(u.pending_profit, settings.currency) : 'Cost missing'}
                      </td>
                      <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setMarkPaidTx(u)}
                          className="inline-flex items-center gap-1 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold px-2.5 py-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Mark Paid
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-3 gap-5">
        {/* Daily Profit vs Revenue Chart */}
        <div className="lg:col-span-2 bg-surface border border-line rounded-2xl p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-ink">Daily Sales &amp; Actual Profit</h2>
              <p className="text-xs text-ink-soft">Day-by-day breakdown for {selectedMonth}</p>
            </div>
            {t.returnsRevenue > 0 || m.returnsRevenue > 0 ? (
              <span className="text-xs font-medium text-ret bg-ret-soft px-2.5 py-1 rounded-full tabular-nums">
                Returns deducted: {formatMoney(m.returnsRevenue, settings.currency)}
              </span>
            ) : null}
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7E5DF" vertical={false} />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 11, fill: '#78716C' }}
                  axisLine={{ stroke: '#E7E5DF' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#78716C' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : v)}
                />
                <Tooltip content={<ProfitTooltip currency={settings.currency} />} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar dataKey="revenue" name="Net Sales" fill="#CBD5D0" radius={[4, 4, 0, 0]} maxBarSize={22} />
                <Bar dataKey="profit" name="Actual Profit" fill="#0F6B52" radius={[4, 4, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Top Profitable Products */}
        <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs flex flex-col">
          <div className="mb-4">
            <h2 className="font-display text-base font-bold text-ink">Top Profit Products</h2>
            <p className="text-xs text-ink-soft">
              {productPeriod === 'today'
                ? selectedDate
                : productPeriod === 'month'
                ? selectedMonth
                : 'All time'}
            </p>
          </div>
          {activeProductsForChart.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-ink-soft text-center py-8">
              No priced sales recorded in this period yet.
            </div>
          ) : (
            <div className="space-y-3.5 flex-1">
              {activeProductsForChart.map((p) => {
                const maxProfit = Math.max(
                  ...activeProductsForChart.map((x) => Math.abs(x.actual_profit)),
                  1
                );
                const pct = Math.min(100, Math.round((Math.abs(p.actual_profit) / maxProfit) * 100));
                return (
                  <div key={p.id}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-ink truncate">{p.name}</span>
                      <span className={`font-bold tabular-nums shrink-0 ${p.actual_profit >= 0 ? 'text-brand' : 'text-danger'}`}>
                        {formatMoney(p.actual_profit, settings.currency)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-surface-subtle overflow-hidden mt-1.5">
                      <div
                        className={`h-full rounded-full ${p.actual_profit >= 0 ? 'bg-brand' : 'bg-danger'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-ink-soft mt-1 tabular-nums">
                      <span>{formatQty(p.net_qty_sold, p.unit)} sold</span>
                      <span>
                        {p.needs_cost ? 'Cost missing' : `${p.margin_pct}% margin`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Per-Product Profit Table */}
      <div className="bg-surface border border-line rounded-2xl overflow-hidden shadow-xs">
        <div className="p-5 border-b border-line flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-ink">Profit Per Product</h2>
            <p className="text-xs text-ink-soft mt-0.5">
              Compare selling rate, purchase price, returns, site transfers, and actual profit item by item.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-surface-subtle p-1 border border-line">
              {[
                { id: 'today', label: 'Today' },
                { id: 'month', label: 'Month' },
                { id: 'all', label: 'All Time' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setProductPeriod(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    productPeriod === opt.id
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-soft absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Filter item..."
                className="rounded-xl border border-line bg-canvas/60 pl-8 pr-3 py-1.5 text-xs outline-none focus:border-brand w-40"
              />
            </div>
            <a
              href={exportProductsUrl}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface hover:bg-surface-subtle px-3 py-1.5 text-xs font-semibold text-ink transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </a>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-canvas/70 text-left text-[11px] font-semibold text-ink-muted uppercase tracking-wider">
                <th className="py-3 px-4 cursor-pointer" onClick={() => toggleSort('name')}>
                  Product {renderSortIcon('name')}
                </th>
                <th className="py-3 px-4 text-right cursor-pointer" onClick={() => toggleSort('net_qty_sold')}>
                  Sold (Net) {renderSortIcon('net_qty_sold')}
                </th>
                <th className="py-3 px-4 text-right cursor-pointer" onClick={() => toggleSort('site_net_qty')}>
                  Site Net {renderSortIcon('site_net_qty')}
                </th>
                <th className="py-3 px-4 text-right">Avg Sell</th>
                <th className="py-3 px-4 text-right">Buy Price</th>
                <th className="py-3 px-4 text-right cursor-pointer" onClick={() => toggleSort('net_revenue')}>
                  Net Sales {renderSortIcon('net_revenue')}
                </th>
                <th className="py-3 px-4 text-right">Cost</th>
                <th className="py-3 px-4 text-right cursor-pointer" onClick={() => toggleSort('actual_profit')}>
                  Profit {renderSortIcon('actual_profit')}
                </th>
                <th className="py-3 px-4 text-right cursor-pointer" onClick={() => toggleSort('margin_pct')}>
                  Margin {renderSortIcon('margin_pct')}
                </th>
                <th className="py-3 px-4 text-right cursor-pointer" onClick={() => toggleSort('stock_qty')}>
                  Stock {renderSortIcon('stock_qty')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sortedProducts.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-ink-soft">
                    No items found.
                  </td>
                </tr>
              ) : (
                sortedProducts.map((p) => (
                  <tr key={p.id} className="hover:bg-canvas/45">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-ink">{p.name}</div>
                      <div className="text-[11px] text-ink-soft">
                        {p.sku ? `${p.sku} · ` : ''}{p.category}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-ink">{formatQty(p.net_qty_sold, p.unit)}</div>
                      {p.qty_returned_sale > 0 && (
                        <div className="text-[11px] text-ret">-{formatQty(p.qty_returned_sale)} ret</div>
                      )}
                      {p.unpaid_qty > 0 && (
                        <div className="text-[11px] text-ret font-medium">{formatQty(p.unpaid_qty)} unpaid</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                      {p.site_out_qty > 0 || p.site_return_qty > 0 ? (
                        <div>
                          <div className="font-medium text-site">{formatQty(p.site_net_qty, p.unit)}</div>
                          {p.site_return_qty > 0 && (
                            <div className="text-[11px] text-ink-soft">+{formatQty(p.site_return_qty)} ret</div>
                          )}
                        </div>
                      ) : (
                        <span className="text-ink-soft">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-ink-muted whitespace-nowrap">
                      {p.qty_sold > 0 ? formatMoney(p.avg_sell_rate, settings.currency) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                      {p.purchase_price != null ? (
                        <span className="text-ink">{formatMoney(p.purchase_price, settings.currency)}</span>
                      ) : (
                        <Link
                          to="/inventory?filter=missing_cost"
                          className="inline-flex text-[11px] font-semibold text-ret bg-ret-soft px-2 py-0.5 rounded-full hover:underline"
                        >
                          Set cost
                        </Link>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-ink whitespace-nowrap">
                      {p.net_revenue !== 0 ? formatMoney(p.net_revenue, settings.currency) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-ink-muted whitespace-nowrap">
                      {p.net_cost !== 0 ? formatMoney(p.net_cost, settings.currency) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-bold whitespace-nowrap">
                      {p.unpriced_sales_count > 0 && p.net_cost === 0 ? (
                        <span className="text-xs text-ret font-semibold">Pending cost</span>
                      ) : p.net_revenue !== 0 || p.actual_profit !== 0 ? (
                        <span className={p.actual_profit >= 0 ? 'text-brand' : 'text-danger'}>
                          {formatMoney(p.actual_profit, settings.currency, { showSign: p.actual_profit < 0 })}
                        </span>
                      ) : (
                        <span className="text-ink-soft">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                      {p.net_cost > 0 ? (
                        <span
                          className={`inline-flex text-xs font-semibold px-2 py-0.5 rounded-full ${
                            p.margin_pct >= 15
                              ? 'bg-brand-soft text-brand'
                              : p.margin_pct >= 0
                              ? 'bg-surface-subtle text-ink-muted'
                              : 'bg-danger-soft text-danger'
                          }`}
                        >
                          {p.margin_pct}%
                        </span>
                      ) : (
                        <span className="text-ink-soft">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                      <span className={`font-semibold ${p.is_low_stock ? 'text-danger' : 'text-ink'}`}>
                        {formatQty(p.stock_qty, p.unit)}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      <MarkPaidModal
        tx={markPaidTx}
        onClose={() => setMarkPaidTx(null)}
        onSaved={() => {
          loadSummary();
          loadProducts();
        }}
      />
    </div>
  );
}
