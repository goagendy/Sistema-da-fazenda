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

// Limpeza automática: itens marcados como feitos há mais de 1 dia são apagados do banco
async function limparExpirados() {
  await pool.query("DELETE FROM checklist WHERE feito = true AND feito_em < now() - interval '1 day'");
}

// GET /api/checklist — pendentes + feitos (ainda dentro do prazo de 1 dia)
router.get('/', async (req, res) => {
  await limparExpirados();
  const { rows } = await pool.query(
    'SELECT * FROM checklist WHERE usuario_id=$1 ORDER BY feito ASC, id DESC', [req.usuario.id]);
  res.json({ itens: rows });
});

// POST /api/checklist — cria item pendente
router.post('/', async (req, res) => {
  const b = req.body || {};
  if (!v.text(b.titulo, 200)) return res.status(400).json({ erro: 'Título do item inválido.' });
  const { rows: [m] } = await pool.query(
    'INSERT INTO checklist (usuario_id, titulo) VALUES ($1,$2) RETURNING *', [req.usuario.id, b.titulo.trim()]);
  res.status(201).json(m);
});

// PATCH /api/checklist/:id — marcar como feito (fica arquivado por 1 dia) ou reabrir
router.patch('/:id', async (req, res) => {
  const feito = !!(req.body && req.body.feito);
  const { rows } = await pool.query(
    'UPDATE checklist SET feito=$1, feito_em = CASE WHEN $1 THEN now() ELSE NULL END, expira_em = CASE WHEN $1 THEN now() + interval \'1 day\' ELSE NULL END WHERE id=$2 AND usuario_id=$3 RETURNING *',
    [feito, req.params.id, req.usuario.id]);
  if (!rows[0]) return res.status(404).json({ erro: 'Item não encontrado.' });
  res.json(rows[0]);
});

// DELETE /api/checklist/:id — apagar um item específico
router.delete('/:id', async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM checklist WHERE id=$1 AND usuario_id=$2', [req.params.id, req.usuario.id]);
  if (!rowCount) return res.status(404).json({ erro: 'Item não encontrado.' });
  res.json({ ok: true });
});

// DELETE /api/checklist — apagar TODOS os dados do checklist (não encher o banco)
router.delete('/', async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM checklist WHERE usuario_id=$1', [req.usuario.id]);
  res.json({ ok: true, removidos: rowCount });
});

module.exports = router;
