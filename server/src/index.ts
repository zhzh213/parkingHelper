import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { initDatabase } from './db/schema.js';
import { authRouter } from './routes/auth.js';
import { districtsRouter } from './routes/districts.js';

const app = express();

app.use(
  cors({
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
    credentials: false,
  })
);
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'postgresql', timestamp: Date.now() });
  } catch (err) {
    console.error('[health] Database check failed:', err);
    res.status(503).json({ ok: false, error: '数据库连接失败' });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/districts', districtsRouter);

app.use((_req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

async function bootstrap() {
  await initDatabase();
  app.listen(config.port, '0.0.0.0', () => {
    console.log(`[server] ParkingHelper API listening on http://0.0.0.0:${config.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('[server] Failed to start:', err);
  process.exit(1);
});
