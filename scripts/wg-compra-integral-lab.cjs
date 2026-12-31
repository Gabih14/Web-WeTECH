'use strict';
// Solo CLI local. plan no escribe SQL ni WG; ejecutar exige tres permisos exactos.
const fs=require('node:fs'),path=require('node:path'),https=require('node:https');
const {randomUUID,randomBytes,createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process'),{createRequire}=require('node:module');
const {profile,services,identity,fiscalBlockers}=require('./wg-reserva-local.cjs');
const {validarPermisosIntegral}=require('./wg-integral-policy.cjs');
const backend=path.resolve(__dirname,'../../Back/api-we-tech-v2'),req=createRequire(path.join(backend,'package.json'));
const load=f=>require(path.join(backend,'src',f));
const {LaboratorioWgGuard,operacionLab,hashLab}=load('erp/checkout-wg/laboratorio-wg.guard.ts');
const {TransferenciaLabService}=load('erp/checkout-wg/transferencia-lab.service.ts');
const {CobroTransferenciaLabPort,evaluarFacturaLab}=load('erp/checkout-wg/cobro-transferencia-lab.port.ts');
const {CheckoutWgFinancieroService}=load('erp/checkout-wg/checkout-wg-financiero.service.ts');
const {CheckoutWgIntento}=load('erp/checkout-wg/checkout-wg-intento.entity.ts');
const {CheckoutWgPagoRegistro}=load('erp/checkout-wg/checkout-wg-financiero.entity.ts');
const {CheckoutWgIntentoService}=load('erp/checkout-wg/checkout-wg-intento.service.ts');
const {CheckoutWgReservaService}=load('erp/checkout-wg/checkout-wg-reserva.service.ts');
const {ReservaWgHttp}=load('erp/checkout-wg/reserva-wg-http.adapter.ts');
const {ClienteCheckoutWg}=load('erp/checkout-wg/cliente-checkout-wg.ts');
const {normalizarSolicitudPresupuestoWg,congelarPresupuestoWg}=load('erp/checkout-wg/checkout-wg.presupuesto.ts');
const {WgApiClient}=load('erp/wg/wg-api.client.ts');
const {Pedido}=load('pedido/entities/pedido.entity.ts'),{PedidoItem}=load('pedido/entities/pedido-item.entity.ts');
const {ErpOutbox}=load('erp/outbox/erp-outbox.entity.ts');
const {DataSource}=req('typeorm'),{ConfigService}=req('@nestjs/config');
const directory='C:\\wetech\\reserva-v4-transferencia-lab-02',stateFile=path.join(directory,'caso.json'),keyFile=path.join(directory,'firma-laboratorio.key');
const EXT='test-b1ae6178e7a8443498693e53e52715aa',EXPECTED='61e34ff33ae561307061a53045009e29325ea28d20ca611b262bb33f7bc81dc3';
const sha=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const assert=(v,m)=>{if(!v)throw Error(m);},save=s=>fs.writeFileSync(stateFile,JSON.stringify(s,null,2)+'\n');
const evidence=(name,v)=>fs.writeFileSync(path.resolve(__dirname,'../docs/evidence',name),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
function checkCase(s){assert(s.externalId===EXT&&s.condiciones===EXPECTED&&sha(s.idempotencyKey)==='c6cd2a2037f52059cb0aad19385c7936dffaa4544704b94cc1c2a62c0573b560','Caso o clave diferentes');}
function audit(){
  const file='wg-integral-http-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
  const report={fecha:new Date().toISOString(),altas:0,cobros:0,solicitudes:[]};
  const write=()=>fs.writeFileSync(path.resolve(__dirname,'../docs/evidence',file),JSON.stringify(report,null,2)+'\n');
  const original=https.request;
  https.request=function(...args){const o=args[0];assert(o&&typeof o==='object'&&o.hostname==='192.168.10.50'&&String(o.port)==='8443','Destino HTTP fuera de PRUEBA');const method=String(o.method||'GET').toUpperCase(),url=o.path;
    if(method==='POST'){if(url==='/api/servicio/clientes/buscar'){}else if(url==='/api/servicio/pedidos'){assert(report.altas===0,'Segundo ALTA bloqueado');report.altas++;}else if(url==='/api/servicio/pedidos/tienda/'+EXT+'/cobro'){assert(report.cobros===0,'Segundo COBRO bloqueado');report.cobros++;}else throw Error('POST fuera del ensayo');}else assert(method==='GET','Metodo no autorizado');
    const r={fecha:new Date().toISOString(),method,ruta:url,http:null};report.solicitudes.push(r);write();const q=original.apply(this,args);q.once('response',res=>{r.http=res.statusCode;write();});q.once('error',err=>{r.error=err.code||'SIN_RESPUESTA';write();});return q;};
  process.once('exit',()=>{report.fin=new Date().toISOString();write();});return file;
}
async function main(){
  require('./corte-wg.cjs').exigirWgPrueba('escritura');
  const command=process.argv[2];assert(['plan','ejecutar','recuperar'].includes(command),'Usar plan o una ejecucion expresamente autorizada');
  const s=JSON.parse(fs.readFileSync(stateFile,'utf8'));checkCase(s);
  if(command==='plan'){
    assert(process.argv.length===3&&!s.integral?.altaIniciada,'No regenerar plan de operacion iniciada');
    if(!s.planLaboratorio){const id='lab-integral-'+randomUUID();s.planLaboratorio={autorizacionId:id,operacion:operacionLab(id),operacionPreparacion:hashLab(['LAB_PREPARACION',id]),estado:'PREPARADO_NO_AUTORIZADO'};save(s);}
    if(!fs.existsSync(keyFile))fs.writeFileSync(keyFile,randomBytes(32),{flag:'wx'});
    const commandLine=`node scripts/wg-compra-integral-lab.cjs ejecutar --autorizar-compra ${s.id} --autorizar-simulacion ${s.planLaboratorio.autorizacionId} --autorizar-cobro ${s.planLaboratorio.operacion} --huella ${s.condiciones}`;
    const result={fecha:new Date().toISOString(),caso:s.id,externalId:s.externalId,huellaClave:sha(s.idempotencyKey),huellaCondiciones:s.condiciones,plan:s.planLaboratorio,comando:commandLine,escriturasWG:0,cambiosSQL:0,simulacionEjecutada:false,cobroEjecutado:false,requiereAutorizacionExpresa:true};
    fs.writeFileSync('docs/evidence/wg-integral-plan-20261226.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));return;
  }
  const p=s.planLaboratorio;assert(p&&fs.existsSync(keyFile),'Preparar plan primero');
  const permisos=validarPermisosIntegral(command,process.argv.slice(3),s);
  if(command==='ejecutar'){
    const args=process.argv.slice(3);assert(args.length===8&&args[0]==='--autorizar-compra'&&args[1]===s.id&&args[2]==='--autorizar-simulacion'&&args[3]===p.autorizacionId&&args[4]==='--autorizar-cobro'&&args[5]===p.operacion&&args[6]==='--huella'&&args[7]===s.condiciones,'Faltan autorizaciones exactas de compra/simulacion/cobro');
    assert(!s.integral?.altaIniciada&&!s.envio,'ALTA iniciada: usar recuperar sin repetirla');
  }else{const args=process.argv.slice(3);assert(args.length===4&&args[0]==='--caso'&&args[1]===s.id&&args[2]==='--huella'&&args[3]===s.condiciones&&s.integral?.altaIniciada,'Recuperacion requiere caso iniciado');}
  const {snapshot,validatePrepared}=await import('./wg-mysql-local.mjs');validatePrepared(await snapshot('we_tech_back_v2'));
  const env={...profile(),WG_LAB_DESCARTABLE:'true'},read=services(env),auditFile=audit();await identity(read.client);
  if(command==='ejecutar'){
    const prior=await read.client.consultarPedido('test-2c7050e8332c4a06bc986aa0455dc843');assert(prior.pedido?.id===48&&prior.estado==='cancelado'&&prior.reservaVencida===true&&prior.saldo==='0.00'&&prior.cobros?.length===0,'Cierre previo no confirmado');
    try{await read.client.consultarPedido(EXT);throw Error('ExternalId existente');}catch(e){if(e.status!==404||e.detalle?.detalle?.pagoGuardado||e.detalle?.detalle?.pagadoSinStock)throw e;}
  }
  const back=new DataSource({type:'mysql',host:'127.0.0.1',port:3306,database:'we_tech_back_v2',username:env.BACK_DB_USERNAME,password:env.BACK_DB_PASSWORD,entities:[CheckoutWgIntento,CheckoutWgPagoRegistro,Pedido,PedidoItem,ErpOutbox],synchronize:false,logging:false,extra:{connectionLimit:2}});await back.initialize();
  let final;
  try{
    const guard0=new LaboratorioWgGuard(env,fs.readFileSync(keyFile),read.client);await back.transaction('READ COMMITTED',m=>guard0.validarDB(m));
    const intents=new CheckoutWgIntentoService(back,{autorizacion:p.autorizacionId+'-alta'});
    if(command==='ejecutar'){
      const existing=await back.query('SELECT id FROM checkout_wg_intento WHERE external_id=?',[EXT]);assert(existing.length===0,'Intento previo: no crear ALTA');
      const customer=await read.client.buscarCliente(s.solicitud.documento.numero);assert(customer.existe===true&&customer.condicionIva==='CF'&&!customer.error,'Cliente cambio');
      const quote=await read.v3.quote(s.solicitud,s.owner),body=normalizarSolicitudPresupuestoWg({version:2,cotizacionId:quote.cotizacionId,solicitud:s.solicitud,cliente:s.cliente});const verifier=new ClienteCheckoutWg(read.client,true);await verifier.validar(body);
      const frozen=congelarPresupuestoWg(body,quote,EXT,Date.now()),raw=await read.client.leerItem('INS-MATE-BLAN'),item=raw.item||raw;
      const fingerprint=sha({alta:{...frozen.alta,fecha:null},total:quote.totalCentavos,documento:s.solicitud.documento,condicionIvaObservada:'CF',ivaIncluido:quote.lineas[0].ivaIncluidoOrigen});
      assert(fingerprint===s.condiciones&&quote.totalCentavos==='69900'&&!fiscalBlockers(item,quote,frozen.alta).length&&Number(item.disponibleWeb)>=1,'Precio/stock/huella cambiaron');
      const reserveEnv={...env,WG_LAB_FASE:'reserva',CHECKOUT_WG_HTTP_ACTIVO:'true',CHECKOUT_WG_RESERVAS_PRUEBA_ACTIVAS:'true',CHECKOUT_WG_RESERVA_UNICA_AUTORIZACION:p.autorizacionId+'-alta',WG_LAB_RESERVA_EXTERNAL_ID:EXT,WG_LAB_RESERVA_SKU:'INS-MATE-BLAN',WG_LAB_RESERVA_PRECIO:'699.00',WG_LAB_RESERVA_TOTAL_CENTAVOS:'69900',WG_LAB_AUTORIZACION_HASTA:new Date(Date.now()+10*60000).toISOString()};
      const service=new CheckoutWgReservaService(read.v3,intents,new ReservaWgHttp(new WgApiClient(new ConfigService(reserveEnv)),true,true),verifier);
      // Permanente: una sola ejecucion de ALTA por caso, incluso con dos CLI concurrentes.
      // Recuperar no borra esta marca ni vuelve a crear el pedido.
      fs.writeFileSync(path.join(directory,'ejecucion-integral-iniciada.json'),JSON.stringify({caso:s.id,externalId:EXT,huella:s.condiciones,inicio:new Date().toISOString()})+'\n',{flag:'wx'});
      p.estado='AUTORIZADO_POR_OPERADOR_EN_EJECUCION';s.estado='ENVIO_INICIADO';
      s.integral={altaIniciada:true,inicio:new Date().toISOString(),fase:'ALTA_INICIADA',auditFile,stockAntes:item.porDeposito};save(s);
      const result=await service.confirmarPreparado(s.owner,s.idempotencyKey,body,EXT);s.integral.intentoId=result.intentoId;s.integral.reserva=result;save(s);
      const remote=await read.client.consultarPedido(EXT);assert(result.estado==='RESERVADO'&&remote.estado==='reservado','Reserva no confirmada; recuperar por GET');
      const materialized=await intents.materializarPedido(result.intentoId,s.owner);assert(materialized.pedidoId,'Pedido local no materializado');
      s.integral.pedidoLocal=materialized.pedidoId;s.integral.pedidoWG=remote.pedido.id;s.integral.fase='RESERVA_CONFIRMADA';save(s);
      const operador=execFileSync('whoami.exe',[],{encoding:'utf8',windowsHide:true}).trim();
      s.integral.autorizacion=guard0.firmar({id:p.autorizacionId,accion:'SIMULAR_TRANSFERENCIA_LAB',operador,externalId:EXT,intentoId:result.intentoId,pedidoId:materialized.pedidoId,pedidoWG:remote.pedido.id,operacionPreparacion:p.operacionPreparacion,operacion:p.operacion,importeCentavos:'69900',huellaCondiciones:s.condiciones,venceMs:Math.min(Date.now()+10*60000,Date.parse(remote.reservaVence.replace(' ','T')+'-03:00'))});save(s);
    }
    const a=s.integral.autorizacion;
    if(!a){final={estado:'RECUPERACION_RESERVA_REQUIERE_REVISION',pedido:await read.client.consultarPedido(EXT),sinNuevoAlta:true};}
    else{
      const guard=new LaboratorioWgGuard(env,fs.readFileSync(keyFile),read.client,permisos.permiteCobro?p.operacion:undefined);
      const finEnv={...env,WG_LAB_FASE:'financiero-lab',WG_API_TIMEOUT_MS:'30000',WG_LAB_COBRO_EXTERNAL_ID:EXT,WG_LAB_COBRO_OPERACION:p.operacion,WG_LAB_COBRO_HASTA:new Date(a.datos.venceMs).toISOString()};
      // En recuperar el guard no tiene operacionDespachoAutorizada: enviar falla.
      const port=new CobroTransferenciaLabPort(guard,a,new WgApiClient(new ConfigService(finEnv)),true);
      const finance=new CheckoutWgFinancieroService(back,port,guard),lab=new TransferenciaLabService(back,guard,finance);
      let recordId=s.integral.registroV5;
      if(command==='ejecutar'){const registered=await lab.simular(a);recordId=registered.id;s.integral.registroV5=recordId;s.integral.fase='SIMULACION_REGISTRADA_V5';save(s);await finance.despachar(recordId);}
      else if(!recordId){const [r]=await back.query('SELECT id FROM checkout_wg_pago WHERE external_id=? AND clave_operacion=?',[EXT,createHash('sha256').update(JSON.stringify(['V5',p.operacion])).digest('hex')]);recordId=r?.id;}
      if(recordId)await finance.conciliarSoloLaboratorio(recordId);
      const remote=await read.client.consultarPedido(EXT);let factura;try{factura={http:200,validacion:evaluarFacturaLab(await read.client.consultarFactura(EXT))};}catch(e){factura={http:e.status??null,validacion:{completa:false,motivo:'FACTURA_PENDIENTE'}};}
      const [payment]=await back.query('SELECT id,estado,ultimo_motivo,ultimo_http FROM checkout_wg_pago WHERE id=?',[recordId||'']);
      const stockRaw=await read.client.leerItem('INS-MATE-BLAN'),stock=stockRaw.item||stockRaw;
      const applied=payment?.ultimo_motivo==='operacion_aplicada_confirmada';
      const cierre=applied?await lab.confirmarFinal(a,()=>read.client.consultarFactura(EXT)):{completa:false,motivo:'COBRO_NO_ATRIBUIDO'};
      const before=s.integral.stockAntes?.find(d=>d.deposito==='GARAGE'),after=stock.porDeposito?.find(d=>d.deposito==='GARAGE');
      const stockVerificado=!!before&&!!after&&Number(after.existencia)===Number(before.existencia)-1&&Number(after.comprometido)===Number(before.comprometido);
      const cobrosPublicos=Array.isArray(remote.cobros)?remote.cobros.map(c=>({numero:c.numero,operacion:c.operacion,importe:c.importe,medio:c.medio})):null;
      final={estado:cierre.completa&&stockVerificado?'COMPRA_LAB_COMPLETADA':'REVISION_O_FACTURA_PENDIENTE',externalId:EXT,pedidoWG:{id:remote.pedido?.id,origen:remote.pedido?.origen,externalId:remote.pedido?.externalId},estadoWG:remote.estado,saldo:remote.saldo,cobros:cobrosPublicos,factura,cierreLocal:cierre,financiero:payment,stockVerificado,stock:{disponibleWeb:stock.disponibleWeb,porDeposito:stock.porDeposito},simulada:true,acreditacionBancariaReal:false,sinTransferenciaBancaria:true};
    }
    s.integral.fase=final.estado;s.integral.ultimoResultado=final;s.estado=final.estado;save(s);
  }finally{await back.destroy();}
  const name='wg-integral-resultado-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
  // Nunca copiar cliente completo, firmas ni claves a evidencia publica.
  if(final?.pedido){final.pedido={estado:final.pedido.estado,pedido:final.pedido.pedido,saldo:final.pedido.saldo};}
  evidence(name,{fecha:new Date().toISOString(),caso:s.id,auditoriaHTTP:auditFile,resultado:final});console.log(JSON.stringify(final,null,2));
}
module.exports={checkCase};
if(require.main===module)main().catch(e=>{console.error(JSON.stringify({bloqueado:true,codigo:e.getResponse?.()?.code||e.code||e.clase||'EJECUCION_DETENIDA',consultarAntesDeReintentar:true,sinReintentoAutomatico:true}));process.exitCode=1;});
