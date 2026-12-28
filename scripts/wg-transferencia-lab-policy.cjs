'use strict';
// Politica pura de diseño: no red, SQL, reloj implicito ni persistencia financiera.
// Solo contexto backend confiable; no publicar esta funcion como endpoint React.
const { createHash } = require('node:crypto');
const fail = message => { throw new Error(message); };
function prepararEventoLaboratorio(context, authorization, reservation, now) {
  if (!Number.isFinite(now)) fail('Reloj requerido');
  if (!['test', 'development'].includes(context.nodeEnv) || context.appEnv !== 'test' ||
      context.entorno !== 'WG_PRUEBA' || context.descartable !== true ||
      context.dbName !== 'we_tech_back_v2' || context.dbPhysical !== '127.0.0.1' ||
      context.dbUuid !== '915c0e5e-6709-11f0-9792-bcfce7505c0e' ||
      context.wgUrl !== 'https://192.168.10.50:8443' || context.tlsVerificado !== true ||
      context.identidad !== 'tienda-prueba' || context.despachoActivo !== false) fail('Contexto fuera del laboratorio aislado');
  if (authorization?.accion !== 'SIMULAR_TRANSFERENCIA_LAB' || authorization.explicita !== true ||
      typeof authorization.operadorId !== 'string' || !authorization.operadorId.trim() ||
      !/^lab-[a-z0-9-]{8,60}$/.test(authorization.id || '') ||
      !Number.isFinite(authorization.venceMs) || authorization.venceMs <= now ||
      authorization.venceMs - now > 15 * 60000) fail('Autorizacion por operacion ausente o vencida');
  if (!/^test-[a-f0-9]{32}$/.test(reservation.externalId || '') ||
      reservation.externalId !== authorization.externalId ||
      reservation.intentoId !== authorization.intentoId ||
      reservation.pedidoWG !== authorization.pedidoWG ||
      reservation.operacionPreparacion !== authorization.operacionPreparacion ||
      reservation.importeCentavos !== '69900' || reservation.importeCentavos !== authorization.importeCentavos ||
      !Number.isSafeInteger(reservation.pedidoWG) || reservation.pedidoWG <= 0 ||
      reservation.estadoWG !== 'reservado' || !Number.isFinite(reservation.venceMs) || reservation.venceMs <= now ||
      reservation.vencida === true || reservation.clienteVerificado !== true ||
      !reservation.operacionPreparacion) fail('Reserva/preparacion no valida para simular');
  if (Object.hasOwn(authorization, 'acreditado') || Object.hasOwn(authorization, 'identidadVerificada')) fail('No aceptar prueba de pago desde el solicitante');
  const content = { autorizacionId: authorization.id, externalId: reservation.externalId,
    intentoId: reservation.intentoId, pedidoWG: reservation.pedidoWG,
    operacionPreparacion: reservation.operacionPreparacion, importeCentavos: '69900', moneda: 'ARS' };
  const id = createHash('sha256').update(JSON.stringify(['SIMULACION_TRANSFERENCIA_LAB', authorization.id])).digest('hex');
  const hashContenido = createHash('sha256').update(JSON.stringify(content)).digest('hex');
  return { ...content, idEvento: id, hashContenido, operacion: 'lab-trf-' + id.slice(0, 48),
    tipo: 'SIMULACION_TRANSFERENCIA_LAB', simulada: true, acreditacionBancariaReal: false,
    referenciaBancaria: null, fuente: 'OPERADOR_LABORATORIO', evidenciaV5: null,
    despachoPermitido: false };
}
module.exports = { prepararEventoLaboratorio };
