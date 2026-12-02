require('dotenv').config();
const { Pool } = require('pg');
const p = new Pool({ connectionString: process.env.DATABASE_URL });
(async () => {
  const d = await p.query(`DELETE FROM transacoes WHERE (observacoes IN ('teste csv','teste xlsx','qa-import-run')) OR (descricao IN ('Venda 5 cabeças','Compra de ração','Venda de leite','QA import') AND data >= '2026-01-01') RETURNING id`);
  console.log('removidas', d.rowCount);
  await p.end();
})().catch(e => { console.error(e); process.exit(1); });
