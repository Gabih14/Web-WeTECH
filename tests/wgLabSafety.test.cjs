const test = require('node:test');
const assert = require('node:assert/strict');
require('sucrase/register/ts');
const { createWgReservationReadOnlyApi } = require('../src/services/wgReservation.ts');

test('auditoría real impide confirmación y conciliación sin enviar red', async () => {
  const original = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls++; throw new Error('No debe llamar a la red'); };
  try {
    const api = createWgReservationReadOnlyApi('http://localhost:3000', async () => ({}));
    await assert.rejects(api.confirm('clave-0000000000000000', {}), /autorización expresa/);
    await assert.rejects(api.reconcile('intento-1'), /autorización expresa/);
    assert.equal(calls, 0);
  } finally { global.fetch = original; }
});

test('preflight rechaza destinos externos y nombres de otra base antes de conectar', async () => {
  const { assertLocalDatabase } = await import('../scripts/wg-lab-preflight.mjs');
  const env = { DB_HOST: 'localhost', DB_PORT: '3306', DB_NAME: 'wetech-nac-v3' };
  assert.doesNotThrow(() => assertLocalDatabase(env, 'DB'));
  for (const override of [{ DB_HOST: 'db.produccion' }, { DB_NAME: 'wetech' }, { DB_PORT: '3309' }]) {
    assert.throws(() => assertLocalDatabase({ ...env, ...override }, 'DB'), /fuera/);
  }
});

test('ensayo real rechaza backend externo antes de cotizar o consultar', () => {
  for (const url of ['https://api.wetech.ar', 'http://localhost.evil.test:3000', 'http://usuario:clave@localhost:3000']) {
    assert.throws(() => createWgReservationReadOnlyApi(url, async () => ({})), /backend local/);
  }
});

test('preflight no expone valores de credenciales ni confunde retorno con webhook aislado', async () => {
  const { publicConfiguration } = await import('../scripts/wg-lab-preflight.mjs');
  const summary = publicConfiguration({ WG_API_TOKEN: 'secreto-wg', CLIENT_SECRET: 'secreto-nave', CALLBACK_URL: 'https://shop.wetech.ar/checkout/callback' });
  assert.equal(summary.secretos.WG_API_TOKEN, true);
  assert.equal(summary.callbackNaveLocal, false);
  assert.equal(summary.receptorSandboxAisladoVerificado, false);
  assert.doesNotMatch(JSON.stringify(summary), /secreto-wg|secreto-nave/);
});
