const { Pool } = require('pg');
const { types } = require('pg');
types.setTypeParser(1082, v => v); // DATE é uma data civil, sem conversão de fuso.
types.setTypeParser(1700, Number); // NUMERIC(12,2), exibido e calculado como valor monetário.
require('dotenv').config();

const connection = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const sslMode = connection?.searchParams.get('sslmode');
const useTLS = process.env.PGSSLMODE === 'require' || process.env.PGSSLMODE === 'verify-full' || ['require','verify-ca','verify-full'].includes(sslMode) || (connection && /\.render\.com$|\.herokuapp\.com$/.test(connection.hostname));
if (useTLS) connection.searchParams.delete('sslmode');

const pool = new Pool({
  connectionString: connection?.href,
  ssl: useTLS ? { rejectUnauthorized: true } : false,
  max: 5,
  connectionTimeoutMillis: 5000,
  statement_timeout: 15000,
  idleTimeoutMillis: 30000
});
pool.on('error', e => console.error('Falha na conexão PostgreSQL:', e.code || e.message));

module.exports = { pool, query: (text, params) => pool.query(text, params) };
