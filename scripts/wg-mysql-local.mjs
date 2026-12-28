// Preparación manual del laboratorio. Sin Nest, HTTP, scheduler ni synchronize.
import { readFileSync, writeFileSync, mkdirSync, existsSync, realpathSync, unlinkSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv, isDeepStrictEqual } from 'node:util';
import { createHash, randomUUID, randomInt } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BACKEND = resolve(ROOT, '../Back/api-we-tech-v2');
export const TARGET = Object.freeze({ host: '127.0.0.1', port: 3306, hostname: 'hachelon',
  uuid: '915c0e5e-6709-11f0-9792-bcfce7505c0e', version: '8.0.43',
  datadir: 'C:\\ProgramData\\MySQL\\MySQL Server 8.0\\Data\\' });
export const DATABASES = Object.freeze(['wetech-nac-v3', 'we_tech_back_v2']);
export const FILES = Object.freeze(['010-intento.sql', '020-pedido.sql', '030-cupo.sql', '040-pago.sql']);
const PLAN = join(ROOT, 'docs/evidence/wg-mysql-local-plan-20261224.json');
const PRIVATE_ROOT = 'C:\\wetech\\backups';
const DUMP = 'C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin\\mysqldump.exe';
const NEW_TABLES = ['checkout_wg_intento', 'checkout_wg_reserva_lab', 'checkout_wg_pago'];
const sha = value => createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const save = (path, value) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, json(value), { flag: 'wx' }); };
const fail = message => { throw new Error(message); };
const identifier = value => { if (!/^[a-zA-Z0-9_-]+$/.test(value)) fail('Identificador SQL no permitido'); return '`' + value + '`'; };

export function assertIdentity(identity, physical, database) {
  if (!DATABASES.includes(database) || identity.db !== database || physical !== '127.0.0.1' ||
      identity.hostname !== TARGET.hostname || Number(identity.port) !== TARGET.port || identity.uuid !== TARGET.uuid ||
      identity.version !== TARGET.version || identity.datadir !== TARGET.datadir) fail('Servidor/base física fuera del laboratorio autorizado');
  if (!identity.sqlMode.includes('STRICT_TRANS_TABLES') || Number(identity.fk) !== 1) fail('SQL mode o FK no seguros');
}

export function migrationStatements(sql) {
  const clean = sql.replace(/^\s*--.*$/gm, '').trim();
  const statements = clean.split(';').map(s => s.trim()).filter(Boolean);
  for (const statement of statements) {
    if (!/^(CREATE TABLE checkout_wg_(intento|reserva_lab|pago)\s*\(|ALTER TABLE (pedido|checkout_wg_intento)\s)/.test(statement) ||
        /\b(DATABASE|TRIGGER|PROCEDURE|GRANT|INSERT|UPDATE\s+pedido|DELETE\s+FROM|DROP|RENAME)\b/i.test(statement)) {
      fail('DDL fuera del alcance revisado');
    }
  }
  return statements;
}

function configuration() {
  // Nunca admite override de destino desde argv ni variables del proceso.
  const env = parseEnv(readFileSync(join(BACKEND, '.env'), 'utf8'));
  for (const [prefix, db] of [['DB', DATABASES[0]], ['BACK_DB', DATABASES[1]]]) {
    if (!['127.0.0.1', 'localhost'].includes(env[`${prefix}_HOST`]) ||
        String(env[`${prefix}_PORT`] || 3306) !== '3306' || env[`${prefix}_NAME`] !== db) fail('Perfil fuera del laboratorio confirmado');
  }
  for (const flag of ['WG_API_ACTIVA', 'WG_DESPACHO_ACTIVO', 'CHECKOUT_WG_RESERVAS_PRUEBA_ACTIVAS']) {
    if ([env[flag], process.env[flag]].some(v => v && v !== 'false')) fail('Cerrar flags de escrituras WG antes de operar');
  }
  for (const key of ['NODE_DEBUG', 'DEBUG', 'MYSQL_PWD']) if (process.env[key]) fail('Quitar debug/credenciales MySQL del entorno');
  return env;
}

async function connect(database, readOnly = true) {
  const env = configuration();
  const prefix = database === DATABASES[0] ? 'DB' : database === DATABASES[1] ? 'BACK_DB' : fail('Base no permitida');
  const mysql = createRequire(join(BACKEND, 'package.json'))('mysql2/promise');
  const connection = await mysql.createConnection({
    host: TARGET.host, port: TARGET.port, database,
    user: env[`${prefix}_USERNAME`], password: env[`${prefix}_PASSWORD`],
    connectTimeout: 4000, multipleStatements: false, supportBigNumbers: true, bigNumberStrings: true,
  });
  try {
    const [rows] = await connection.query('SELECT DATABASE() db,VERSION() version,@@hostname hostname,@@port port,@@server_uuid uuid,@@datadir datadir,@@sql_mode sqlMode,@@foreign_key_checks fk');
    assertIdentity(rows[0], connection.connection.stream.remoteAddress, database);
    if (readOnly) await connection.query('SET SESSION TRANSACTION READ ONLY');
    return connection;
  } catch (error) { await connection.end(); throw error; }
}

async function independence(connection) {
  for (const query of ['SHOW REPLICA STATUS', 'SHOW REPLICAS', 'SELECT * FROM mysql.servers']) {
    const [rows] = await connection.query(query);
    if (rows.length) fail('Replicación o servidores federados presentes; detener');
  }
  const [rows] = await connection.query("SELECT COUNT(*) n FROM information_schema.PROCESSLIST WHERE ID<>CONNECTION_ID() AND COMMAND<>'Daemon'");
  if (Number(rows[0].n) !== 0) fail('Hay otras sesiones MySQL: cerrar aplicaciones antes del respaldo/migración');
}

async function digestRows(connection, table, columns, order = ['id']) {
  const [rows] = await connection.query(`SELECT ${columns.map(identifier).join(',')} FROM ${identifier(table)} ORDER BY ${order.map(identifier).join(',')}`);
  const digest = createHash('sha256');
  for (const row of rows) digest.update(JSON.stringify(row) + '\n');
  return { count: rows.length, sha256: digest.digest('hex') };
}

export async function snapshot(database) {
  const connection = await connect(database);
  try {
    await independence(connection);
    await connection.beginTransaction();
    const [identity] = await connection.query('SELECT DATABASE() db, VERSION() version, @@hostname hostname, @@port port, @@server_uuid uuid, @@datadir datadir');
    const [tables] = await connection.query('SELECT TABLE_NAME name, ENGINE engine, TABLE_TYPE type FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME');
    const objects = {};
    for (const table of tables) {
      if (table.type === 'BASE TABLE' && table.engine !== 'InnoDB') fail('Tabla no InnoDB: respaldo transaccional insuficiente');
      const [create] = await connection.query(`SHOW CREATE TABLE ${identifier(table.name)}`);
      const ddl = Object.values(create[0])[1];
      objects[table.name] = { ...table, sha256: sha(ddl.replace(/AUTO_INCREMENT=\d+/g, 'AUTO_INCREMENT=<preservado>')) };
      if (['pedido', 'pedido_item', 'erp_outbox', ...NEW_TABLES].includes(table.name)) objects[table.name].ddl = ddl;
    }
    const [extra] = await connection.query('SELECT (SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()) triggers,(SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA=DATABASE()) events,(SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=DATABASE()) routines');
    if (Object.values(extra[0]).some(n => Number(n) !== 0)) fail('Objetos activos inesperados: revisar antes de continuar');
    const [columns] = await connection.query('SELECT TABLE_NAME tabla,COLUMN_NAME nombre,COLUMN_TYPE tipo,IS_NULLABLE nulo,COLUMN_DEFAULT defecto,COLLATION_NAME collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION');
    const [indexes] = await connection.query('SELECT TABLE_NAME tabla,INDEX_NAME nombre,NON_UNIQUE noUnico,SEQ_IN_INDEX orden,COLUMN_NAME columna FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX');
    const [constraints] = await connection.query('SELECT tc.TABLE_NAME tabla,tc.CONSTRAINT_NAME nombre,tc.CONSTRAINT_TYPE tipo,tc.ENFORCED enforced,kcu.COLUMN_NAME columna,kcu.REFERENCED_TABLE_NAME refTabla,kcu.REFERENCED_COLUMN_NAME refColumna FROM information_schema.TABLE_CONSTRAINTS tc LEFT JOIN information_schema.KEY_COLUMN_USAGE kcu ON kcu.CONSTRAINT_SCHEMA=tc.CONSTRAINT_SCHEMA AND kcu.TABLE_NAME=tc.TABLE_NAME AND kcu.CONSTRAINT_NAME=tc.CONSTRAINT_NAME WHERE tc.CONSTRAINT_SCHEMA=DATABASE() ORDER BY tc.TABLE_NAME,tc.CONSTRAINT_NAME,kcu.ORDINAL_POSITION');
    const data = {};
    for (const table of ['pedido', 'pedido_item', 'erp_outbox']) {
      if (objects[table]) data[table] = await digestRows(connection, table, columns.filter(c => c.tabla === table && c.nombre !== 'total_wg_centavos').map(c => c.nombre));
    }
    let pedido = null;
    if (objects.pedido) {
      const [rows] = await connection.query("SELECT COUNT(*) n,COALESCE(SUM(erp_camino='WG'),0) wg,COALESCE(SUM(total IS NULL),0) totalNull,SUM(total) sumaTotal,COALESCE(SUM(total<>TRUNCATE(total,0)),0) fraccionarios FROM pedido");
      pedido = rows[0];
    }
    await connection.rollback();
    return { identity: identity[0], physical: '127.0.0.1', objects, columns, indexes, constraints, data, pedido, activeObjects: extra[0] };
  } finally { await connection.end(); }
}

function migrations() {
  return FILES.map(file => {
    const sql = readFileSync(join(ROOT, 'scripts/wg-mysql-local', file), 'utf8');
    return { file, sha256: sha(sql), statements: migrationStatements(sql).length };
  });
}

function requireBaseline(back) {
  if (NEW_TABLES.some(t => back.objects[t]) || back.columns.some(c => c.tabla === 'pedido' && c.nombre === 'total_wg_centavos')) fail('Hay una preparación parcial/existente; no reaplicar automáticamente');
  const total = back.columns.find(c => c.tabla === 'pedido' && c.nombre === 'total');
  if (total?.tipo !== 'decimal(10,2)' || total.nulo !== 'NO' || total.defecto !== null ||
      back.pedido.wg !== '0' && back.pedido.wg !== 0 || back.pedido.totalNull !== '0' && back.pedido.totalNull !== 0) fail('pedido fuera de las precondiciones revisadas');
  for (const table of ['pedido', 'erp_outbox']) {
    if (back.columns.find(c => c.tabla === table && c.nombre === 'id')?.tipo !== 'int') fail('Tipo de PK incompatible con FK V5');
  }
  for (const field of ['pedido_id', 'erp_camino']) {
    if (back.columns.find(c => c.tabla === 'erp_outbox' && c.nombre === field)?.nulo !== 'YES') fail('Falta migración outbox de revisión');
  }
  if (back.columns.find(c => c.tabla === 'erp_outbox' && c.nombre === 'accion')?.tipo !== 'varchar(14)' ||
      !back.columns.some(c => c.tabla === 'pedido' && c.nombre === 'consumidor_hash')) fail('Faltan columnas prerrequisito');
}

async function audit() {
  if (existsSync(PLAN)) fail('Ya existe un plan; conservarlo. No sobrescribir la evidencia inicial');
  const bases = {};
  for (const db of DATABASES) bases[db] = await snapshot(db);
  requireBaseline(bases[DATABASES[1]]);
  const plan = { id: 'wg-local-20261224-' + randomUUID().slice(0, 8), createdAt: new Date().toISOString(),
    estado: 'PENDIENTE_AUTORIZACION', target: TARGET, bases, migrations: migrations(), backups: null };
  save(PLAN, plan);
  console.log(json({ plan: PLAN, id: plan.id, estado: plan.estado, tablas: DATABASES.map(db => ({ db, count: Object.keys(bases[db].objects).length })), pedido: bases[DATABASES[1]].pedido }));
}

function loadPlan() {
  const plan = JSON.parse(readFileSync(PLAN, 'utf8'));
  if (!/^wg-local-20261224-[a-f0-9]{8}$/.test(plan.id)) fail('Identificador de plan inválido');
  if (!isDeepStrictEqual(plan.target, TARGET) || !isDeepStrictEqual(plan.migrations, migrations())) fail('Identidad/DDL cambiaron desde el plan; detener');
  return plan;
}

function optionValue(value) {
  if (typeof value !== 'string' || /[\r\n\0]/.test(value)) fail('Credencial inválida para option file');
  return '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
}

function hashFile(path) {
  const digest = createHash('sha256'); const fd = openSync(path, 'r'); const buffer = Buffer.alloc(1024 * 1024);
  try { let length; while ((length = readSync(fd, buffer, 0, buffer.length, null))) digest.update(buffer.subarray(0, length)); }
  finally { closeSync(fd); }
  return digest.digest('hex');
}

async function dumpInventory(path, bases) {
  const observed = Object.fromEntries(DATABASES.map(db => [db, new Set()]));
  let database = null;
  const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  for await (const line of lines) {
    const current = /^-- Current Database: `([^`]+)`/.exec(line);
    if (current) { database = current[1]; if (!DATABASES.includes(database)) fail('Dump con otra base'); }
    const table = /^-- Table structure for table `([^`]+)`/.exec(line);
    const view = /^-- Final view structure for view `([^`]+)`/.exec(line);
    if (table || view) {
      if (!database) fail('Objeto sin base identificada en dump');
      observed[database].add((table || view)[1]);
    }
  }
  const result = {};
  for (const db of DATABASES) {
    const expected = Object.keys(bases[db].objects).sort();
    if (!isDeepStrictEqual([...observed[db]].sort(), expected)) fail('Inventario del dump incompleto');
    result[db] = expected.length;
  }
  return result;
}

function secureDirectory(path) {
  mkdirSync(PRIVATE_ROOT, { recursive: true });
  if (realpathSync(PRIVATE_ROOT).toLowerCase() !== PRIVATE_ROOT.toLowerCase()) fail('Directorio de backups redirigido');
  mkdirSync(path); // No sobrescribir backups ni reutilizar directorio.
  const sid = /S-1-5-[0-9-]+/.exec(execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }))?.[0];
  if (!sid) fail('No se pudo identificar al propietario Windows');
  execFileSync('icacls.exe', [path, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F'], { stdio: 'pipe', windowsHide: true });
}

async function backup() {
  const plan = loadPlan();
  if (plan.backups) fail('Ya hay backup asociado: conservarlo');
  for (const db of DATABASES) {
    const current = await snapshot(db);
    if (!isDeepStrictEqual(current, plan.bases[db])) fail('La base cambió desde la auditoría; detener y revisar');
  }
  const dir = join(PRIVATE_ROOT, plan.id);
  secureDirectory(dir);
  const env = configuration();
  const options = join(dir, 'mysql-private.cnf');
  const destination = join(dir, 'ambas-bases.sql');
  // Credenciales solo en archivo privado efímero; nunca argv, logs o Git.
  writeFileSync(options, `[client]\nuser=${optionValue(env.BACK_DB_USERNAME)}\npassword=${optionValue(env.BACK_DB_PASSWORD)}\n`, { flag: 'wx' });
  try {
    const args = [`--defaults-file=${options}`, '--protocol=TCP', '--host=127.0.0.1', '--port=3306',
      '--single-transaction', '--skip-lock-tables', '--quick', '--routines', '--events', '--triggers',
      '--hex-blob', '--no-tablespaces', '--set-gtid-purged=OFF', '--column-statistics=0',
      '--default-character-set=utf8mb4', '--no-create-db', `--result-file=${destination}`, '--databases', ...DATABASES];
    await new Promise((resolveResult, reject) => {
      const child = spawn(DUMP, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, MYSQL_PWD: '' } });
      // Drena stderr, sin mostrarlo: puede incluir información privada.
      child.stderr.resume();
      child.once('error', () => reject(new Error('No se pudo ejecutar mysqldump')));
      child.once('exit', code => code === 0 ? resolveResult() : reject(new Error('mysqldump falló; backup parcial no válido')));
    });
  } finally { unlinkSync(options); }
  const size = statSync(destination).size;
  const fd = openSync(destination, 'r');
  const tail = Buffer.alloc(Math.min(4096, size));
  try { readSync(fd, tail, 0, tail.length, size - tail.length); } finally { closeSync(fd); }
  if (size < 1000 || !tail.toString().includes('-- Dump completed on')) fail('Dump incompleto');
  const inventory = await dumpInventory(destination, plan.bases);
  for (const db of DATABASES) {
    if (!isDeepStrictEqual(await snapshot(db), plan.bases[db])) fail('Las bases cambiaron durante el respaldo; revisar antes de migrar');
  }
  const record = { path: destination, sha256: hashFile(destination), bytes: size, databases: DATABASES,
    createdAt: new Date().toISOString(), logicalBackupComplete: true, inventory, restoreTested: false,
    options: ['single-transaction', 'routines', 'events', 'triggers', 'hex-blob', 'no-tablespaces', 'set-gtid-purged=OFF', 'no-create-db'] };
  save(join(dir, 'manifest.json'), record);
  plan.backups = record;
  writeFileSync(PLAN, json(plan));
  console.log(json({ backup: record, estado: 'PENDIENTE_AUTORIZACION', migracionesEjecutadas: 0 }));
}

async function checkBackup() {
  const plan = loadPlan();
  const record = plan.backups;
  if (!record?.logicalBackupComplete || record.path !== join(PRIVATE_ROOT, plan.id, 'ambas-bases.sql') ||
      hashFile(record.path) !== record.sha256) fail('Backup ausente o huella diferente');
  const inventory = await dumpInventory(record.path, plan.bases);
  const restorePath = join(ROOT, 'docs/evidence/wg-mysql-restauracion-20261224.json');
  const restore = existsSync(restorePath) ? JSON.parse(readFileSync(restorePath, 'utf8')) : null;
  const result = { fecha: new Date().toISOString(), backupIntegro: true, inventory, bytes: record.bytes, sha256: record.sha256,
    restauracionEnsayada: restore?.backupSha256 === record.sha256 && restore?.restauracionCompleta === true && restore?.instanciaTemporalApagada === true };
  const evidence = join(ROOT, 'docs/evidence/wg-mysql-backup-verificacion-20261224.json');
  if (!existsSync(evidence)) save(evidence, result);
  console.log(json(result));
}

function requireApproval(plan, args) {
  if (args[0] !== '--approve' || args[1] !== plan.id || args.length !== 2) fail('Requiere autorización expresa del plan y --approve <id>');
  const record = plan.backups;
  if (!record?.logicalBackupComplete || record.path !== join(PRIVATE_ROOT, plan.id, 'ambas-bases.sql') ||
      hashFile(record.path) !== record.sha256) fail('Backup ausente o huella diferente');
}

async function apply(args) {
  const plan = loadPlan(); requireApproval(plan, args);
  for (const db of DATABASES) if (!isDeepStrictEqual(await snapshot(db), plan.bases[db])) fail('Esquema/datos cambiaron: no reejecutar ni continuar una aplicación parcial');
  const connection = await connect(DATABASES[1], false);
  const journal = join(dirname(plan.backups.path), 'apply-journal.json');
  if (existsSync(journal)) { await connection.end(); fail('Existe diario de aplicación: inspeccionar antes de continuar'); }
  const result = { plan: plan.id, startedAt: new Date().toISOString(), completed: [], estado: 'EN_CURSO' };
  save(journal, result);
  try {
    await independence(connection);
    await connection.query('SET SESSION lock_wait_timeout=5');
    for (const file of FILES) {
      const statements = migrationStatements(readFileSync(join(ROOT, 'scripts/wg-mysql-local', file), 'utf8'));
      for (let i = 0; i < statements.length; i++) {
        const startedAt = new Date().toISOString();
        result.current = { file, statement: i + 1, sha256: sha(statements[i]), startedAt };
        writeFileSync(journal, json(result));
        const [response] = await connection.query(statements[i]); // DDL confirma implícitamente; nunca reintentar.
        result.completed.push({ ...result.current, finishedAt: new Date().toISOString(),
          affectedRows: response.affectedRows, warnings: response.warningStatus, resultado: 'OK' });
        result.current = null;
        writeFileSync(journal, json(result));
      }
    }
    result.estado = 'APLICADO';
  } catch (error) {
    result.estado = 'DETENIDO_REVISAR';
    result.error = { errno: error.errno ?? null, code: error.code ?? null };
    throw error;
  }
  finally { writeFileSync(journal, json(result)); await connection.end(); }
  await verify();
}

/** `cupo: false`: el checkout sandbox no usa checkout_wg_reserva_lab (reserva unica del ensayo anterior). */
export function validatePrepared(back, { cupo = true } = {}) {
  const omitida = name => !cupo && /reserva_lab/.test(name);
  const expectedColumns = {
    checkout_wg_intento: ['id','ambito_hash','clave_hash','solicitud_hash','external_id','estado','solicitud','cotizacion','total_centavos','reserva','pago','error','creado_ms','actualizado_ms','pedido_id'],
    checkout_wg_reserva_lab: ['autorizacion','intento_id','external_id','creado_ms'],
    checkout_wg_pago: ['id','clave_operacion','clave_referencia','conflicto_con','intento_id','pedido_id','outbox_id','external_id','importe_centavos','evidencia','estado','recibido_wg','ultimo_http','ultimo_motivo','creado_ms','actualizado_ms'],
  };
  for (const [table, names] of Object.entries(expectedColumns)) {
    if (omitida(table)) continue;
    if (back.objects[table]?.engine !== 'InnoDB' || !isDeepStrictEqual(back.columns.filter(c => c.tabla === table).map(c => c.nombre).sort(), [...names].sort())) fail(`Columnas/motor incompatibles: ${table}`);
  }
  // Contrastar tipos, nullability y collation de CADA columna creada con el DDL revisado.
  for (const file of ['010-intento.sql', ...(cupo ? ['030-cupo.sql'] : []), '040-pago.sql']) {
    const sql = readFileSync(join(ROOT, 'scripts/wg-mysql-local', file), 'utf8');
    const table = /CREATE TABLE (\w+)/.exec(sql)[1];
    for (const line of sql.split('\n')) {
      const match = /^  ([a-z_]+) (CHAR\(\d+\)|VARCHAR\(\d+\)|DECIMAL\(\d+,\d+\)|BIGINT UNSIGNED|INT|JSON|BOOLEAN)\s+(.*)$/i.exec(line);
      if (!match) continue;
      const [, name, sourceType, rest] = match;
      const type = sourceType.toUpperCase() === 'BOOLEAN' ? 'tinyint(1)' : sourceType.toLowerCase();
      const actual = back.columns.find(c => c.tabla === table && c.nombre === name);
      if (actual?.tipo !== type || actual.nulo !== (/NOT NULL/.test(rest) ? 'NO' : 'YES') ||
          /COLLATE ascii_bin/.test(rest) && actual.collation !== 'ascii_bin') fail(`Columna incompatible: ${table}.${name}`);
    }
  }
  for (const [table, name, type, nullable] of [
    ['pedido','total','decimal(10,2)','YES'], ['pedido','total_wg_centavos','decimal(32,0)','YES'],
    ['checkout_wg_intento','total_centavos','decimal(32,0)','NO'], ['checkout_wg_pago','importe_centavos','decimal(32,0)','NO'],
  ]) {
    const column = back.columns.find(c => c.tabla === table && c.nombre === name);
    if (column?.tipo !== type || column.nulo !== nullable) fail(`Tipo monetario incompatible: ${table}.${name}`);
  }
  const expectedIndexes = {
    checkout_wg_intento: { PRIMARY:'id',uq_checkout_wg_clave:'clave_hash',uq_checkout_wg_external:'external_id',uq_checkout_wg_pedido:'pedido_id' },
    checkout_wg_reserva_lab: { PRIMARY:'autorizacion',uq_reserva_lab_intento:'intento_id',uq_reserva_lab_external:'external_id' },
    checkout_wg_pago: { PRIMARY:'id',uq_checkout_pago_operacion:'clave_operacion',uq_checkout_pago_referencia:'clave_referencia',uq_checkout_pago_outbox:'outbox_id' },
  };
  for (const [table, indexes] of Object.entries(expectedIndexes)) for (const [name, column] of Object.entries(indexes)) {
    if (omitida(table)) continue;
    const index = back.indexes.filter(i => i.tabla === table && i.nombre === name);
    if (index.length !== 1 || index[0].noUnico !== 0 || index[0].columna !== column) fail(`UNIQUE faltante: ${name}`);
  }
  for (const [name, column] of Object.entries({ idx_checkout_pago_intento:'intento_id',idx_checkout_pago_pedido:'pedido_id',
    idx_checkout_pago_external:'external_id',idx_checkout_pago_estado:'estado',idx_checkout_pago_conflicto:'conflicto_con' })) {
    if (!back.indexes.some(i => i.tabla === 'checkout_wg_pago' && i.nombre === name && i.columna === column && Number(i.noUnico) === 1)) fail(`Índice V5 faltante: ${name}`);
  }
  const references = {
    fk_checkout_wg_pedido: ['pedido_id','pedido','id'], fk_reserva_lab_intento: ['intento_id','checkout_wg_intento','id'],
    fk_checkout_pago_intento: ['intento_id','checkout_wg_intento','id'], fk_checkout_pago_pedido: ['pedido_id','pedido','id'],
    fk_checkout_pago_outbox: ['outbox_id','erp_outbox','id'], fk_checkout_pago_conflicto: ['conflicto_con','checkout_wg_pago','id'],
  };
  for (const [name, [column, table, ref]] of Object.entries(references)) {
    if (omitida(name)) continue;
    if (!back.constraints.some(c => c.nombre === name && c.tipo === 'FOREIGN KEY' && c.columna === column && c.refTabla === table && c.refColumna === ref)) fail(`FK incompatible: ${name}`);
  }
  for (const name of ['ck_checkout_wg_estado','ck_checkout_wg_importe','ck_checkout_wg_test','ck_pedido_importe_por_camino',
    'ck_reserva_lab_autorizacion','ck_reserva_lab_test','ck_checkout_pago_importe','ck_checkout_pago_estado','ck_checkout_pago_conflicto']) {
    if (omitida(name)) continue;
    if (!back.constraints.some(c => c.nombre === name && c.tipo === 'CHECK' && c.enforced === 'YES')) fail(`CHECK faltante: ${name}`);
  }
}

async function verify() {
  const plan = loadPlan();
  const erp = await snapshot(DATABASES[0]);
  if (!isDeepStrictEqual(erp, plan.bases[DATABASES[0]])) fail('Cambió ERP: revisar');
  const back = await snapshot(DATABASES[1]);
  validatePrepared(back);
  if (!isDeepStrictEqual(back.data, plan.bases[DATABASES[1]].data)) fail('Cambió algún dato previo en pedido/items/outbox');
  for (const [table, object] of Object.entries(plan.bases[DATABASES[1]].objects)) {
    if (table !== 'pedido' && back.objects[table]?.sha256 !== object.sha256) fail(`Cambió tabla fuera de alcance: ${table}`);
  }
  const connection = await connect(DATABASES[1]);
  try {
    for (const table of NEW_TABLES) {
      const [rows] = await connection.query(`SELECT COUNT(*) n FROM ${identifier(table)}`);
      if (Number(rows[0].n) !== 0) fail('Hay evidencia en tablas nuevas; no es una preparación vacía');
    }
  } finally { await connection.end(); }
  const fullEvidence = join(ROOT, 'docs/evidence/wg-mysql-datos-back-antes-20261224.json');
  if (existsSync(fullEvidence) && !isDeepStrictEqual(await fullBackData(plan), JSON.parse(readFileSync(fullEvidence, 'utf8')).tablas)) fail('Cambió algún dato original de las 18 tablas back');
  console.log(json({ preparado: true, datosPreviosIntactos: true, erpIntacto: true, reservas: false, pagos: false }));
  return back;
}

async function fullBackData(plan) {
  const connection = await connect(DATABASES[1]);
  try {
    await independence(connection);
    await connection.beginTransaction();
    const baseline = plan.bases[DATABASES[1]], result = {};
    for (const table of Object.keys(baseline.objects)) {
      const columns = baseline.columns.filter(c => c.tabla === table).map(c => c.nombre);
      const primary = baseline.indexes.filter(i => i.tabla === table && i.nombre === 'PRIMARY').sort((a,b) => a.orden - b.orden).map(i => i.columna);
      if (!primary.length) fail('Tabla sin PK; detener comparación de datos');
      result[table] = await digestRows(connection, table, columns, primary);
    }
    await connection.rollback();
    return result;
  } finally { await connection.end(); }
}

async function captureBefore() {
  const plan = loadPlan();
  const result = { fecha: new Date().toISOString(), plan: plan.id, tablas: await fullBackData(plan) };
  save(join(ROOT, 'docs/evidence/wg-mysql-datos-back-antes-20261224.json'), result);
  console.log(json({ tablasRegistradas: Object.keys(result.tablas).length, datosPersonalesEnSalida: false }));
}

async function report() {
  const plan = loadPlan();
  const journal = JSON.parse(readFileSync(join(dirname(plan.backups.path), 'apply-journal.json'), 'utf8'));
  if (journal.estado !== 'APLICADO' || journal.completed.length !== 5) fail('Diario sin aplicación completa');
  const back = await verify();
  const original = plan.bases[DATABASES[1]];
  const preserved = original.indexes.filter(i => i.tabla === 'pedido').every(i => back.indexes.some(actual => isDeepStrictEqual(actual, i))) &&
    original.constraints.filter(c => c.tabla === 'pedido').every(c => back.constraints.some(actual => isDeepStrictEqual(actual, c)));
  if (!preserved) fail('Cambió algún índice o constraint previo de pedido');
  const allData = await fullBackData(plan);
  const connection = await connect(DATABASES[1]);
  const counts = {}, autoIncrement = {}, foreignKeys = [];
  try {
    for (const table of NEW_TABLES) {
      const [rows] = await connection.query(`SELECT COUNT(*) n FROM ${identifier(table)}`);
      counts[table] = rows[0].n;
    }
    const [keys] = await connection.query("SELECT TABLE_NAME tabla,CONSTRAINT_NAME nombre,REFERENCED_TABLE_NAME referencia,UPDATE_RULE alActualizar,DELETE_RULE alEliminar FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME IN ('checkout_wg_intento','checkout_wg_reserva_lab','checkout_wg_pago') ORDER BY TABLE_NAME,CONSTRAINT_NAME");
    foreignKeys.push(...keys);
    const [sequences] = await connection.query("SELECT TABLE_NAME tabla,AUTO_INCREMENT siguiente FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('pedido','erp_outbox') ORDER BY TABLE_NAME");
    for (const row of sequences) {
      const prior = /AUTO_INCREMENT=(\d+)/.exec(original.objects[row.tabla].ddl)?.[1] ?? '1';
      if (String(row.siguiente) !== prior) fail('Se alteró una secuencia AUTO_INCREMENT');
      autoIncrement[row.tabla] = { antes: prior, despues: String(row.siguiente) };
    }
  } finally { await connection.end(); }
  const indexes = back.indexes.filter(i => NEW_TABLES.includes(i.tabla));
  const constraints = back.constraints.filter(c => NEW_TABLES.includes(c.tabla) || c.nombre === 'ck_pedido_importe_por_camino');
  const result = { fecha: new Date().toISOString(), plan: plan.id, estado: 'APLICADO_Y_VERIFICADO',
    identity: back.identity, physical: back.physical, journal,
    tablasOriginales: Object.keys(original.objects).length, tablasFinales: Object.keys(back.objects).length,
    datosOriginales18TablasIntactos: true, datos: allData, tablasNuevasVacias: counts,
    importePedido: back.columns.filter(c => c.tabla === 'pedido' && ['total','total_wg_centavos'].includes(c.nombre)),
    indicesYRestriccionesPedidoPreviosConservados: preserved, autoIncrement,
    indexes, constraints, foreignKeys,
    resumen: { primaryKeys: indexes.filter(i => i.nombre === 'PRIMARY').length,
      uniqueKeys: indexes.filter(i => i.nombre !== 'PRIMARY' && i.noUnico === 0).length,
      indicesSecundariosV5: indexes.filter(i => i.tabla === 'checkout_wg_pago' && i.noUnico === 1).length,
      foreignKeys: foreignKeys.length, checksEnforced: constraints.filter(c => c.tipo === 'CHECK' && c.enforced === 'YES').length },
    erpEsquemaIntacto: true, erpSinEscrituras: true, escriturasExternas: false,
    modificacionesSQLRespectoPlan: false };
  save(join(ROOT, 'docs/evidence/wg-mysql-resultado-20261224.json'), result);
  let sqlEvidence = '-- EVIDENCIA: cinco DDL aplicados, no reejecutar. Plan ' + plan.id + '\n\n';
  for (const file of FILES) {
    const statements = migrationStatements(readFileSync(join(ROOT, 'scripts/wg-mysql-local', file), 'utf8'));
    for (let i = 0; i < statements.length; i++) {
      const entry = journal.completed.find(c => c.file === file && c.statement === i + 1);
      if (!entry || entry.sha256 !== sha(statements[i])) fail('DDL difiere del diario de ejecución');
      sqlEvidence += `-- ${file}, sentencia ${i + 1}: ${entry.resultado}, warnings=${entry.warnings}\n${statements[i]};\n\n`;
    }
  }
  writeFileSync(join(ROOT, 'docs/evidence/wg-mysql-ddl-aplicado-20261224.sql'), sqlEvidence, { flag: 'wx' });
  console.log(json({ estado: result.estado, resumen: result.resumen, originalesIntactos: true, tablasNuevasVacias: counts, autoIncrement }));
}

async function recheck() {
  const plan = loadPlan();
  const result = { fecha: new Date().toISOString(), plan: plan.id, bases: {} };
  for (const db of DATABASES) {
    const current = await snapshot(db);
    if (!isDeepStrictEqual(current, plan.bases[db])) fail('La identidad, esquema o datos difieren del plan; no aplicar');
    result.bases[db] = { identity: current.identity, physical: current.physical, esquemaYDatosCoinciden: true, data: current.data };
  }
  const destination = join(ROOT, 'docs/evidence/wg-mysql-recheck-autorizado-20261224.json');
  save(destination, result);
  console.log(json(result));
}

async function integration(args) {
  const plan = loadPlan(); requireApproval(plan, args);
  await verify();
  const connection = await connect(DATABASES[1], false);
  const id = -randomInt(1000000000, 2000000000), uuid = randomUUID(), token = randomUUID().replaceAll('-', '');
  const external = 'test-' + token, hash = sha(token), cents = '900719925474099399';
  let assertions = 0;
  const checks = [];
  const expectError = async (query, params, errno) => {
    try { await connection.execute(query, params); } catch (error) {
      if (error.errno === errno) { assertions++; checks.push({ sql: query, errorEsperado: errno, resultado: 'OK' }); return; }
      throw error;
    }
    fail('La restricción no rechazó el dato inválido');
  };
  try {
    await independence(connection);
    await connection.beginTransaction();
    await connection.execute("INSERT INTO pedido (id,cliente_cuit,cliente_nombre,external_id,total,total_wg_centavos,erp_camino) VALUES (?,'0','SQL laboratorio',?,NULL,?,'WG')", [id, external, cents]);
    await connection.execute("INSERT INTO checkout_wg_intento (id,ambito_hash,clave_hash,solicitud_hash,external_id,estado,solicitud,cotizacion,total_centavos,creado_ms,actualizado_ms,pedido_id) VALUES (?,?,?,?,?,'COTIZADO',JSON_OBJECT(),JSON_OBJECT(),?,1,1,?)", [uuid,hash,hash,hash,external,cents,id]);
    await connection.execute('INSERT INTO checkout_wg_reserva_lab (autorizacion,intento_id,external_id,creado_ms) VALUES (?,?,?,1)', ['lab-sql-' + token,uuid,external]);
    await connection.execute("INSERT INTO erp_outbox (id,pedido_id,external_id,erp_camino,tipo,clave,hash_payload,payload,estado,accion,proximo_intento,creado) VALUES (?, ?, ?, 'WG','COBRO',?,?,'{}','REVISION','V5_VERIFICAR',NOW(),NOW())", [id,id,external,hash,hash]);
    const paymentSQL = "INSERT INTO checkout_wg_pago (id,clave_operacion,clave_referencia,intento_id,pedido_id,outbox_id,external_id,importe_centavos,evidencia,estado,creado_ms,actualizado_ms) VALUES (?,?,?,?,?,?,?,?,JSON_OBJECT(),'REVISION',1,1)";
    await connection.execute(paymentSQL, [hash,hash,hash,uuid,id,id,external,cents]);
    const [exact] = await connection.execute('SELECT total_wg_centavos FROM pedido WHERE id=?', [id]);
    if (exact[0].total_wg_centavos !== cents) fail('Se perdió precisión monetaria'); assertions++;
    checks.push({ prueba: 'Centavos exactos superiores a Number.MAX_SAFE_INTEGER', resultado: 'OK' });
    await expectError('UPDATE pedido SET total=1 WHERE id=?', [id], 3819);
    await expectError('UPDATE checkout_wg_intento SET total_centavos=0 WHERE id=?', [uuid], 3819);
    await expectError("UPDATE checkout_wg_intento SET estado='INVALIDO' WHERE id=?", [uuid], 3819);
    await expectError('UPDATE checkout_wg_pago SET intento_id=? WHERE id=?', [randomUUID(),hash], 1452);
    await expectError(paymentSQL, [sha(hash),hash,sha('otra-ref'),uuid,id,null,external,cents], 1062);
    await expectError(paymentSQL, [sha('otro-id'),sha('otra-op'),hash,uuid,id,null,external,cents], 1062);
    await expectError('INSERT INTO checkout_wg_reserva_lab (autorizacion,intento_id,external_id,creado_ms) VALUES (?,?,?,1)', ['lab-sql-' + token,uuid,external], 1062);
    await expectError('DELETE FROM pedido WHERE id=?', [id], 1451);
    await connection.execute("UPDATE pedido SET erp_camino='NG',total='10.01',total_wg_centavos=NULL WHERE id=?", [id]);
    const [decimal] = await connection.execute('SELECT total FROM pedido WHERE id=?', [id]);
    if (decimal[0].total !== '10.01') fail('Se perdieron centavos NG'); assertions++;
    checks.push({ prueba: 'Decimal NG conserva 10.01', resultado: 'OK' });
    await expectError('UPDATE pedido SET total=NULL WHERE id=?', [id], 3819);
  } finally { await connection.rollback(); await connection.end(); }
  await verify();
  const result = { fecha: new Date().toISOString(), plan: plan.id, integracionSQL: true, assertions, checks, rollback: true, idsNegativosSinConsumirAutoIncrement: true, proveedoresExternos: false };
  save(join(ROOT, 'docs/evidence/wg-mysql-integracion-20261224.json'), result);
  console.log(json(result));
}

async function rollback(args) {
  const plan = loadPlan(); requireApproval(plan, args);
  const erp = await snapshot(DATABASES[0]);
  const back = await snapshot(DATABASES[1]);
  if (!isDeepStrictEqual(erp, plan.bases[DATABASES[0]]) || !isDeepStrictEqual(back.data, plan.bases[DATABASES[1]].data)) fail('Hay cambios de datos: conservar evidencia, no revertir');
  const connection = await connect(DATABASES[1], false);
  try {
    await independence(connection);
    for (const table of NEW_TABLES) if (back.objects[table]) {
      const [rows] = await connection.query(`SELECT COUNT(*) n FROM ${identifier(table)}`);
      if (Number(rows[0].n) !== 0) fail('Hay intentos/cupos/pagos: no eliminar evidencia');
    }
    await connection.query('SET SESSION lock_wait_timeout=5');
    for (const table of ['checkout_wg_pago','checkout_wg_reserva_lab','checkout_wg_intento']) {
      if (back.objects[table]) await connection.query(`DROP TABLE ${identifier(table)}`);
    }
    if (back.constraints.some(c => c.nombre === 'ck_pedido_importe_por_camino')) await connection.query('ALTER TABLE pedido DROP CHECK ck_pedido_importe_por_camino');
    if (back.columns.some(c => c.tabla === 'pedido' && c.nombre === 'total_wg_centavos')) await connection.query('ALTER TABLE pedido DROP COLUMN total_wg_centavos');
    await connection.query('ALTER TABLE pedido MODIFY COLUMN total DECIMAL(10,2) NOT NULL');
  } finally { await connection.end(); }
  const restored = await snapshot(DATABASES[1]);
  if (!isDeepStrictEqual(restored, plan.bases[DATABASES[1]])) fail('Reversión requiere inspección; no restaurar toda la base automáticamente');
  console.log(json({ reversionEsquema: true, datosPreviosIntactos: true }));
}

export async function main(argv = process.argv.slice(2)) {
  const [mode, ...args] = argv;
  const operations = { audit, backup, 'check-backup': checkBackup, recheck, 'capture-before': captureBefore, report, verify, apply, integration, rollback };
  if (!Object.hasOwn(operations, mode)) fail('Uso: wg-mysql-local.mjs audit|backup|check-backup|verify|apply|integration|rollback [--approve id]');
  await operations[mode](args);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    // Nunca volcar SQL, datos, credenciales, error MySQL completo ni stack.
    const safe = error.sql || error.sqlMessage || error.code ? 'Operación MySQL/archivo fallida; conservar evidencia e inspeccionar' : error.message;
    console.error(json({ ok: false, motivo: safe })); process.exitCode = 1;
  });
}
