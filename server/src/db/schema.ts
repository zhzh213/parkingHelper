import { pool } from './pool.js';

export async function initDatabase(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      phone VARCHAR(20) NOT NULL UNIQUE,
      nickname VARCHAR(64) NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS districts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      lat DOUBLE PRECISION,
      lng DOUBLE PRECISION,
      needs_operation BOOLEAN NOT NULL DEFAULT FALSE,
      free_duration DOUBLE PRECISION NOT NULL DEFAULT 0,
      exit_duration INTEGER NOT NULL DEFAULT 15,
      billing_cycle_minutes INTEGER NOT NULL DEFAULT 60,
      payment_account TEXT NOT NULL DEFAULT '',
      qr_code TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      client_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at BIGINT NOT NULL
    );
  `);

  // Safe migration for existing databases created before client_id existed
  await pool.query(`
    ALTER TABLE districts ADD COLUMN IF NOT EXISTS client_id TEXT;
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_districts_updated_at ON districts (updated_at DESC);
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_districts_created_by ON districts (created_by);
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_districts_user_client_id
    ON districts (created_by, client_id)
    WHERE created_by IS NOT NULL AND client_id IS NOT NULL;
  `);

  // Seed one default sample parking lot if table is completely empty
  const countRes = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM districts');
  const count = Number(countRes.rows[0]?.count || 0);
  if (count === 0) {
    await pool.query(
      `
      INSERT INTO districts (
        id, name, lat, lng, needs_operation, free_duration, exit_duration,
        billing_cycle_minutes, payment_account, qr_code, note, created_by, client_id, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NULL, NULL, $12
      )
      ON CONFLICT (id) DO NOTHING
      `,
      [
        'default-skp',
        'SKP 停车场',
        30.5572,
        114.3358,
        true,
        2,
        15,
        60,
        'SKP会员',
        '',
        '会员小程序绑定车牌可享免费停车',
        Date.now(),
      ]
    );
    console.log('[db] Seeded default parking lot: SKP 停车场');
  }
}
