const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL must be configured before the API starts.');

const pool = new Pool({
  connectionString,
  max: Number(process.env.DB_POOL_SIZE || 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined
});

pool.on('error', (error) => {
  console.error(JSON.stringify({ level: 'error', event: 'database_pool_error', message: error.message }));
});

module.exports = pool;
