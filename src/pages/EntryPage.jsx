import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ShoppingBag,
  Truck,
  RotateCcw,
  PackagePlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Clock,
  Plus,
  IndianRupee,
} from 'lucide-react';
import { api, formatMoney, formatQty, formatDateShort, getTxMeta } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ItemPicker } from '../components/ItemPicker';
import { MarkPaidModal } from '../components/MarkPaidModal';
import { Modal } from '../components/Modal';
import { BhadaForm } from '../components/BhadaForm';

const REQUEST_UNITS = ['pcs', 'kg', 'g', 'bag', 'box', 'coil', 'roll', 'tin', 'ltr', 'mtr', 'pkt', 'set', 'pair'];

export function EntryPage() {
  const { settings, today, isAdmin } = useAuth();
  const { notify } = useToast();

  const [mode, setMode] = useState('sale'); // 'sale' | 'site_out' | 'return' | 'purchase'
  const [returnSource, setReturnSource] = useState('return_sale'); // 'return_sale' | 'return_site'

  const [items, setItems] = useState([]);
  const [recentTx, setRecentTx] = useState([]);
  const [unpaidData, setUnpaidData] = useState({ count: 0, totalQty: 0, entries: [] });
  const [bhadaData, setBhadaData] = useState({ todayPaidTotal: 0, todayPaidCount: 0, unpaidCount: 0, unpaidTotal: 0, unpaidEntries: [], todayEntries: [] });
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [markPaidTx, setMarkPaidTx] = useState(null);

  const [selectedItem, setSelectedItem] = useState(null);
  const [quantity, setQuantity] = useState('');
  const [unitRate, setUnitRate] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('paid'); // 'paid' | 'unpaid'
  const [partyName, setPartyName] = useState('');
  const [note, setNote] = useState('');
  const [txDate, setTxDate] = useState(today);
  const [showOptional, setShowOptional] = useState(false);

  // Admin restock options
  const [priceMode, setPriceMode] = useState('latest');
  const [backfillMissing, setBackfillMissing] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Quick request new missing item (for Staff / Admin when product isn't in the list yet)
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [reqName, setReqName] = useState('');
  const [reqUnit, setReqUnit] = useState('pcs');
  const [reqNote, setReqNote] = useState('');
  const [reqSaving, setReqSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [itemsData, txData, sumData, unpaidRes, bhadaRes] = await Promise.all([
        api('/api/items'),
        api(`/api/transactions?from=${today}&to=${today}&limit=15`),
        api(`/api/dashboard/staff-summary?date=${today}`),
        api('/api/dashboard/unpaid'),
        api(`/api/vehicle/staff-bhada?date=${today}`),
      ]);
      setItems(itemsData);
      setRecentTx(txData);
      setSummary(sumData);
      setUnpaidData(unpaidRes);
      setBhadaData(bhadaRes);
      setSelectedItem((prev) =>
        prev ? itemsData.find((i) => i.id === prev.id) || null : null
      );
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [today, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setTxDate(today);
  }, [today]);

  const activeTxType = mode === 'return' ? returnSource : mode;
  const needsRate = activeTxType === 'sale' || activeTxType === 'return_sale' || activeTxType === 'purchase';
  const deductsStock = activeTxType === 'sale' || activeTxType === 'site_out';

  const handleSelectItem = (item) => {
    setSelectedItem(item);
    setFormError('');
    if (activeTxType === 'sale' || activeTxType === 'return_sale') {
      setUnitRate(item.default_sell_price != null ? String(item.default_sell_price) : '');
    } else if (activeTxType === 'purchase') {
      setUnitRate(item.purchase_price != null ? String(item.purchase_price) : '');
    } else {
      setUnitRate('');
    }
  };

  const handleModeChange = (nextMode) => {
    setMode(nextMode);
    setFormError('');
    setShowOptional(false);
    if (selectedItem) {
      const nextType = nextMode === 'return' ? returnSource : nextMode;
      if (nextType === 'sale' || nextType === 'return_sale') {
        setUnitRate(selectedItem.default_sell_price != null ? String(selectedItem.default_sell_price) : '');
      } else if (nextType === 'purchase') {
        setUnitRate(selectedItem.purchase_price != null ? String(selectedItem.purchase_price) : '');
      } else {
        setUnitRate('');
      }
    }
  };

  const handleReturnSourceChange = (src) => {
    setReturnSource(src);
    setFormError('');
    if (src === 'return_sale' && selectedItem) {
      setUnitRate(selectedItem.default_sell_price != null ? String(selectedItem.default_sell_price) : '');
    } else {
      setUnitRate('');
    }
  };

  const parsedQty = Number(quantity);
  const parsedRate = Number(unitRate);
  const liveTotal = useMemo(() => {
    if (!needsRate || !quantity || !unitRate) return null;
    if (!Number.isFinite(parsedQty) || !Number.isFinite(parsedRate)) return null;
    if (parsedQty <= 0 || parsedRate < 0) return null;
    return parsedQty * parsedRate;
  }, [needsRate, quantity, unitRate, parsedQty, parsedRate]);

  const stockAfter = useMemo(() => {
    if (!selectedItem || !quantity || !Number.isFinite(parsedQty) || parsedQty <= 0) return null;
    const delta = deductsStock ? -parsedQty : parsedQty;
    return Math.round((Number(selectedItem.stock_qty) + delta) * 100) / 100;
  }, [selectedItem, quantity, parsedQty, deductsStock]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!selectedItem) {
      setFormError('Please select an item first.');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setFormError('Please enter a quantity greater than 0.');
      return;
    }
    if (needsRate && (unitRate === '' || !Number.isFinite(parsedRate) || parsedRate < 0)) {
      setFormError('Please enter a valid rate.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        tx_type: activeTxType,
        item_id: selectedItem.id,
        quantity: parsedQty,
        tx_date: txDate || today,
        note: note.trim(),
      };
      if (needsRate) payload.unit_rate = parsedRate;
      if (activeTxType === 'sale') payload.payment_status = paymentStatus;
      if (partyName.trim()) payload.party_name = partyName.trim();
      if (activeTxType === 'purchase') {
        payload.price_mode = priceMode;
        payload.backfill_missing = backfillMissing;
      }

      const created = await api('/api/transactions', {
        method: 'POST',
        body: payload,
      });

      const meta = getTxMeta(created.tx_type, settings.site_name);
      const statusSuffix =
        created.tx_type === 'sale' && created.payment_status === 'unpaid'
          ? ' (Held in Unpaid — stock deducted)'
          : '';
      notify(
        `Saved ${meta.short}: ${formatQty(created.quantity, created.item_unit)} × ${created.item_name}${statusSuffix}`
      );

      // Reset quantity & note, keep mode crisp for fast next entry
      setQuantity('');
      setNote('');
      setPartyName('');
      setPaymentStatus('paid');
      if (activeTxType === 'site_out' || activeTxType === 'return_site') {
        setSelectedItem(null);
      }
      await loadData();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const tabs = [
    { id: 'sale', label: 'Sale', desc: 'Item, qty & rate', icon: ShoppingBag, activeClass: 'bg-brand text-white border-brand shadow-sm' },
    { id: 'site_out', label: 'To Site', desc: 'Item & qty only', icon: Truck, activeClass: 'bg-site text-white border-site shadow-sm' },
    { id: 'return', label: 'Return', desc: 'From sale or site', icon: RotateCcw, activeClass: 'bg-ret text-white border-ret shadow-sm' },
    { id: 'bhada', label: 'Bhada', desc: 'Vehicle freight', icon: IndianRupee, activeClass: 'bg-ink text-white border-ink shadow-sm' },
    ...(isAdmin
      ? [{ id: 'purchase', label: 'Restock', desc: 'Purchase stock', icon: PackagePlus, activeClass: 'bg-buy text-white border-buy shadow-sm' }]
      : []),
  ];

  const buttonColor =
    activeTxType === 'sale'
      ? 'bg-brand hover:bg-brand-hover'
      : activeTxType === 'site_out'
      ? 'bg-site hover:bg-[#224A6D]'
      : activeTxType === 'purchase'
      ? 'bg-buy hover:bg-[#593C67]'
      : 'bg-ret hover:bg-[#964306]';

  const submitLabel =
    activeTxType === 'sale'
      ? 'Record Sale'
      : activeTxType === 'site_out'
      ? `Send to ${settings.site_name}`
      : activeTxType === 'return_sale'
      ? 'Record Sale Return'
      : activeTxType === 'return_site'
      ? `Record Return from ${settings.site_name}`
      : 'Record Stock Purchase';

  const openRequestNewItem = (queryName) => {
    setReqName(queryName);
    setReqUnit('pcs');
    setReqNote('');
    setReqModalOpen(true);
  };

  const handleSubmitNewItemRequest = async (e) => {
    e.preventDefault();
    if (!reqName.trim()) return;
    setReqSaving(true);
    try {
      const res = await api('/api/items/request', {
        method: 'POST',
        body: { name: reqName.trim(), unit: reqUnit, note: reqNote.trim() },
      });
      await loadData();
      handleSelectItem(res.item);
      setReqModalOpen(false);
      notify(
        res.existed
          ? `"${res.item.name}" already exists — selected it for you.`
          : `Added "${res.item.name}" & sent request to owner to complete details.`
      );
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setReqSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink tracking-tight">Quick Entry</h1>
          <p className="text-sm text-ink-soft mt-0.5">
            Record counter sales, transfers to <span className="font-medium text-ink-muted">{settings.site_name}</span>, and returns.
          </p>
        </div>
        <div className="text-xs font-medium text-ink-muted bg-surface border border-line rounded-full px-3 py-1.5 w-fit">
          Today: <span className="font-semibold text-ink tabular-nums">{today}</span>
        </div>
      </div>

      {/* Mode selector tabs */}
      <div className={`grid gap-2.5 ${isAdmin ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5' : 'grid-cols-2 lg:grid-cols-4'}`}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleModeChange(tab.id)}
              className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                active
                  ? tab.activeClass
                  : 'bg-surface border-line hover:border-line-strong text-ink'
              }`}
            >
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  active ? 'bg-white/20' : 'bg-surface-subtle text-ink-muted'
                }`}
              >
                <Icon className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="font-display font-bold text-sm leading-tight truncate">{tab.label}</div>
                <div className={`text-[11px] mt-0.5 truncate ${active ? 'text-white/80' : 'text-ink-soft'}`}>
                  {tab.desc}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid lg:grid-cols-5 gap-6 items-start">
        {/* Form Card */}
        {mode === 'bhada' ? (
          <BhadaForm onSaved={loadData} />
        ) : (
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-3 bg-surface border border-line rounded-2xl p-5 sm:p-6 shadow-xs space-y-5"
        >
          {/* Return source toggle */}
          {mode === 'return' && (
            <div>
              <label className="block text-xs font-semibold text-ink-muted uppercase tracking-wider mb-2">
                Return Source
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-surface-subtle border border-line">
                <button
                  type="button"
                  onClick={() => handleReturnSourceChange('return_sale')}
                  className={`py-2 px-3 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                    returnSource === 'return_sale'
                      ? 'bg-surface text-ret shadow-xs border border-line'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  From Sale
                </button>
                <button
                  type="button"
                  onClick={() => handleReturnSourceChange('return_site')}
                  className={`py-2 px-3 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                    returnSource === 'return_site'
                      ? 'bg-surface text-site shadow-xs border border-line'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  From {settings.site_name}
                </button>
              </div>
            </div>
          )}

          {/* Contextual hint for site-only entry */}
          {(activeTxType === 'site_out' || activeTxType === 'return_site') && (
            <div className="rounded-xl bg-site-soft/75 border border-site/20 px-3.5 py-2.5 text-xs text-site font-medium flex items-center gap-2">
              <Truck className="w-4 h-4 shrink-0" />
              <span>
                {activeTxType === 'site_out'
                  ? `No rate needed — just select item and quantity sent to ${settings.site_name}.`
                  : `No rate needed — just select item and quantity returned from ${settings.site_name}.`}
              </span>
            </div>
          )}

          {/* Item picker */}
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1.5">
              Item <span className="text-danger">*</span>
            </label>
            <ItemPicker
              items={items}
              value={selectedItem?.id}
              onChange={handleSelectItem}
              onRequestNewItem={openRequestNewItem}
              onSwitchToBhada={() => handleModeChange('bhada')}
              disabled={loading}
              placeholder={loading ? 'Loading items...' : 'Search item by name or code...'}
            />
          </div>

          {/* Qty (+ Rate when needed) */}
          <div className={`grid gap-4 ${needsRate ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                Quantity {selectedItem ? `(${selectedItem.unit})` : ''} <span className="text-danger">*</span>
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                inputMode="decimal"
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  setFormError('');
                }}
                placeholder="e.g. 5"
                className="w-full rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-base font-semibold tabular-nums text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                required
              />
              {stockAfter !== null && (
                <div
                  className={`mt-1.5 text-xs font-medium tabular-nums flex items-center gap-1 ${
                    stockAfter < 0 ? 'text-ret' : 'text-ink-soft'
                  }`}
                >
                  <span>
                    Stock after entry:{' '}
                    <strong className={stockAfter < 0 ? 'text-ret' : 'text-ink'}>
                      {formatQty(stockAfter, selectedItem.unit)}
                    </strong>
                    {stockAfter < 0 && ' (minus stock)'}
                  </span>
                </div>
              )}
            </div>

            {needsRate && (
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                  {activeTxType === 'purchase'
                    ? `Purchase Rate (${settings.currency})`
                    : activeTxType === 'return_sale'
                    ? `Refund Rate (${settings.currency})`
                    : `Selling Rate (${settings.currency})`}{' '}
                  <span className="text-danger">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-soft font-semibold text-sm">
                    {settings.currency}
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    value={unitRate}
                    onChange={(e) => {
                      setUnitRate(e.target.value);
                      setFormError('');
                    }}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-line-strong bg-surface pl-8 pr-3.5 py-3 text-base font-semibold tabular-nums text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
                    required
                  />
                </div>
                {activeTxType === 'sale' && selectedItem?.default_sell_price != null && (
                  <div className="mt-1.5 text-xs text-ink-soft tabular-nums">
                    Default rate: {formatMoney(selectedItem.default_sell_price, settings.currency)}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Admin Restock Cost Update Mode */}
          {activeTxType === 'purchase' && (
            <div className="rounded-xl bg-buy-soft/60 border border-buy/20 p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-buy">How should item purchase price update?</div>
              <div className="grid sm:grid-cols-3 gap-2">
                {[
                  { id: 'latest', label: 'Use new rate' },
                  { id: 'weighted_avg', label: 'Weighted average' },
                  { id: 'keep', label: 'Keep existing' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPriceMode(opt.id)}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      priceMode === opt.id
                        ? 'bg-buy text-white border-buy'
                        : 'bg-surface text-ink-muted border-line hover:border-buy/40'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {priceMode !== 'keep' && (
                <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={backfillMissing}
                    onChange={(e) => setBackfillMissing(e.target.checked)}
                    className="rounded accent-buy"
                  />
                  <span>Also fill purchase price for past sales missing a cost</span>
                </label>
              )}
            </div>
          )}

          {/* Paid / Not Paid selector for Sales */}
          {activeTxType === 'sale' && (
            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-ink-muted uppercase tracking-wider">
                Payment Status
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPaymentStatus('paid')}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 px-3 text-sm font-bold transition-all cursor-pointer ${
                    paymentStatus === 'paid'
                      ? 'bg-brand text-white border-brand shadow-xs'
                      : 'bg-surface text-ink-muted border-line-strong hover:bg-surface-subtle'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Paid
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentStatus('unpaid')}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 px-3 text-sm font-bold transition-all cursor-pointer ${
                    paymentStatus === 'unpaid'
                      ? 'bg-ret text-white border-ret shadow-xs'
                      : 'bg-surface text-ink-muted border-line-strong hover:bg-surface-subtle'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  Not Paid
                </button>
              </div>
              {paymentStatus === 'unpaid' && (
                <div>
                  <label className="block text-xs font-semibold text-ink-muted mb-1">
                    Customer Name (recommended for unpaid)
                  </label>
                  <input
                    type="text"
                    value={partyName}
                    onChange={(e) => setPartyName(e.target.value)}
                    placeholder="Who took this item?"
                    className="w-full rounded-xl border border-ret/40 bg-surface px-3.5 py-2 text-sm text-ink outline-none focus:border-ret focus:ring-2 focus:ring-ret/15"
                  />
                </div>
              )}
            </div>
          )}

          {/* Live total strip when rate applies */}
          {needsRate && liveTotal !== null && (
            <div
              className={`flex items-center justify-between rounded-xl border px-4 py-3 ${
                activeTxType === 'sale' && paymentStatus === 'unpaid'
                  ? 'bg-ret-soft/50 border-ret/25'
                  : 'bg-canvas border-line'
              }`}
            >
              <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
                {activeTxType === 'return_sale'
                  ? 'Refund Total'
                  : activeTxType === 'purchase'
                  ? 'Purchase Total'
                  : paymentStatus === 'unpaid'
                  ? 'Pending Amount (Not Paid)'
                  : 'Sale Amount'}
              </span>
              <span
                className={`font-display text-xl font-bold tabular-nums ${
                  activeTxType === 'sale' && paymentStatus === 'unpaid' ? 'text-ret' : 'text-ink'
                }`}
              >
                {formatMoney(liveTotal, settings.currency)}
              </span>
            </div>
          )}

          {/* Optional fields toggle */}
          <div>
            <button
              type="button"
              onClick={() => setShowOptional((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft hover:text-ink transition-colors cursor-pointer"
            >
              {showOptional ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              Optional details (date, {activeTxType === 'site_out' || activeTxType === 'return_site' ? 'site label' : 'customer / note'})
            </button>

            {showOptional && (
              <div className="grid sm:grid-cols-2 gap-3.5 mt-3 pt-3 border-t border-line">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Entry Date</label>
                  <input
                    type="date"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">
                    {activeTxType === 'site_out' || activeTxType === 'return_site'
                      ? 'Site / Firm Label'
                      : activeTxType === 'purchase'
                      ? 'Supplier Name'
                      : 'Customer Name'}
                  </label>
                  <input
                    type="text"
                    value={partyName}
                    onChange={(e) => setPartyName(e.target.value)}
                    placeholder={
                      activeTxType === 'site_out' || activeTxType === 'return_site'
                        ? settings.site_name
                        : 'Optional'
                    }
                    className="w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-ink-muted mb-1">Note</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Bill number, site location, reason for return..."
                    className="w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
                  />
                </div>
              </div>
            )}
          </div>

          {formError && (
            <div className="rounded-xl bg-danger-soft border border-danger/20 px-3.5 py-2.5 text-sm text-danger font-medium flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !selectedItem}
            className={`w-full inline-flex items-center justify-center gap-2 rounded-xl text-white font-semibold text-sm px-4 py-3.5 shadow-sm transition-colors disabled:opacity-50 cursor-pointer ${buttonColor}`}
          >
            <CheckCircle2 className="w-4.5 h-4.5" />
            {submitting ? 'Saving entry...' : submitLabel}
          </button>
        </form>
        )}

        {/* Right Side: Today's Counter Summary & Recent */}
        <div className="lg:col-span-2 space-y-4">
          {summary && (
            <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs">
              <h2 className="font-display text-sm font-bold text-ink">Today&apos;s Activity</h2>
              <div className="grid grid-cols-2 gap-3 mt-3.5">
                <div className="rounded-xl bg-brand-soft/60 border border-brand/15 p-3">
                  <div className="text-[11px] font-semibold text-brand uppercase tracking-wider">Paid Sales</div>
                  <div className="font-display text-lg font-bold text-ink tabular-nums mt-0.5">
                    {formatMoney(summary.salesTotal, settings.currency)}
                  </div>
                  <div className="text-xs text-ink-soft tabular-nums">
                    {summary.salesCount} bill{summary.salesCount === 1 ? '' : 's'} · {formatQty(summary.salesQty)} units
                  </div>
                </div>
                <div className="rounded-xl bg-ret-soft/70 border border-ret/25 p-3">
                  <div className="text-[11px] font-semibold text-ret uppercase tracking-wider">Unpaid Items</div>
                  <div className="font-display text-lg font-bold text-ret tabular-nums mt-0.5">
                    {summary.unpaidTotalCount || 0}
                  </div>
                  <div className="text-xs text-ink-soft tabular-nums">
                    {formatQty(summary.unpaidTotalQty || 0)} qty pending
                  </div>
                </div>
                <div className="rounded-xl bg-site-soft/65 border border-site/15 p-3">
                  <div className="text-[11px] font-semibold text-site uppercase tracking-wider">To Site</div>
                  <div className="font-display text-lg font-bold text-ink tabular-nums mt-0.5">
                    {formatQty(summary.siteOutQty)}
                  </div>
                  <div className="text-xs text-ink-soft tabular-nums">
                    {summary.siteOutCount} transfer{summary.siteOutCount === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="rounded-xl bg-surface-subtle border border-line p-3">
                  <div className="text-[11px] font-semibold text-ink-muted uppercase tracking-wider">Low Stock</div>
                  <div className={`font-display text-lg font-bold tabular-nums mt-0.5 ${summary.lowStockCount > 0 ? 'text-danger' : 'text-ink'}`}>
                    {summary.lowStockCount}
                  </div>
                  <div className="text-xs text-ink-soft tabular-nums">
                    of {summary.totalItems} items
                  </div>
                </div>
              </div>
              {(bhadaData.todayPaidCount > 0 || bhadaData.unpaidCount > 0) && (
                <div className="mt-3 pt-3 border-t border-line flex items-center justify-between text-xs tabular-nums">
                  <span className="font-semibold text-ink-muted inline-flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-site" /> Today&apos;s Bhada
                  </span>
                  <span className="font-bold text-ink">
                    {formatMoney(bhadaData.todayPaidTotal, settings.currency)}
                    <span className="font-normal text-ink-soft ml-1">
                      ({bhadaData.todayPaidCount} paid)
                    </span>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Unpaid Bhada waiting for payment */}
          {bhadaData.unpaidCount > 0 && (
            <div className="bg-surface border border-site/30 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-4 py-3 border-b border-site/20 bg-site-soft/60 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-site" />
                  <h2 className="font-display text-sm font-bold text-site">
                    Unpaid Bhada ({bhadaData.unpaidCount})
                  </h2>
                </div>
                <span className="text-[11px] font-semibold text-site tabular-nums">
                  {formatMoney(bhadaData.unpaidTotal, settings.currency)}
                </span>
              </div>
              <div className="divide-y divide-line max-h-48 overflow-y-auto">
                {bhadaData.unpaidEntries.map((b) => (
                  <div key={b.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink tabular-nums">
                        {formatMoney(b.amount, settings.currency)}{' '}
                        <span className="text-xs font-normal text-ink-soft">
                          ({b.trip_for === 'site' ? settings.site_name : 'Customer'})
                        </span>
                      </div>
                      <div className="text-xs text-ink-soft truncate">
                        {b.party_name || b.note || formatDateShort(b.entry_date)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api(`/api/vehicle/${b.id}/mark-paid`, {
                            method: 'POST',
                            body: { paid_date: today },
                          });
                          notify(`Bhada marked paid (${formatMoney(b.amount, settings.currency)}).`);
                          loadData();
                        } catch (err) {
                          notify(err.message, 'error');
                        }
                      }}
                      className="shrink-0 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold px-2.5 py-1.5 cursor-pointer"
                    >
                      Mark Paid
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Unpaid Items waiting for payment */}
          {unpaidData.count > 0 && (
            <div className="bg-surface border border-ret/30 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-4 py-3 border-b border-ret/20 bg-ret-soft/60 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-ret" />
                  <h2 className="font-display text-sm font-bold text-ret">
                    Unpaid Items ({unpaidData.count})
                  </h2>
                </div>
                <span className="text-[11px] font-semibold text-ret tabular-nums">
                  {formatQty(unpaidData.totalQty)} qty held
                </span>
              </div>
              <div className="divide-y divide-line max-h-60 overflow-y-auto">
                {unpaidData.entries.map((u) => (
                  <div key={u.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">{u.item_name}</div>
                      <div className="text-xs text-ink-soft tabular-nums truncate">
                        {formatQty(u.quantity, u.item_unit)} · {formatMoney(u.total_amount, settings.currency)}
                        {u.party_name ? ` · ${u.party_name}` : ''} · {formatDateShort(u.tx_date)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMarkPaidTx(u)}
                      className="shrink-0 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold px-2.5 py-1.5 cursor-pointer"
                    >
                      Mark Paid
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-surface border border-line rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-ink">Entered Today</h2>
              <span className="text-xs text-ink-soft tabular-nums">{recentTx.length} latest</span>
            </div>
            {recentTx.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-ink-soft">
                No entries recorded today yet.
              </div>
            ) : (
              <div className="divide-y divide-line max-h-[380px] overflow-y-auto">
                {recentTx.map((tx) => {
                  const meta = getTxMeta(tx.tx_type, settings.site_name);
                  return (
                    <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-canvas/50">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded border ${meta.badgeClass}`}>
                            {meta.short}
                          </span>
                          {tx.tx_type === 'sale' && tx.payment_status === 'unpaid' && (
                            <span className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-ret-soft text-ret border-ret/30">
                              Unpaid
                            </span>
                          )}
                          <span className="text-sm font-medium text-ink truncate">{tx.item_name}</span>
                        </div>
                        <div className="text-xs text-ink-soft mt-0.5 tabular-nums truncate">
                          {formatQty(tx.quantity, tx.item_unit)}
                          {tx.unit_rate != null && ` @ ${formatMoney(tx.unit_rate, settings.currency)}`}
                          {tx.note ? ` · ${tx.note}` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        {tx.tx_type === 'sale' && tx.payment_status === 'unpaid' ? (
                          <div className="text-xs font-semibold text-ret">Held</div>
                        ) : tx.unit_rate != null ? (
                          <div className={`text-sm font-semibold ${tx.tx_type === 'return_sale' ? 'text-ret' : 'text-ink'}`}>
                            {tx.tx_type === 'return_sale' ? '-' : ''}
                            {formatMoney(tx.total_amount, settings.currency)}
                          </div>
                        ) : (
                          <div className="text-xs font-medium text-site">Qty only</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
      <MarkPaidModal
        tx={markPaidTx}
        onClose={() => setMarkPaidTx(null)}
        onSaved={loadData}
      />

      {/* Quick Request New Item Modal */}
      <Modal
        open={reqModalOpen}
        onClose={() => setReqModalOpen(false)}
        title="Add New Item"
        subtitle="You can use this item right away. A request will be sent to the owner to complete its details."
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleSubmitNewItemRequest} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">
              Item Name <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={reqName}
              onChange={(e) => setReqName(e.target.value)}
              placeholder="e.g. Fastener 10mm"
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">Unit</label>
            <select
              value={reqUnit}
              onChange={(e) => setReqUnit(e.target.value)}
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm bg-surface outline-none focus:border-brand"
            >
              {REQUEST_UNITS.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">Note for owner (optional)</label>
            <input
              type="text"
              value={reqNote}
              onChange={(e) => setReqNote(e.target.value)}
              placeholder="Brand, size, or customer request..."
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setReqModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-line text-sm font-semibold text-ink-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reqSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              {reqSaving ? 'Adding...' : 'Add & Select'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
