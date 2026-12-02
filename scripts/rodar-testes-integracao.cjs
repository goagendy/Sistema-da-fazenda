// Monta TEST_DATABASE_URL a partir do .local-db (sem expor senha) e roda os testes de integração.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.local-db', 'connection.json'), 'utf8'));
const env = {
  ...process.env,
  TEST_DATABASE_URL: `postgres://${encodeURIComponent(cfg.username)}:${encodeURIComponent(cfg.password)}@${cfg.host}:${cfg.port}/fazenda_alto_alegre_test`,
  TEST_BROWSER: ''
};
const r = spawnSync('npm', ['run', 'test:integration'], { env, stdio: 'inherit', shell: true });
process.exit(r.status);
