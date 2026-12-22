import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Truck,
  IndianRupee,
  Wallet,
  TrendingUp,
  TrendingDown,
  Plus,
  CheckCircle2,
  Clock,
  Trash2,
  Download,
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
import { api, formatMoney, formatDateShort } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/Modal';

const EXPENSE_CATEGORIES = [
  { id: 'driver_salary', label: 'Driver Salary', color: '#2B5B84' },
  { id: 'fuel', label: 'Diesel / Fuel', color: '#B45309' },
  { id: 'maintenance', label: 'Maintenance & Repair', color: '#6D4C7D' },
  { id: 'insurance', label: 'Insurance', color: '#B91C1C' },
  { id: 'other', label: 'Other Expense', color: '#78716C' },
];

function getCatLabel(id) {
  return EXPENSE_CATEGORIES.find((c) => c.id === id)?.label || 'Other Expense';
}

function getCatColor(id) {
  return EXPENSE_CATEGORIES.find((c) => c.id === id)?.color || '#78716C';
}

function VehicleTooltip({ active, payload, label, currency }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  return (
    <div className="rounded-xl bg-[#18181B] text-white px-3.5 py-2.5 shadow-xl text-xs space-y-1">
      <div className="font-semibold text-white/90">{row?.date || label}</div>
      <div className="flex items-center justify-between gap-4 tabular-nums">
        <span className="text-[#7CE4C0]">Bhada Received:</span>
        <span className="font-semibold">{formatMoney(row?.bhada, currency)}</span>
      </div>
      <div className="flex items-center justify-between gap-4 tabular-nums">
        <span className="text-[#FCA5A5]">Expenses:</span>
        <span className="font-semibold">{formatMoney(row?.expenses, currency)}</span>
      </div>
      <div className="flex items-center justify-between gap-4 tabular-nums pt-1 border-t border-white/15">
        <span className="text-white/80">Net:</span>
        <span className={`font-bold ${(row?.net || 0) >= 0 ? 'text-[#7CE4C0]' : 'text-[#FCA5A5]'}`}>
          {formatMoney(row?.net, currency, { showSign: true })}
        </span>
      </div>
    </div>
  );
}

export function VehiclePage() {
  const { settings, today, currentMonth } = useAuth();
  const { notify } = useToast();

  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [ledgerFilter, setLedgerFilter] = useState('all'); // 'all' | 'bhada' | 'expense' | 'unpaid'

  // Add Expense / Add Bhada modal
  const [modalType, setModalType] = useState(null); // 'expense' | 'bhada' | null
  const [amount, setAmount] = useState('');
  const [expenseCategory, setExpenseCategory] = useState('driver_salary');
  const [tripFor, setTripFor] = useState('customer');
  const [paymentStatus, setPaymentStatus] = useState('paid');
  const [partyName, setPartyName] = useState('');
  const [note, setNote] = useState('');
  const [entryDate, setEntryDate] = useState(today);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const res = await api(`/api/vehicle/summary?date=${selectedDate}&month=${selectedMonth}`);
      setData(res);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, selectedMonth, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openModal = (type) => {
    setModalType(type);
    setAmount('');
    setExpenseCategory('driver_salary');
    setTripFor('customer');
    setPaymentStatus('paid');
    setPartyName('');
    setNote('');
    setEntryDate(selectedDate || today);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        entry_type: modalType,
        amount: Number(amount),
        entry_date: entryDate || today,
        party_name: partyName.trim(),
        note: note.trim(),
      };
      if (modalType === 'expense') {
        payload.expense_category = expenseCategory;
      } else {
        payload.trip_for = tripFor;
        payload.payment_status = paymentStatus;
      }
      await api('/api/vehicle', { method: 'POST', body: payload });
      notify(
        modalType === 'expense'
          ? `Added vehicle expense: ${formatMoney(amount, settings.currency)}`
          : `Added Bhada: ${formatMoney(amount, settings.currency)}`
      );
      setModalType(null);
      loadData();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkPaid = async (entry) => {
    try {
      await api(`/api/vehicle/${entry.id}/mark-paid`, {
        method: 'POST',
        body: { paid_date: today },
      });
      notify(`Marked Bhada paid (${formatMoney(entry.amount, settings.currency)}) for ${today}.`);
      loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleVoid = async (entry) => {
    const ok = window.confirm(
      `Void this ${entry.entry_type === 'bhada' ? 'Bhada' : 'expense'} entry of ${formatMoney(entry.amount, settings.currency)}?`
    );
    if (!ok) return;
    try {
      await api(`/api/vehicle/${entry.id}/void`, {
        method: 'POST',
        body: { reason: 'Voided from Vehicle page' },
      });
      notify('Vehicle entry voided.');
      loadData();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const filteredEntries = useMemo(() => {
    const list = data?.entries || [];
    if (ledgerFilter === 'bhada') return list.filter((e) => e.entry_type === 'bhada');
    if (ledgerFilter === 'expense') return list.filter((e) => e.entry_type === 'expense');
    if (ledgerFilter === 'unpaid') return list.filter((e) => e.entry_type === 'bhada' && e.payment_status === 'unpaid');
    return list;
  }, [data, ledgerFilter]);

  if (loading && !data) {
    return <div className="py-20 text-center text-sm text-ink-soft">Loading pickup vehicle report...</div>;
  }

  const t = data?.today || {};
  const m = data?.monthSummary || {};
  const a = data?.allTime || {};
  const unpaid = data?.unpaidBhada || { count: 0, totalAmount: 0, entries: [] };

  const catBreakdown = EXPENSE_CATEGORIES.map((c) => ({
    ...c,
    amount: m.expenseByCategory?.[c.id] || 0,
  }));
  const maxCat = Math.max(...catBreakdown.map((c) => c.amount), 1);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink tracking-tight flex items-center gap-2.5">
            <Truck className="w-7 h-7 text-site" />
            Pickup Vehicle (Bhada)
          </h1>
          <p className="text-sm text-ink-soft mt-1">
            Completely separate from shop product revenue &amp; profit — track whether your vehicle is profitable.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 bg-surface border border-line rounded-xl px-3 py-1.5 text-xs font-medium text-ink-muted">
            <span>Month</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => {
                setSelectedMonth(e.target.value);
                if (e.target.value && !selectedDate.startsWith(e.target.value)) {
                  setSelectedDate(`${e.target.value}-01`);
                }
              }}
              className="text-sm font-semibold text-ink bg-transparent outline-none tabular-nums"
            />
          </label>
          <button
            type="button"
            onClick={() => openModal('bhada')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-semibold px-3.5 py-2.5 cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Add Bhada
          </button>
          <button
            type="button"
            onClick={() => openModal('expense')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-danger hover:bg-[#991B1B] text-white text-xs font-semibold px-3.5 py-2.5 cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Add Expense
          </button>
          <a
            href="/api/export/vehicle.csv"
            className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface hover:bg-surface-subtle text-xs font-semibold text-ink px-3 py-2.5"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </a>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">Today&apos;s Bhada</span>
            <div className="w-8 h-8 rounded-xl bg-brand-soft text-brand flex items-center justify-center">
              <IndianRupee className="w-4 h-4" />
            </div>
          </div>
          <div className="font-display text-3xl font-bold text-ink tabular-nums mt-3">
            {formatMoney(t.bhadaReceived, settings.currency)}
          </div>
          <div className="text-xs text-ink-soft mt-2 tabular-nums">
            {t.bhadaCount} paid trip{t.bhadaCount === 1 ? '' : 's'} ({selectedDate})
          </div>
        </div>

        <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">Month Bhada</span>
            <div className="w-8 h-8 rounded-xl bg-site-soft text-site flex items-center justify-center">
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <div className="font-display text-3xl font-bold text-brand tabular-nums mt-3">
            {formatMoney(m.bhadaReceived, settings.currency)}
          </div>
          <div className="mt-2 pt-2 border-t border-line flex justify-between text-xs tabular-nums text-ink-soft">
            <span>Customer: <strong className="text-ink">{formatMoney(m.customerBhada, settings.currency)}</strong></span>
            <span>Site: <strong className="text-site">{formatMoney(m.siteBhada, settings.currency)}</strong></span>
          </div>
        </div>

        <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">Month Expenses</span>
            <div className="w-8 h-8 rounded-xl bg-danger-soft text-danger flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="font-display text-3xl font-bold text-danger tabular-nums mt-3">
            {formatMoney(m.expensesTotal, settings.currency)}
          </div>
          <div className="text-xs text-ink-soft mt-2 tabular-nums">
            {m.expenseCount} expense entr{m.expenseCount === 1 ? 'y' : 'ies'} in {selectedMonth}
          </div>
        </div>

        <div
          className={`rounded-2xl p-5 shadow-sm text-white flex flex-col justify-between ${
            m.isProfitable ? 'bg-[#133A2E]' : 'bg-[#7F1D1D]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white/75 uppercase tracking-wider">
              Month Vehicle Net
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${
                m.isProfitable ? 'bg-[#7CE4C0] text-[#133A2E]' : 'bg-[#FCA5A5] text-[#7F1D1D]'
              }`}
            >
              {m.isProfitable ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
              {m.isProfitable ? 'Profitable' : 'In Loss'}
            </span>
          </div>
          <div className="font-display text-3xl font-bold tabular-nums mt-3">
            {formatMoney(m.netProfit, settings.currency, { showSign: m.netProfit > 0 })}
          </div>
          <div className="mt-2 pt-2 border-t border-white/15 flex justify-between text-xs tabular-nums text-white/75">
            <span>All-Time Net:</span>
            <strong className="text-white">
              {formatMoney(a.netProfit, settings.currency, { showSign: a.netProfit > 0 })}
            </strong>
          </div>
        </div>
      </div>

      {/* Unpaid Bhada Panel */}
      {unpaid.count > 0 && (
        <div className="bg-surface border border-ret/30 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-ret/20 bg-ret-soft/60 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-ret" />
              <h2 className="font-display text-sm font-bold text-ret">
                Unpaid Bhada Pending ({unpaid.count})
              </h2>
            </div>
            <span className="font-display text-base font-bold text-ret tabular-nums">
              {formatMoney(unpaid.totalAmount, settings.currency)}
            </span>
          </div>
          <div className="divide-y divide-line">
            {unpaid.entries.map((u) => (
              <div key={u.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink">
                    {formatMoney(u.amount, settings.currency)}
                    <span className="ml-2 text-[11px] font-medium text-site bg-site-soft px-2 py-0.5 rounded-full capitalize">
                      {u.trip_for === 'site' ? settings.site_name : 'Customer'}
                    </span>
                  </div>
                  <div className="text-xs text-ink-soft mt-0.5">
                    {formatDateShort(u.entry_date)}
                    {u.party_name ? ` · ${u.party_name}` : ''}
                    {u.note ? ` · ${u.note}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleMarkPaid(u)}
                  className="inline-flex items-center gap-1 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-semibold px-3 py-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Mark Paid
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Chart + Expense Breakdown */}
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-surface border border-line rounded-2xl p-5 shadow-xs">
          <div className="mb-4">
            <h2 className="font-display text-base font-bold text-ink">Daily Bhada vs Expenses</h2>
            <p className="text-xs text-ink-soft">Day-by-day pickup vehicle cash flow for {selectedMonth}</p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.dailySeries || []} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7E5DF" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#78716C' }} axisLine={{ stroke: '#E7E5DF' }} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#78716C' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : v)}
                />
                <Tooltip content={<VehicleTooltip currency={settings.currency} />} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar dataKey="bhada" name="Bhada Received" fill="#0F6B52" radius={[4, 4, 0, 0]} maxBarSize={20} />
                <Bar dataKey="expenses" name="Expenses" fill="#B91C1C" radius={[4, 4, 0, 0]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs flex flex-col">
          <div className="mb-4">
            <h2 className="font-display text-base font-bold text-ink">Expense Breakdown</h2>
            <p className="text-xs text-ink-soft">Where your vehicle money went in {selectedMonth}</p>
          </div>
          <div className="space-y-4 flex-1">
            {catBreakdown.map((c) => {
              const pct = m.expensesTotal > 0 ? Math.round((c.amount / maxCat) * 100) : 0;
              return (
                <div key={c.id}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">{c.label}</span>
                    <span className="font-bold tabular-nums text-ink">{formatMoney(c.amount, settings.currency)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-surface-subtle overflow-hidden mt-1.5">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: c.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-5 pt-4 border-t border-line text-xs space-y-1 tabular-nums">
            <div className="flex justify-between text-ink-soft">
              <span>All-Time Bhada:</span>
              <strong className="text-brand">{formatMoney(a.bhadaReceived, settings.currency)}</strong>
            </div>
            <div className="flex justify-between text-ink-soft">
              <span>All-Time Expenses:</span>
              <strong className="text-danger">{formatMoney(a.expensesTotal, settings.currency)}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Vehicle Ledger */}
      <div className="bg-surface border border-line rounded-2xl overflow-hidden shadow-xs">
        <div className="p-5 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-ink">Vehicle Ledger ({selectedMonth})</h2>
            <p className="text-xs text-ink-soft">All Bhada income and vehicle expenses for this month.</p>
          </div>
          <div className="inline-flex rounded-xl bg-surface-subtle p-1 border border-line w-fit">
            {[
              { id: 'all', label: 'All' },
              { id: 'bhada', label: 'Bhada' },
              { id: 'expense', label: 'Expenses' },
              { id: 'unpaid', label: 'Unpaid' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLedgerFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  ledgerFilter === opt.id ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-canvas/70 text-left text-[11px] font-semibold text-ink-muted uppercase tracking-wider">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Details</th>
                <th className="py-3 px-4">Party / Note</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">By</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-ink-soft">
                    No vehicle entries for this filter yet.
                  </td>
                </tr>
              ) : (
                filteredEntries.map((e) => {
                  const isBhada = e.entry_type === 'bhada';
                  const isUnpaid = isBhada && e.payment_status === 'unpaid';
                  return (
                    <tr key={e.id} className="hover:bg-canvas/45">
                      <td className="py-3 px-4 whitespace-nowrap text-ink-muted tabular-nums">
                        <div>{formatDateShort(e.entry_date)}</div>
                        {isBhada && !isUnpaid && e.paid_date && e.paid_date !== e.entry_date && (
                          <div className="text-[10px] text-brand">Paid {formatDateShort(e.paid_date)}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {isBhada ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-brand-soft text-brand border border-brand/20">
                            Bhada
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-danger-soft text-danger border border-danger/20">
                            Expense
                          </span>
                        )}
                        {isUnpaid && (
                          <span className="ml-1 inline-flex text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-ret-soft text-ret border border-ret/30">
                            Unpaid
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-medium text-ink whitespace-nowrap">
                        {isBhada ? (
                          <span>{e.trip_for === 'site' ? settings.site_name : 'Customer Delivery'}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: getCatColor(e.expense_category) }} />
                            {getCatLabel(e.expense_category)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-ink-muted max-w-[220px] truncate">
                        {e.party_name || ''}
                        {e.party_name && e.note ? ' · ' : ''}
                        {e.note || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-bold tabular-nums whitespace-nowrap">
                        <span className={isUnpaid ? 'text-ret' : isBhada ? 'text-brand' : 'text-danger'}>
                          {isBhada ? '+' : '-'}
                          {formatMoney(e.amount, settings.currency)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-ink-soft whitespace-nowrap">{e.created_by_name}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isUnpaid && (
                            <button
                              type="button"
                              onClick={() => handleMarkPaid(e)}
                              className="inline-flex items-center gap-1 rounded-lg bg-brand hover:bg-brand-hover text-white text-[11px] font-semibold px-2 py-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Paid
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleVoid(e)}
                            className="p-1.5 rounded-lg text-ink-soft hover:text-danger hover:bg-danger-soft cursor-pointer"
                            title="Void entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* Add Bhada / Add Expense Modal */}
      <Modal
        open={Boolean(modalType)}
        onClose={() => setModalType(null)}
        title={modalType === 'expense' ? 'Add Vehicle Expense' : 'Add Bhada (Vehicle Income)'}
        subtitle="Tracked separately — does NOT affect shop product revenue or profit."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {modalType === 'expense' ? (
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1.5">Expense Category</label>
              <div className="grid grid-cols-2 gap-2">
                {EXPENSE_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setExpenseCategory(c.id)}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold text-left transition-colors cursor-pointer ${
                      expenseCategory === c.id
                        ? 'bg-ink text-white border-ink'
                        : 'bg-surface text-ink-muted border-line hover:bg-surface-subtle'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1.5">Trip For</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'customer', label: 'Customer Delivery' },
                    { id: 'site', label: settings.site_name },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTripFor(opt.id)}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        tripFor === opt.id
                          ? 'bg-site text-white border-site'
                          : 'bg-surface text-ink-muted border-line hover:bg-surface-subtle'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1.5">Payment Status</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentStatus('paid')}
                    className={`rounded-xl border py-2 text-xs font-bold cursor-pointer ${
                      paymentStatus === 'paid' ? 'bg-brand text-white border-brand' : 'bg-surface border-line text-ink-muted'
                    }`}
                  >
                    Paid
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentStatus('unpaid')}
                    className={`rounded-xl border py-2 text-xs font-bold cursor-pointer ${
                      paymentStatus === 'unpaid' ? 'bg-ret text-white border-ret' : 'bg-surface border-line text-ink-muted'
                    }`}
                  >
                    Not Paid
                  </button>
                </div>
              </div>
            </>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                Amount ({settings.currency}) *
              </label>
              <input
                type="number"
                step="any"
                min="1"
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 500"
                className="w-full rounded-xl border border-line-strong px-3 py-2.5 text-base font-bold tabular-nums outline-none focus:border-brand"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">Date</label>
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                required
                className="w-full rounded-xl border border-line-strong px-3 py-2.5 text-sm tabular-nums outline-none focus:border-brand"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">
              {modalType === 'expense' ? 'Driver / Shop / Provider (optional)' : 'Customer / Site (optional)'}
            </label>
            <input
              type="text"
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              placeholder={modalType === 'expense' ? 'e.g. Ramesh Driver, Insurance Co.' : 'Optional'}
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">Note (optional)</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={modalType === 'expense' ? 'e.g. Monthly salary, oil change...' : 'e.g. 20 bags delivery'}
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalType(null)}
              className="px-4 py-2 rounded-xl border border-line text-sm font-semibold text-ink-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`px-4 py-2 rounded-xl text-white text-sm font-semibold cursor-pointer disabled:opacity-60 ${
                modalType === 'expense' ? 'bg-danger hover:bg-[#991B1B]' : 'bg-brand hover:bg-brand-hover'
              }`}
            >
              {saving ? 'Saving...' : modalType === 'expense' ? 'Save Expense' : 'Save Bhada'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
