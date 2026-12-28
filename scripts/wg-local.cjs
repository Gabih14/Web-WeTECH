'use strict';
// Inicio aislado: nunca carga credenciales de Nave ni modifica los .env habituales.
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '..');
const BACK = path.resolve(ROOT, '../Back/api-we-tech-v2');
const PROFILE = 'C:/wetech/wg-desarrollo-local.env';
function osEnv(source = process.env) {
  return Object.fromEntries(Object.entries(source).filter(([k]) =>
    /^(PATH|PATHEXT|SystemRoot|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROCESSOR_ARCHITECTURE|SYSTEMDRIVE)$/i.test(k)));
}
function backendEnv() {
  const profile = parseEnv(fs.readFileSync(PROFILE, 'utf8'));
  const fields = ['DB_HOST','DB_PORT','DB_NAME','DB_USERNAME','DB_PASSWORD','BACK_DB_HOST','BACK_DB_PORT','BACK_DB_NAME','BACK_DB_USERNAME','BACK_DB_PASSWORD',
    'WG_API_URL','WG_API_TOKEN','WG_CA_CERT','WG_CA_SHA256','CLERK_SECRET_KEY','CLERK_PUBLISHABLE_KEY','TIENDA_CONTEXTO_SECRET'];
  const credentials = Object.fromEntries(fields.map(k => [k, profile[k]]));
  if(fields.some(k => !credentials[k])) throw new Error('Perfil privado local incompleto');
  for (const k of ['CLERK_SECRET_KEY','CLERK_PUBLISHABLE_KEY']) {
    if (!/^(sk|pk)_test_/.test(credentials[k] || '')) throw new Error('Clerk local requiere credenciales TEST');
  }
  const env = { ...osEnv(), ...credentials, NODE_ENV:'development', APP_ENV:'test', ERP_SOLO_LECTURA:'true', WG_PAUSA:'true',
    WG_SSH_TUNNEL:'true', WG_TUNNEL_LAB:'wg-prueba-local-3306', WG_LAB_DESTINO_CONFIRMADO:'WG_PRUEBA', WG_LAB_FASE:'lectura',
    WG_API_ACTIVA:'false', WG_DESPACHO_ACTIVO:'false', WG_LECTURAS_ACTIVAS:'true', WG_CATALOGO_MONEDA:'PES', WG_CATALOGO_MAYORISTA_AUTORIZADO:'false',
    CHECKOUT_WG_HTTP_ACTIVO:'false', CHECKOUT_WG_RESERVAS_PRUEBA_ACTIVAS:'false', PEDIDO_TRANSFER_APPROVAL_ENABLED:'false', STOCK_RESERVA_RECONCILIATION_ENABLED:'false',
    CHECKOUT_WG_RESERVA_UNICA_AUTORIZACION:'', WG_LAB_DESCARTABLE:'false', WG_LAB_COBRO_OPERACION:'', WG_LAB_COBRO_EXTERNAL_ID:'',
    NAVE_AUTH_URL:'', NAVE_PAYMENT_URL:'', CLIENT_ID:'', CLIENT_SECRET:'', FRONTEND_URL:'http://127.0.0.1:5173', ALLOWED_ORIGINS:'http://127.0.0.1:5173', PORT:'3000',
    WG_API_TIMEOUT_MS:'5000', WG_LOCAL_ENV_ISOLATED: 'true', WG_LAB_REACT_ACTIVO: 'false', WG_SANDBOX_LOCAL:'false', CLERK_TELEMETRY_DISABLED: '1' };
  if (!/^[a-f0-9]{96}$/.test(env.TIENDA_CONTEXTO_SECRET || ''))
    throw new Error('Falta la firma privada del contexto local');
  return env;
}
function sandboxEnv() { return { ...backendEnv(), WG_LAB_FASE:'sandbox', WG_SANDBOX_LOCAL:'true', CHECKOUT_WG_HTTP_ACTIVO:'true', CHECKOUT_WG_RESERVAS_PRUEBA_ACTIVAS:'true' }; }
function frontendEnv() {
  const base = parseEnv(fs.readFileSync(PROFILE, 'utf8'));
  if (!/^pk_test_/.test(base.CLERK_PUBLISHABLE_KEY || '')) throw new Error('Clerk frontend requiere clave publica TEST');
  return { ...osEnv(), NODE_ENV: 'development', VITE_API_URL: 'http://127.0.0.1:3000',
    VITE_SITE_URL: 'http://127.0.0.1:5173', VITE_CLERK_PUBLISHABLE_KEY: base.CLERK_PUBLISHABLE_KEY };
}
async function check(env = sandboxEnv()) {
  let stage = 'CONFIG';
  try {
  const req = createRequire(path.join(BACK, 'package.json'));
  req('ts-node').register({ project: path.join(BACK, 'tsconfig.json'), transpileOnly: true });
  req('tsconfig-paths').register({ baseUrl: BACK, paths: { 'src/*': ['src/*'] } });
  const { validateErpConfig } = require(path.join(BACK, 'src/erp/erp.config.ts'));
  validateErpConfig(env);
  const mysql = req('mysql2/promise');
  const databases = [];
  for (const prefix of ['DB', 'BACK_DB']) {
    stage = prefix;
    const c = await mysql.createConnection({ host: env[prefix+'_HOST'], port: Number(env[prefix+'_PORT']),
      user: env[prefix+'_USERNAME'], password: env[prefix+'_PASSWORD'], database: env[prefix+'_NAME'] });
    try {
      const [rows] = await c.query('SELECT DATABASE() db, @@hostname hostname, VERSION() version, @@server_uuid uuid');
      const r = rows[0];
      if (r.hostname !== 'hachelon' || r.version !== '8.0.43' || r.uuid !== '915c0e5e-6709-11f0-9792-bcfce7505c0e' ||
          !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(c.connection.stream.remoteAddress)) throw new Error('Identidad fisica MySQL no coincide');
      databases.push({ ...r, socket: c.connection.stream.remoteAddress+':'+c.connection.stream.remotePort });
      if(prefix==='BACK_DB') {
        const [tables]=await c.query('SELECT TABLE_NAME name,ENGINE engine FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()');
        const [columns]=await c.query('SELECT TABLE_NAME tabla,COLUMN_NAME nombre,COLUMN_TYPE tipo,IS_NULLABLE nulo,COLLATION_NAME collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION');
        const [indexes]=await c.query('SELECT TABLE_NAME tabla,INDEX_NAME nombre,NON_UNIQUE noUnico,SEQ_IN_INDEX orden,COLUMN_NAME columna FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE()');
        const [constraints]=await c.query('SELECT tc.TABLE_NAME tabla,tc.CONSTRAINT_NAME nombre,tc.CONSTRAINT_TYPE tipo,tc.ENFORCED enforced,kcu.COLUMN_NAME columna,kcu.REFERENCED_TABLE_NAME refTabla,kcu.REFERENCED_COLUMN_NAME refColumna FROM information_schema.TABLE_CONSTRAINTS tc LEFT JOIN information_schema.KEY_COLUMN_USAGE kcu ON kcu.CONSTRAINT_SCHEMA=tc.CONSTRAINT_SCHEMA AND kcu.TABLE_NAME=tc.TABLE_NAME AND kcu.CONSTRAINT_NAME=tc.CONSTRAINT_NAME WHERE tc.CONSTRAINT_SCHEMA=DATABASE()');
        const {validatePrepared}=await import('./wg-mysql-local.mjs');
        validatePrepared({objects:Object.fromEntries(tables.map(t=>[t.name,t])),columns,indexes,constraints});
      }
    } finally { await c.end(); }
  }
  const { ConfigService } = req('@nestjs/config');
  stage = 'WG_TLS_IDENTIDAD';
  const { WgApiClient } = require(path.join(BACK,'src/erp/wg/wg-api.client.ts'));
  const { esIdentidadTunel } = require(path.join(BACK,'src/erp/wg/wg-tunnel-preflight.ts'));
  const client = new WgApiClient(new ConfigService(env));
  const yo = await client.identidad();
  if (!esIdentidadTunel(yo)) throw new Error('La identidad WG no coincide con tienda-prueba');
  stage = 'FRONTEND';
  console.log(JSON.stringify({ config: 'OK', phase: env.WG_LAB_FASE, databases,
    wg: { identity: yo.nombre, permissions: yo.permisos, tls: true, destination: env.WG_API_URL },
    reservasDisponibles: env.WG_LAB_FASE === 'sandbox', pagosYCobros: false, operacionesEjecutadas:0, frontend: frontendEnv().VITE_API_URL }, null, 2));
  } catch (error) {
    const code = /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : error.constructor.name;
    throw new Error('Preflight local fallido en ' + stage + ' (' + code + '). No hubo escrituras.');
  }
}
async function start(kind) {
  const backend = kind !== 'frontend';
  const cwd = backend ? BACK : ROOT;
  const file = backend ? path.join(BACK,'node_modules/@nestjs/cli/bin/nest.js') : path.join(ROOT,'node_modules/vite/bin/vite.js');
  const args = backend ? [file,'start'] : [file,'--mode','wg-local'];
  const env = backend ? kind === 'backend-lectura' ? backendEnv() : sandboxEnv() : frontendEnv();
  if (backend) await check(env);
  const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('exit', code => { process.exitCode = code ?? 1; });
}
module.exports = { osEnv, backendEnv, sandboxEnv, frontendEnv };
if (require.main === module) {
  const command = process.argv[2];
  if (command === 'verificar') check().catch(e => { console.error(e.message); process.exitCode = 1; });
  else if (['backend','backend-lectura','frontend'].includes(command)) { start(command).catch(() => { console.error('Inicio local bloqueado: verificar perfil privado, bases locales, CA, tunel e identidad WG PRUEBA.'); process.exitCode = 1; }); }
  else { console.error('Uso: node scripts/wg-local.cjs verificar|backend|backend-lectura|frontend'); process.exitCode = 1; }
}
