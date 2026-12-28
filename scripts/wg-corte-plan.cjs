'use strict';
// Planificador OFFLINE: no importa cliente WG, SQL, fetch ni ejecutores financieros.
const ventanas={
  '2026-12-29':{desde:'07:45',hasta:'09:00',ultimoAlta:'08:35',limpieza:'08:45'},
  '2026-12-30':{desde:'07:45',hasta:'08:45',ultimoAlta:'08:20',limpieza:'08:30'},
};
function verificarCondiciones({ahora,accion,reservasHoy,avisoConfirmado,incierta}){
  const now=new Date(ahora);if(!Number.isFinite(now.getTime()))throw Error('RELOJ_INVALIDO');
  const ar=new Date(now.getTime()-3*3600000).toISOString(),dia=ar.slice(0,10),hora=ar.slice(11,16),v=ventanas[dia];
  if(!['CONSULTA','RESERVA','COBRO','CANCELACION'].includes(accion))throw Error('ACCION_INVALIDA');
  if(accion==='CONSULTA')return {dia,soloLectura:true};
  if(!v||hora<v.desde||hora>=v.hasta)throw Error('FUERA_DE_VENTANA');
  if(!avisoConfirmado)throw Error('AVISO_FEDERICO_PENDIENTE');
  if(incierta)throw Error('CONSULTAR_OPERACION_ANTERIOR');
  if(!Number.isSafeInteger(reservasHoy)||reservasHoy<0)throw Error('CUPO_NO_VERIFICADO');
  if(accion==='RESERVA'&&(reservasHoy>=5||hora>=v.ultimoAlta))throw Error('NO_INICIAR_OTRA_RESERVA');
  return {dia,ventana:v,soloLectura:false};
}
function plan(dia){
  if(!ventanas[dia])throw Error('DIA_NO_AUTORIZADO');
  return {dia,horaArgentina:ventanas[dia],maxReservas:5,ejecutable:false,operacionesRemotas:0,
    requisitos:['aviso real previo a Federico','perfil local y WG PRUEBA verificados','cupo durable diario compartido','resolver operaciones inciertas antes de continuar','cancelar y comprobar por GET antes del cierre','guardar evidencia sin tokens, claves ni datos personales'],
    casos:dia==='2026-12-29'?[
      {caso:'reserva-y-vencimiento',reservas:1,inicio:'07:46',verificacion:'08:08',finanzas:false},
      {caso:'transferencia-cobro-factura-duplicado-timeout',reservas:1,inicio:'08:12',limpiezaAntes:'09:00',requiere:'ejecutor financiero dedicado revisado; nunca una transferencia real'},
      {caso:'cobro-antes-pedido',reservas:1,estado:'BLOQUEADO: el puerto actual exige pedido reservado; necesita caso contractual aislado, no saltar guards'},
      {caso:'identidad-importe-conciliacion',reservas:0,modo:'fixtures y consultas de los mismos pedidos'},
    ]:[
      {caso:'pago-tardio-con-stock',reservas:1,inicio:'07:46',verificacion:'08:08',estado:'requiere tratamiento financiero tardio separado del ejecutor vigente'},
      {caso:'pago-tardio-sin-stock',reservas:1,inicio:'07:47',verificacion:'08:09',estado:'requiere SKU preparado por WG; no alterar stock por SQL'},
      {caso:'reinicio-conciliacion-y-cierre',reservas:0,modo:'mismos externalId y operacion; cancelacion documentada antes de 08:45'},
    ]};
}
module.exports={ventanas,plan,verificarCondiciones};
if(require.main===module){try{console.log(JSON.stringify(plan(process.argv[2]),null,2));}catch(e){console.error(e.message);process.exitCode=1;}}
