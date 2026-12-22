export async function api(path, options = {}) {
  const { body, method = 'GET', headers = {} } = options;
  const res = await fetch(path, {
    method,
    credentials: 'include',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message = (data && typeof data === 'object' && data.error) || `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function formatMoney(value, currency = '₹', { showSign = false } = {}) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs);
  if (num < 0) return `-${currency}${formatted}`;
  if (showSign && num > 0) return `+${currency}${formatted}`;
  return `${currency}${formatted}`;
}

export function formatQty(value, unit = '') {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
  }).format(num);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatDateShort(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function formatDateFull(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export function todayLocalYMD() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function currentLocalMonth() {
  return todayLocalYMD().slice(0, 7);
}

export function getTxMeta(txType, siteName = 'Site') {
  switch (txType) {
    case 'sale':
      return {
        label: 'Sale',
        short: 'Sale',
        badgeClass: 'bg-brand-soft text-brand border-brand/20',
        dotClass: 'bg-brand',
      };
    case 'site_out':
      return {
        label: `To ${siteName}`,
        short: 'To Site',
        badgeClass: 'bg-site-soft text-site border-site/20',
        dotClass: 'bg-site',
      };
    case 'return_sale':
      return {
        label: 'Return (Sale)',
        short: 'Sale Return',
        badgeClass: 'bg-ret-soft text-ret border-ret/25',
        dotClass: 'bg-ret',
      };
    case 'return_site':
      return {
        label: `Return (${siteName})`,
        short: 'Site Return',
        badgeClass: 'bg-ret-soft text-ret border-ret/25',
        dotClass: 'bg-ret',
      };
    case 'purchase':
      return {
        label: 'Restock / Purchase',
        short: 'Purchase',
        badgeClass: 'bg-buy-soft text-buy border-buy/25',
        dotClass: 'bg-buy',
      };
    case 'adjustment':
      return {
        label: 'Stock Adjustment',
        short: 'Adjusted',
        badgeClass: 'bg-surface-subtle text-ink-muted border-line-strong',
        dotClass: 'bg-ink-soft',
      };
    default:
      return {
        label: txType,
        short: txType,
        badgeClass: 'bg-surface-subtle text-ink-muted border-line',
        dotClass: 'bg-ink-soft',
      };
  }
}
