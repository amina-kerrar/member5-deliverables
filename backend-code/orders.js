const express = require('express');
const pool = require('../db');
const auth = require('../middleware/auth');

const router = express.Router();
router.use(auth);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

async function findExistingOrder(executor, customerId, key) {
  const { rows } = await executor.query(`SELECT order_id, order_date, total_amount, status FROM orders WHERE customer_id = $1 AND idempotency_key = $2`, [customerId, key]);
  return rows[0];
}

router.post('/', async (req, res, next) => {
  const key = req.get('Idempotency-Key');
  if (!key || !UUID_RE.test(key)) return res.status(400).json({ error: 'En-tête Idempotency-Key (UUID) requis' });
  const customerId = req.user.id;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await findExistingOrder(client, customerId, key);
    if (existing) { await client.query('ROLLBACK'); return res.status(200).json({ order: existing, duplicate: true }); }
    const cart = await client.query(`SELECT ci.pizza_id, ci.quantity, p.price FROM cart c JOIN cartitem ci ON ci.cart_id = c.cart_id JOIN pizza p ON p.pizza_id = ci.pizza_id WHERE c.customer_id = $1 ORDER BY ci.pizza_id`, [customerId]);
    if (cart.rowCount === 0) throw new HttpError(400, 'Panier vide');
    const created = await client.query('INSERT INTO orders (customer_id, idempotency_key) VALUES ($1, $2) RETURNING order_id', [customerId, key]);
    const orderId = created.rows[0].order_id;
    for (const item of cart.rows) {
      const upd = await client.query(`UPDATE pizza SET stock_quantity = stock_quantity - $1 WHERE pizza_id = $2 AND available AND stock_quantity >= $1`, [item.quantity, item.pizza_id]);
      if (upd.rowCount === 0) throw new HttpError(409, `Stock insuffisant pour la pizza ${item.pizza_id}`);
      await client.query(`INSERT INTO orderitem (order_id, pizza_id, quantity, unit_price) VALUES ($1, $2, $3, $4)`, [orderId, item.pizza_id, item.quantity, item.price]);
    }
    const done = await client.query(`UPDATE orders SET total_amount = (SELECT SUM(quantity * unit_price) FROM orderitem WHERE order_id = $1) WHERE order_id = $1 RETURNING order_id, order_date, total_amount, status`, [orderId]);
    await client.query('DELETE FROM cartitem WHERE cart_id = (SELECT cart_id FROM cart WHERE customer_id = $1)', [customerId]);
    await client.query('COMMIT');
    res.status(201).json({ order: done.rows[0], duplicate: false });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23505') {
      try { const existing = await findExistingOrder(pool, customerId, key); if (existing) return res.status(200).json({ order: existing, duplicate: true }); } catch (e) { return next(e); }
    }
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    next(err);
  } finally { client.release(); }
});

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT o.order_id, o.order_date, o.total_amount, o.status, json_agg(json_build_object('pizza_id', oi.pizza_id, 'name', p.name, 'quantity', oi.quantity, 'unit_price', oi.unit_price) ORDER BY oi.order_item_id) AS items FROM orders o JOIN orderitem oi ON oi.order_id = o.order_id JOIN pizza p ON p.pizza_id = oi.pizza_id WHERE o.customer_id = $1 GROUP BY o.order_id ORDER BY o.order_date DESC`, [req.user.id]);
    res.json(rows);
  } catch (err) { next(err); }
});

module.exports = router;
