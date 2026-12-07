const express = require('express');
const pool = require('../db');
const auth = require('../middleware/auth');

const router = express.Router();
router.use(auth);

async function getOrCreateCartId(customerId) {
  await pool.query('INSERT INTO cart (customer_id) VALUES ($1) ON CONFLICT (customer_id) DO NOTHING', [customerId]);
  const { rows } = await pool.query('SELECT cart_id FROM cart WHERE customer_id = $1', [customerId]);
  return rows[0].cart_id;
}

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ci.pizza_id, p.name, p.price, ci.quantity, (p.price * ci.quantity) AS line_total
       FROM cart c JOIN cartitem ci ON ci.cart_id = c.cart_id JOIN pizza p ON p.pizza_id = ci.pizza_id
       WHERE c.customer_id = $1 ORDER BY ci.pizza_id`, [req.user.id]
    );
    const total = rows.reduce((sum, r) => sum + Number(r.line_total), 0);
    res.json({ items: rows, total });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const pizzaId = Number(req.body?.pizza_id);
    const quantity = Number(req.body?.quantity);
    if (!Number.isInteger(pizzaId) || !Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ error: 'pizza_id et quantity requis' });
    const pizza = await pool.query('SELECT available FROM pizza WHERE pizza_id = $1', [pizzaId]);
    if (!pizza.rows[0] || !pizza.rows[0].available) return res.status(404).json({ error: 'Pizza indisponible' });
    const cartId = await getOrCreateCartId(req.user.id);
    await pool.query(
      `INSERT INTO cartitem (cart_id, pizza_id, quantity) VALUES ($1, $2, $3)
       ON CONFLICT (cart_id, pizza_id) DO UPDATE SET quantity = cartitem.quantity + EXCLUDED.quantity`, [cartId, pizzaId, quantity]
    );
    res.status(201).json({ message: 'Ajouté au panier' });
  } catch (err) { next(err); }
});

router.delete('/:pizza_id', async (req, res, next) => {
  try {
    const pizzaId = Number(req.params.pizza_id);
    if (!Number.isInteger(pizzaId)) return res.status(400).json({ error: 'Identifiant invalide' });
    await pool.query(`DELETE FROM cartitem WHERE pizza_id = $2 AND cart_id = (SELECT cart_id FROM cart WHERE customer_id = $1)`, [req.user.id, pizzaId]);
    res.json({ message: 'Retiré du panier' });
  } catch (err) { next(err); }
});

module.exports = router;
