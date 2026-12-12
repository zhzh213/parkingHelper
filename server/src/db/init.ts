import { initDatabase } from './schema.js';
import { pool } from './pool.js';

initDatabase()
  .then(() => {
    console.log('[db] Schema initialized successfully.');
  })
  .catch((err) => {
    console.error('[db] Schema initialization failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
