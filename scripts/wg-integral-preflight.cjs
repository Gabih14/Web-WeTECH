'use strict';
// Solo consultas y renovacion de la preparacion privada, nunca SQL mutable/ALTA/COBRO.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto'),{createRequire}=require('node:module');
const {profile,services,identity,fiscalBlockers}=require('./wg-reserva-local.cjs');
const {checkCase}=require('./wg-compra-integral-lab.cjs');
const backend=path.resolve(__dirname,'../../Back/api-we-tech-v2'),req=createRequire(path.join(backend,'package.json'));
const {ClienteCheckoutWg}=require(path.join(backend,'src/erp/checkout-wg/cliente-checkout-wg.ts'));
const {normalizarSolicitudPresupuestoWg,congelarPresupuestoWg}=require(path.join(backend,'src/erp/checkout-wg/checkout-wg.presupuesto.ts'));
const stateFile='C:\\wetech\\reserva-v4-transferencia-lab-02\\caso.json';
const sha=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const assert=(v,m)=>{if(!v)throw Error(m);};
async function main(){
  assert(process.argv.length===2,'Sin argumentos: solo preflight');
  const s=JSON.parse(fs.readFileSync(stateFile,'utf8'));checkCase(s);assert(!s.integral?.altaIniciada&&!s.envio,'Operacion iniciada: recuperar sin reintentar');
  const {snapshot,validatePrepared}=await import('./wg-mysql-local.mjs');validatePrepared(await snapshot('we_tech_back_v2'));
  const env=profile(),{client,v3}=services(env),yo=await identity(client);
  const old=await client.consultarPedido('test-2c7050e8332c4a06bc986aa0455dc843');assert(old.pedido?.id===48&&old.estado==='cancelado'&&old.reservaVencida===true&&old.saldo==='0.00'&&old.cobros?.length===0,'Pedido48 no resuelto');
  try{await client.consultarPedido(s.externalId);throw Error('Nuevo pedido existente');}catch(e){if(e.status!==404||e.detalle?.detalle?.pagoGuardado||e.detalle?.detalle?.pagadoSinStock)throw e;}
  const db=await req('mysql2/promise').createConnection({host:'127.0.0.1',port:3306,database:'we_tech_back_v2',user:env.BACK_DB_USERNAME,password:env.BACK_DB_PASSWORD});let local;
  try{const [id]=await db.query('SELECT @@server_uuid uuid,DATABASE() db');assert(id[0].uuid==='915c0e5e-6709-11f0-9792-bcfce7505c0e'&&id[0].db==='we_tech_back_v2','MySQL distinto');await db.query('SET SESSION TRANSACTION READ ONLY');await db.beginTransaction();const counts={};for(const table of ['pedido','checkout_wg_intento','checkout_wg_reserva_lab','checkout_wg_pago','erp_outbox']){const [r]=await db.execute('SELECT COUNT(*) n FROM `'+table+'` WHERE external_id=?',[s.externalId]);counts[table]=r[0].n;}assert(Object.values(counts).every(n=>n===0),'Hay evidencia previa: recuperar');const [prior]=await db.query('SELECT id,estado,total_wg_centavos FROM pedido WHERE id=2276');const [attempt]=await db.execute('SELECT id,estado,pedido_id,pago FROM checkout_wg_intento WHERE id=?',['58af0d10-d9f8-4515-800f-4173c8dc2efd']);await db.rollback();local={nuevo:counts,pedido2276:prior,intentoAnterior:attempt,rollback:true,soloLectura:true};}finally{await db.end();}
  const customer=await client.buscarCliente(s.solicitud.documento.numero);assert(customer.existe===true&&customer.condicionIva==='CF'&&!customer.error,'Cliente distinto');
  const quote=await v3.quote(s.solicitud,s.owner),body=normalizarSolicitudPresupuestoWg({version:2,cotizacionId:quote.cotizacionId,solicitud:s.solicitud,cliente:s.cliente});await new ClienteCheckoutWg(client,true).validar(body);const frozen=congelarPresupuestoWg(body,quote,s.externalId,Date.now());const raw=await client.leerItem('INS-MATE-BLAN'),item=raw.item||raw;assert(Number(item.disponibleWeb)>=1&&!fiscalBlockers(item,quote,frozen.alta).length,'Ficha distinta');
  const fingerprint=sha({alta:{...frozen.alta,fecha:null},total:quote.totalCentavos,documento:s.solicitud.documento,condicionIvaObservada:'CF',ivaIncluido:quote.lineas[0].ivaIncluidoOrigen});assert(fingerprint===s.condiciones&&quote.totalCentavos==='69900','Precio o condiciones cambiaron');
  Object.assign(s,{preparadoEn:new Date().toISOString(),cotizacion:quote,borradorAlta:frozen.alta});fs.writeFileSync(stateFile,JSON.stringify(s,null,2)+'\n');
  const result={fecha:s.preparadoEn,identidad:yo,esquemaV4V5Correcto:true,caso:s.id,externalId:s.externalId,huellaClave:sha(s.idempotencyKey),huellaCondiciones:fingerprint,clienteExistente:true,condicionIva:'CF',factura:'B',precio:frozen.alta.items[0].precio,totalCentavos:quote.totalCentavos,moneda:quote.moneda,disponibleWeb:item.disponibleWeb,porDeposito:item.porDeposito,pedido48:{estado:old.estado,reservaVencida:old.reservaVencida,saldo:old.saldo},local,plan:s.planLaboratorio,aptoParaSolicitarAutorizacion:true,autorizacionEjecucionRecibida:false,altaEjecutada:false,simulacionEjecutada:false,cobroEjecutado:false};
  fs.writeFileSync('docs/evidence/wg-integral-preflight-20261226.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}
main().catch(e=>{console.error(JSON.stringify({bloqueado:true,codigo:e.code||e.clase||'PREFLIGHT_DETENIDO',sinAlta:true,sinCobro:true}));process.exitCode=1;});
