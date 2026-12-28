const test = require('node:test');
const assert = require('node:assert/strict');
const {validateApproval} = require('../scripts/wg-reserva-policy.cjs');

const ready = () => ({id:'primera-reserva-ejemplo',condiciones:'a'.repeat(64),estado:'PENDIENTE_AUTORIZACION',preparadoEn:new Date().toISOString(),preview:{aptaParaAutorizar:true,bloqueos:[]}});
const approval = state => ['--autorizar',state.id,'--huella',state.condiciones];

test('reserva exige el identificador autorizado y no admite disparos implícitos',()=>{
  for (const args of [[],['--autorizar','otro'],['--autorizar','primera-reserva-ejemplo','extra']]) {
    assert.throws(()=>validateApproval(ready(),args),/autorización expresa/);
  }
  assert.doesNotThrow(()=>validateApproval(ready(),approval(ready())));
  assert.throws(()=>validateApproval(ready(),['--autorizar','primera-reserva-ejemplo','--huella','b'.repeat(64)]),/condiciones persistidas/);
});
test('diferencia fiscal observada bloquea reserva incluso con autorización correcta',()=>{
  const state=ready(); state.preview={aptaParaAutorizar:false,bloqueos:['IVA_ORIGEN_INCLUIDO_NO_TRATADO_POR_V3']};
  assert.throws(()=>validateApproval(state,approval(state)),/diferencias de contrato/);
});
test('una caída/envío anterior o presupuesto antiguo nunca habilitan otro envío',()=>{
  for (const patch of [{estado:'ENVIO_INICIADO'},{envio:{fecha:'hoy'}},{preparadoEn:'2020-01-01T00:00:00Z'}]) {
    const state={...ready(),...patch};
    assert.throws(()=>validateApproval(state,approval(state)));
  }
});
