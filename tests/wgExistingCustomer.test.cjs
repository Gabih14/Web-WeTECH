const test = require('node:test');
const assert = require('node:assert/strict');
require('sucrase/register/ts');
const { buildWgIntentRequest } = require('../src/utils/wgReservation.ts');
const { mockQuote } = require('../src/services/wgReservationMock.ts');
const request = { version: 1, productos: [{ sku: 'SKU-1', cantidad: 1 }], medio: 'transfer', factura: 'B', documento: { tipo: 'CUIT', numero: '30000000007' }, entrega: { modo: 'pickup' } };
const quote = () => mockQuote(request, new Date(), 30000);
test('cliente sin ficha local conserva CUIT para verificacion backend', () => {
  const body = buildWgIntentRequest(quote(), request, {});
  assert.deepEqual(body.cliente, {});
  assert.deepEqual(body.solicitud.documento, request.documento);
});
test('no admite clienteExistente aportado por browser', () => {
  assert.throws(() => buildWgIntentRequest(quote(), request, { clienteExistente: true }));
});
test('cliente nuevo conserva sus datos declarados sin agregarlos automaticamente', () => {
  const body = buildWgIntentRequest(quote(), request, { razonSocial: 'Cliente Ficticio', condicionIva: 'CF' });
  assert.deepEqual(body.cliente, { razonSocial: 'Cliente Ficticio', condicionIva: 'CF' });
  assert.equal(body.cliente.email, undefined);
});
