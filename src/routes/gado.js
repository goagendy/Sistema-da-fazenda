const express = require('express');
const { pool } = require('../db');
const { autenticar } = require('../middleware/auth');
const v = require('../validation');

const router = express.Router();
router.use(autenticar);
for (const method of ['get','post','delete']) {
  const original = router[method].bind(router);
  router[method] = (path, handler) => original(path, (req,res,next) => Promise.resolve().then(() => handler(req,res,next)).catch(next));
}
router.param('id', (req,res,next,id) => v.integer(id) ? next() : res.status(400).json({ erro: 'ID inválido.' }));

async function categoriaGado(client) {
  const { rows } = await client.query(
    `INSERT INTO categorias (nome,tipo,cor) VALUES ('Venda de Gado','receita','#6d4c41')
     ON CONFLICT (nome) DO UPDATE SET tipo='receita' RETURNING id`);
  return rows[0].id;
}

// GET /api/gado?ano= — histórico de vendas de gado
router.get('/', async (req, res) => {
  const ano = req.query.ano === undefined ? null : Number(req.query.ano);
  if (ano !== null && !v.integer(ano, 1900, 9998)) return res.status(400).json({ erro: 'Ano inválido.' });
  const where = ano ? 'AND g.data BETWEEN $2 AND $3' : '';
  const params = ano ? [req.usuario.id, `${ano}-01-01`, `${ano}-12-31`] : [req.usuario.id];
  const { rows } = await pool.query(
    `SELECT g.*, t.status AS transacao_status,
            to_char(g.data,'YYYY-MM') AS mes
     FROM vendas_gado g LEFT JOIN transacoes t ON t.id=g.transacao_id
     WHERE g.usuario_id=$1 ${where}
     ORDER BY g.data DESC, g.id DESC`, params);
  const resumo = { total: 0, quantidade: 0, arrobas: 0, vendas: rows.length };
  for (const r of rows) {
    resumo.total += Number(r.valor);
    resumo.quantidade += Number(r.quantidade || 0);
    resumo.arrobas += Number(r.peso_arrobas || 0);
  }
  res.json({ vendas: rows, resumo });
});

// POST /api/gado — registra a venda e lança a receita correspondente (cai em todos os relatórios)
router.post('/', async (req, res) => {
  const b = req.body || {};
  if (!v.text(b.descricao,200) || !v.money(b.valor) || !v.date(b.data) ||
      (b.quantidade !== undefined && b.quantidade !== '' && !v.integer(b.quantidade, 0)) ||
      (b.peso_arrobas !== undefined && b.peso_arrobas !== '' && !(Number(b.peso_arrobas) >= 0)) ||
      (b.comprador !== undefined && !v.text(b.comprador,120)) ||
      (b.observacoes !== undefined && (typeof b.observacoes !== 'string' || b.observacoes.length > 5000)) ||
      (b.forma_pagamento && !['dinheiro','pix','boleto','cartão','transferência','crediário'].includes(b.forma_pagamento)))
    return res.status(400).json({ erro: 'Dados da venda inválidos.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const catId = await categoriaGado(client);
    const { rows: [t] } = await client.query(
      `INSERT INTO transacoes (usuario_id,tipo,categoria_id,descricao,valor,data,status,forma_pagamento,observacoes)
       VALUES ($1,'receita',$2,$3,$4,$5,'pago',$6,$7) RETURNING id`,
      [req.usuario.id, catId, b.descricao.trim(), Number(b.valor), b.data, b.forma_pagamento || 'dinheiro', b.observacoes || null]);
    const { rows: [g] } = await client.query(
      `INSERT INTO vendas_gado (usuario_id,transacao_id,descricao,quantidade,peso_arrobas,valor,comprador,data,observacoes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.usuario.id, t.id, b.descricao.trim(),
       b.quantidade ? Number(b.quantidade) : 0,
       b.peso_arrobas ? Number(b.peso_arrobas) : null,
       Number(b.valor), b.comprador || null, b.data, b.observacoes || null]);
    await client.query('COMMIT');
    res.status(201).json(g);
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
});

// DELETE /api/gado/:id — apaga a venda e a receita vinculada
router.delete('/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('DELETE FROM vendas_gado WHERE id=$1 AND usuario_id=$2 RETURNING transacao_id', [req.params.id, req.usuario.id]);
    if (!rows[0]) { await client.query('ROLLBACK'); return res.status(404).json({ erro: 'Venda não encontrada.' }); }
    if (rows[0].transacao_id) await client.query('DELETE FROM transacoes WHERE id=$1 AND usuario_id=$2', [rows[0].transacao_id, req.usuario.id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
});

module.exports = router;
