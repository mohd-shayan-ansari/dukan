import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Download,
  Trash2,
  Pencil,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react';
import { api, formatMoney, formatQty, formatDateShort, getTxMeta } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/Modal';
import { MarkPaidModal } from '../components/MarkPaidModal';

export function LedgerPage() {
  const { settings, isAdmin, currentMonth } = useAuth();
  const { notify } = useToast();

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [from, setFrom] = useState(`${currentMonth}-01`);
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [includeVoided, setIncludeVoided] = useState(false);
  const [markPaidTx, setMarkPaidTx] = useState(null);

  // Edit modal (Admin)
  const [editing, setEditing] = useState(null);
  const [editQty, setEditQty] = useState('');
  const [editRate, setEditRate] = useState('');
  const [editCost, setEditCost] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editParty, setEditParty] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (typeFilter !== 'all') qs.set('type', typeFilter);
      if (paymentFilter !== 'all') qs.set('payment', paymentFilter);
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      if (search.trim()) qs.set('search', search.trim());
      if (includeVoided) qs.set('includeVoided', 'true');
      qs.set('limit', '500');
      const data = await api(`/api/transactions?${qs.toString()}`);
      setRows(data);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [typeFilter, paymentFilter, from, to, search, includeVoided, notify]);

  useEffect(() => {
    loadLedger();
  }, [loadLedger]);

  const openEdit = (tx) => {
    setEditing(tx);
    setEditQty(String(tx.quantity));
    setEditRate(tx.unit_rate != null ? String(tx.unit_rate) : '');
    setEditCost(tx.unit_cost_snapshot != null ? String(tx.unit_cost_snapshot) : '');
    setEditDate(tx.tx_date);
    setEditParty(tx.party_name || '');
    setEditNote(tx.note || '');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    try {
      const body = {
        quantity: Number(editQty),
        tx_date: editDate,
        party_name: editParty,
        note: editNote,
      };
      if (['sale', 'return_sale', 'purchase'].includes(editing.tx_type)) {
        body.unit_rate = Number(editRate);
      }
      if (['sale', 'return_sale'].includes(editing.tx_type)) {
        body.unit_cost_snapshot = editCost === '' ? null : Number(editCost);
      }
      await api(`/api/transactions/${editing.id}`, { method: 'PATCH', body });
      notify('Entry updated and stock recalculated.');
      setEditing(null);
      loadLedger();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleVoid = async (tx) => {
    const ok = window.confirm(
      `Void this ${getTxMeta(tx.tx_type, settings.site_name).short} entry (${formatQty(tx.quantity, tx.item_unit)} of ${tx.item_name})? Stock will be automatically restored.`
    );
    if (!ok) return;
    try {
      await api(`/api/transactions/${tx.id}/void`, {
        method: 'POST',
        body: { reason: 'Voided from ledger' },
      });
      notify('Entry voided and stock updated.');
      loadLedger();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const exportUrl = `/api/export/transactions.csv?${new URLSearchParams({
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  }).toString()}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink tracking-tight">Transaction Ledger</h1>
          <p className="text-sm text-ink-soft mt-0.5">
            {isAdmin
              ? 'Complete audit log of sales, site transfers, returns, restocks, and per-entry profit.'
              : 'History of sales, site transfers, and returns.'}
          </p>
        </div>
        {isAdmin && (
          <a
            href={exportUrl}
            className="inline-flex items-center gap-2 rounded-xl border border-line-strong bg-surface hover:bg-surface-subtle px-3.5 py-2 text-sm font-semibold text-ink w-fit transition-colors"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </a>
        )}
      </div>

      {/* Filters */}
      <div className="bg-surface border border-line rounded-2xl p-4 space-y-3">
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-ink-soft absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item, party, or note..."
              className="w-full rounded-xl border border-line bg-canvas/60 pl-9 pr-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
          >
            <option value="all">All Types</option>
            <option value="sale">Sales</option>
            <option value="site_out">To {settings.site_name}</option>
            <option value="return_sale">Return (Sale)</option>
            <option value="return_site">Return ({settings.site_name})</option>
            {isAdmin && <option value="purchase">Purchases / Restock</option>}
            {isAdmin && <option value="adjustment">Stock Adjustments</option>}
          </select>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
            title="From date"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
            title="To date"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-lg bg-surface-subtle p-0.5 border border-line">
              {[
                { id: 'all', label: 'All' },
                { id: 'paid', label: 'Paid' },
                { id: 'unpaid', label: 'Unpaid Only' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaymentFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    paymentFilter === opt.id
                      ? opt.id === 'unpaid'
                        ? 'bg-ret text-white'
                        : 'bg-surface text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeVoided}
                onChange={(e) => setIncludeVoided(e.target.checked)}
                className="rounded accent-brand"
              />
              Show voided entries
            </label>
          </div>
          <button
            type="button"
            onClick={() => {
              setTypeFilter('all');
              setPaymentFilter('all');
              setFrom('');
              setTo('');
              setSearch('');
              setIncludeVoided(false);
            }}
            className="inline-flex items-center gap-1 text-ink-muted hover:text-ink font-medium cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Reset filters
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-surface border border-line rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-canvas/70 text-left text-xs font-semibold text-ink-muted uppercase tracking-wider">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Item</th>
                <th className="py-3 px-4 text-right">Qty</th>
                <th className="py-3 px-4 text-right">Rate</th>
                <th className="py-3 px-4 text-right">Amount</th>
                {isAdmin && <th className="py-3 px-4 text-right">Cost / Unit</th>}
                {isAdmin && <th className="py-3 px-4 text-right">Profit</th>}
                <th className="py-3 px-4">Party / Note</th>
                <th className="py-3 px-4">By</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 11 : 9} className="py-10 text-center text-ink-soft">
                    Loading entries...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 11 : 9} className="py-10 text-center text-ink-soft">
                    No entries found for these filters.
                  </td>
                </tr>
              ) : (
                rows.map((tx) => {
                  const meta = getTxMeta(tx.tx_type, settings.site_name);
                  const isUnpaid = tx.tx_type === 'sale' && tx.payment_status === 'unpaid';
                  const isMissingCost =
                    isAdmin &&
                    (tx.tx_type === 'sale' || tx.tx_type === 'return_sale') &&
                    tx.unit_cost_snapshot === null;
                  return (
                    <tr
                      key={tx.id}
                      className={`hover:bg-canvas/40 ${tx.voided ? 'opacity-50 line-through' : ''}`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap text-ink-muted tabular-nums">
                        <div>{formatDateShort(tx.tx_date)}</div>
                        {tx.tx_type === 'sale' && tx.payment_status === 'paid' && tx.paid_date && tx.paid_date !== tx.tx_date && (
                          <div className="text-[10px] text-brand font-medium">Paid {formatDateShort(tx.paid_date)}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <span className={`inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full border ${meta.badgeClass}`}>
                            {meta.short}
                          </span>
                          {isUnpaid && (
                            <span className="inline-flex text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-ret-soft text-ret border border-ret/30">
                              Unpaid
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-medium text-ink">
                        <div>{tx.item_name}</div>
                        {tx.item_sku && <div className="text-[11px] text-ink-soft">{tx.item_sku}</div>}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold whitespace-nowrap">
                        {formatQty(tx.quantity, tx.item_unit)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-ink-muted whitespace-nowrap">
                        {tx.unit_rate != null ? formatMoney(tx.unit_rate, settings.currency) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold whitespace-nowrap">
                        {tx.unit_rate != null ? (
                          <span className={isUnpaid ? 'text-ret' : tx.tx_type === 'return_sale' ? 'text-ret' : 'text-ink'}>
                            {tx.tx_type === 'return_sale' ? '-' : ''}
                            {formatMoney(tx.total_amount, settings.currency)}
                            {isUnpaid && <div className="text-[10px] font-medium">Pending</div>}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      {isAdmin && (
                        <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                          {isMissingCost ? (
                            <span className="text-[11px] font-semibold text-ret bg-ret-soft px-1.5 py-0.5 rounded">
                              Missing
                            </span>
                          ) : tx.unit_cost_snapshot != null ? (
                            formatMoney(tx.unit_cost_snapshot, settings.currency)
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                      {isAdmin && (
                        <td className="py-3 px-4 text-right tabular-nums font-bold whitespace-nowrap">
                          {isUnpaid ? (
                            <span className="text-[11px] font-semibold text-ret bg-ret-soft px-1.5 py-0.5 rounded">
                              Held
                            </span>
                          ) : tx.profit != null ? (
                            <span className={tx.profit >= 0 ? 'text-brand' : 'text-danger'}>
                              {formatMoney(tx.profit, settings.currency, { showSign: true })}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                      <td className="py-3 px-4 text-xs text-ink-muted max-w-[180px] truncate">
                        {tx.party_name || ''}
                        {tx.party_name && tx.note ? ' · ' : ''}
                        {tx.note || ''}
                      </td>
                      <td className="py-3 px-4 text-xs text-ink-soft whitespace-nowrap">{tx.created_by_name}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {!tx.voided && (
                          <div className="inline-flex items-center gap-1">
                            {isUnpaid && (
                              <button
                                type="button"
                                onClick={() => setMarkPaidTx(tx)}
                                className="inline-flex items-center gap-1 rounded-lg bg-brand hover:bg-brand-hover text-white text-[11px] font-semibold px-2 py-1 cursor-pointer"
                                title="Mark as paid"
                              >
                                <CheckCircle2 className="w-3 h-3" /> Paid
                              </button>
                            )}
                            {isAdmin && tx.tx_type !== 'adjustment' && (
                              <>
                                <button
                                  onClick={() => openEdit(tx)}
                                  className="p-1.5 rounded-lg text-ink-soft hover:text-ink hover:bg-surface-subtle cursor-pointer"
                                  title="Edit entry"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleVoid(tx)}
                                  className="p-1.5 rounded-lg text-ink-soft hover:text-danger hover:bg-danger-soft cursor-pointer"
                                  title="Void entry"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit Entry"
        subtitle={editing ? `${editing.item_name} (${getTxMeta(editing.tx_type, settings.site_name).label})` : ''}
      >
        {editing && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1">Quantity ({editing.item_unit})</label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  value={editQty}
                  onChange={(e) => setEditQty(e.target.value)}
                  required
                  className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm tabular-nums outline-none focus:border-brand"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1">Date</label>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  required
                  className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
                />
              </div>
            </div>

            {['sale', 'return_sale', 'purchase'].includes(editing.tx_type) && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink-muted mb-1">Rate ({settings.currency})</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editRate}
                    onChange={(e) => setEditRate(e.target.value)}
                    required
                    className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm tabular-nums outline-none focus:border-brand"
                  />
                </div>
                {['sale', 'return_sale'].includes(editing.tx_type) && (
                  <div>
                    <label className="block text-xs font-semibold text-ink-muted mb-1">
                      Cost Snapshot ({settings.currency})
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={editCost}
                      onChange={(e) => setEditCost(e.target.value)}
                      placeholder="Not set"
                      className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm tabular-nums outline-none focus:border-brand"
                    />
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">Party / Site</label>
              <input
                type="text"
                value={editParty}
                onChange={(e) => setEditParty(e.target.value)}
                className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">Note</label>
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-xl border border-line text-sm font-semibold text-ink-muted hover:bg-surface-subtle cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </Modal>
      <MarkPaidModal
        tx={markPaidTx}
        onClose={() => setMarkPaidTx(null)}
        onSaved={loadLedger}
      />
    </div>
  );
}
