// Prepara usuário inicial e categorias sem alterar dados financeiros existentes.
const bcrypt = require('bcryptjs');
const { pool } = require('./index');
const { init } = require('./init');

const CATEGORIAS_RECEITA = [
  ['Leite', '#2e7d32'], ['Gado de corte', '#6d4c41'], ['Soja', '#f9a825'],
  ['Milho', '#ef6c00'], ['Café', '#5d4037'], ['Outras receitas', '#00897b']
];
const CATEGORIAS_DESPESA = [
  ['Ração', '#c62828'], ['Combustível', '#455a64'], ['Salários', '#1565c0'],
  ['Manutenção', '#7b1fa2'], ['Insumos', '#ad1457'], ['Impostos', '#e65100'],
  ['Energia', '#fbc02d'], ['Outras despesas', '#546e7a']
];

async function seed() {
  const username = process.env.SEED_USERNAME;
  const password = process.env.SEED_PASSWORD;
  if (!username || !password || password.length < 12 || password === 'altoalegre123') throw new Error('Configure SEED_USERNAME e uma SEED_PASSWORD exclusiva com pelo menos 12 caracteres.');
  await init();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO usuarios (username,password_hash,nome) VALUES ($1,$2,$3) ON CONFLICT (username) DO NOTHING', [username, await bcrypt.hash(password, 12), 'Administrador']);
    for (const [tipo, cats] of [['receita', CATEGORIAS_RECEITA], ['despesa', CATEGORIAS_DESPESA]]) {
      for (const [nome, cor] of cats) await client.query('INSERT INTO categorias (nome,tipo,cor) VALUES ($1,$2,$3) ON CONFLICT (nome) DO NOTHING', [nome,tipo,cor]);
    }
    await client.query('COMMIT');
    console.log('Usuário inicial e categorias conferidos; dados financeiros preservados.');
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}
if (require.main === module) seed().then(() => pool.end()).catch(e => { console.error(e.message); pool.end(); process.exitCode = 1; });
module.exports = { seed };
