'use strict';
// Guard puro; no importa backend ni accede a red/credenciales.
function validateApproval(state, args) {
  if (args.length!==4 || args[0]!=='--autorizar' || args[1]!==state.id || args[2]!=='--huella' || args[3]!==state.condiciones || !/^[a-f0-9]{64}$/.test(state.condiciones)) throw new Error('Falta autorización expresa del caso y condiciones persistidas');
  if (state.estado!=='PENDIENTE_AUTORIZACION' || state.envio) throw new Error('Operación iniciada: consultar el mismo externalId; no reenviar');
  if (!state.preview?.aptaParaAutorizar || state.preview.bloqueos?.length) throw new Error('Reserva bloqueada por diferencias de contrato pendientes');
  const age = Date.now()-Date.parse(state.preparadoEn);
  if (!Number.isFinite(age) || age < -5000 || age > 60*60*1000) throw new Error('Preparación vencida: actualizar lecturas del MISMO caso antes de autorizar');
}
module.exports={validateApproval};
