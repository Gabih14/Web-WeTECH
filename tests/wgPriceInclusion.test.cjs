const test = require('node:test');
const assert = require('node:assert/strict');
require('sucrase/register/ts');
const {assertWgQuote} = require('../src/utils/wgQuote.ts');

function quote(included=true, rate='21.00', final='699.00', total='69900') {
 return {contrato:'WG_COTIZACION_V1',version:1,compraHabilitada:false,lista:'MINORISTA',moneda:'PES',factura:'B',medio:'transfer',huellaSolicitud:'a'.repeat(64),
  lineas:[{sku:'INS-MATE-BLAN',cantidad:1,precioUnitarioPesos:'699.0000',ivaIncluidoOrigen:included,precioUnitarioFinalPesos:final,alicuota:rate,descuentoPorcentaje:'0.00',descuentoOrigen:'ninguno',subtotalCentavos:total,pesoEstado:'PESO_NO_DETERMINABLE',pesoNetoUnitarioMiligramos:null}],
  envio:{tarifaBaseCentavos:'0',bonificacionCentavos:'0',costoCentavos:'0',costo:'0.00'},subtotalProductosCentavos:total,totalCentavos:total,pesoTotalMiligramos:null,pesoConocidoMiligramos:'0',
  contratoWg:{items:[{item:'INS-MATE-BLAN',cantidad:1,precio:final,ajuste:0}],envio:{costo:'0.00'}}};
}
test('699 final con IVA incluido no se convierte a 845.79 en la validación React',()=>{
 assert.doesNotThrow(()=>assertWgQuote(quote()));
 assert.throws(()=>assertWgQuote(quote(true,'21.00','845.79','84579')),/inclusión de IVA/);
});
test('precio neto agrega IVA solo una vez; cero y NULL se distinguen',()=>{
 assert.doesNotThrow(()=>assertWgQuote(quote(false,'21.00','845.79','84579')));
 assert.doesNotThrow(()=>assertWgQuote(quote(false,'0.00')));
 assert.doesNotThrow(()=>assertWgQuote(quote(true,null)));
 assert.throws(()=>assertWgQuote(quote(false,null)),/sin alícuota/);
});
test('cotización antigua sin inclusión explícita y bandera cambiada no se aceptan',()=>{
 const old=quote(); delete old.lineas[0].ivaIncluidoOrigen;
 assert.throws(()=>assertWgQuote(old),/no informada/);
 assert.throws(()=>assertWgQuote(quote(false)),/inclusión de IVA/);
});

test('un intento guardado con presupuesto antiguo conserva identidad y solo permite GET',async()=>{
 const {WgCheckoutFlow,savePendingIntent,loadPendingIntent,WG_PENDING_STORAGE_KEY}=require('../src/utils/wgReservation.ts');
 const {mockQuote}=require('../src/services/wgReservationMock.ts');
 const data=new Map();const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const request={version:1,productos:[{sku:'SKU-1',cantidad:1}],medio:'online',factura:'B',documento:{tipo:'DNI',numero:'99999999'},entrega:{modo:'pickup'}};
 const historical=mockQuote(request,new Date(),30000);delete historical.lineas[0].ivaIncluidoOrigen;
 const key='wg-ensayo:legacy-000000000000';
 const view={version:2,intentoId:'legacy-1',externalId:'test-legacy',estado:'RESERVADO',totalCentavos:historical.totalCentavos,reserva:{confirmada:true,venceEn:new Date(Date.now()+600000).toISOString()},error:null,compraHabilitada:false,puedeCobrar:false};
 savePendingIntent(storage,{version:1,key,body:{version:2,cotizacionId:historical.cotizacionId,solicitud:request,cliente:{razonSocial:'Ensayo'}},quote:historical,savedAt:new Date().toISOString(),intentoId:'legacy-1',lastView:view});
 let writes=0,reads=0;
 const api={quote:async()=>{throw Error('no crear cotización');},confirm:async()=>{writes++;return view;},reconcile:async()=>{writes++;return view;},get:async()=>{reads++;return view;}};
 const flow=new WgCheckoutFlow(api,storage);
 assert.equal(loadPendingIntent(storage).revisionPrecio,true);
 await flow.resume();await flow.retryConfirm();await flow.reconcile();flow.discard();
 assert.equal(writes,0);assert.equal(reads,1);
 assert.equal(flow.getState().pending.key,key);
 assert.equal(JSON.parse(storage.getItem(WG_PENDING_STORAGE_KEY)).key,key);
});
