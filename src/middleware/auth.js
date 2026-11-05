const jwt = require('jsonwebtoken');
const { pool } = require('../db');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32 || /troque|exemplo/i.test(JWT_SECRET)) throw new Error('Configure JWT_SECRET com pelo menos 32 caracteres aleatórios.');

async function autenticar(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : (req.cookies && req.cookies.token);
  if (!token) return res.status(401).json({ erro: 'Não autenticado.' });
  try {
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    const { rowCount } = await pool.query('SELECT 1 FROM sessoes WHERE id=$1 AND usuario_id=$2 AND expira_em > now()', [payload.jti, payload.id]);
    if (!rowCount) return res.status(401).json({ erro: 'Sessão expirada. Faça login novamente.' });
    req.usuario = payload; // { id, username, nome }
    next();
  } catch (e) {
    if (!['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(e.name)) return next(e);
    return res.status(401).json({ erro: 'Sessão expirada. Faça login novamente.' });
  }
}

module.exports = { autenticar, JWT_SECRET };
