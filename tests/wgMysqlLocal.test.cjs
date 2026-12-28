const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('guard físico rechaza otra base, conexión, UUID, versión y FK desactivadas', async () => {
  const { TARGET, assertIdentity } = await import('../scripts/wg-mysql-local.mjs');
  const identity = { ...TARGET, db: 'we_tech_back_v2', fk: '1', port: '3306', sqlMode: 'STRICT_TRANS_TABLES' };
  assert.doesNotThrow(() => assertIdentity(identity, '127.0.0.1', 'we_tech_back_v2'));
  for (const [patch, physical, database] of [
    [{}, '192.168.10.50', 'we_tech_back_v2'],
    [{}, '127.0.0.1', 'produccion'],
    [{ uuid: 'otro-servidor' }, '127.0.0.1', 'we_tech_back_v2'],
    [{ version: '8.0.46' }, '127.0.0.1', 'we_tech_back_v2'],
    [{ fk: 0 }, '127.0.0.1', 'we_tech_back_v2'],
  ]) assert.throws(() => assertIdentity({ ...identity, ...patch }, physical, database));
});

test('plan contiene solo cinco DDL revisados y conserva el decimal legado', async () => {
  const { FILES, migrationStatements } = await import('../scripts/wg-mysql-local.mjs');
  const statements = FILES.flatMap(file => migrationStatements(fs.readFileSync(path.join(__dirname, '../scripts/wg-mysql-local', file), 'utf8')));
  assert.equal(statements.length, 5);
  assert.equal(statements.filter(s => s.startsWith('CREATE TABLE')).length, 3);
  assert.equal(statements.filter(s => s.startsWith('ALTER TABLE')).length, 2);
  assert.match(statements[1], /MODIFY COLUMN total DECIMAL\(10,2\) NULL/);
  assert.doesNotMatch(statements.join('\n'), /MODIFY COLUMN total INT|CREATE DATABASE|DROP|TRUNCATE|GRANT/);
  for (const sql of ['DELETE FROM pedido', 'ALTER TABLE stk_existencia ADD x INT', 'CREATE DATABASE prod', 'DROP TABLE pedido', 'ALTER TABLE pedido RENAME TO otro']) {
    assert.throws(() => migrationStatements(sql), /fuera del alcance/);
  }
});

test('DDL V4/V5 conserva columnas y restricciones de las migraciones originales', async () => {
  const { migrationStatements } = await import('../scripts/wg-mysql-local.mjs');
  const backend = path.resolve(__dirname, '../../Back/api-we-tech-v2');
  const normalized = sql => sql.replace(/^\s*--.*$/gm, '').replace(/\s+/g, '').replace(/;$/, '');
  for (const [local, original, table] of [
    ['010-intento.sql', '20261212_create_checkout_wg_intento.sql', 'checkout_wg_intento'],
    ['040-pago.sql', '20261216_checkout_wg_pago.sql', 'checkout_wg_pago'],
  ]) {
    const upstream = fs.readFileSync(path.join(backend, 'migrations', original), 'utf8');
    const create = upstream.slice(upstream.indexOf('CREATE TABLE ' + table)).split(';')[0];
    const actual = migrationStatements(fs.readFileSync(path.join(__dirname, '../scripts/wg-mysql-local', local), 'utf8'))[0];
    assert.equal(normalized(actual), normalized(create));
  }
});

test('aplicar, revertir e integración se detienen sin aprobación antes de conectar', () => {
  for (const command of ['apply', 'rollback', 'integration']) {
    const result = spawnSync(process.execPath, ['scripts/wg-mysql-local.mjs', command], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Requiere autorización expresa/);
  }
});
