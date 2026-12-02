// Smoke das correções da auditoria — roda no banco local, cria usuário QA próprio e limpa tudo ao final.
require('dotenv').config();
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');

(async () => {
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  process.env.SEED_USERNAME = 'qa_admin_' + randomBytes(3).toString('hex');
  process.env.SEED_PASSWORD = randomBytes(24).toString('hex');
  process.env.NODE_ENV = 'test';

  const { start } = require('../src/server');
  const { pool } = require('../src/db');
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.SEED_USERNAME, password: process.env.SEED_PASSWORD })
  });
  const { token } = await login.json();
  const uid = (await (await fetch(base + '/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })).json()).usuario.id;
  const auth = { Authorization: `Bearer ${token}` };
  const call = async (path, method = 'GET', body) => {
    const r = await fetch(base + path, { method, headers: { ...auth, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    return { status: r.status, data: d };
  };

  const cats = await call('/api/planejamento/categorias');
  const desCat = cats.data.find(c => c.tipo === 'despesa').id;

  // ===== B2: pendência antiga aparece no dashboard por vencimento =====
  await call('/api/transacoes', 'POST', { tipo: 'despesa', categoria_id: desCat, descricao: 'Pendência antiga QA', valor: 100, data: '2025-06-01', vencimento: '2026-11-15', status: 'pendente', forma_pagamento: 'boleto' });
  const dash = await call('/api/dashboard?ano=2026&mes=11');
  assert.equal(dash.status, 200);
  assert.equal(dash.data.resumo.aPagar, 100, 'pendência com data antiga e venc. atual deve somar');
  assert.ok(dash.data.pendentesProximas.some(p => p.descricao === 'Pendência antiga QA'), 'deve listar pendência antiga');

  // ===== B1: parcelas em aberto somam no aPagar =====
  const contaResp = await call('/api/contas-pagar', 'POST', { titulo: 'Trator QA', valor_total: 1200, parcelas: 12, primeiro_vencimento: '2026-12-10' });
  assert.equal(contaResp.status, 201, JSON.stringify(contaResp.data));
  const dash2 = await call('/api/dashboard?ano=2026&mes=11');
  assert.equal(dash2.data.resumo.aPagar, 1300, 'parcelas em aberto (1200) + transação (100)');
  assert.equal(dash2.data.pendentesProximas.some(p => p.descricao.includes('Trator QA')), true, 'parcela futura listada');

  // ===== B3: total_parcelas é número =====
  const contas = await call('/api/contas-pagar');
  const conta = contas.data.contas[0];
  assert.equal(typeof conta.total_parcelas, 'number');
  assert.equal(conta.total_parcelas, 12);
  assert.equal(Array.isArray(conta.parcelas), true);
  assert.equal(conta.em_atraso, 0);

  // ===== B7: gado não deixa saldo negativo =====
  const v1 = await call('/api/gado', 'POST', { tipo: 'entrada', descricao: 'Compra 5', quantidade: 5, data: '2026-11-01' });
  assert.equal(v1.status, 201, JSON.stringify(v1.data));
  const v2 = await call('/api/gado', 'POST', { tipo: 'venda', descricao: 'Vende 3', quantidade: 3, valor: 5000, data: '2026-11-20' });
  assert.equal(v2.status, 201, JSON.stringify(v2.data));
  const v3 = await call('/api/gado', 'POST', { tipo: 'saida', descricao: 'Saída além do saldo', quantidade: 5, data: '2026-11-21' });
  assert.equal(v3.status, 409, 'saída acima do saldo deve ser rejeitada');

  // ===== B5: checklist expira =====
  const item = (await call('/api/checklist', 'POST', { titulo: 'Revisar cerca QA' })).data;
  await pool.query("UPDATE checklist SET feito=true, feito_em=now()-interval '3 days', expira_em=now()-interval '2 days' WHERE id=$1", [item.id]);
  const list = await call('/api/checklist');
  assert.ok(!list.data.itens.some(i => i.id === item.id), 'item expirado deve ser removido na listagem');

  // ===== B6: crediário aceito na transação =====
  const tCred = await call('/api/transacoes', 'POST', { tipo: 'despesa', categoria_id: desCat, descricao: 'Compra crediário QA', valor: 300, data: '2026-11-05', status: 'pago', forma_pagamento: 'crediário' });
  assert.equal(tCred.status, 201, 'crediário deve ser aceito');

  // ===== B8/D1: importação idempotente =====
  const csv = 'Data;Tipo;Descrição;Valor\n05/11/2026;Receita;Teste dup QA;100\n';
  const r1 = await fetch(base + '/api/importar?formato=csv', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/octet-stream' }, body: Buffer.from(csv, 'utf8') });
  assert.equal(r1.status, 200);
  const r2 = await fetch(base + '/api/importar?formato=csv', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/octet-stream' }, body: Buffer.from(csv, 'utf8') });
  assert.equal(r2.status, 409, 'reenvio da mesma planilha deve ser bloqueado');

  // ===== B11: aporte atômico =====
  const meta = (await call('/api/planejamento/metas', 'POST', { titulo: 'Meta QA', valor_alvo: 1000 })).data;
  await call('/api/planejamento/metas/' + meta.id + '/aportar', 'POST', { valor: 400 });
  const metaApos = (await call('/api/planejamento/metas/' + meta.id + '/aportar', 'POST', { valor: 700 })).data;
  assert.equal(metaApos.concluida, true, '400+700 >= 1000 deve concluir');

  console.log('SMOKE CORREÇÕES OK');

  // limpeza: remove tudo criado por este QA (categorias globais permanecem)
  await pool.query('DELETE FROM usuarios WHERE id=$1', [uid]); // cascade remove sessoes/transacoes/metas/contas/gado/checklist
  await pool.query("DELETE FROM importacoes WHERE usuario_id=$1", [uid]);
  await pool.query("DELETE FROM transacoes WHERE usuario_id=$1", [uid]);
  await pool.end();
  await new Promise(res => server.close(res));
  process.exit(0);
})().catch(e => { console.error('FALHOU:', e); process.exit(1); });
