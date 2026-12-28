const test = require('node:test');
const assert = require('node:assert/strict');
const { prepararEventoLaboratorio } = require('../scripts/wg-transferencia-lab-policy.cjs');
const now = Date.parse('2026-12-25T20:00:00Z');
const context = { nodeEnv: 'test', appEnv: 'test', entorno: 'WG_PRUEBA', descartable: true,
  dbName: 'we_tech_back_v2', dbPhysical: '127.0.0.1', dbUuid: '915c0e5e-6709-11f0-9792-bcfce7505c0e',
  wgUrl: 'https://192.168.10.50:8443', tlsVerificado: true, identidad: 'tienda-prueba', despachoActivo: false };
const authorization = { accion: 'SIMULAR_TRANSFERENCIA_LAB', explicita: true, operadorId: 'operador-ficticio',
  intentoId: 'intento-ficticio', pedidoWG: 1, operacionPreparacion: 'preparacion-ficticia',
  id: 'lab-autorizacion-ficticia', externalId: 'test-' + 'a'.repeat(32), importeCentavos: '69900', venceMs: now + 60000 };
const reservation = { externalId: authorization.externalId, intentoId: 'intento-ficticio', pedidoWG: 1,
  importeCentavos: '69900', estadoWG: 'reservado', venceMs: now + 120000, clienteVerificado: true, operacionPreparacion: 'preparacion-ficticia' };
test('evento estable y claramente simulado; no produce evidencia bancaria/V5 ni despacho', () => {
  const event = prepararEventoLaboratorio(context, authorization, reservation, now);
  assert.deepEqual(event, prepararEventoLaboratorio(context, authorization, reservation, now + 1000));
  assert.equal(event.tipo, 'SIMULACION_TRANSFERENCIA_LAB'); assert.equal(event.acreditacionBancariaReal, false);
  assert.equal(event.importeCentavos, '69900'); assert.equal(event.evidenciaV5, null); assert.equal(event.despachoPermitido, false);
  assert.equal(event.acreditado, undefined); assert.ok(event.operacion.length <= 64);
});
for (const patch of [{nodeEnv:'production'},{appEnv:'production'},{entorno:'PRODUCCION'},{descartable:false},{dbName:'produccion'},{dbPhysical:'192.168.1.1'},{dbUuid:'otro'},{tlsVerificado:false},{identidad:'tienda'},{despachoActivo:true}]) {
  test('rechaza contexto inseguro ' + JSON.stringify(patch), () => assert.throws(() => prepararEventoLaboratorio({...context,...patch},authorization,reservation,now)));
}
for (const patch of [{explicita:false},{venceMs:now},{externalId:'test-'+'b'.repeat(32)},{importeCentavos:'70000'},{acreditado:true},{identidadVerificada:true}]) {
  test('rechaza autorizacion incongruente ' + JSON.stringify(patch), () => assert.throws(() => prepararEventoLaboratorio(context,{...authorization,...patch},reservation,now)));
}
for (const patch of [{estadoWG:'cancelado'},{venceMs:now},{vencida:true},{clienteVerificado:false},{operacionPreparacion:null},{importeCentavos:'84579'}]) {
  test('rechaza reserva insegura ' + JSON.stringify(patch), () => assert.throws(() => prepararEventoLaboratorio(context,authorization,{...reservation,...patch},now)));
}
