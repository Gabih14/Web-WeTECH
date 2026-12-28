const test=require('node:test'),assert=require('node:assert/strict');
const {plan,verificarCondiciones}=require('../scripts/wg-corte-plan.cjs');
const ctx={ahora:'2026-12-29T10:45:00Z',accion:'RESERVA',reservasHoy:0,avisoConfirmado:true,incierta:false};
test('solo ventanas 29/30, limite cinco y margen para cierre; consultas permitidas fuera de ventana',()=>{
  assert.equal(verificarCondiciones(ctx).soloLectura,false);
  for(const ahora of ['2026-12-28T10:45:00Z','2026-12-29T10:44:59Z','2026-12-29T12:00:00Z','2026-12-30T11:45:00Z','2027-01-02T10:45:00Z'])assert.throws(()=>verificarCondiciones({...ctx,ahora}),/FUERA_DE_VENTANA/);
  assert.throws(()=>verificarCondiciones({...ctx,reservasHoy:5}),/NO_INICIAR/);
  assert.throws(()=>verificarCondiciones({...ctx,ahora:'2026-12-29T11:35:00Z'}),/NO_INICIAR/);
  assert.throws(()=>verificarCondiciones({...ctx,ahora:'2026-12-30T11:20:00Z'}),/NO_INICIAR/);
  assert.equal(verificarCondiciones({...ctx,accion:'CONSULTA',ahora:'2026-12-28T10:00:00Z'}).soloLectura,true);
});
test('sin aviso, cupo conocido o con operacion incierta no se cumplen precondiciones',()=>{
  assert.throws(()=>verificarCondiciones({...ctx,avisoConfirmado:false}),/AVISO_FEDERICO/);
  assert.throws(()=>verificarCondiciones({...ctx,incierta:true}),/CONSULTAR/);
  assert.throws(()=>verificarCondiciones({...ctx,reservasHoy:NaN}),/CUPO_NO_VERIFICADO/);
});
test('planes son exclusivamente offline y respetan cinco reservas por dia; casos no soportados se declaran bloqueados',()=>{
  for(const day of ['2026-12-29','2026-12-30']){const p=plan(day);assert.equal(p.ejecutable,false);assert.equal(p.operacionesRemotas,0);assert.ok(p.casos.reduce((n,c)=>n+c.reservas,0)<=5);}
  assert.throws(()=>plan('2027-01-02'));
});
