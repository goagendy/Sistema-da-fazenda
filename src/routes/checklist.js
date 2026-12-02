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

// GET /api/checklist — apaga itens arquivados há mais de 1 dia e lista o restante
router.get('/', async (req, res) => {
  await pool.query('DELETE FROM checklist WHERE usuario_id=$1 AND expira_em IS NOT NULL AND expira_em < now()', [req.usuario.id]);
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

// PATCH /api/checklist/:id — marcar como feito ou reabrir
router.patch('/:id', async (req, res) => {
  const b = req.body || {};
  const alterarFeito = Object.hasOwn(b, 'feito');
  const alterarTitulo = Object.hasOwn(b, 'titulo');
  if ((!alterarFeito && !alterarTitulo) || (alterarFeito && typeof b.feito !== 'boolean') ||
    (alterarTitulo && !v.text(b.titulo, 200)))
    return res.status(400).json({ erro: 'Informe um título válido ou o estado do item.' });
  const feito = alterarFeito ? b.feito : null;
  const titulo = alterarTitulo ? b.titulo.trim() : null;
  const { rows } = await pool.query(
    `UPDATE checklist SET titulo=COALESCE($1,titulo), feito=COALESCE($2,feito),
            feito_em=CASE WHEN $2 IS NULL THEN feito_em WHEN $2 THEN now() ELSE NULL END,
            expira_em=CASE WHEN $2 IS TRUE THEN now() + interval '1 day' ELSE NULL END
      WHERE id=$3 AND usuario_id=$4 RETURNING *`,
    [titulo, feito, req.params.id, req.usuario.id]);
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
