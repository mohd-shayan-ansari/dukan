import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, ChevronDown, Check, Package, Plus, Truck } from 'lucide-react';
import { formatQty } from '../lib/api';

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scoreMatch(item, rawQuery) {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 0;

  const name = (item.name || '').trim().toLowerCase();
  const sku = (item.sku || '').trim().toLowerCase();
  const category = (item.category || '').trim().toLowerCase();

  if (name === q || (sku && sku === q)) return 0; // exact match always #1 (e.g. "l" -> "L")
  if (name.startsWith(q)) return 1;
  const wordRegex = new RegExp(`(^|[\\s\\-/("'])${escapeRegExp(q)}($|[\\s\\-/)"'])`);
  if (wordRegex.test(name)) return 2;
  if (name.includes(q)) return 3;
  if (sku && sku.includes(q)) return 4;
  if (category.includes(q)) return 5;
  return Infinity;
}

export function ItemPicker({
  items,
  value,
  onChange,
  onRequestNewItem,
  onSwitchToBhada,
  placeholder = 'Search and pick an item...',
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapperRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const selected = useMemo(
    () => items.find((i) => String(i.id) === String(value)) || null,
    [items, value]
  );

  const trimmedQuery = query.trim();
  const isBhadaQuery =
    Boolean(onSwitchToBhada) &&
    /^(bhada|freight|kiraya|pickup|delivery|gadi|gaadi|vehicle)/i.test(trimmedQuery);

  const filtered = useMemo(() => {
    if (!trimmedQuery) return items;
    const scored = [];
    for (const item of items) {
      const score = scoreMatch(item, trimmedQuery);
      if (score !== Infinity) scored.push({ item, score });
    }
    scored.sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      return a.item.name.localeCompare(b.item.name);
    });
    return scored.map((s) => s.item);
  }, [items, trimmedQuery]);

  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const q = trimmedQuery.toLowerCase();
    return items.some((i) => (i.name || '').trim().toLowerCase() === q);
  }, [items, trimmedQuery]);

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
      setActiveIndex(0);
    }
  }, [open]);

  // Always jump scroll to top and reset keyboard highlight whenever query changes
  useEffect(() => {
    setActiveIndex(0);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [trimmedQuery]);

  const handleSelect = (item) => {
    onChange(item);
    setOpen(false);
  };

  const handleRequestNew = () => {
    if (!onRequestNewItem || !trimmedQuery) return;
    setOpen(false);
    onRequestNewItem(trimmedQuery);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, Math.max(filtered.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[activeIndex]) {
        handleSelect(filtered[activeIndex]);
      } else if (trimmedQuery && onRequestNewItem) {
        handleRequestNew();
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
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
              <div className="text-sm font-semibold text-ink truncate flex items-center gap-1.5">
                <span className="truncate">{selected.name}</span>
                {selected.pending_review && (
                  <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-site-soft text-site border border-site/25">
                    Pending review
                  </span>
                )}
              </div>
              <div className="text-xs text-ink-soft flex items-center gap-2 tabular-nums">
                {selected.sku && <span>{selected.sku}</span>}
                {selected.sku && <span>•</span>}
                <span className={selected.stock_qty <= 0 ? 'text-danger font-medium' : selected.is_low_stock ? 'text-ret font-medium' : ''}>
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
              onKeyDown={handleKeyDown}
              placeholder="Type item name, code, or category..."
              className="w-full bg-transparent text-sm text-ink placeholder:text-ink-soft outline-none"
            />
          </div>
          <div ref={listRef} className="max-h-64 overflow-y-auto py-1">
            {isBhadaQuery && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSwitchToBhada();
                }}
                className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left bg-buy-soft/75 hover:bg-buy-soft border-b border-buy/15 cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Truck className="w-4 h-4 text-buy shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-buy truncate">Bhada (Pickup Vehicle)</div>
                    <div className="text-[11px] text-ink-soft truncate">Switch to Bhada entry — kept separate from shop stock</div>
                  </div>
                </div>
                <span className="shrink-0 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-buy text-white">
                  Open
                </span>
              </button>
            )}
            {filtered.length === 0 ? (
              <div className="px-4 py-5 text-center space-y-3">
                <div className="text-sm text-ink-soft">No matching items found.</div>
                {onRequestNewItem && trimmedQuery && (
                  <button
                    type="button"
                    onClick={handleRequestNew}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-semibold px-3.5 py-2 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add &amp; use &ldquo;{trimmedQuery}&rdquo;
                  </button>
                )}
              </div>
            ) : (
              filtered.map((item, idx) => {
                const isSelected = selected && selected.id === item.id;
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(item)}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-brand-soft/80'
                        : isHighlighted
                        ? 'bg-surface-subtle'
                        : 'hover:bg-surface-subtle'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-ink truncate flex items-center gap-1.5">
                        <span className="truncate">{item.name}</span>
                        {item.pending_review && (
                          <span className="shrink-0 text-[9px] font-bold uppercase px-1 py-0.5 rounded bg-site-soft text-site">
                            New
                          </span>
                        )}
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

          {onRequestNewItem && trimmedQuery && !hasExactMatch && filtered.length > 0 && (
            <div className="border-t border-line bg-canvas/70 p-2">
              <button
                type="button"
                onClick={handleRequestNew}
                className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-surface hover:bg-brand-soft text-brand border border-brand/25 text-xs font-semibold px-3 py-2 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Item not listed? Add &ldquo;{trimmedQuery}&rdquo; &amp; notify owner
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
