// Smoke test: importa planilha CSV e XLSX de verdade contra o banco local.
require('dotenv').config();
const assert = require('node:assert/strict');
const { start } = require('../src/server');
const ExcelJS = require('exceljs');

(async () => {
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.SEED_USERNAME, password: process.env.SEED_PASSWORD })
  });
  assert.equal(login.status, 200, 'login falhou');
  const { token } = await login.json();
  const auth = { Authorization: `Bearer ${token}` };
  // limpa registros de importação anteriores deste smoke (permite reexecutar)
  const { pool: poolPre } = require('../src/db');
  await poolPre.query("DELETE FROM importacoes WHERE checksum IN (SELECT checksum FROM importacoes) AND usuario_id = (SELECT id FROM usuarios WHERE username=$1)", [process.env.SEED_USERNAME]).catch(() => {});

  // ---- CSV ----
  const csv = [
    'Data;Tipo;Categoria;Descrição;Valor (R$);Status;Vencimento;Forma de pagamento;Observações',
    '05/03/2026;Receita;Venda de Gado;Venda 5 cabeças;"15.000,00";Pago;;pix;teste csv',
    '10/03/2026;Despesa;Ração;Compra de ração;"1.234,56";Pendente;20/03/2026;boleto;',
    'linha lixo;;;',
    '32/13/2026;Despesa;X;Data ruim;100;Pago;;;',
    '11/03/2026;Gasto qualquer;Y;Tipo ruim;100;Pago;;;'
  ].join('\r\n');
  let r = await fetch(base + '/api/importar?formato=csv', {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/octet-stream' }, body: Buffer.from(csv, 'utf8')
  });
  let dados = await r.json();
  console.log('CSV:', JSON.stringify(dados));
  assert.equal(r.status, 200);
  assert.equal(dados.inseridos, 2);
  assert.equal(dados.ignorados, 2);

  // ---- XLSX gerado igual ao exportado ----
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Movimentações');
  sheet.columns = [
    { header: 'Data', key: 'data' }, { header: 'Tipo', key: 'tipo' }, { header: 'Categoria', key: 'categoria' },
    { header: 'Descrição', key: 'descricao' }, { header: 'Valor (R$)', key: 'valor' }, { header: 'Status', key: 'status' },
    { header: 'Vencimento', key: 'vencimento' }, { header: 'Forma de pagamento', key: 'forma' }, { header: 'Observações', key: 'obs' }
  ];
  sheet.addRow({ data: '15/04/2026', tipo: 'Receita', categoria: 'Leite', descricao: 'Venda de leite', valor: 3500.5, status: 'Pago', vencimento: null, forma: 'transferência', obs: 'teste xlsx' });
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  r = await fetch(base + '/api/importar?formato=xlsx', {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/octet-stream' }, body: buffer
  });
  dados = await r.json();
  console.log('XLSX:', JSON.stringify(dados));
  assert.equal(r.status, 200);
  assert.equal(dados.inseridos, 1);

  // ---- Validações ----
  r = await fetch(base + '/api/importar?formato=csv', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/octet-stream' }, body: Buffer.from('Coluna;Aleatoria\n1;2', 'utf8') });
  assert.equal(r.status, 400);
  r = await fetch(base + '/api/importar', { method: 'POST', headers: { ...auth }, body: '' });
  assert.equal(r.status, 400);
  r = await fetch(base + '/api/importar?formato=csv', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.from(csv, 'utf8') });
  assert.equal(r.status, 401);

  // ---- Confere no banco ----
  const { pool } = require('../src/db');
  const { rows } = await pool.query(
    `SELECT t.valor::float AS valor, t.tipo, t.status, t.forma_pagamento, t.data, c.nome AS categoria
     FROM transacoes t LEFT JOIN categorias c ON c.id = t.categoria_id
     WHERE t.descricao IN ('Venda 5 cabeças','Compra de ração','Venda de leite') ORDER BY t.data`);
  console.log('Inseridas:', JSON.stringify(rows, null, 1));
  assert.equal(rows.length, 3);
  const vendaGado = rows.find(x => x.valor === 15000);
  assert.ok(vendaGado, 'venda 15000 não encontrada');
  assert.equal(vendaGado.tipo, 'receita');
  assert.equal(vendaGado.status, 'pago');
  const racao = rows.find(x => x.valor === 1234.56);
  assert.ok(racao, 'ração não encontrada');
  assert.equal(racao.status, 'pendente');
  assert.equal(racao.forma_pagamento, 'boleto');
  const leite = rows.find(x => x.valor === 3500.5);
  assert.ok(leite, 'leite não encontrada');
  assert.equal(leite.data, '2026-04-15');

  // limpeza
  await pool.query(`DELETE FROM transacoes WHERE descricao IN ('Venda 5 cabeças','Compra de ração','Venda de leite') AND data >= '2026-01-01'`);
  await pool.query(`DELETE FROM importacoes WHERE inseridos IN (2,1) AND criado_em > now() - interval '1 hour'`);
  await pool.end();
  await new Promise(res => server.close(res));
  console.log('SMOKE IMPORT OK');
})().catch(e => { console.error('FALHOU:', e); process.exit(1); });
