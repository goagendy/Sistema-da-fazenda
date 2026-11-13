const express = require('express');
const { pool } = require('../db');
const { autenticar } = require('../middleware/auth');
const v = require('../validation');

const router = express.Router();
router.use(autenticar);
for (const method of ['get', 'post', 'delete']) {
  const original = router[method].bind(router);
  router[method] = (path, handler) => original(path, (req, res, next) => Promise.resolve().then(() => handler(req, res, next)).catch(next));
}
router.param('id', (req, res, next, id) => v.integer(id) ? next() : res.status(400).json({ erro: 'ID inválido.' }));

const EVENTOS = ['colheita', 'producao', 'uso', 'perda'];

// GET /api/silagem — lista registros + resumo (estoque atual = produções - usos - perdas)
router.get('/', async (req, res) => {
  const uid = req.usuario.id;
  const { rows } = await pool.query(
    `SELECT s.*, l.nome AS local_nome FROM silagem s
     LEFT JOIN locais_rebanho l ON l.id = s.local_id
     WHERE s.usuario_id=$1 ORDER BY s.data DESC, s.id DESC`, [uid]);
  const resumo = { produzido: 0, usado: 0, perdido: 0, estoque: 0, custo_total: 0 };
  for (const r of rows) {
    const q = Number(r.quantidade_toneladas);
    if (r.evento === 'colheita' || r.evento === 'producao') { resumo.produzido += q; resumo.custo_total += Number(r.custo); }
    else if (r.evento === 'uso') resumo.usado += q;
    else resumo.perdido += q;
  }
  resumo.estoque = resumo.produzido - resumo.usado - resumo.perdido;
  res.json({ registros: rows, resumo });
});

// POST /api/silagem
router.post('/', async (req, res) => {
  const b = req.body || {};
  const custo = Number(b.custo) || 0;
  if (!EVENTOS.includes(b.evento) || !v.text(b.tipo, 60) ||
    !(Number(b.quantidade_toneladas) > 0) || !v.money(Number(b.quantidade_toneladas), true) ||
    !v.date(b.data) || (custo > 0 && !v.money(custo)) ||
    (b.local_id != null && b.local_id !== '' && !v.integer(b.local_id)) ||
    (b.observacoes != null && (typeof b.observacoes !== 'string' || b.observacoes.length > 5000)))
    return res.status(400).json({ erro: 'Dados de silagem inválidos.' });
  let localId = null;
  if (b.local_id) {
    const { rows } = await pool.query('SELECT id FROM locais_rebanho WHERE id=$1 AND usuario_id=$2', [b.local_id, req.usuario.id]);
    if (!rows[0]) return res.status(400).json({ erro: 'Local inválido.' });
    localId = rows[0].id;
  }
  const { rows: [m] } = await pool.query(
    `INSERT INTO silagem (usuario_id, local_id, tipo, evento, quantidade_toneladas, custo, data, observacoes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [req.usuario.id, localId, b.tipo.trim(), b.evento, Number(b.quantidade_toneladas), custo, b.data, b.observacoes || null]);
  res.status(201).json(m);
});

router.delete('/:id', async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM silagem WHERE id=$1 AND usuario_id=$2', [req.params.id, req.usuario.id]);
  if (!rowCount) return res.status(404).json({ erro: 'Registro não encontrado.' });
  res.json({ ok: true });
});

module.exports = router;
