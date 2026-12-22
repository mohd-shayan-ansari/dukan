import React, { useState } from 'react';
import { CheckCircle2, Clock, Truck, AlertTriangle } from 'lucide-react';
import { api, formatMoney } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export function BhadaForm({ onSaved }) {
  const { settings, today } = useAuth();
  const { notify } = useToast();

  const [tripFor, setTripFor] = useState('customer');
  const [amount, setAmount] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('paid');
  const [partyName, setPartyName] = useState('');
  const [note, setNote] = useState('');
  const [entryDate, setEntryDate] = useState(today);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Please enter a valid Bhada amount greater than 0.');
      return;
    }

    setSubmitting(true);
    try {
      await api('/api/vehicle', {
        method: 'POST',
        body: {
          entry_type: 'bhada',
          trip_for: tripFor,
          amount: num,
          payment_status: paymentStatus,
          party_name: partyName.trim(),
          note: note.trim(),
          entry_date: entryDate || today,
        },
      });
      notify(
        `Saved Bhada: ${formatMoney(num, settings.currency)}${paymentStatus === 'unpaid' ? ' (Unpaid)' : ''}`
      );
      setAmount('');
      setPartyName('');
      setNote('');
      setPaymentStatus('paid');
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="lg:col-span-3 bg-surface border border-line rounded-2xl p-5 sm:p-6 shadow-xs space-y-5"
    >
      <div className="rounded-xl bg-[#EEF2F6] border border-line px-3.5 py-2.5 text-xs text-ink-muted font-medium flex items-center gap-2">
        <Truck className="w-4 h-4 text-site shrink-0" />
        <span>
          Pickup vehicle freight (<strong>Bhada</strong>) entry — tracked separately from shop items and stock.
        </span>
      </div>

      <div>
        <label className="block text-xs font-semibold text-ink-muted uppercase tracking-wider mb-2">
          Trip For
        </label>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setTripFor('customer')}
            className={`py-2.5 px-3 rounded-xl text-sm font-semibold border transition-all cursor-pointer ${
              tripFor === 'customer'
                ? 'bg-site text-white border-site shadow-xs'
                : 'bg-surface text-ink-muted border-line-strong hover:bg-surface-subtle'
            }`}
          >
            Customer Delivery
          </button>
          <button
            type="button"
            onClick={() => setTripFor('site')}
            className={`py-2.5 px-3 rounded-xl text-sm font-semibold border transition-all cursor-pointer ${
              tripFor === 'site'
                ? 'bg-site text-white border-site shadow-xs'
                : 'bg-surface text-ink-muted border-line-strong hover:bg-surface-subtle'
            }`}
          >
            {settings.site_name}
          </button>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-ink-muted mb-1.5">
            Bhada Amount ({settings.currency}) <span className="text-danger">*</span>
          </label>
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-soft font-semibold text-sm">
              {settings.currency}
            </span>
            <input
              type="number"
              step="any"
              min="1"
              inputMode="decimal"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setError('');
              }}
              placeholder="e.g. 500"
              required
              autoFocus
              className="w-full rounded-xl border border-line-strong bg-surface pl-8 pr-3.5 py-3 text-base font-bold tabular-nums text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink-muted mb-1.5">Date</label>
          <input
            type="date"
            value={entryDate}
            onChange={(e) => setEntryDate(e.target.value)}
            required
            className="w-full rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-sm font-semibold tabular-nums text-ink outline-none focus:border-brand"
          />
        </div>
      </div>

      <div className="space-y-2">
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
      </div>

      <div className="grid sm:grid-cols-2 gap-3.5">
        <div>
          <label className="block text-xs font-semibold text-ink-muted mb-1">
            {tripFor === 'site' ? 'Site / Driver Name' : 'Customer Name'} {paymentStatus === 'unpaid' ? '(recommended)' : '(optional)'}
          </label>
          <input
            type="text"
            value={partyName}
            onChange={(e) => setPartyName(e.target.value)}
            placeholder={tripFor === 'site' ? settings.site_name : 'Optional'}
            className="w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-sm outline-none focus:border-brand"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-ink-muted mb-1">Trip Note (optional)</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. 20 bags POP drop"
            className="w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-sm outline-none focus:border-brand"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-danger-soft border border-danger/20 px-3.5 py-2.5 text-sm text-danger font-medium flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-ink hover:bg-[#27272A] text-white font-semibold text-sm px-4 py-3.5 shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
      >
        <CheckCircle2 className="w-4.5 h-4.5" />
        {submitting ? 'Saving Bhada...' : 'Record Bhada'}
      </button>
    </form>
  );
}
