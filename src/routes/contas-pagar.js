const express = require('express');
const { pool } = require('../db');
const { autenticar } = require('../middleware/auth');
const v = require('../validation');
const hojeSaoPaulo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const router = express.Router();
router.use(autenticar);
for (const method of ['get', 'post', 'patch', 'delete']) {
  const original = router[method].bind(router);
  router[method] = (path, handler) => original(path, (req, res, next) => Promise.resolve().then(() => handler(req, res, next)).catch(next));
}
router.param('id', (req, res, next, id) => v.integer(id) ? next() : res.status(400).json({ erro: 'ID inválido.' }));

// GET /api/contas-pagar?ano= — títulos com suas parcelas
router.get('/', async (req, res) => {
  const ano = req.query.ano === undefined ? null : Number(req.query.ano);
  if (ano !== null && !v.integer(ano, 1900, 9998)) return res.status(400).json({ erro: 'Ano inválido.' });
  const where = ano ? 'AND extract(year from cp.criado_em) <= $2' : '';
  const { rows } = await pool.query(
    `SELECT cp.id, cp.titulo, cp.local, cp.valor_total, cp.parcelas AS total_parcelas, cp.observacoes, cp.criado_em,
            coalesce(sum(CASE WHEN p.paga THEN p.valor END),0)::float AS pago,
            coalesce(sum(CASE WHEN NOT p.paga THEN p.valor END),0)::float AS falta,
            count(*) FILTER (WHERE NOT p.paga AND p.vencimento < CURRENT_DATE)::int AS em_atraso,
            min(p.vencimento) FILTER (WHERE NOT p.paga) AS proximo_vencimento,
            json_agg(json_build_object('id',p.id,'numero',p.numero,'valor',p.valor::float,
              'vencimento',p.vencimento,'paga',p.paga,'paga_em',p.paga_em,'forma',p.forma,'transacao_id',p.transacao_id)
              ORDER BY p.numero) AS parcelas
     FROM contas_pagar cp
     JOIN parcelas_contas p ON p.conta_id = cp.id
     WHERE cp.usuario_id=$1 ${where}
     GROUP BY cp.id
     ORDER BY cp.criado_em DESC`, ano ? [req.usuario.id, ano] : [req.usuario.id]);
  res.json({ contas: rows });
});

// POST /api/contas-pagar — cria título + N parcelas pendentes
// corpo: { titulo, local, valor_total, parcelas, primeiro_vencimento, forma, observacoes }
router.post('/', async (req, res) => {
  const b = req.body || {};
  const nParcelas = Number(b.parcelas);
  if (!v.text(b.titulo, 120) || !v.money(b.valor_total) || !v.date(b.primeiro_vencimento) ||
    !v.integer(nParcelas, 1, 120) || (b.local !== undefined && !v.text(b.local, 120)) ||
    (b.observacoes !== undefined && (typeof b.observacoes !== 'string' || b.observacoes.length > 5000)) ||
    (b.forma && !v.formaPagamento(b.forma)))
    return res.status(400).json({ erro: 'Dados da conta inválidos.' });
  const total = Number(b.valor_total);
  const base = Math.floor(total * 100 / nParcelas) / 100; // parcela sem centavos quebrados
  const resto = Math.round((total - base * nParcelas) * 100) / 100;
  const primeiro = new Date(b.primeiro_vencimento + 'T12:00:00Z');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [conta] } = await client.query(
      'INSERT INTO contas_pagar (usuario_id,titulo,local,valor_total,parcelas,observacoes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [req.usuario.id, b.titulo.trim(), b.local || null, total, nParcelas, b.observacoes || null]);
    for (let i = 1; i <= nParcelas; i++) {
      const valor = i === nParcelas ? Math.round((base + resto) * 100) / 100 : base;
      const venc = new Date(Date.UTC(primeiro.getUTCFullYear(), primeiro.getUTCMonth() + i - 1, primeiro.getUTCDate()));
      await client.query(
        'INSERT INTO parcelas_contas (conta_id,numero,valor,vencimento,forma) VALUES ($1,$2,$3,$4,$5)',
        [conta.id, i, valor, venc.toISOString().slice(0, 10), b.forma || 'dinheiro']);
    }
    await client.query('COMMIT');
    res.status(201).json(conta);
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
});

// PATCH /api/contas-pagar/parcela/:id/pagar — baixa a parcela e lança a despesa paga (cai em todos os relatórios)
router.patch('/parcela/:id/pagar', async (req, res) => {
  const b = req.body || {};
  if (b.forma && !v.formaPagamento(b.forma))
    return res.status(400).json({ erro: 'Forma de pagamento inválida.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [p] } = await client.query(
       `SELECT p.*, cp.titulo, cp.local, cp.usuario_id, cp.parcelas
       FROM parcelas_contas p JOIN contas_pagar cp ON cp.id=p.conta_id
       WHERE p.id=$1 AND cp.usuario_id=$2 FOR UPDATE`, [req.params.id, req.usuario.id]);
    if (!p) { await client.query('ROLLBACK'); return res.status(404).json({ erro: 'Parcela não encontrada.' }); }
    if (p.paga) { await client.query('ROLLBACK'); return res.status(409).json({ erro: 'Parcela já estava paga.' }); }
    const pagaEm = b.paga_em === undefined ? hojeSaoPaulo() : b.paga_em;
    if (!v.date(pagaEm)) { await client.query('ROLLBACK'); return res.status(400).json({ erro: 'Data efetiva do pagamento inválida.' }); }
    const { rows: cat } = await client.query(
      `INSERT INTO categorias (nome,tipo,cor) VALUES ('Contas a Pagar','despesa','#c0392b')
       ON CONFLICT (nome,tipo) DO UPDATE SET nome=categorias.nome RETURNING id`);
    const descricao = p.parcelas > 1 ? `${p.titulo} — parcela ${p.numero}/${p.parcelas}` : p.titulo;
    const { rows: [transacao] } = await client.query(
      `INSERT INTO transacoes (usuario_id,tipo,categoria_id,descricao,valor,data,vencimento,status,forma_pagamento,observacoes)
       VALUES ($1,'despesa',$2,$3,$4,$5,$6,'pago',$7,$8) RETURNING id`,
      [req.usuario.id, cat[0].id, descricao, Number(p.valor), pagaEm, p.vencimento, b.forma || p.forma,
      p.local ? `Local: ${p.local}` : null]);
    await client.query('UPDATE parcelas_contas SET paga=true, paga_em=$1, forma=$2, transacao_id=$3 WHERE id=$4', [pagaEm, b.forma || p.forma, transacao.id, p.id]);
    await client.query('COMMIT');
    res.json({ ok: true, paga_em: pagaEm, transacao_id: transacao.id });
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
});

// PATCH /api/contas-pagar/parcela/:id/estornar — desfaz baixa e remove a despesa lançada
router.patch('/parcela/:id/estornar', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [p] } = await client.query(
      `SELECT p.*, cp.titulo FROM parcelas_contas p JOIN contas_pagar cp ON cp.id=p.conta_id
       WHERE p.id=$1 AND cp.usuario_id=$2 FOR UPDATE`, [req.params.id, req.usuario.id]);
    if (!p) { await client.query('ROLLBACK'); return res.status(404).json({ erro: 'Parcela não encontrada.' }); }
    if (!p.transacao_id) { await client.query('ROLLBACK'); return res.status(409).json({ erro: 'Esta parcela antiga não tem vínculo financeiro seguro. Requer conciliação manual.' }); }
    await client.query('DELETE FROM transacoes WHERE id=$1 AND usuario_id=$2', [p.transacao_id, req.usuario.id]);
    await client.query('UPDATE parcelas_contas SET paga=false, paga_em=NULL, transacao_id=NULL WHERE id=$1', [p.id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
});

// DELETE /api/contas-pagar/:id — apaga título, parcelas e as despesas já pagas vinculadas
router.delete('/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [conta] } = await client.query(
      'SELECT id FROM contas_pagar WHERE id=$1 AND usuario_id=$2 FOR UPDATE', [req.params.id, req.usuario.id]);
    if (!conta) { await client.query('ROLLBACK'); return res.status(404).json({ erro: 'Conta não encontrada.' }); }
    await client.query(`DELETE FROM transacoes t USING parcelas_contas p WHERE p.conta_id=$1 AND p.transacao_id=t.id AND t.usuario_id=$2`, [conta.id, req.usuario.id]);
    await client.query('DELETE FROM contas_pagar WHERE id=$1 AND usuario_id=$2', [conta.id, req.usuario.id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
});

module.exports = router;
