// Restaura el dump SOLO en un mysqld nuevo y privado. Nunca importa en 3306.
import { readFileSync, writeFileSync, mkdirSync, existsSync, createReadStream, statfsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { parseEnv } from 'node:util';
import { TARGET, DATABASES, snapshot } from './wg-mysql-local.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const backend = resolve(root, '../Back/api-we-tech-v2');
const plan = JSON.parse(readFileSync(join(root, 'docs/evidence/wg-mysql-local-plan-20261224.json'), 'utf8'));
const parent = 'C:\\wetech\\backups\\wg-local-20261224-e265aa9b';
const directory = join(parent, 'restore-check-20261224');
const data = join(directory, 'data');
const port = 13316;
const bin = 'C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin';
const mysql = createRequire(join(backend, 'package.json'))('mysql2/promise');
const digest = value => createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const safeIdentifier = value => { if (!/^[a-zA-Z0-9_-]+$/.test(value)) throw new Error('Identificador no permitido'); return '`' + value + '`'; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const childEnvironment = { ...process.env, MYSQL_PWD: '', MYSQL_TEST_LOGIN_FILE: join(directory, 'no-login-file.cnf') };

async function run(file, args, input = null) {
  return new Promise((resolveResult, reject) => {
    const child = spawn(file, args, { windowsHide: true, stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'], env: childEnvironment });
    child.stderr.resume(); // No volcar posibles filas del dump en errores.
    child.once('error', () => reject(new Error('No se pudo iniciar cliente/servidor temporal')));
    child.once('close', code => code === 0 ? resolveResult() : reject(new Error('Operación temporal fallida; detener sin migrar')));
    if (input) {
      const stream = createReadStream(input);
      stream.on('error', () => { child.kill(); reject(new Error('No se pudo leer el dump')); });
      child.stdin.on('error', () => {}); // El código de salida informa un rechazo del import.
      stream.pipe(child.stdin);
    }
  });
}

async function localTemporaryConnection() {
  const connection = await mysql.createConnection({ host: '127.0.0.1', port, user: 'root', password: '',
    multipleStatements: false, supportBigNumbers: true, bigNumberStrings: true, connectTimeout: 2000 });
  try {
    const [rows] = await connection.query('SELECT VERSION() version,@@port port,@@server_uuid uuid,@@datadir datadir');
    const identity = rows[0];
    const normalize = path => path.replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();
    if (connection.connection.stream.remoteAddress !== '127.0.0.1' || Number(identity.port) !== port ||
        identity.version !== TARGET.version || identity.uuid === TARGET.uuid || normalize(identity.datadir) !== normalize(data)) {
      throw new Error('La instancia temporal no coincide; no importar');
    }
    return { connection, identity };
  } catch (error) { await connection.end(); throw error; }
}

async function portAvailable() {
  return new Promise((resolveResult, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port, timeout: 1000 });
    socket.once('connect', () => { socket.destroy(); reject(new Error('Puerto temporal ocupado; no reutilizar servidor')); });
    socket.once('error', error => error.code === 'ECONNREFUSED' ? resolveResult() : reject(new Error('No se pudo comprobar puerto temporal')));
    socket.once('timeout', () => { socket.destroy(); reject(new Error('Timeout al comprobar puerto temporal')); });
  });
}

async function main() {
  if (plan.id !== 'wg-local-20261224-e265aa9b' || plan.backups?.path !== join(parent, 'ambas-bases.sql')) throw new Error('Backup fuera del plan autorizado');
  if (existsSync(directory)) throw new Error('Ya existe el directorio temporal; no reutilizar ni borrar automáticamente');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(plan.backups.path)) hash.update(chunk);
  if (hash.digest('hex') !== plan.backups.sha256) throw new Error('Backup con huella diferente');
  const space = statfsSync(parent);
  if (space.bavail * space.bsize < 4 * 1024 ** 3) throw new Error('Espacio insuficiente');
  for (const db of DATABASES) await snapshot(db); // revalida identidad local, solo lecturas
  await portAvailable();
  mkdirSync(directory); mkdirSync(data);
  console.log(json({ paso: 'inicializar_instancia_temporal', port, directorio: directory }));
  await run(join(bin, 'mysqld.exe'), ['--no-defaults', '--initialize-insecure', `--datadir=${data}`, `--log-error=${join(directory, 'initialize.log')}`]);
  const server = spawn(join(bin, 'mysqld.exe'), ['--no-defaults', `--datadir=${data}`, '--bind-address=127.0.0.1',
    `--port=${port}`, '--mysqlx=OFF', '--skip-log-bin', '--event-scheduler=OFF', '--skip-replica-start',
    '--innodb-buffer-pool-size=128M', `--log-error=${join(directory, 'server.log')}`],
  { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'], env: childEnvironment });
  const serverExit = new Promise(resolveResult => server.once('close', code => resolveResult(code)));
  let connection = null, identity = null, result = null;
  try {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (server.exitCode !== null) throw new Error('El servidor temporal terminó antes de estar disponible');
      try { const ready = await localTemporaryConnection(); connection = ready.connection; identity = ready.identity; break; }
      catch (error) {
        if (error.code !== 'ECONNREFUSED') throw error;
        await sleep(500);
      }
    }
    if (!connection) throw new Error('Servidor temporal no disponible');
    for (const db of DATABASES) await connection.query(`CREATE DATABASE ${safeIdentifier(db)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await connection.end(); connection = null;
    console.log(json({ paso: 'restaurar_dump', instanciaTemporal: identity, destinoOriginalIntacto: true }));
    await run(join(bin, 'mysql.exe'), ['--no-defaults', '--protocol=TCP', '--host=127.0.0.1', `--port=${port}`, '--user=root', '--password=',
      '--skip-reconnect', '--binary-mode', '--batch', '--default-character-set=utf8mb4'], plan.backups.path);
    ({ connection } = await localTemporaryConnection());
    const environment = parseEnv(readFileSync(join(backend, '.env'), 'utf8'));
    const restored = {};
    for (const [prefix, db] of [['DB',DATABASES[0]], ['BACK_DB',DATABASES[1]]]) {
      const source = await mysql.createConnection({ host: '127.0.0.1', port: TARGET.port, database: db,
        user: environment[`${prefix}_USERNAME`], password: environment[`${prefix}_PASSWORD`], supportBigNumbers: true, bigNumberStrings: true });
      try {
        // La conexión a 3306 es solo de lectura, nunca recibe el dump ni DDL.
        const [sourceIdentity] = await source.query('SELECT @@server_uuid uuid,@@port port');
        if (sourceIdentity[0].uuid !== TARGET.uuid || Number(sourceIdentity[0].port) !== TARGET.port || source.connection.stream.remoteAddress !== '127.0.0.1') throw new Error('Identidad origen cambió');
        await source.query('SET SESSION TRANSACTION READ ONLY');
        await connection.query(`USE ${safeIdentifier(db)}`);
        const [tables] = await connection.execute('SELECT TABLE_NAME name,TABLE_TYPE type FROM information_schema.TABLES WHERE TABLE_SCHEMA=? ORDER BY TABLE_NAME', [db]);
        if (tables.length !== Object.keys(plan.bases[db].objects).length) throw new Error('Inventario restaurado incompleto');
        const counts = {};
        for (const table of tables) {
          const baseline = plan.bases[db].objects[table.name];
          if (!baseline || baseline.type !== table.type) throw new Error('Objeto restaurado inesperado');
          const [create] = await connection.query(`SHOW CREATE TABLE ${safeIdentifier(table.name)}`);
          const ddl = Object.values(create[0])[1];
          if (digest(ddl.replace(/AUTO_INCREMENT=\d+/g, 'AUTO_INCREMENT=<preservado>')) !== baseline.sha256) throw new Error('DDL restaurado diferente');
          if (table.type === 'VIEW') continue; // Verificar su DDL, sin ejecutar lógica de la vista.
          const [actual] = await connection.query(`SELECT COUNT(*) n FROM ${safeIdentifier(table.name)}`);
          const [expected] = await source.query(`SELECT COUNT(*) n FROM ${safeIdentifier(table.name)}`);
          if (String(actual[0].n) !== String(expected[0].n)) throw new Error('Cantidad restaurada diferente');
          counts[table.name] = actual[0].n;
          if (['pedido','pedido_item','erp_outbox'].includes(table.name)) {
            const columns = plan.bases[db].columns.filter(c => c.tabla === table.name).map(c => c.nombre);
            const [rows] = await connection.query(`SELECT ${columns.map(safeIdentifier).join(',')} FROM ${safeIdentifier(table.name)} ORDER BY id`);
            const hash = createHash('sha256'); for (const row of rows) hash.update(JSON.stringify(row) + '\n');
            if (hash.digest('hex') !== plan.bases[db].data[table.name].sha256) throw new Error('Datos restaurados distintos');
          }
        }
        restored[db] = { objects: tables.length, schemasMatch: true, rowCountsMatch: true, counts };
      } finally { await source.end(); }
    }
    result = { plan: plan.id, fecha: new Date().toISOString(), backupSha256: plan.backups.sha256,
      restauracionCompleta: true, instanciaTemporal: identity, bases: restored, datosCriticosSha256Coinciden: true,
      instancia3306SoloLectura: true, directorioTemporalConservado: directory };
  } finally {
    if (connection) await connection.end();
    if (server.exitCode === null) {
      const shutdown = await localTemporaryConnection();
      try { await shutdown.connection.query('SHUTDOWN'); } finally { await shutdown.connection.end(); }
      const stopped = await Promise.race([serverExit, sleep(30000).then(() => null)]);
      if (stopped === null) { server.kill(); throw new Error('No se confirmó apagado temporal; detener'); }
    }
  }
  result.instanciaTemporalApagada = true;
  const evidence = join(root, 'docs/evidence/wg-mysql-restauracion-20261224.json');
  writeFileSync(evidence, json(result), { flag: 'wx' });
  console.log(json({ restauracionCompleta: true, instanciaTemporalApagada: true, objetos: DATABASES.map(db => ({ db, n: result.bases[db].objects })), evidencia: evidence }));
}

main().catch(error => {
  console.error(json({ ok: false, motivo: error.code || error.sql ? 'Restauración temporal fallida; no migrar' : error.message }));
  process.exitCode = 1;
});
