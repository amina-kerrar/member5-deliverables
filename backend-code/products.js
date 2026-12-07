const express = require('express');
const pool = require('../db');
const router = express.Router();
const COLUMNS = `pizza_id AS id, name, description, price::float8 AS price, stock_quantity AS stock, available`;

router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(`SELECT ${COLUMNS} FROM pizza WHERE available = true ORDER BY pizza_id`);
    res.json(result.rows);
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid product id' });
    const result = await pool.query(`SELECT ${COLUMNS} FROM pizza WHERE pizza_id = $1`, [id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Product not found' });
    res.json(result.rows[0]);
  } catch (err) { next(err); }
});
module.exports = router;
