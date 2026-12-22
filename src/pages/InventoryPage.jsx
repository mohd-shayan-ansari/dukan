import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Pencil,
  SlidersHorizontal,
  AlertTriangle,
  PackagePlus,
} from 'lucide-react';
import { api, formatMoney, formatQty } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/Modal';

const UNITS = ['pcs', 'kg', 'g', 'bag', 'box', 'coil', 'roll', 'tin', 'ltr', 'mtr', 'pkt', 'set', 'pair'];

export function InventoryPage() {
  const { settings } = useAuth();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [quickFilter, setQuickFilter] = useState(searchParams.get('filter') || 'all'); // 'all' | 'low_stock' | 'missing_cost'
  const [showInactive, setShowInactive] = useState(false);

  // Add/Edit item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState({
    name: '',
    sku: '',
    category: 'General',
    unit: 'pcs',
    stock_qty: '0',
    low_stock_threshold: '5',
    default_sell_price: '',
    purchase_price: '',
    backfill_mode: 'missing',
    active: true,
  });
  const [savingItem, setSavingItem] = useState(false);

  // Quick Cost Edit modal
  const [costModalItem, setCostModalItem] = useState(null);
  const [costValue, setCostValue] = useState('');
  const [backfillMode, setBackfillMode] = useState('missing');
  const [savingCost, setSavingCost] = useState(false);

  // Adjust Stock modal
  const [adjustItem, setAdjustItem] = useState(null);
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [savingAdjust, setSavingAdjust] = useState(false);

  // Quick Restock modal
  const [restockItem, setRestockItem] = useState(null);
  const [restockQty, setRestockQty] = useState('');
  const [restockRate, setRestockRate] = useState('');
  const [restockMode, setRestockMode] = useState('latest');
  const [restockBackfill, setRestockBackfill] = useState(true);
  const [savingRestock, setSavingRestock] = useState(false);

  const loadItems = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (showInactive) qs.set('includeInactive', 'true');
      const data = await api(`/api/items?${qs.toString()}`);
      setItems(data);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [showInactive, notify]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const categories = useMemo(() => {
    const set = new Set(items.map((i) => i.category).filter(Boolean));
    return Array.from(set).sort();
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (quickFilter === 'pending_review' && !i.pending_review) return false;
      if (quickFilter === 'low_stock' && !i.is_low_stock) return false;
      if (quickFilter === 'missing_cost' && i.purchase_price !== null) return false;
      if (category !== 'All' && i.category !== category) return false;
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        (i.sku || '').toLowerCase().includes(q) ||
        (i.category || '').toLowerCase().includes(q)
      );
    });
  }, [items, search, category, quickFilter]);

  const lowCount = items.filter((i) => i.is_low_stock).length;
  const missingCostCount = items.filter((i) => i.active && i.purchase_price === null).length;
  const pendingReviewCount = items.filter((i) => i.active && i.pending_review).length;

  const changeFilter = (f) => {
    setQuickFilter(f);
    if (f === 'all') {
      searchParams.delete('filter');
    } else {
      searchParams.set('filter', f);
    }
    setSearchParams(searchParams, { replace: true });
  };

  const openAddModal = () => {
    setEditingItem(null);
    setForm({
      name: '',
      sku: '',
      category: 'General',
      unit: 'pcs',
      stock_qty: '0',
      low_stock_threshold: '5',
      default_sell_price: '',
      purchase_price: '',
      backfill_mode: 'missing',
      active: true,
    });
    setItemModalOpen(true);
  };

  const openEditModal = (it) => {
    setEditingItem(it);
    setForm({
      name: it.name,
      sku: it.sku || '',
      category: it.category || 'General',
      unit: it.unit || 'pcs',
      stock_qty: String(it.stock_qty),
      low_stock_threshold: String(it.low_stock_threshold),
      default_sell_price: it.default_sell_price != null ? String(it.default_sell_price) : '',
      purchase_price: it.purchase_price != null ? String(it.purchase_price) : '',
      backfill_mode: it.purchase_price === null ? 'missing' : 'none',
      active: it.active,
    });
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e) => {
    e.preventDefault();
    setSavingItem(true);
    try {
      const payload = {
        name: form.name.trim(),
        sku: form.sku.trim(),
        category: form.category.trim() || 'General',
        unit: form.unit.trim() || 'pcs',
        low_stock_threshold: Number(form.low_stock_threshold) || 0,
        default_sell_price: form.default_sell_price === '' ? null : Number(form.default_sell_price),
        purchase_price: form.purchase_price === '' ? null : Number(form.purchase_price),
      };
      if (editingItem) {
        payload.active = form.active;
        payload.backfill_mode = form.backfill_mode;
        payload.clear_review = true;
        const res = await api(`/api/items/${editingItem.id}`, { method: 'PATCH', body: payload });
        notify(
          res.backfilled_count > 0
            ? `Item updated. Cost applied to ${res.backfilled_count} past entries.`
            : 'Item updated.'
        );
      } else {
        payload.stock_qty = Number(form.stock_qty) || 0;
        await api('/api/items', { method: 'POST', body: payload });
        notify('New item added to inventory.');
      }
      setItemModalOpen(false);
      loadItems();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingItem(false);
    }
  };

  const openCostModal = (it) => {
    setCostModalItem(it);
    setCostValue(it.purchase_price != null ? String(it.purchase_price) : '');
    setBackfillMode(it.purchase_price === null ? 'missing' : 'none');
  };

  const handleSaveCost = async (e) => {
    e.preventDefault();
    if (!costModalItem) return;
    setSavingCost(true);
    try {
      const res = await api(`/api/items/${costModalItem.id}`, {
        method: 'PATCH',
        body: {
          purchase_price: costValue === '' ? null : Number(costValue),
          backfill_mode: backfillMode,
        },
      });
      notify(
        res.backfilled_count > 0
          ? `Purchase price saved & applied to ${res.backfilled_count} past entr${res.backfilled_count === 1 ? 'y' : 'ies'}.`
          : 'Purchase price updated.'
      );
      setCostModalItem(null);
      loadItems();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingCost(false);
    }
  };

  const openAdjust = (it) => {
    setAdjustItem(it);
    setAdjustQty(String(it.stock_qty));
    setAdjustReason('Physical stock count');
  };

  const handleSaveAdjust = async (e) => {
    e.preventDefault();
    if (!adjustItem) return;
    setSavingAdjust(true);
    try {
      await api(`/api/items/${adjustItem.id}/adjust-stock`, {
        method: 'POST',
        body: { stock_qty: Number(adjustQty), reason: adjustReason },
      });
      notify(`Stock updated for ${adjustItem.name}.`);
      setAdjustItem(null);
      loadItems();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingAdjust(false);
    }
  };

  const openRestock = (it) => {
    setRestockItem(it);
    setRestockQty('');
    setRestockRate(it.purchase_price != null ? String(it.purchase_price) : '');
    setRestockMode('latest');
    setRestockBackfill(it.purchase_price === null);
  };

  const handleSaveRestock = async (e) => {
    e.preventDefault();
    if (!restockItem) return;
    setSavingRestock(true);
    try {
      await api('/api/transactions', {
        method: 'POST',
        body: {
          tx_type: 'purchase',
          item_id: restockItem.id,
          quantity: Number(restockQty),
          unit_rate: Number(restockRate),
          price_mode: restockMode,
          backfill_missing: restockBackfill,
        },
      });
      notify(`Restocked ${formatQty(restockQty, restockItem.unit)} of ${restockItem.name}.`);
      setRestockItem(null);
      loadItems();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingRestock(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink tracking-tight">
            Inventory &amp; Purchase Prices
          </h1>
          <p className="text-sm text-ink-soft mt-0.5">
            Admin-only purchase cost prices power your exact daily, monthly, and per-product profit.
          </p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand hover:bg-brand-hover text-white font-semibold text-sm px-4 py-2.5 shadow-sm cursor-pointer w-fit"
        >
          <Plus className="w-4 h-4" />
          Add New Item
        </button>
      </div>

      {/* Filters Bar */}
      <div className="bg-surface border border-line rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-soft absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item name, SKU, or category..."
              className="w-full rounded-xl border border-line bg-canvas/60 pl-9 pr-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
          >
            <option value="All">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'all', label: `All (${items.length})` },
              ...(pendingReviewCount > 0 || quickFilter === 'pending_review'
                ? [{ id: 'pending_review', label: `Staff Requests (${pendingReviewCount})`, info: true }]
                : []),
              { id: 'missing_cost', label: `Missing Cost (${missingCostCount})`, warn: missingCostCount > 0 },
              { id: 'low_stock', label: `Low Stock (${lowCount})`, danger: lowCount > 0 },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => changeFilter(f.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                  quickFilter === f.id
                    ? f.info
                      ? 'bg-site text-white border-site'
                      : f.danger
                      ? 'bg-danger text-white border-danger'
                      : f.warn
                      ? 'bg-ret text-white border-ret'
                      : 'bg-ink text-white border-ink'
                    : f.info
                    ? 'bg-site-soft text-site border-site/30 hover:bg-site/15'
                    : 'bg-surface text-ink-muted border-line hover:bg-surface-subtle'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-ink-soft cursor-pointer">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="rounded accent-brand"
            />
            Show archived items
          </label>
        </div>
      </div>

      {/* Table */}
      <div className="bg-surface border border-line rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-canvas/70 text-left text-xs font-semibold text-ink-muted uppercase tracking-wider">
                <th className="py-3 px-4">Item</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">Stock</th>
                <th className="py-3 px-4 text-right">Purchase Price</th>
                <th className="py-3 px-4 text-right">Default Sell</th>
                <th className="py-3 px-4 text-right">Est. Margin</th>
                <th className="py-3 px-4 text-right">Stock Value</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-ink-soft">Loading inventory...</td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-ink-soft">No matching items.</td>
                </tr>
              ) : (
                filtered.map((it) => {
                  const estMargin =
                    it.purchase_price != null && it.default_sell_price != null
                      ? it.default_sell_price - it.purchase_price
                      : null;
                  const estPct =
                    estMargin != null && it.default_sell_price > 0
                      ? Math.round((estMargin / it.default_sell_price) * 1000) / 10
                      : null;
                  return (
                    <tr key={it.id} className={`hover:bg-canvas/45 ${!it.active ? 'opacity-55' : ''}`}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-ink flex items-center gap-2 flex-wrap">
                          {it.name}
                          {it.pending_review && (
                            <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-site-soft text-site border border-site/25">
                              Staff Request
                            </span>
                          )}
                          {!it.active && (
                            <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-surface-subtle text-ink-soft">
                              Archived
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-ink-soft">
                          {it.sku || 'No SKU'} · Unit: {it.unit}
                          {it.pending_review && it.requested_by_name ? ` · Added by ${it.requested_by_name}` : ''}
                          {it.pending_review && it.request_note ? ` · "${it.request_note}"` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-ink-muted">{it.category}</td>
                      <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                        <span className={`font-bold ${it.is_low_stock ? 'text-danger' : 'text-ink'}`}>
                          {formatQty(it.stock_qty, it.unit)}
                        </span>
                        {it.is_low_stock && (
                          <div className="text-[11px] text-danger">Min: {it.low_stock_threshold}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openCostModal(it)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                            it.purchase_price == null
                              ? 'bg-ret-soft text-ret border-ret/30 hover:bg-ret/15'
                              : 'bg-brand-soft/60 text-brand border-brand/20 hover:bg-brand-soft'
                          }`}
                          title="Click to set or update purchase price"
                        >
                          {it.purchase_price == null ? (
                            <>
                              <AlertTriangle className="w-3.5 h-3.5" /> Enter price
                            </>
                          ) : (
                            formatMoney(it.purchase_price, settings.currency)
                          )}
                        </button>
                        {it.unpriced_sales_count > 0 && (
                          <div className="text-[10px] text-ret mt-0.5">
                            {it.unpriced_sales_count} unpriced sale{it.unpriced_sales_count === 1 ? '' : 's'}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-ink whitespace-nowrap">
                        {it.default_sell_price != null
                          ? formatMoney(it.default_sell_price, settings.currency)
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                        {estMargin != null ? (
                          <span className={`text-xs font-semibold ${estMargin >= 0 ? 'text-brand' : 'text-danger'}`}>
                            {formatMoney(estMargin, settings.currency)} ({estPct}%)
                          </span>
                        ) : (
                          <span className="text-ink-soft">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-medium text-ink whitespace-nowrap">
                        {it.inventory_value != null
                          ? formatMoney(it.inventory_value, settings.currency)
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openRestock(it)}
                            className="p-1.5 rounded-lg text-buy hover:bg-buy-soft cursor-pointer"
                            title="Restock / Purchase"
                          >
                            <PackagePlus className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openAdjust(it)}
                            className="p-1.5 rounded-lg text-ink-soft hover:text-ink hover:bg-surface-subtle cursor-pointer"
                            title="Adjust stock count"
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openEditModal(it)}
                            className="p-1.5 rounded-lg text-ink-soft hover:text-ink hover:bg-surface-subtle cursor-pointer"
                            title="Edit item details"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Purchase Price Modal */}
      <Modal
        open={Boolean(costModalItem)}
        onClose={() => setCostModalItem(null)}
        title="Set Purchase Price"
        subtitle={costModalItem ? costModalItem.name : ''}
        maxWidth="max-w-md"
      >
        {costModalItem && (
          <form onSubmit={handleSaveCost} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                Purchase / Cost Price per {costModalItem.unit} ({settings.currency})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                autoFocus
                value={costValue}
                onChange={(e) => setCostValue(e.target.value)}
                placeholder="e.g. 72"
                required
                className="w-full rounded-xl border border-line-strong px-3.5 py-3 text-lg font-bold tabular-nums outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
              />
              {costModalItem.default_sell_price != null && costValue !== '' && Number.isFinite(Number(costValue)) && (
                <div className="mt-2 text-xs text-ink-muted tabular-nums">
                  Profit per {costModalItem.unit} at default sell rate ({formatMoney(costModalItem.default_sell_price, settings.currency)}):{' '}
                  <strong className={costModalItem.default_sell_price - Number(costValue) >= 0 ? 'text-brand' : 'text-danger'}>
                    {formatMoney(costModalItem.default_sell_price - Number(costValue), settings.currency)}
                  </strong>
                </div>
              )}
            </div>

            <div className="rounded-xl bg-canvas border border-line p-3.5 space-y-2">
              <div className="text-xs font-semibold text-ink">Apply to past sales?</div>
              {[
                { id: 'missing', title: 'Missing cost sales only (recommended)', desc: 'Fills profit for past sales where cost was blank.' },
                { id: 'none', title: 'Future sales only', desc: 'Keeps historical profit unchanged.' },
                { id: 'all', title: 'Recalculate ALL past sales', desc: 'Updates every past sale of this item to this purchase price.' },
              ].map((opt) => (
                <label key={opt.id} className="flex items-start gap-2.5 cursor-pointer py-1">
                  <input
                    type="radio"
                    name="backfillMode"
                    checked={backfillMode === opt.id}
                    onChange={() => setBackfillMode(opt.id)}
                    className="mt-0.5 accent-brand"
                  />
                  <div>
                    <div className="text-xs font-semibold text-ink">{opt.title}</div>
                    <div className="text-[11px] text-ink-soft">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCostModalItem(null)}
                className="px-4 py-2 rounded-xl border border-line text-sm font-semibold text-ink-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCost}
                className="px-4 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {savingCost ? 'Saving...' : 'Save Price'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Add / Edit Item Modal */}
      <Modal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItem ? 'Edit Item' : 'Add New Item'}
        subtitle="Staff will see stock and selling rate; purchase price is visible to Admin only."
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-ink-muted mb-1">Item Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. LED Bulb 9W"
                className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">SKU / Code</label>
              <input
                type="text"
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                placeholder="Optional"
                className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">Category</label>
              <input
                type="text"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                list="category-suggestions"
                placeholder="e.g. Electrical"
                className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
              />
              <datalist id="category-suggestions">
                {categories.map((c) => <option key={c} value={c} />)}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">Unit</label>
              <select
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm bg-surface outline-none focus:border-brand"
              >
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {!editingItem && (
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1">Opening Stock Qty</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={form.stock_qty}
                  onChange={(e) => setForm({ ...form, stock_qty: e.target.value })}
                  className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm tabular-nums outline-none focus:border-brand"
                />
              </div>
            )}
            <div className={editingItem ? 'sm:col-span-2' : ''}>
              <label className="block text-xs font-semibold text-ink-muted mb-1">Low Stock Alert Threshold</label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.low_stock_threshold}
                onChange={(e) => setForm({ ...form, low_stock_threshold: e.target.value })}
                className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm tabular-nums outline-none focus:border-brand"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 rounded-xl bg-canvas p-3.5 border border-line">
            <div>
              <label className="block text-xs font-semibold text-brand mb-1">
                Purchase Price ({settings.currency}) — Admin only
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.purchase_price}
                onChange={(e) => setForm({ ...form, purchase_price: e.target.value })}
                placeholder="Can enter later"
                className="w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm tabular-nums outline-none focus:border-brand"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                Default Sell Price ({settings.currency})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.default_sell_price}
                onChange={(e) => setForm({ ...form, default_sell_price: e.target.value })}
                placeholder="Optional suggestion"
                className="w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm tabular-nums outline-none focus:border-brand"
              />
            </div>
          </div>

          {editingItem && (
            <label className="inline-flex items-center gap-2 text-sm text-ink-muted cursor-pointer">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
                className="rounded accent-brand"
              />
              Active item (visible to staff for entries)
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setItemModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-line text-sm font-semibold text-ink-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingItem}
              className="px-4 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingItem ? 'Saving...' : editingItem ? 'Save Changes' : 'Add Item'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Restock Modal */}
      <Modal
        open={Boolean(restockItem)}
        onClose={() => setRestockItem(null)}
        title="Restock / Purchase"
        subtitle={restockItem ? `${restockItem.name} (Current: ${formatQty(restockItem.stock_qty, restockItem.unit)})` : ''}
        maxWidth="max-w-md"
      >
        {restockItem && (
          <form onSubmit={handleSaveRestock} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1">Qty Purchased ({restockItem.unit})</label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={restockQty}
                  onChange={(e) => setRestockQty(e.target.value)}
                  className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm tabular-nums outline-none focus:border-buy"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1">Buy Rate ({settings.currency})</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={restockRate}
                  onChange={(e) => setRestockRate(e.target.value)}
                  className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm tabular-nums outline-none focus:border-buy"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl bg-buy-soft/60 border border-buy/20 p-3">
              <div className="text-xs font-semibold text-buy">Cost price update</div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'latest', label: 'New rate' },
                  { id: 'weighted_avg', label: 'Avg cost' },
                  { id: 'keep', label: 'Keep old' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRestockMode(opt.id)}
                    className={`py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      restockMode === opt.id ? 'bg-buy text-white border-buy' : 'bg-surface border-line text-ink-muted'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-ink-muted pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={restockBackfill}
                  onChange={(e) => setRestockBackfill(e.target.checked)}
                  className="rounded accent-buy"
                />
                Fill cost for past unpriced sales of this item
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestockItem(null)}
                className="px-4 py-2 rounded-xl border border-line text-sm font-semibold text-ink-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingRestock}
                className="px-4 py-2 rounded-xl bg-buy hover:bg-[#593C67] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {savingRestock ? 'Saving...' : 'Add Stock'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        open={Boolean(adjustItem)}
        onClose={() => setAdjustItem(null)}
        title="Adjust Stock Count"
        subtitle={adjustItem ? `${adjustItem.name} (Currently ${formatQty(adjustItem.stock_qty, adjustItem.unit)})` : ''}
        maxWidth="max-w-sm"
      >
        {adjustItem && (
          <form onSubmit={handleSaveAdjust} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                Actual Count on Shelf ({adjustItem.unit})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                className="w-full rounded-xl border border-line-strong px-3 py-2.5 text-base font-bold tabular-nums outline-none focus:border-brand"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">Reason</label>
              <input
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustItem(null)}
                className="px-4 py-2 rounded-xl border border-line text-sm font-semibold text-ink-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAdjust}
                className="px-4 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {savingAdjust ? 'Saving...' : 'Update Stock'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
