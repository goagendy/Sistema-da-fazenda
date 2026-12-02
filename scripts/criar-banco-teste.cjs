// Cria o banco de teste (nome *_test) usando o superusuário local postgres do .local-db.
require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.local-db', 'connection.json'), 'utf8'));
(async () => {
  const p = new Pool({ host: cfg.host, port: cfg.port, user: 'postgres', password: cfg.adminPassword, database: 'postgres' });
  await p.query('CREATE DATABASE fazenda_alto_alegre_test OWNER fazenda_app')
    .then(() => console.log('banco fazenda_alto_alegre_test criado'))
    .catch(e => e.code === '42P04' ? console.log('banco já existe') : Promise.reject(e));
  await p.end();
})().catch(e => { console.error('erro:', e.code || '', e.message); process.exit(1); });
