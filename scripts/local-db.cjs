// Banco persistente de desenvolvimento. Nenhuma alteração em serviços de produção.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { Pool } = require('pg');
const dotenv = require('dotenv');
const root = path.resolve(__dirname, '..');
const local = path.join(root, '.local-db');
const data = path.join(local, 'data');
const configFile = path.join(local, 'connection.json');
const envFile = path.join(root, '.env');
const env = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
const action = process.argv[2] || 'ensure';

function pgBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  if (process.platform !== 'win32') return '';
  const base = path.join(process.env.ProgramFiles || 'C:/Program Files', 'PostgreSQL');
  const versions = fs.existsSync(base) ? fs.readdirSync(base).filter(v => /^\d+$/.test(v)).sort((a,b) => Number(b)-Number(a)) : [];
  if (!versions.length) throw new Error('PostgreSQL não encontrado. Instale-o ou configure PG_BIN.');
  return path.join(base, versions[0], 'bin');
}
function run(name, args, allowed = [0]) {
  // Arquivo em vez de pipes: o postgres mantém handles herdados após pg_ctl sair no Windows.
  const logPath = path.join(local, 'commands.log');
  const fd = fs.openSync(logPath, 'a');
  let result;
  try { result = spawnSync(path.join(pgBin(), name + (process.platform === 'win32' ? '.exe' : '')), args, { cwd: root, stdio: ['ignore', fd, fd], windowsHide: true, timeout: 60000 }); }
  finally { fs.closeSync(fd); }
  if (result.error) throw new Error(`${name}: ${result.error.message}`);
  if (!allowed.includes(result.status)) throw new Error(`${name}: operação não concluída. Consulte .local-db/commands.log.`);
  return result;
}
function config() {
  if (!fs.existsSync(configFile) || !fs.existsSync(path.join(data, 'PG_VERSION'))) throw new Error('Execute npm run local:setup primeiro.');
  const c = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  if (c.host !== '127.0.0.1' || c.database !== 'fazenda_alto_alegre' || !Number.isInteger(c.port) || c.port < 1024 || c.port > 65535) throw new Error('Configuração local inválida.');
  return c;
}
function start(c) {
  const status = run('pg_ctl', ['-D',data,'status'], [0,3]);
  if (status.status === 0) { console.log('PostgreSQL local já está ativo.'); return; }
  run('pg_ctl', ['-D',data,'-l',path.join(local,'postgres.log'),'-w','start']);
  console.log(`PostgreSQL local ativo em ${c.host}:${c.port}.`);
}
async function setup() {
  if (process.env.NODE_ENV === 'production' || env.NODE_ENV === 'production') throw new Error('Este comando é exclusivo para desenvolvimento local.');
  fs.mkdirSync(local, { recursive: true });
  let c;
  if (fs.existsSync(configFile)) c = JSON.parse(fs.readFileSync(configFile,'utf8'));
  else {
    c = { host:'127.0.0.1', port:5432, database:'fazenda_alto_alegre', username:'fazenda_app', password:randomBytes(32).toString('hex'), adminPassword:randomBytes(32).toString('hex'), login:'admin', loginPassword:randomBytes(18).toString('base64url') };
    fs.writeFileSync(configFile, JSON.stringify(c,null,2), { mode:0o600 });
  }
  if (!fs.existsSync(path.join(data,'PG_VERSION'))) {
    const pwfile = path.join(local,'init-password.txt');
    fs.writeFileSync(pwfile,c.adminPassword,{mode:0o600});
    try { run('initdb',['-D',data,'-U','postgres','-A','scram-sha-256','--pwfile',pwfile,'--encoding=UTF8','--locale=C']); }
    finally { fs.unlinkSync(pwfile); }
    fs.appendFileSync(path.join(data,'postgresql.conf'), `\n# Fazenda Alto Alegre: acesso somente nesta máquina\nlisten_addresses = '127.0.0.1'\nport = ${c.port}\ntimezone = 'America/Sao_Paulo'\nmax_connections = 30\nshared_buffers = '64MB'\n`);
  }
  c = config();
  start(c);
  const admin = new Pool({ host:c.host,port:c.port,user:'postgres',password:c.adminPassword,database:'postgres',connectionTimeoutMillis:5000 });
  try {
    // Identificadores fixos; senhas são escapadas pelo servidor PostgreSQL.
    if (!(await admin.query("SELECT 1 FROM pg_roles WHERE rolname='fazenda_app'")).rowCount) {
      const literal = (await admin.query('SELECT quote_literal($1) AS value',[c.password])).rows[0].value;
      await admin.query(`CREATE ROLE fazenda_app LOGIN PASSWORD ${literal}`);
    }
    if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname='fazenda_alto_alegre'")).rowCount) await admin.query('CREATE DATABASE fazenda_alto_alegre OWNER fazenda_app');
  } finally { await admin.end(); }
  const appUrl = new URL(`postgres://${c.username}:${c.password}@${c.host}:${c.port}/${c.database}`);
  const test = new Pool({ connectionString:appUrl.href,connectionTimeoutMillis:5000 });
  try { await test.query('SELECT 1'); } finally { await test.end(); }
  if (fs.existsSync(envFile)) fs.copyFileSync(envFile,path.join(root,`.env.before-local-${Date.now()}`),fs.constants.COPYFILE_EXCL);
  const next = { ...env, PORT:env.PORT || '3000', DATABASE_URL:appUrl.href, JWT_SECRET:env.JWT_SECRET && env.JWT_SECRET.length>=32 ? env.JWT_SECRET : randomBytes(48).toString('hex'), JWT_EXPIRES:env.JWT_EXPIRES || '12h', NODE_ENV:'development', LOCAL_POSTGRES:'1', SEED_USERNAME:c.login, SEED_PASSWORD:c.loginPassword, PG_DUMP_PATH:env.PG_DUMP_PATH || path.join(pgBin(),'pg_dump'+(process.platform==='win32'?'.exe':'')).replace(/\\/g,'/') };
  fs.writeFileSync(envFile, Object.entries(next).map(([key,value])=>`${key}=${JSON.stringify(value)}`).join('\n')+'\n', {mode:0o600});
  console.log('Conexão local configurada no .env; configuração anterior preservada em .env.before-local-*.');
  console.log('Usuário inicial: admin. Senha exclusiva no campo SEED_PASSWORD do .env.');
}
(async()=>{
  if (action === 'setup') return setup();
  if (action === 'ensure') {
    if ((process.env.NODE_ENV || env.NODE_ENV) === 'production' || env.LOCAL_POSTGRES !== '1') return;
    const c = config();
    const target = new URL(process.env.DATABASE_URL || env.DATABASE_URL);
    if (target.hostname !== c.host || Number(target.port) !== c.port || target.pathname !== '/'+c.database) return;
    return start(c);
  }
  if (action === 'start') return start(config());
  if (action === 'stop') { config(); run('pg_ctl',['-D',data,'-w','stop','-m','fast']); console.log('PostgreSQL local desligado; dados preservados.'); return; }
  throw new Error('Comando local inválido.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
