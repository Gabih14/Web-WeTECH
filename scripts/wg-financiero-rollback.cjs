'use strict';
// Servicios reales + MySQL local; solo filas sinteticas negativas y ROLLBACK total.
const fs=require('node:fs'),path=require('node:path');
const {randomUUID,randomInt,randomBytes}=require('node:crypto');
const {createRequire}=require('node:module');
const {profile}=require('./wg-reserva-local.cjs');
const backend=path.resolve(__dirname,'../../Back/api-we-tech-v2'),req=createRequire(path.join(backend,'package.json'));
const load=f=>require(path.join(backend,'src',f));
const {DataSource}=req('typeorm');
const {CheckoutWgIntento}=load('erp/checkout-wg/checkout-wg-intento.entity.ts');
const {CheckoutWgPagoRegistro}=load('erp/checkout-wg/checkout-wg-financiero.entity.ts');
const {Pedido}=load('pedido/entities/pedido.entity.ts');const {PedidoItem}=load('pedido/entities/pedido-item.entity.ts');
const {ErpOutbox}=load('erp/outbox/erp-outbox.entity.ts');
const {LaboratorioWgGuard,hashLab,operacionLab}=load('erp/checkout-wg/laboratorio-wg.guard.ts');
const {ReservaCanceladaWgService}=load('erp/checkout-wg/reserva-cancelada-wg.service.ts');
const {CheckoutWgFinancieroService}=load('erp/checkout-wg/checkout-wg-financiero.service.ts');
const {TransferenciaLabService}=load('erp/checkout-wg/transferencia-lab.service.ts');
const assert=(v,m)=>{if(!v)throw Error(m);};
async function main(){
  assert(process.argv.length===3&&process.argv[2]==='--rollback-sintetico','Solo ensayo sintetico con rollback');
  const env={...profile(),WG_LAB_DESCARTABLE:'true'};
  const db=new DataSource({type:'mysql',host:'127.0.0.1',port:3306,database:'we_tech_back_v2',username:env.BACK_DB_USERNAME,password:env.BACK_DB_PASSWORD,entities:[CheckoutWgIntento,CheckoutWgPagoRegistro,Pedido,PedidoItem,ErpOutbox],synchronize:false,logging:false,extra:{connectionLimit:1}});
  await db.initialize();const qr=db.createQueryRunner();await qr.connect();
  const initial=await qr.query('SELECT id,estado,total_wg_centavos FROM pedido WHERE id=2276');
  const autoBefore=await qr.query("SELECT TABLE_NAME tabla,AUTO_INCREMENT siguiente FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('pedido','erp_outbox') ORDER BY TABLE_NAME");
  const checks=[];const base=-randomInt(1000000000,1900000000);const owner='fixture-'+randomUUID();let tx=false;
  try{
    const [identity]=await qr.query('SELECT @@server_uuid uuid,DATABASE() db,@@hostname hostname,VERSION() version');
    assert(identity.uuid==='915c0e5e-6709-11f0-9792-bcfce7505c0e'&&identity.db==='we_tech_back_v2'&&identity.hostname==='hachelon'&&identity.version==='8.0.43','Instancia distinta');
    const others=await qr.query("SELECT ID FROM information_schema.PROCESSLIST WHERE ID<>CONNECTION_ID() AND COMMAND<>'Daemon'");assert(others.length===0,'Otras sesiones MySQL');
    await qr.startTransaction('READ COMMITTED');tx=true;
    let outboxId=base-10;
    const manager=new Proxy(qr.manager,{get(target,key){if(key==='save')return async(type,row)=>{if(type===ErpOutbox&&!row.id)row.id=outboxId--;const explicitId=row.id;const saved=await target.save(type,row);if(type===ErpOutbox){saved.id=explicitId;row.id=explicitId;}return saved;};const v=target[key];return typeof v==='function'?v.bind(target):v;}});
    let savepoint=0;
    const shim={transaction:async(_isolation,fn)=>{const name='lab_sp_'+(++savepoint);await qr.query('SAVEPOINT '+name);try{const result=await fn(manager);await qr.query('RELEASE SAVEPOINT '+name);return result;}catch(error){await qr.query('ROLLBACK TO SAVEPOINT '+name);console.log(JSON.stringify({diagnosticoSintetico:{codigo:error.code||error.constructor.name,errno:error.errno??null,columna:/for column '([a-z_]+)'/.exec(error.sqlMessage||'')?.[1]||null}}));throw error;}}};
    async function seed(offset){const id=randomUUID(),external='test-'+randomUUID().replaceAll('-',''),pid=base-offset,now=Date.now();
      await qr.query("INSERT INTO pedido (id,cliente_cuit,cliente_nombre,cliente_mail,external_id,total,total_wg_centavos,erp_camino,estado,metodo_pago,delivery_method) VALUES (?,'30000000007','Fixture LAB','fixture@example.invalid',?,NULL,69900,'WG','PENDIENTE','transfer','pickup')",[pid,external]);
      const reserva={token:randomUUID(),modo:'ALTA',leaseHastaMs:'0',resultadoHash:null,estadoRemoto:'reservado',venceEnMs:String(now+20*60000)};
      await qr.query("INSERT INTO checkout_wg_intento (id,ambito_hash,clave_hash,solicitud_hash,external_id,estado,solicitud,cotizacion,total_centavos,reserva,creado_ms,actualizado_ms,pedido_id) VALUES (?,?,?,?,?,'RESERVADO',?,?,69900,?,?,?,?)",[id,hashLab(['titular-checkout-wg',owner]),hashLab(id),hashLab(external),external,JSON.stringify({version:2}),JSON.stringify({totalCentavos:'69900',alcance:'PRESUPUESTO_V3'}),JSON.stringify(reserva),String(now),String(now),pid]);
      return {id,external,pid,now};}
    const one=await seed(0);
    const cancel=new ReservaCanceladaWgService(shim,async()=>({status:200,cuerpo:{pedido:{id:99001,origen:'tienda',externalId:one.external},estado:'cancelado',reservaVencida:true,factura:null,cobro:null,cobros:[],saldo:'0.00'}}));
    assert((await cancel.conciliar(owner,one.id)).estado==='VENCIDO','Conciliacion sintetica');assert((await cancel.conciliar(owner,one.id)).actualizado===false,'Replay conciliacion');checks.push('conciliacion transaccional e idempotente');
    const two=await seed(1),authId='lab-sql-'+randomUUID();
    const remote={pedido:{id:99002,origen:'tienda',externalId:two.external},estado:'reservado',reservaVence:new Date(two.now+20*60000-3*3600000).toISOString().slice(0,19).replace('T',' '),factura:null,cobro:null,cobros:[],saldo:'699.00',plataARevisar:[]};
    const fake={identidad:async()=>({nombre:'tienda-prueba',origen:'tienda',empresa:'principal',permisos:['catalogo','pedidos']}),consultarPedido:async()=>remote};
    const guard=new LaboratorioWgGuard(env,randomBytes(32),fake,operacionLab(authId));
    const signed=guard.firmar({id:authId,accion:'SIMULAR_TRANSFERENCIA_LAB',operador:owner,externalId:two.external,intentoId:two.id,pedidoId:two.pid,pedidoWG:99002,operacionPreparacion:hashLab(['prep',authId]),operacion:operacionLab(authId),importeCentavos:'69900',huellaCondiciones:hashLab('fixture'),venceMs:Date.now()+10*60000});
    let sends=0;const applied={status:200,cuerpo:{...remote,estado:'facturado',factura:{tipo:'FB',comprobante:'B 00001 00000001',total:'699.00'},saldo:'0.00',cobros:[{numero:'SQL-FICTICIO',operacion:operacionLab(authId),medio:'TRANSFERENCIA',importe:'699.00'}]}};
    const port={habilitado:true,maximoEnVueloMs:30000,enviar:async()=>{sends++;return applied;},consultar:async()=>applied};
    const finance=new CheckoutWgFinancieroService(shim,port,guard),lab=new TransferenciaLabService(shim,guard,finance);
    const first=await lab.simular(signed),second=await lab.simular(signed);assert(first.id===second.id,'Replay simulacion');checks.push('autorizacion durable y replay real en InnoDB');
    const evidence=await qr.query('SELECT evidencia FROM checkout_wg_pago WHERE id=?',[first.id]);const raw=typeof evidence[0].evidencia==='string'?JSON.parse(evidence[0].evidencia):evidence[0].evidencia;assert(raw.acreditado===false&&raw.tipoEvidencia==='SIMULACION_TRANSFERENCIA_LAB','Procedencia');checks.push('JSON conserva simulacion sin evidencia bancaria');
    await finance.despachar(first.id);await finance.despachar(first.id);assert(sends===1,'Unico cobro mock');checks.push('V5 atribuye cobros[] y no duplica envio mock');
    Object.assign(remote,applied.cuerpo);
    const closed=await lab.confirmarFinal(signed,()=>Promise.resolve({tipo:'FB',comprobante:'B 00001 00000001',total:'699.00',cae:'12345678901234'}));
    assert(closed.completa===true&&closed.pedidoEstado==='APROBADO','Cierre sintetico LAB');checks.push('factura B mock y cierre local LAB correlacionados');
    await qr.rollbackTransaction();tx=false;
    const gone=await qr.query('SELECT id FROM pedido WHERE id IN (?,?)',[one.pid,two.pid]);assert(gone.length===0,'ROLLBACK no retiro fixtures');
    const after=await qr.query('SELECT id,estado,total_wg_centavos FROM pedido WHERE id=2276');assert(JSON.stringify(initial)===JSON.stringify(after),'Pedido2276 cambio');
    const autoAfter=await qr.query("SELECT TABLE_NAME tabla,AUTO_INCREMENT siguiente FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('pedido','erp_outbox') ORDER BY TABLE_NAME");assert(JSON.stringify(autoBefore)===JSON.stringify(autoAfter),'Autoincrementos cambiaron');
    const result={fecha:new Date().toISOString(),identidad:identity,checks,rollback:true,soloFilasSinteticas:true,idsNegativosSinConsumirAutoIncrement:true,autoincrementosAntes:autoBefore,autoincrementosDespues:autoAfter,proveedoresReales:false,postWG:0,pedido2276Antes:initial,pedido2276Despues:after};
    fs.writeFileSync('docs/evidence/wg-financiero-rollback-20261226.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
  }finally{if(tx)await qr.rollbackTransaction();await qr.release();await db.destroy();}
}
main().catch(e=>{console.error(JSON.stringify({ok:false,error:e.code||'ENSAYO_DETENIDO',sinProveedoresReales:true,motivo:e.code?'SQL controlado; sin mostrar parametros':e.message}));process.exitCode=1;});
