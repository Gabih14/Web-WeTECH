'use strict';
// Preflight exclusivamente de lectura. No importa ni invoca el ejecutor de reserva.
const fs=require('node:fs'),path=require('node:path');
const {parseEnv}=require('node:util');
const {createRequire}=require('node:module');
const {createHash}=require('node:crypto');
const ROOT=path.resolve(__dirname,'..');
const BACKEND=path.resolve(ROOT,'../Back/api-we-tech-v2');
const req=createRequire(path.join(BACKEND,'package.json'));
const EXPECTED={id:'primera-reserva-3f367abe',sku:'INS-MATE-BLAN',externalId:'test-6e9e93ab6a224bf39749cb6aad529206',
 totalCentavos:'69900',huella:'f10b45e790702f2a56ae278bf98e9e3724ef6beece743128667e24cc45439391',
 claveHuella:'e8a0d070a1de36fcfff25bf6c197cd12ea9b7e00c152cfa59d003b5019c97c8a'};
const STATE='C:\\wetech\\reserva-v4-primera\\caso.json';
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const json=value=>JSON.stringify(value,null,2)+'\n';
const assert=(condition,message)=>{if(!condition)throw Error(message);};

async function localCheck(state){
 const {assertIdentity,validatePrepared}=await import('./wg-mysql-local.mjs');
 const env=parseEnv(fs.readFileSync(path.join(BACKEND,'.env'),'utf8'));
 assert(['127.0.0.1','localhost'].includes(env.BACK_DB_HOST)&&env.BACK_DB_NAME==='we_tech_back_v2'&&String(env.BACK_DB_PORT||3306)==='3306','Perfil MySQL diferente');
 const connection=await req('mysql2/promise').createConnection({host:'127.0.0.1',port:3306,database:'we_tech_back_v2',user:env.BACK_DB_USERNAME,password:env.BACK_DB_PASSWORD,supportBigNumbers:true,bigNumberStrings:true,connectTimeout:3000});
 try{
  const [ids]=await connection.query('SELECT DATABASE() db,VERSION() version,@@hostname hostname,@@port port,@@server_uuid uuid,@@datadir datadir,@@sql_mode sqlMode,@@foreign_key_checks fk');
  assertIdentity(ids[0],connection.connection.stream.remoteAddress,'we_tech_back_v2');
  await connection.query('SET SESSION TRANSACTION READ ONLY');
  await connection.beginTransaction();
  const [tables]=await connection.query('SELECT TABLE_NAME name,ENGINE engine,TABLE_TYPE type FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()');
  const [columns]=await connection.query('SELECT TABLE_NAME tabla,COLUMN_NAME nombre,COLUMN_TYPE tipo,IS_NULLABLE nulo,COLUMN_DEFAULT defecto,COLLATION_NAME collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION');
  const [indexes]=await connection.query('SELECT TABLE_NAME tabla,INDEX_NAME nombre,NON_UNIQUE noUnico,SEQ_IN_INDEX orden,COLUMN_NAME columna FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX');
  const [constraints]=await connection.query('SELECT tc.TABLE_NAME tabla,tc.CONSTRAINT_NAME nombre,tc.CONSTRAINT_TYPE tipo,tc.ENFORCED enforced,kcu.COLUMN_NAME columna,kcu.REFERENCED_TABLE_NAME refTabla,kcu.REFERENCED_COLUMN_NAME refColumna FROM information_schema.TABLE_CONSTRAINTS tc LEFT JOIN information_schema.KEY_COLUMN_USAGE kcu ON kcu.CONSTRAINT_SCHEMA=tc.CONSTRAINT_SCHEMA AND kcu.TABLE_NAME=tc.TABLE_NAME AND kcu.CONSTRAINT_NAME=tc.CONSTRAINT_NAME WHERE tc.CONSTRAINT_SCHEMA=DATABASE()');
  validatePrepared({objects:Object.fromEntries(tables.map(t=>[t.name,t])),columns,indexes,constraints});
  const counts={};
  for(const table of ['pedido','pedido_item','erp_outbox','checkout_wg_intento','checkout_wg_reserva_lab','checkout_wg_pago']){
   const [r]=await connection.query(`SELECT COUNT(*) n FROM \`${table}\``);counts[table]=Number(r[0].n);
  }
  const caseRows={};
  for(const table of ['pedido','erp_outbox','checkout_wg_intento','checkout_wg_pago']){
   const [r]=await connection.execute(`SELECT COUNT(*) n FROM \`${table}\` WHERE external_id=?`,[EXPECTED.externalId]);caseRows[table]=Number(r[0].n);
  }
  const [quota]=await connection.execute('SELECT COUNT(*) n FROM checkout_wg_reserva_lab WHERE autorizacion=? OR external_id=?',[state.autorizacion,EXPECTED.externalId]);
  caseRows.checkout_wg_reserva_lab=Number(quota[0].n);
  const [sessions]=await connection.query("SELECT COMMAND command,COUNT(*) n FROM information_schema.PROCESSLIST WHERE ID<>CONNECTION_ID() AND COMMAND<>'Daemon' GROUP BY COMMAND");
  await connection.rollback();
  return {identity:ids[0],physical:connection.connection.stream.remoteAddress,esquemaV4V5Correcto:true,counts,caseRows,
    sesionesAjenas:sessions.map(r=>({estado:r.command,cantidad:Number(r.n)})),
    escritorEstrictoSinSesionesAjenas:sessions.length===0,
    soloLectura:true};
 }finally{await connection.end();}
}

function checkState(state){
 assert(state.id===EXPECTED.id&&state.externalId===EXPECTED.externalId&&state.sku===EXPECTED.sku,'Identidad del caso diferente');
 assert(sha(state.idempotencyKey)===EXPECTED.claveHuella,'La clave persistida difiere; no generar otra');
 assert(state.condiciones===EXPECTED.huella&&state.preview?.totalCentavos===EXPECTED.totalCentavos,'Preparación monetaria diferente');
 assert(state.estado==='PENDIENTE_AUTORIZACION'&&!state.envio,'Hay un envío previo: solo consultar estado');
 assert(state.solicitud?.productos?.length===1&&state.solicitud.productos[0].sku===EXPECTED.sku&&state.solicitud.productos[0].cantidad===1&&
   state.solicitud.medio==='transfer'&&state.solicitud.entrega?.modo==='pickup'&&!state.solicitud.codigoCupon,'Solicitud distinta de la preparación revisada');
}

async function main(){
 const localOnly=process.argv[2]==='--local';
 assert(process.argv.length===(localOnly?3:2),'Solo se admite preflight o --local; no hay operación de escritura');
 const state=JSON.parse(fs.readFileSync(STATE,'utf8'));checkState(state);
 const result={fecha:new Date().toISOString(),caso:EXPECTED.id,externalId:EXPECTED.externalId,
  claveIdempotenciaHuella:EXPECTED.claveHuella,algoritmoHuellaClave:'SHA-256 de JSON.stringify(clave), igual a la preparación original',
  huellaCondicionesEsperada:EXPECTED.huella,identidadPersistidaConservada:true,postRemotoEjecutado:false,
  autorizacionEscrituraRecibida:false,apto:false,bloqueos:[],local:await localCheck(state)};
 if(Object.values(result.local.caseRows).some(n=>n!==0))result.bloqueos.push('EXISTE_EVIDENCIA_PREVIA_DEL_CASO_NO_REENVIAR');
 if(!result.local.escritorEstrictoSinSesionesAjenas)result.bloqueos.push('OTRAS_SESIONES_MYSQL_BLOQUEAN_EJECUTOR_ESTRICTO');
 if(!localOnly){
  const {profile,services,identity,fiscalBlockers}=require('./wg-reserva-local.cjs');
  const {ConfigService}=req('@nestjs/config');
  const {validarPerfilLaboratorioTunel}=require(path.join(BACKEND,'src/erp/wg/wg-tunnel-lab.ts'));
  const {congelarPresupuestoWg}=require(path.join(BACKEND,'src/erp/checkout-wg/checkout-wg.presupuesto.ts'));
  const env=profile();
  validarPerfilLaboratorioTunel(new ConfigService(env),new URL(env.WG_API_URL),fs.readFileSync(env.WG_CA_CERT));
  const {client,v3}=services(env);
  try{
   result.wg={identidad:await identity(client),destino:'https://192.168.10.50:8443/api/servicio/pedidos',socket:'127.0.0.1:8443',fase:'lectura',cobrosBloqueados:true,naveSinConfigurar:true};
   try{await client.consultarPedido(EXPECTED.externalId);result.bloqueos.push('PEDIDO_REMOTO_YA_EXISTENTE');result.wg.consultaPreviaHTTP=200;}
   catch(error){
    result.wg.consultaPreviaHTTP=error.status??null;
    const detail=error.detalle?.detalle;
    if(error.status!==404||detail?.pagoGuardado||detail?.pagadoSinStock||detail?.caminoViejo||detail?.pagoNoCubre)throw Error('Consulta previa remota no permite primer ALTA');
   }
   const quote=await v3.quote(state.solicitud,state.owner);
   const body={version:2,cotizacionId:quote.cotizacionId,solicitud:state.solicitud,cliente:state.cliente};
   const frozen=congelarPresupuestoWg(body,quote,state.externalId,Date.now());
   const raw=await client.leerItem(EXPECTED.sku),item=raw.item||raw;
   result.bloqueos.push(...fiscalBlockers(item,quote,frozen.alta));
   if(quote.totalCentavos!==EXPECTED.totalCentavos||frozen.alta.items[0]?.precio!=='699.00'||frozen.alta.pago.importe!=='699.00')result.bloqueos.push('IMPORTE_CAMBIO');
   if(item.visible!==true||item.esPadre!==false||item.discontinuado!==false||Number(item.disponibleWeb)<1)result.bloqueos.push('STOCK_O_VISIBILIDAD_NO_CONFIRMADOS');
   const freshHash=sha({items:frozen.alta.items,total:quote.totalCentavos,envio:frozen.alta.envio,lista:quote.lista,moneda:quote.moneda,factura:quote.factura,medio:quote.medio,
    fiscal:quote.lineas.map(l=>({ivaIncluidoOrigen:l.ivaIncluidoOrigen,alicuota:l.alicuota,precioMinoristaOrigen:l.precioMinoristaOrigen,monedaOrigen:l.monedaOrigen,cotizacionDolar:l.cotizacionDolar}))});
   result.huellaCondicionesActual=freshHash;
   result.huellaCoincide=freshHash===EXPECTED.huella;
   if(!result.huellaCoincide)result.bloqueos.push('CONDICIONES_CAMBIARON');
   result.articulo={sku:item.id,precioLista:item.precios?.MINORISTA,disponibleWeb:item.disponibleWeb,
    porDeposito:Array.isArray(item.porDeposito)?item.porDeposito.map(d=>({deposito:d.deposito,existencia:d.existencia,comprometido:d.comprometido})):[]};
   result.solicitudV4=body;result.postWGPrevisto=frozen.alta;result.cotizacionVenceEn=quote.venceEn;
   result.comando=`node scripts/wg-reserva-local.cjs reservar --autorizar ${EXPECTED.id} --huella ${EXPECTED.huella}`;
  }catch(error){result.bloqueos.push('LECTURA_WG_NO_CONFIRMADA');result.errorWG={clase:error.clase??'preflight',http:error.status??null};}
 }else result.bloqueos.push('PENDIENTE_WG_NO_CONSULTADO_EN_MODO_LOCAL');
 result.apto=result.bloqueos.length===0;
 const suffix=localOnly?'local':'final';
 const destination=path.join(ROOT,`docs/evidence/wg-reserva-preflight-${suffix}-20261225.json`);
 fs.writeFileSync(destination,json(result));console.log(json(result));
 if(!result.apto)process.exitCode=1;
}
main().catch(error=>{console.error(json({ok:false,motivo:error.code||error.sql?'Preflight bloqueado sin mostrar datos privados':error.message,postRemotoEjecutado:false}));process.exitCode=1;});
