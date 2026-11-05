// Verificação local opcional: cria somente bancos temporários com sufixo _test.
const { Pool } = require('pg');
const { randomBytes } = require('crypto');
const { spawnSync } = require('child_process');
const path = require('path');
(async () => {
  if (!process.env.TEST_DATABASE_URL) throw new Error('Configure TEST_DATABASE_URL.');
  const url = new URL(process.env.TEST_DATABASE_URL);
  if (!url.pathname.endsWith('_test')) throw new Error('Banco de testes obrigatório.');
  const admin = new Pool({ connectionString: url.href });
  const id = randomBytes(6).toString('hex');
  const source = `backup_${id}_test`, target = `restore_${id}_test`;
  let sourcePool, targetPool, sourceCreated = false, targetCreated = false;
  try {
    await admin.query(`CREATE DATABASE ${source}`); sourceCreated = true;
    await admin.query(`CREATE DATABASE ${target}`); targetCreated = true;
    const sourceUrl = new URL(url); sourceUrl.pathname = '/' + source;
    const targetUrl = new URL(url); targetUrl.pathname = '/' + target;
    sourcePool = new Pool({ connectionString: sourceUrl.href });
    await sourcePool.query('CREATE TABLE movimentacoes (id SERIAL PRIMARY KEY, descricao TEXT, valor NUMERIC(12,2)); INSERT INTO movimentacoes (descricao,valor) VALUES (\'Receita teste\',1234.56),(\'Despesa teste\',-200.10)');
    const executable = name => process.env[name === 'pg_dump' ? 'PG_DUMP_PATH' : 'PG_RESTORE_PATH'] || (process.platform === 'win32' ? `C:/Program Files/PostgreSQL/16/bin/${name}.exe` : name);
    const backup = spawnSync(process.execPath, ['scripts/backup.js'], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: sourceUrl.href, PG_DUMP_PATH: executable('pg_dump') } });
    if (backup.status !== 0) throw new Error(backup.stderr || backup.error?.message || 'Backup falhou.');
    const file = backup.stdout.split('Backup concluído: ')[1]?.trim();
    if (!file || path.dirname(file) !== path.resolve('artifacts')) throw new Error('Destino de backup inválido.');
    const restore = spawnSync(executable('pg_restore'), ['--exit-on-error','--no-owner','--no-acl','--dbname',target,file], { encoding: 'utf8', env: { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password) } });
    if (restore.status !== 0) throw new Error(restore.stderr || restore.error?.message || 'Restauração falhou.');
    targetPool = new Pool({ connectionString: targetUrl.href });
    const expected = (await sourcePool.query('SELECT * FROM movimentacoes ORDER BY id')).rows;
    const actual = (await targetPool.query('SELECT * FROM movimentacoes ORDER BY id')).rows;
    require('assert/strict').deepEqual(actual, expected);
    console.log('Backup e restauração aprovados: registros e valores monetários preservados.');
  } finally {
    if (sourcePool) await sourcePool.end();
    if (targetPool) await targetPool.end();
    if (sourceCreated) await admin.query(`DROP DATABASE ${source}`);
    if (targetCreated) await admin.query(`DROP DATABASE ${target}`);
    await admin.end();
  }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
