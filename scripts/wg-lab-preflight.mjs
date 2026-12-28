// Solo SELECT/metadatos y handshake TLS. No inicia Nest ni envía HTTP a WG/Nave.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { pathToFileURL } from 'node:url';
import { checkServerIdentity, connect } from 'node:tls';
import { X509Certificate } from 'node:crypto';

const flags = [
  'APP_ENV', 'ERP_SOLO_LECTURA', 'WG_SSH_TUNNEL', 'WG_LECTURAS_ACTIVAS',
  'WG_API_ACTIVA', 'WG_DESPACHO_ACTIVO', 'WG_PAUSA', 'CHECKOUT_WG_HTTP_ACTIVO',
  'CHECKOUT_WG_RESERVAS_PRUEBA_ACTIVAS', 'TIENDA_MANTENIMIENTO',
  'PEDIDO_TRANSFER_APPROVAL_ENABLED', 'STOCK_RESERVA_RECONCILIATION_ENABLED',
];
const tables = ['pedido', 'checkout_wg_intento', 'checkout_wg_pago', 'erp_outbox', 'checkout_wg_reserva_lab'];

export function assertLocalDatabase(env, prefix) {
  const expected = prefix === 'DB' ? 'wetech-nac-v3' : prefix === 'BACK_DB' ? 'we_tech_back_v2' : null;
  if (!expected || !['localhost', '127.0.0.1'].includes(env[`${prefix}_HOST`]) ||
      String(env[`${prefix}_PORT`] || '3306') !== '3306' || env[`${prefix}_NAME`] !== expected) {
    throw new Error('Destino fuera de las dos bases locales autorizadas');
  }
}

export function publicConfiguration(env) {
  return {
    flags: Object.fromEntries(flags.map(k => [k, env[k] ?? 'ausente (consultar default del código)'])),
    secretos: Object.fromEntries(['WG_API_TOKEN', 'WG_CA_CERT', 'WG_CA_SHA256', 'CLIENT_ID', 'CLIENT_SECRET', 'NAVE_POS_ID']
      .map(k => [k, !!env[k]?.trim()])),
    // Una URL de retorno no prueba dónde están registradas las notificaciones.
    callbackNaveLocal: (() => {
      try { return ['localhost', '127.0.0.1'].includes(new URL(env.CALLBACK_URL).hostname); }
      catch { return false; }
    })(),
    receptorSandboxAisladoVerificado: false,
  };
}

async function databaseSnapshot(mysql, env, prefix) {
  assertLocalDatabase(env, prefix);
  let connection;
  try {
    connection = await mysql.createConnection({
      host: env[`${prefix}_HOST`], port: 3306, database: env[`${prefix}_NAME`],
      user: env[`${prefix}_USERNAME`], password: env[`${prefix}_PASSWORD`], connectTimeout: 3000,
    });
    const [identity] = await connection.query('SELECT DATABASE() AS db, @@hostname AS server, @@port AS port, @@read_only AS readOnly');
    const [schema] = await connection.execute(
      `SELECT TABLE_NAME AS nombre FROM information_schema.tables WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${tables.map(() => '?').join(',')})`, tables,
    );
    const [columns] = await connection.execute(
      "SELECT COLUMN_NAME AS nombre FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pedido' AND COLUMN_NAME IN ('erp_camino','total_wg_centavos')",
    );
    return { connection: prefix, ok: true, ...identity[0], tablas: schema.map(r => r.nombre), columnasPedido: columns.map(r => r.nombre) };
  } catch (error) {
    // Nunca imprimir error.message: MySQL puede incluir usuario o datos privados.
    return { connection: prefix, ok: false, error: /^[A-Z0-9_]+$/.test(error.code ?? '') ? error.code : 'CONSULTA_FALLIDA' };
  } finally {
    await connection?.end();
  }
}

async function tlsSnapshot(env) {
  if (!env.WG_CA_CERT) return { ok: false, motivo: 'falta CA' };
  let ca;
  try {
    ca = readFileSync(env.WG_CA_CERT);
    if (!new X509Certificate(ca).ca) throw new Error();
  } catch { return { ok: false, motivo: 'CA ilegible o inválida' }; }
  return new Promise(resolveResult => {
    // Destino TCP fijo del túnel. Valida cadena, vigencia y SAN IP de WG PRUEBA.
    const socket = connect({
      host: '127.0.0.1', port: 8443, ca, rejectUnauthorized: true, servername: '',
      checkServerIdentity: (_host, cert) => checkServerIdentity('192.168.10.50', cert),
    });
    const finish = result => { socket.destroy(); resolveResult(result); };
    socket.setTimeout(5000, () => finish({ ok: false, motivo: 'timeout' }));
    socket.once('error', error => finish({ ok: false, motivo: 'TLS o túnel no verificable',
      codigo: /^[A-Z0-9_]+$/.test(error.code ?? '') ? error.code : 'TLS_ERROR' }));
    socket.once('secureConnect', () => {
      const cert = new X509Certificate(socket.getPeerCertificate().raw);
      const fingerprint = new X509Certificate(ca).fingerprint256.replaceAll(':', '');
      const expected = env.WG_CA_SHA256?.replaceAll(':', '').toUpperCase();
      finish({
        ok: socket.authorized && !!cert.checkIP('192.168.10.50'),
        sanWgPrueba: !!cert.checkIP('192.168.10.50'),
        caHuellaConfirmada: expected ? fingerprint === expected : false,
        identidadHttpConsultada: false,
      });
    });
  });
}

export async function main() {
  for (const key of ['NODE_TLS_REJECT_UNAUTHORIZED', 'NODE_DEBUG', 'DEBUG']) {
    if (process.env[key]) throw new Error('Quitar variables de debug/TLS antes del diagnóstico');
  }
  const backend = resolve(process.env.WG_AUDIT_BACKEND_DIR || '../Back/api-we-tech-v2');
  const env = { ...parseEnv(readFileSync(resolve(backend, '.env'), 'utf8')), ...process.env };
  // Validar AMBOS destinos antes de abrir ninguna conexión.
  assertLocalDatabase(env, 'DB');
  assertLocalDatabase(env, 'BACK_DB');
  const requireBackend = createRequire(resolve(backend, 'package.json'));
  const mysql = requireBackend('mysql2/promise');
  const bases = [];
  for (const prefix of ['DB', 'BACK_DB']) bases.push(await databaseSnapshot(mysql, env, prefix));
  const result = {
    fecha: new Date().toISOString(), modo: 'SOLO_LECTURA',
    configuracion: publicConfiguration(env), bases, tlsTunel: await tlsSnapshot(env),
    reservaAutorizada: false, pagoAutorizado: false,
    nota: 'Perfil del archivo más overrides del proceso auditor; no demuestra la configuración de un Nest en ejecución. Sin GET /yo ni lectura de catálogo.',
  };
  console.log(JSON.stringify(result, null, 2));
  if (bases.some(b => !b.ok) || !result.tlsTunel.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => { console.error(JSON.stringify({ ok: false, motivo: 'Preflight bloqueado; revisar perfil local y dependencias sin imprimir secretos' })); process.exitCode = 1; });
}
