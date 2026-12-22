# Apna Dukan — Shop Inventory & Profit Dashboard

A lightweight full-stack web app for managing shop inventory, counter sales, transfers to a sister firm (**Site**), returns (from sale or site), purchase cost tracking, and actual profit analytics.

## Tech Stack
- **Frontend:** React 19, Vite, Tailwind CSS v4, Recharts, Lucide Icons
- **Backend:** Node.js, Express 5, HTTP-only session auth (`scrypt` password hashing)
- **Database:** **Supabase PostgreSQL** (`DATABASE_URL` in `.env`, Row Level Security enabled). Local SQLite backup kept untouched at `data/dukan.db`.

## Accounts (Admin Login Is Hidden from the Sign-In Screen)
The login page shows only a blank Username & Password form with no visible Admin hints or quick-fill buttons. Change both default passwords right away under **Users & Settings**:

| Role | Username | Password | Access |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin` | `admin123` | Full dashboard (daily, monthly, per-product profit), purchase prices, restock, inventory, ledger edit/void, users, CSV export |
| **Staff** | `staff` | `staff123` | Quick entry for **Sales** (item, qty, rate), **To Site** (item & qty only), **Returns** (from sale or site), and live stock lookup. Cost prices and profit are strictly stripped from both UI and API responses. |

## Running the App

### Development (hot reload)
```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3001`

### Production (single server)
```bash
npm run build
npm start
```
- App: `http://localhost:3001` (override with `PORT=3000`)

### Smoke Test
```bash
npm run test:smoke
```

## Key Business Rules
- **To Site (Sister Firm):** Requires only **Item** and **Quantity**. Deducts shop stock and is excluded from profit.
- **Returns:** Supports both **From Sale** (adds stock back and deducts from net revenue/cost/profit) and **From Site** (item & qty only, adds stock back).
- **Purchase Price Backfill:** When Admin enters or updates a purchase price for an item, Admin chooses whether to apply it to **missing-cost past sales only**, **future sales only**, or **all past sales**.
- **Starting Fresh:** Sample items and transactions are pre-loaded so the dashboard works immediately. Admin can clear them from **Users & Settings → Clear Sample Data**.
