require('dotenv').config();
const { spawnSync } = require('node:child_process');
const { mkdirSync } = require('node:fs');
const path = require('node:path');
if (!process.env.DATABASE_URL) throw new Error('Configure DATABASE_URL.');
const url = new URL(process.env.DATABASE_URL);
mkdirSync('artifacts', { recursive: true });
const output = path.resolve('artifacts', `fazenda-${new Date().toISOString().replace(/[:.]/g, '-')}.dump`);
const result = spawnSync(process.env.PG_DUMP_PATH || 'pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--file', output], {
  env: { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGSSLMODE: url.searchParams.get('sslmode') || process.env.PGSSLMODE || 'prefer' },
  stdio: ['ignore', 'inherit', 'inherit']
});
if (result.error) { console.error('Não foi possível executar pg_dump. Configure PG_DUMP_PATH.'); process.exitCode = 1; }
else if (result.status !== 0) process.exitCode = result.status || 1;
else console.log('Backup concluído:', output);
