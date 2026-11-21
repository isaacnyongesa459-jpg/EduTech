const { AsyncLocalStorage } = require('node:async_hooks');
const pool = require('./pool');
const transactionContext = new AsyncLocalStorage();

async function query(text, values) {
  const executor = transactionContext.getStore() || pool;
  return executor.query(text, values);
}

async function transaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await transactionContext.run(client, callback);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { query, transaction };
