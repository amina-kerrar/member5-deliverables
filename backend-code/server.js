require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./src/db');

const app = express();
const INSTANCE = process.env.INSTANCE_NAME || 'app';

app.use(cors());
app.use(express.json());

app.use((req, res, next) => {
  res.setHeader('X-Served-By', INSTANCE);
  next();
});

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', instance: INSTANCE, db: 'up' });
  } catch (err) {
    res.status(503).json({ status: 'error', instance: INSTANCE, db: 'down' });
  }
});

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/products', require('./src/routes/products'));
app.use('/api/cart', require('./src/routes/cart'));
app.use('/api/orders', require('./src/routes/orders'));

app.use((req, res) => res.status(404).json({ error: 'Route not found' }));
app.use((err, req, res, next) => {
  console.error(`[${INSTANCE}]`, err.message);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(process.env.PORT, '0.0.0.0', () => console.log(`[${INSTANCE}] listening on port ${process.env.PORT}`));
