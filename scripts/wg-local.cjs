'use strict';
// Inicio aislado: no modifica los .env habituales. Nave solo en modo tienda y solo sandbox.
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const { exigirWgPrueba } = require('./corte-wg.cjs');
const ROOT = path.resolve(__dirname, '..');
const BACK = ['../api-we-tech-v2', '../Back/api-we-tech-v2'].map(p => path.resolve(ROOT, p))
  .find(p => fs.existsSync(path.join(p, 'package.json'))) ?? path.resolve(ROOT, '../api-we-tech-v2');
const PROFILE = 'C:/wetech/wg-desarrollo-local.env';
const DB_FIELDS = ['HOST','PORT','NAME','USERNAME','PASSWORD'].flatMap(k => ['DB_'+k, 'BACK_DB_'+k]);
const PRIVATE_FIELDS = ['WG_API_URL','WG_API_TOKEN','WG_CA_CERT','WG_CA_SHA256','CLERK_SECRET_KEY','CLERK_PUBLISHABLE_KEY','TIENDA_CONTEXTO_SECRET'];
// Las bases salen siempre del .env del backend. El resto, del perfil privado si existe
// y si no del mismo .env. Solo se toman estos campos: nunca Nave, correo ni Telegram.
function readProfile() {
  const read = file => fs.existsSync(file) ? parseEnv(fs.readFileSync(file, 'utf8')) : {};
  const env = read(path.join(BACK, '.env')), local = read(PROFILE);
  return Object.fromEntries([...DB_FIELDS.map(k => [k, env[k]]), ...PRIVATE_FIELDS.map(k => [k, local[k] || env[k]])]);
}
function osEnv(source = process.env) {
  return Object.fromEntries(Object.entries(source).filter(([k]) =>
    /^(PATH|PATHEXT|SystemRoot|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROCESSOR_ARCHITECTURE|SYSTEMDRIVE)$/i.test(k)));
}
function backendEnv() {
  const credentials = readProfile();
  const missing = Object.keys(credentials).filter(k => !credentials[k]);
  if (missing.length) throw new Error('Faltan variables (en el .env del backend o en ' + PROFILE + '): ' + missing.join(', '));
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
// Tienda real contra WG PRUEBA: mismo codigo y misma variable que se usan al publicar.
// No carga nada del laboratorio; NG queda en solo lectura y correo y Telegram sin datos.
const NAVE_FIELDS = ['NAVE_PAYMENT_URL','NAVE_AUTH_URL','NAVE_AUDIENCE','NAVE_POS_ID','CLIENT_ID','CLIENT_SECRET'];
/** Pago online solo con las credenciales sandbox completas del .env del backend. */
function naveSandboxEnv(source) {
  const nave = Object.fromEntries(NAVE_FIELDS.map(k => [k, source[k] || '']));
  const host = k => URL.canParse(nave[k]) ? new URL(nave[k]).hostname : '';
  if (Object.values(nave).some(v => !v) || host('NAVE_PAYMENT_URL') !== 'api-sandbox.ranty.io' || !host('NAVE_AUTH_URL').startsWith('homoservices.')) return {};
  return { ...nave, TIENDA_WG_NAVE_ACTIVA:'true', CALLBACK_URL:'http://127.0.0.1:5173/checkout' };
}
function tiendaEnv() {
  const env = backendEnv();
  for (const k of Object.keys(env)) if (/^WG_(LAB|TUNNEL)_/.test(k) || k.startsWith('CHECKOUT_WG_')) delete env[k];
  return { ...env, WG_SSH_TUNNEL:'false', TIENDA_WG_ACTIVA:'true', TIENDA_ERP_MODO:'WG',
    ...naveSandboxEnv(parseEnv(fs.readFileSync(path.join(BACK, '.env'), 'utf8'))),
    GOOGLE_API_KEY:'sin-mapas-en-local' }; // Solo retiro: no se consultan mapas.
}
function frontendEnv() {
  const base = readProfile();
  if (!/^pk_test_/.test(base.CLERK_PUBLISHABLE_KEY || '')) throw new Error('Clerk frontend requiere clave publica TEST');
  return { ...osEnv(), NODE_ENV: 'development', VITE_API_URL: 'http://127.0.0.1:3000',
    VITE_SITE_URL: 'http://127.0.0.1:5173', VITE_CLERK_PUBLISHABLE_KEY: base.CLERK_PUBLISHABLE_KEY };
}
async function check(env) {
  exigirWgPrueba('lectura');
  env ??= sandboxEnv();
  const tienda = env.TIENDA_WG_ACTIVA === 'true';
  let stage = 'CONFIG';
  try {
  const req = createRequire(path.join(BACK, 'package.json'));
  req('ts-node').register({ project: path.join(BACK, 'tsconfig.json'), transpileOnly: true });
  req('tsconfig-paths').register({ baseUrl: BACK, paths: { 'src/*': ['src/*'] } });
  const { validateErpConfig } = require(path.join(BACK, 'src/erp/erp.config.ts'));
  // La llave se confirma mas abajo contra WG; aca solo se controla el resto.
  validateErpConfig(tienda ? { ...env, WG_TIENDA_IDENTIDAD: 'tienda-prueba' } : env);
  const mysql = req('mysql2/promise');
  const databases = [];
  for (const prefix of ['DB', 'BACK_DB']) {
    stage = prefix;
    const c = await mysql.createConnection({ host: env[prefix+'_HOST'], port: Number(env[prefix+'_PORT']),
      user: env[prefix+'_USERNAME'], password: env[prefix+'_PASSWORD'], database: env[prefix+'_NAME'] });
    try {
      const [rows] = await c.query('SELECT DATABASE() db, @@hostname hostname, VERSION() version');
      const r = rows[0];
      if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(c.connection.stream.remoteAddress)) throw new Error('La base no es local');
      databases.push({ ...r, socket: c.connection.stream.remoteAddress+':'+c.connection.stream.remotePort });
      // Las tablas V4/V5 solo hacen falta para reservar, no para ver catalogo y cotizar.
      if(prefix==='BACK_DB' && (tienda || env.WG_LAB_FASE === 'sandbox')) {
        stage = 'TABLAS_WG';
        const [tables]=await c.query('SELECT TABLE_NAME name,ENGINE engine FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()');
        const [columns]=await c.query('SELECT TABLE_NAME tabla,COLUMN_NAME nombre,COLUMN_TYPE tipo,IS_NULLABLE nulo,COLLATION_NAME collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION');
        const [indexes]=await c.query('SELECT TABLE_NAME tabla,INDEX_NAME nombre,NON_UNIQUE noUnico,SEQ_IN_INDEX orden,COLUMN_NAME columna FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE()');
        const [constraints]=await c.query('SELECT tc.TABLE_NAME tabla,tc.CONSTRAINT_NAME nombre,tc.CONSTRAINT_TYPE tipo,tc.ENFORCED enforced,kcu.COLUMN_NAME columna,kcu.REFERENCED_TABLE_NAME refTabla,kcu.REFERENCED_COLUMN_NAME refColumna FROM information_schema.TABLE_CONSTRAINTS tc LEFT JOIN information_schema.KEY_COLUMN_USAGE kcu ON kcu.CONSTRAINT_SCHEMA=tc.CONSTRAINT_SCHEMA AND kcu.TABLE_NAME=tc.TABLE_NAME AND kcu.CONSTRAINT_NAME=tc.CONSTRAINT_NAME WHERE tc.CONSTRAINT_SCHEMA=DATABASE()');
        const {validatePrepared}=await import('./wg-mysql-local.mjs');
        validatePrepared({objects:Object.fromEntries(tables.map(t=>[t.name,t])),columns,indexes,constraints},{cupo:false});
      }
    } finally { await c.end(); }
  }
  const { ConfigService } = req('@nestjs/config');
  stage = 'WG_TLS_IDENTIDAD';
  const { WgApiClient } = require(path.join(BACK,'src/erp/wg/wg-api.client.ts'));
  const { esIdentidadTunel } = require(path.join(BACK,'src/erp/wg/wg-tunnel-preflight.ts'));
  const client = new WgApiClient(new ConfigService(env));
  const yo = await client.identidad();
  if (!esIdentidadTunel(yo)) throw Object.assign(new Error(), { code: 'IDENTIDAD_WG_NO_ES_DE_PRUEBA' });
  if (tienda) validateErpConfig({ ...env, WG_TIENDA_IDENTIDAD: yo.nombre });
  stage = 'FRONTEND';
  console.log(JSON.stringify({ config: 'OK', phase: tienda ? 'tienda' : env.WG_LAB_FASE, databases,
    wg: { identity: yo.nombre, permissions: yo.permisos, tls: true, destination: env.WG_API_URL },
    reservasDisponibles: tienda || env.WG_LAB_FASE === 'sandbox', pagosYCobros: env.TIENDA_WG_NAVE_ACTIVA === 'true' ? 'Nave sandbox + WG PRUEBA' : false, operacionesEjecutadas:0, frontend: frontendEnv().VITE_API_URL }, null, 2));
  return yo.nombre;
  } catch (error) {
    const code = /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : error.constructor.name;
    throw new Error('Preflight local fallido en ' + stage + ' (' + code + '). No hubo escrituras.');
  }
}
async function start(kind) {
  if (kind !== 'frontend') exigirWgPrueba(kind === 'backend-lectura' ? 'lectura' : 'escritura');
  const backend = kind !== 'frontend';
  const cwd = backend ? BACK : ROOT;
  const file = backend ? path.join(BACK,'node_modules/@nestjs/cli/bin/nest.js') : path.join(ROOT,'node_modules/vite/bin/vite.js');
  const args = backend ? [file,'start'] : [file,'--mode','wg-local'];
  const env = backend ? { 'backend-lectura': backendEnv, 'backend-tienda': tiendaEnv }[kind]?.() ?? sandboxEnv() : frontendEnv();
  if (backend) {
    const identidad = await check(env);
    if (kind === 'backend-tienda') env.WG_TIENDA_IDENTIDAD = identidad;
  }
  const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('exit', code => { process.exitCode = code ?? 1; });
}
// Reenvio TCP fijo para una PC con acceso directo a WG PRUEBA (reemplaza al tunel SSH).
// Solo escucha en loopback; TLS se valida de punta a punta en el backend.
function tunel() {
  exigirWgPrueba('escritura'); // Un reenvio abierto deja pasar cualquier pedido.
  const net = require('node:net');
  const server = net.createServer(local => {
    const remote = net.connect(8443, '192.168.10.50');
    local.on('error', () => remote.destroy()); remote.on('error', () => local.destroy());
    local.pipe(remote).pipe(local);
  });
  server.on('error', e => { console.error('Tunel local no disponible: ' + e.code); process.exitCode = 1; });
  server.listen(8443, '127.0.0.1', () => console.log('Tunel local 127.0.0.1:8443 -> WG PRUEBA 192.168.10.50:8443'));
}
module.exports = { naveSandboxEnv, osEnv, readProfile, backendEnv, sandboxEnv, tiendaEnv, frontendEnv };
if (require.main === module) {
  const command = process.argv[2];
  if (command === 'verificar') check().catch(e => { console.error(e.message); process.exitCode = 1; });
  else if (command === 'tunel') tunel();
  else if (['backend','backend-lectura','backend-tienda','frontend'].includes(command)) { start(command).catch(e => { console.error('Inicio local bloqueado: ' + e.message); process.exitCode = 1; }); }
  else { console.error('Uso: node scripts/wg-local.cjs verificar|tunel|backend|backend-lectura|backend-tienda|frontend'); process.exitCode = 1; }
}
