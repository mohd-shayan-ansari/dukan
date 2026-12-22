import { db, initSchema, seedIfEmpty, withTransaction, setSetting } from '../server/db.js';
import { SHOP_CATALOG } from '../server/catalog.js';

initSchema();
seedIfEmpty();

const result = withTransaction(() => {
  const prevTx = db.prepare('SELECT COUNT(*) AS c FROM transactions').get().c;
  const prevItems = db.prepare('SELECT COUNT(*) AS c FROM items').get().c;

  db.exec('DELETE FROM transactions;');
  db.exec('DELETE FROM items;');
  db.exec("DELETE FROM sqlite_sequence WHERE name IN ('items', 'transactions');");

  const insertItem = db.prepare(`
    INSERT INTO items (sku, name, category, unit, stock_qty, low_stock_threshold, default_sell_price, purchase_price, active)
    VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, 1)
  `);

  for (const it of SHOP_CATALOG) {
    insertItem.run(it.sku, it.name, it.category, it.unit, it.low);
  }

  setSetting('seeded', 'true');
  return { prevTx, prevItems, inserted: SHOP_CATALOG.length };
});

console.log(
  `Replaced catalog: removed ${result.prevItems} old items & ${result.prevTx} sample transactions; uploaded ${result.inserted} products.`
);
