import React, { useState, useEffect } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { api, formatMoney, formatQty, formatDateShort } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from './Modal';

export function MarkPaidModal({ tx, onClose, onSaved }) {
  const { settings, today, isAdmin } = useAuth();
  const { notify } = useToast();

  const [paidDate, setPaidDate] = useState(today);
  const [unitRate, setUnitRate] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (tx) {
      setPaidDate(today);
      setUnitRate(tx.unit_rate != null ? String(tx.unit_rate) : '');
      setNote('');
    }
  }, [tx, today]);

  if (!tx) return null;

  const qty = Number(tx.quantity) || 0;
  const effRate = isAdmin && unitRate !== '' ? Number(unitRate) : Number(tx.unit_rate);
  const total = Number.isFinite(effRate) ? qty * effRate : Number(tx.total_amount);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { paid_date: paidDate || today };
      if (note.trim()) body.note = note.trim();
      if (isAdmin && unitRate !== '') body.unit_rate = Number(unitRate);

      await api(`/api/transactions/${tx.id}/mark-paid`, { method: 'POST', body });
      notify(
        `Marked Paid: ${formatQty(tx.quantity, tx.item_unit)} × ${tx.item_name}. Added to ${paidDate} dashboard.`
      );
      onSaved?.();
      onClose?.();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(tx)}
      onClose={onClose}
      title="Mark Unpaid Sale as Paid"
      subtitle={`Sold on ${formatDateShort(tx.tx_date)} · Stock was already deducted`}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl bg-canvas border border-line p-3.5 text-sm space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-ink">{tx.item_name}</span>
            <span className="font-semibold tabular-nums text-ink-muted">
              {formatQty(tx.quantity, tx.item_unit)}
            </span>
          </div>
          {tx.party_name && (
            <div className="text-xs text-ink-soft">Customer: <strong className="text-ink-muted">{tx.party_name}</strong></div>
          )}
          <div className="flex items-center justify-between pt-2 border-t border-line/80 mt-2 tabular-nums">
            <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">Amount to add</span>
            <span className="font-display text-lg font-bold text-brand">
              {formatMoney(total, settings.currency)}
            </span>
          </div>
        </div>

        <div className={`grid gap-3 ${isAdmin ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
          <div>
            <label className="block text-xs font-semibold text-ink-muted mb-1">
              Payment Received Date
            </label>
            <input
              type="date"
              value={paidDate}
              onChange={(e) => setPaidDate(e.target.value)}
              required
              className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm tabular-nums outline-none focus:border-brand"
            />
          </div>
          {isAdmin && (
            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                Settled Rate ({settings.currency})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={unitRate}
                onChange={(e) => setUnitRate(e.target.value)}
                required
                className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm tabular-nums outline-none focus:border-brand"
              />
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink-muted mb-1">Payment Note (optional)</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Cash / UPI received"
            className="w-full rounded-xl border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand"
          />
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-line text-sm font-semibold text-ink-muted cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving ? 'Saving...' : 'Confirm Paid'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
