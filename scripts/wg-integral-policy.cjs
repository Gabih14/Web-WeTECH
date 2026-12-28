'use strict';
function validarPermisosIntegral(command,args,state){
  const p=state.planLaboratorio;
  if(!p)throw Error('Falta plan LAB');
  if(command==='ejecutar'){
    if(args.length!==8||args[0]!=='--autorizar-compra'||args[1]!==state.id||args[2]!=='--autorizar-simulacion'||args[3]!==p.autorizacionId||args[4]!=='--autorizar-cobro'||args[5]!==p.operacion||args[6]!=='--huella'||args[7]!==state.condiciones||state.integral?.altaIniciada||state.envio)throw Error('Falta autorizacion exacta o la operacion ya se inicio');
    return {permiteAlta:true,permiteSimulacion:true,permiteCobro:true};
  }
  if(command==='recuperar'){
    if(args.length!==4||args[0]!=='--caso'||args[1]!==state.id||args[2]!=='--huella'||args[3]!==state.condiciones||!state.integral?.altaIniciada)throw Error('Recuperacion sin caso iniciado');
    return {permiteAlta:false,permiteSimulacion:false,permiteCobro:false};
  }
  throw Error('Accion no autorizada');
}
module.exports={validarPermisosIntegral};
