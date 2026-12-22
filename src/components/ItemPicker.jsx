import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, ChevronDown, Check, Package } from 'lucide-react';
import { formatQty } from '../lib/api';

export function ItemPicker({ items, value, onChange, placeholder = 'Search and pick an item...', disabled = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef(null);
  const inputRef = useRef(null);

  const selected = useMemo(
    () => items.find((i) => String(i.id) === String(value)) || null,
    [items, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        (i.sku || '').toLowerCase().includes(q) ||
        (i.category || '').toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    const handleClick = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setQuery('');
    }
  }, [open]);

  const handleSelect = (item) => {
    onChange(item);
    setOpen(false);
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`w-full flex items-center justify-between gap-3 rounded-xl border bg-surface px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
          open
            ? 'border-brand ring-2 ring-brand/15'
            : 'border-line-strong hover:border-ink-soft/60'
        } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Package className={`w-4 h-4 shrink-0 ${selected ? 'text-brand' : 'text-ink-soft'}`} />
          {selected ? (
            <div className="min-w-0">
              <div className="text-sm font-semibold text-ink truncate">{selected.name}</div>
              <div className="text-xs text-ink-soft flex items-center gap-2 tabular-nums">
                {selected.sku && <span>{selected.sku}</span>}
                <span>•</span>
                <span className={selected.is_low_stock ? 'text-danger font-medium' : ''}>
                  Stock: {formatQty(selected.stock_qty, selected.unit)}
                </span>
              </div>
            </div>
          ) : (
            <span className="text-sm text-ink-soft truncate">{placeholder}</span>
          )}
        </div>
        <ChevronDown className={`w-4 h-4 text-ink-soft shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute z-40 mt-1.5 w-full rounded-xl border border-line-strong bg-surface shadow-xl overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-line bg-canvas/60">
            <Search className="w-4 h-4 text-ink-soft shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type item name, code, or category..."
              className="w-full bg-transparent text-sm text-ink placeholder:text-ink-soft outline-none"
            />
          </div>
          <div className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-ink-soft">No matching items found.</div>
            ) : (
              filtered.map((item) => {
                const isSelected = selected && selected.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item)}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-brand-soft/70' : 'hover:bg-surface-subtle'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-ink truncate flex items-center gap-1.5">
                        {item.name}
                        {isSelected && <Check className="w-3.5 h-3.5 text-brand shrink-0" />}
                      </div>
                      <div className="text-xs text-ink-soft flex items-center gap-1.5 mt-0.5">
                        {item.sku && <span>{item.sku}</span>}
                        {item.sku && <span>·</span>}
                        <span>{item.category}</span>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full border ${
                        item.stock_qty <= 0
                          ? 'bg-danger-soft text-danger border-danger/20'
                          : item.is_low_stock
                          ? 'bg-ret-soft text-ret border-ret/25'
                          : 'bg-surface-subtle text-ink-muted border-line'
                      }`}
                    >
                      {formatQty(item.stock_qty, item.unit)}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
