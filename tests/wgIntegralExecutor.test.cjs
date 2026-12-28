const test=require('node:test'),assert=require('node:assert/strict');
const {validarPermisosIntegral}=require('../scripts/wg-integral-policy.cjs');
const state={id:'caso-ficticio',condiciones:'a'.repeat(64),planLaboratorio:{autorizacionId:'lab-ficticio-01',operacion:'lab-trf-ficticio'}};
const args=['--autorizar-compra',state.id,'--autorizar-simulacion',state.planLaboratorio.autorizacionId,'--autorizar-cobro',state.planLaboratorio.operacion,'--huella',state.condiciones];
test('compra integral exige los tres permisos y condiciones exactos',()=>assert.deepEqual(validarPermisosIntegral('ejecutar',args,state),{permiteAlta:true,permiteSimulacion:true,permiteCobro:true}));
test('ningun permiso parcial ni operacion/huella diferentes habilitan finanzas',()=>{
  for(const i of [1,3,5,7]){const bad=[...args];bad[i]='otro';assert.throws(()=>validarPermisosIntegral('ejecutar',bad,state));}
  assert.throws(()=>validarPermisosIntegral('ejecutar',args.slice(0,6),state));
  assert.throws(()=>validarPermisosIntegral('ejecutar',[],state));
});
test('operacion iniciada no admite repetir ejecucion integral',()=>assert.throws(()=>validarPermisosIntegral('ejecutar',args,{...state,integral:{altaIniciada:true}})));
test('recuperacion no concede ninguna escritura remota ni simulacion nueva',()=>assert.deepEqual(validarPermisosIntegral('recuperar',['--caso',state.id,'--huella',state.condiciones],{...state,integral:{altaIniciada:true}}),{permiteAlta:false,permiteSimulacion:false,permiteCobro:false}));
test('recuperar un caso no iniciado o invocar otra accion se bloquea',()=>{
  assert.throws(()=>validarPermisosIntegral('recuperar',['--caso',state.id,'--huella',state.condiciones],state));
  assert.throws(()=>validarPermisosIntegral('forzar',args,state));
});
