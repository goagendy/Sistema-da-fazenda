// Smoke test do ambiente local. Limpa somente a movimentação que ele próprio cria.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const dotenv = require('dotenv');
const { randomUUID } = require('node:crypto');
const env = dotenv.parse(fs.readFileSync(path.join(__dirname,'..','.env')));
const target = new URL(env.DATABASE_URL);
if (!['127.0.0.1','localhost'].includes(target.hostname) || env.LOCAL_POSTGRES !== '1') throw new Error('Verificação exclusiva do ambiente local gerenciado.');
const base = `http://127.0.0.1:${env.PORT || 3000}`;
const pool = new Pool({connectionString:env.DATABASE_URL,connectionTimeoutMillis:5000});
let cookie, id;
async function request(url, method='GET', body) {
  const r = await fetch(base+url, {method,headers:{...(cookie?{cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  const result = await r.json();
  assert.ok(r.ok,`${method} ${url}: HTTP ${r.status}`);
  return {data:result,headers:r.headers};
}
(async()=>{
  try {
    assert.equal((await request('/health')).data.database,'ok');
    const login = await request('/api/auth/login','POST',{username:env.SEED_USERNAME,password:env.SEED_PASSWORD});
    cookie=login.headers.get('set-cookie').split(';')[0];
    assert.equal((await request('/api/auth/me')).data.usuario.username,env.SEED_USERNAME);
    const privilege=(await pool.query('SELECT rolsuper,rolcreatedb FROM pg_roles WHERE rolname=current_user')).rows[0];
    assert.deepEqual(privilege,{rolsuper:false,rolcreatedb:false});
    const description='Verificação local '+randomUUID();
    const date=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
    const movement={tipo:'receita',descricao:description,valor:'12.34',data:date,status:'pago',forma_pagamento:'pix'};
    id=(await request('/api/transacoes','POST',movement)).data.id;
    assert.equal((await pool.query('SELECT descricao,valor::text FROM transacoes WHERE id=$1',[id])).rows[0].valor,'12.34');
    const updated=await request('/api/transacoes/'+id,'PUT',{...movement,valor:'23.45'});
    assert.equal(updated.data.valor,23.45);
    await request('/api/transacoes/'+id,'DELETE'); id=undefined;
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM transacoes WHERE descricao=$1',[description])).rows[0].n,0);
    for(const endpoint of ['/api/dashboard','/api/relatorios','/api/contas','/api/resultados','/api/planejamento/metas']) await request(endpoint);
    await request('/api/auth/logout','POST');
    assert.equal((await fetch(base+'/api/auth/me',{headers:{cookie}})).status,401); cookie=undefined;
    console.log('Ambiente local aprovado: health, login/logout, gravação PostgreSQL, edição, exclusão e APIs.');
    console.log('Usuário do banco sem privilégios de superusuário ou criação de bancos. Movimentação de teste removida.');
  } finally {
    if(id) await pool.query('DELETE FROM transacoes WHERE id=$1',[id]);
    if(cookie) await fetch(base+'/api/auth/logout',{method:'POST',headers:{cookie}}).catch(()=>{});
    await pool.end();
  }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
