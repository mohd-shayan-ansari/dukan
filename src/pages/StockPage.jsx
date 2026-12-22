import React, { useState, useEffect, useMemo } from 'react';
import { Search, AlertTriangle, Package } from 'lucide-react';
import { api, formatMoney, formatQty } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function StockPage() {
  const { settings } = useAuth();
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [lowOnly, setLowOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api('/api/items'), api('/api/items/categories')])
      .then(([it, cats]) => {
        setItems(it);
        setCategories(cats);
      })
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (lowOnly && !i.is_low_stock) return false;
      if (category !== 'All' && i.category !== category) return false;
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        (i.sku || '').toLowerCase().includes(q) ||
        (i.category || '').toLowerCase().includes(q)
      );
    });
  }, [items, search, category, lowOnly]);

  const lowCount = items.filter((i) => i.is_low_stock).length;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink tracking-tight">Live Stock</h1>
        <p className="text-sm text-ink-soft mt-0.5">Current shop inventory quantities and standard selling rates.</p>
      </div>

      <div className="bg-surface border border-line rounded-2xl p-3.5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-ink-soft absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search items by name, SKU, or category..."
            className="w-full rounded-xl border border-line bg-canvas/60 pl-9 pr-3 py-2 text-sm text-ink outline-none focus:border-brand"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
        >
          <option value="All">All Categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setLowOnly((v) => !v)}
          className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold border transition-colors cursor-pointer ${
            lowOnly
              ? 'bg-danger-soft text-danger border-danger/25'
              : 'bg-surface text-ink-muted border-line hover:bg-surface-subtle'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          Low Stock ({lowCount})
        </button>
      </div>

      {loading ? (
        <div className="bg-surface border border-line rounded-2xl p-10 text-center text-sm text-ink-soft">
          Loading stock...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-surface border border-line rounded-2xl p-10 text-center text-sm text-ink-soft">
          <Package className="w-8 h-8 mx-auto mb-2 text-ink-soft/60" />
          No matching items found.
        </div>
      ) : (
        <div className="bg-surface border border-line rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-canvas/70 text-left text-xs font-semibold text-ink-muted uppercase tracking-wider">
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">Sell Rate</th>
                  <th className="py-3 px-4 text-right">Available Stock</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-canvas/40">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-ink">{item.name}</div>
                      {item.sku && <div className="text-xs text-ink-soft">{item.sku}</div>}
                    </td>
                    <td className="py-3 px-4 text-ink-muted">{item.category}</td>
                    <td className="py-3 px-4 text-right tabular-nums text-ink">
                      {item.default_sell_price != null
                        ? formatMoney(item.default_sell_price, settings.currency)
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-bold tabular-nums text-ink">
                      {formatQty(item.stock_qty, item.unit)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {item.stock_qty <= 0 ? (
                        <span className="inline-flex text-xs font-semibold px-2 py-0.5 rounded-full bg-danger-soft text-danger border border-danger/20">
                          Out of stock
                        </span>
                      ) : item.is_low_stock ? (
                        <span className="inline-flex text-xs font-semibold px-2 py-0.5 rounded-full bg-ret-soft text-ret border border-ret/25">
                          Low stock
                        </span>
                      ) : (
                        <span className="inline-flex text-xs font-semibold px-2 py-0.5 rounded-full bg-brand-soft text-brand border border-brand/20">
                          In stock
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
