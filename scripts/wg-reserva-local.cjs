'use strict';
// CLI de operador: usa los servicios V3/V4 reales sin AppModule/cron/NG/Nave.
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { createRequire } = require('node:module');
const { randomUUID, createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { validateApproval } = require('./wg-reserva-policy.cjs');
const ROOT = path.resolve(__dirname,'..');
const BACKEND = path.resolve(ROOT,'../Back/api-we-tech-v2');
const PRIVATE = 'C:\\wetech\\reserva-v4-primera';
const STATE = path.join(PRIVATE,'caso.json');
const SECRET = 'C:\\wetech\\secrets\\wg-prueba.env';
const PIN = '71B2DB789F47B3E2E545673B128929DF106F66C066465BA93B8FBA502D710929';
const req = createRequire(path.join(BACKEND,'package.json'));
req('ts-node').register({ project:path.join(BACKEND,'tsconfig.json'), transpileOnly:true });
req('tsconfig-paths').register({baseUrl:BACKEND,paths:{'src/*':['src/*']}});
req('reflect-metadata');
const { ConfigService } = req('@nestjs/config');
const { WgApiClient } = require(path.join(BACKEND,'src/erp/wg/wg-api.client.ts'));
const { WgCatalogoService } = require(path.join(BACKEND,'src/erp/wg/wg-catalogo.service.ts'));
const { esIdentidadTunel } = require(path.join(BACKEND,'src/erp/wg/wg-tunnel-preflight.ts'));
const { CheckoutWgV3Service } = require(path.join(BACKEND,'src/erp/checkout-wg-v3/checkout-wg-v3.service.ts'));
const { congelarPresupuestoWg } = require(path.join(BACKEND,'src/erp/checkout-wg/checkout-wg.presupuesto.ts'));
const { decimalUnits } = require(path.join(BACKEND,'src/erp/checkout-wg-v3/checkout-wg-v3.domain.ts'));
const json = v => JSON.stringify(v,null,2)+'\n';
const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const conditionsHash = (quote,alta) => hash({items:alta.items,total:quote.totalCentavos,envio:alta.envio,
  lista:quote.lista,moneda:quote.moneda,factura:quote.factura,medio:quote.medio,
  fiscal:quote.lineas.map(line=>({ivaIncluidoOrigen:line.ivaIncluidoOrigen,alicuota:line.alicuota,
    precioMinoristaOrigen:line.precioMinoristaOrigen,monedaOrigen:line.monedaOrigen,cotizacionDolar:line.cotizacionDolar}))});
const save = (file,value) => fs.writeFileSync(file,json(value));

function profile() {
  // Lo usan todos los ensayos de reserva y cobro: tambien quedan retirados.
  require('./corte-wg.cjs').exigirWgPrueba('escritura');
  for (const key of ['NODE_DEBUG','DEBUG','NODE_TLS_REJECT_UNAUTHORIZED']) if (process.env[key]) throw new Error('Quitar debug/TLS inseguro');
  const base = parseEnv(fs.readFileSync(path.join(BACKEND,'.env'),'utf8'));
  // Solo se carga la llave en memoria; no se imprime/copia/persiste el perfil privado.
  const secret = parseEnv(fs.readFileSync(SECRET,'utf8'));
  const token = secret.WG_API_TOKEN || secret.WG_TOKEN;
  if (!token) throw new Error('Llave WG ausente en el perfil privado autorizado');
  const env = Object.fromEntries(['DB_HOST','DB_PORT','DB_NAME','DB_USERNAME','DB_PASSWORD','BACK_DB_HOST','BACK_DB_PORT','BACK_DB_NAME','BACK_DB_USERNAME','BACK_DB_PASSWORD','WG_CA_CERT'].map(k=>[k,base[k]]));
  return {...env,NODE_ENV:'development',APP_ENV:'test',ERP_SOLO_LECTURA:'true',WG_SSH_TUNNEL:'true',
    WG_TUNNEL_LAB:'wg-prueba-local-3306',WG_LAB_DESTINO_CONFIRMADO:'WG_PRUEBA',WG_LAB_FASE:'lectura',
    WG_API_URL:'https://192.168.10.50:8443',WG_API_TOKEN:token,WG_CA_SHA256:PIN,WG_API_TIMEOUT_MS:'5000',
    WG_PAUSA:'true',WG_API_ACTIVA:'false',WG_DESPACHO_ACTIVO:'false',CHECKOUT_WG_HTTP_ACTIVO:'false',CHECKOUT_WG_RESERVAS_PRUEBA_ACTIVAS:'false',
    PEDIDO_TRANSFER_APPROVAL_ENABLED:'false',STOCK_RESERVA_RECONCILIATION_ENABLED:'false',
    WG_LECTURAS_ACTIVAS:'true',WG_CATALOGO_MONEDA:'PES',WG_CATALOGO_MAYORISTA_AUTORIZADO:'false',
    NAVE_AUTH_URL:'',NAVE_PAYMENT_URL:'',CLIENT_ID:'',CLIENT_SECRET:''};
}

function services(env) {
  const client = new WgApiClient(new ConfigService(env));
  const blocked = () => { throw new Error('Puerto fuera del alcance: solo PES, cantidad 1, retiro y sin cupón'); };
  const catalog = new WgCatalogoService(new ConfigService(env),{leerCatalogo:blocked},client);
  // Puertos no usados en este caso fallan cerrado. No se sustituyen precios/stock WG.
  const v3 = new CheckoutWgV3Service(catalog,{findOne:blocked},{getVerifiedDistanceToDestination:blocked},
    {cotizarEnvio:blocked},{validarUsoCupon:blocked,resolverPorcentajePorModalidad:blocked},{leerIdentidades:blocked});
  return {client,catalog,v3};
}

async function identity(client) {
  if (!esIdentidadTunel(await client.identidad())) throw new Error('WG no acredita tienda-prueba con permisos exactos');
  return {nombre:'tienda-prueba',origen:'tienda',empresa:'principal',permisos:['catalogo','pedidos'],tlsVerificado:true};
}

function candidates(products) {
  const items = products.flatMap(p=>p.variantes).filter(v=>v.disponibilidadConfirmada &&
    v.comercialWg.visible && !v.comercialWg.esPadre && !v.comercialWg.discontinuado && v.comercialWg.disponibleWeb>=1 &&
    v.comercialWg.precios.MINORISTA?.moneda==='PES' && Number(v.comercialWg.precios.MINORISTA.precio)>0);
  const units = v => {const [a,b=''] = v.comercialWg.precios.MINORISTA.precio.split('.'); return BigInt(a+b.padEnd(4,'0'));};
  items.sort((a,b)=>units(a)<units(b)?-1:units(a)>units(b)?1:a.id.localeCompare(b.id));
  return items;
}

function publicItem(item) {
  return {sku:item.id,descripcion:item.comercialWg.descripcion,stockDisponibleWeb:item.comercialWg.disponibleWeb,
    minoristaOrigen:item.comercialWg.precios.MINORISTA,deposito:null,notaDeposito:'No se deduce de disponibleWeb ni se toma de NG'};
}

function directory() {
  if (fs.existsSync(PRIVATE)) return;
  fs.mkdirSync(PRIVATE);
  const sid = /S-1-5-[0-9-]+/.exec(execFileSync('whoami.exe',['/user','/fo','csv','/nh'],{encoding:'utf8',windowsHide:true}))[0];
  execFileSync('icacls.exe',[PRIVATE,'/inheritance:r','/grant:r',`*${sid}:(OI)(CI)F`,'*S-1-5-18:(OI)(CI)F'],{stdio:'pipe',windowsHide:true});
}

function fiscalBlockers(detail,quote,alta) {
  const price=detail.precios?.MINORISTA;
  const line=quote.lineas[0];
  const blockers=[];
  if(typeof price?.ivainc!=='boolean'||line.ivaIncluidoOrigen!==price.ivainc)blockers.push('INCLUSION_IVA_NO_COINCIDE_CON_FICHA');
  if(price?.moneda!=='PES'||decimalUnits(price.precio,4,'precio WG')!==decimalUnits(line.precioUnitarioPesos,4,'precio lista'))blockers.push('PRECIO_LISTA_CAMBIO');
  if(price?.ivainc===true&&decimalUnits(price.precio,4,'precio WG')!==decimalUnits(alta.items[0].precio,4,'precio ALTA'))blockers.push('PRECIO_FINAL_CON_IVA_NO_COINCIDE');
  return blockers;
}

async function requireNoPersistedAttempt(env,state) {
  const mysql=req('mysql2/promise');
  const connection=await mysql.createConnection({host:'127.0.0.1',port:3306,database:'we_tech_back_v2',user:env.BACK_DB_USERNAME,password:env.BACK_DB_PASSWORD});
  try {
    const [server]=await connection.query('SELECT @@server_uuid uuid,@@hostname hostname,VERSION() version');
    if(server[0].uuid!=='915c0e5e-6709-11f0-9792-bcfce7505c0e'||server[0].hostname!=='hachelon'||server[0].version!=='8.0.43')throw new Error('MySQL no coincide');
    await connection.query('SET SESSION TRANSACTION READ ONLY');
    const [rows]=await connection.execute('SELECT id,total_centavos,estado FROM checkout_wg_intento WHERE external_id=?',[state.externalId]);
    if(rows.length)throw new Error('Existe intento persistido: conservar total y consultar, no recotizar/reutilizar automáticamente');
  } finally {await connection.end();}
}

async function prepare(env) {
  const {snapshot,validatePrepared} = await import('./wg-mysql-local.mjs');
  validatePrepared(await snapshot('we_tech_back_v2'));
  const {client,catalog,v3} = services(env);
  const yo = await identity(client);
  const products = await catalog.leer();
  const choices = candidates(products);
  if (!choices.length) throw new Error('Sin artículos PES disponibles/cotizables');
  directory();
  let state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE,'utf8')) : {
    id:'primera-reserva-'+randomUUID().slice(0,8), externalId:'test-'+randomUUID().replaceAll('-',''),
    idempotencyKey:'wg-primera:'+randomUUID(),owner:'lab-owner:'+randomUUID(),autorizacion:'lab-primera-'+randomUUID(),
    estado:'PREPARACION',sku:(choices.find(v=>v.comercialWg.precios.MINORISTA.fiscal?.vigencia?.estado==='valido') || choices[0]).id,documento:{tipo:'DNI',numero:'99999999'},
    cliente:{nombres:'Ensayo',apellido:'WG PRUEBA',email:'ensayo-wg@example.invalid'},depositoConfirmado:null,
  };
  if (state.estado==='ENVIO_INICIADO' || state.estado==='RESPUESTA_REGISTRADA') throw new Error('Ya hay envío: consultar estado; no preparar otro');
  await requireNoPersistedAttempt(env,state);
  const item = choices.find(v=>v.id===state.sku);
  if (!item) throw new Error('SKU persistido no está disponible; no reemplazar automáticamente');
  const solicitud = {version:1,productos:[{sku:item.id,cantidad:1}],medio:'transfer',factura:'B',documento:state.documento,entrega:{modo:'pickup'}};
  const quote = await v3.quote(solicitud,state.owner);
  const body = {version:2,cotizacionId:quote.cotizacionId,solicitud,cliente:state.cliente};
  const frozen = congelarPresupuestoWg(body,quote,state.externalId,Date.now());
  if (frozen.alta.items.length!==1 || frozen.alta.items[0].ajuste!==0) throw new Error('El presupuesto no coincide con el caso sin ajustes');
  const raw = await client.leerItem(state.sku);
  const detail = raw.item && typeof raw.item==='object' ? raw.item : raw;
  const deposit = typeof detail.deposito==='string' ? detail.deposito :
    detail.deposito && typeof detail.deposito.id==='string' ? detail.deposito.id : null;
  const deposits = Array.isArray(detail.porDeposito) ? detail.porDeposito.map(d=>({deposito:d.deposito,existencia:d.existencia,comprometido:d.comprometido})) : [];
  const blockers = fiscalBlockers(detail,quote,frozen.alta);
  if (!deposits.length && !deposit) blockers.push('DEPOSITO_NO_OBSERVABLE');
  const preview = {fecha:new Date().toISOString(),id:state.id,estado:'PENDIENTE_AUTORIZACION',identidad:yo,
    articulo:publicItem(item),cantidad:1,entrega:'retiro',cupon:null,medio:'TRANSFERENCIA',
    totalCentavos:quote.totalCentavos,moneda:quote.moneda,cotizacion:quote,
    externalId:state.externalId,idempotencyKeySha256:hash(state.idempotencyKey),
    depositoObservado:deposit,porDeposito:deposits,depositoConfirmado:state.depositoConfirmado,
    fiscalOrigen:detail.precios?.MINORISTA,bloqueos: blockers,aptaParaAutorizar:blockers.length===0,
    huellaCondiciones:conditionsHash(quote,frozen.alta),
    solicitudV4:body,postWGPrevisto:frozen.alta,postRemotoEjecutado:false};
  const history=state.historialCotizaciones||[];
  if(state.preview&&state.preview.totalCentavos!==quote.totalCentavos)history.push({fecha:new Date().toISOString(),totalAnterior:state.preview.totalCentavos,totalNuevo:quote.totalCentavos,envioPrevio:false,autorizacionAnteriorNoReutilizable:true});
  state = {...state,historialCotizaciones:history,estado:'PENDIENTE_AUTORIZACION',solicitud,preview,condiciones:conditionsHash(quote,frozen.alta),preparadoEn:new Date().toISOString()};
  save(STATE,state);
  save(path.join(ROOT,'docs/evidence/wg-reserva-v4-prevista.json'),preview);
  console.log(json(preview));
}

async function reserve(env,args) {
  const state = JSON.parse(fs.readFileSync(STATE,'utf8'));
  validateApproval(state,args);
  const {snapshot,validatePrepared} = await import('./wg-mysql-local.mjs');
  validatePrepared(await snapshot('we_tech_back_v2'));
  const read = services(env);
  await identity(read.client);
  const quote = await read.v3.quote(state.solicitud,state.owner);
  const body = {version:2,cotizacionId:quote.cotizacionId,solicitud:state.solicitud,cliente:state.cliente};
  const frozen = congelarPresupuestoWg(body,quote,state.externalId,Date.now());
  if (conditionsHash(quote,frozen.alta)!==state.condiciones) throw new Error('Cambió el presupuesto o su condición fiscal: mostrar de nuevo, no reservar');
  const fresh = await read.client.leerItem(state.sku);
  const item = fresh.item || fresh;
  if(fiscalBlockers(item,quote,frozen.alta).length)throw new Error('La ficha actual difiere de las condiciones fiscales cotizadas; no reservar');
  const {DataSource} = req('typeorm');
  const {CheckoutWgIntento} = require(path.join(BACKEND,'src/erp/checkout-wg/checkout-wg-intento.entity.ts'));
  const {CheckoutWgIntentoService} = require(path.join(BACKEND,'src/erp/checkout-wg/checkout-wg-intento.service.ts'));
  const {CheckoutWgReservaService} = require(path.join(BACKEND,'src/erp/checkout-wg/checkout-wg-reserva.service.ts'));
  const {ReservaWgHttp} = require(path.join(BACKEND,'src/erp/checkout-wg/reserva-wg-http.adapter.ts'));
  const back = new DataSource({name:'back',type:'mysql',host:'127.0.0.1',port:3306,database:'we_tech_back_v2',
    username:env.BACK_DB_USERNAME,password:env.BACK_DB_PASSWORD,entities:[CheckoutWgIntento],synchronize:false,logging:false,
    extra:{connectionLimit:2}});
  await back.initialize();
  try {
    const [instance] = await back.query('SELECT @@server_uuid uuid, @@hostname hostname, @@port port,VERSION() version');
    if (instance.uuid!=='915c0e5e-6709-11f0-9792-bcfce7505c0e' || instance.hostname!=='hachelon' || Number(instance.port)!==3306 || instance.version!=='8.0.43') throw new Error('Identidad MySQL diferente');
    const existing = await back.query('SELECT id FROM checkout_wg_intento WHERE external_id=?',[state.externalId]);
    const quota = await back.query('SELECT intento_id FROM checkout_wg_reserva_lab WHERE autorizacion=?',[state.autorizacion]);
    if (existing.length || quota.length) throw new Error('Hay evidencia anterior: consultar sin reenviar ni cambiar la clave');
    const writeEnv = {...env,WG_LAB_FASE:'reserva',CHECKOUT_WG_HTTP_ACTIVO:'true',CHECKOUT_WG_RESERVAS_PRUEBA_ACTIVAS:'true',
      CHECKOUT_WG_RESERVA_UNICA_AUTORIZACION:state.autorizacion,WG_LAB_RESERVA_EXTERNAL_ID:state.externalId,
      WG_LAB_RESERVA_SKU:state.sku,WG_LAB_RESERVA_PRECIO:frozen.alta.items[0].precio,
      WG_LAB_RESERVA_TOTAL_CENTAVOS:quote.totalCentavos,WG_LAB_AUTORIZACION_HASTA:new Date(Date.now()+10*60*1000).toISOString()};
    const client = new WgApiClient(new ConfigService(writeEnv));
    const intentos = new CheckoutWgIntentoService(back,{autorizacion:state.autorizacion});
    const reservas = new CheckoutWgReservaService(read.v3,intentos,new ReservaWgHttp(client,true,true));
    // Persistencia antes de entrar a V4: ni timeout ni caída habilitan otro envío.
    state.estado='ENVIO_INICIADO'; state.envio={fecha:new Date().toISOString(),body}; save(STATE,state);
    const view = await reservas.confirmarPreparado(state.owner,state.idempotencyKey,body,state.externalId);
    await intentos.materializarPedido(view.intentoId,state.owner);
    state.estado='RESPUESTA_REGISTRADA'; state.resultado=view; save(STATE,state);
    console.log(json(view));
  } finally { await back.destroy(); }
}

async function status(env) {
  const state = JSON.parse(fs.readFileSync(STATE,'utf8'));
  const {client} = services(env);
  const yo = await identity(client);
  let remote;
  try {
    const result = await client.consultarPedido(state.externalId);
    remote={http:200,estado:result.estado??null};
  } catch (error) {
    remote={http:error.status??null,clase:error.clase??'sin_respuesta'};
  }
  console.log(json({id:state.id,identidad:yo,externalId:state.externalId,estadoLocal:state.estado,observacionRemota:remote,
    autorizaReenvio:false,nota:'Un 404, especialmente tras 07:30, no autoriza recrear la reserva.'}));
}

async function main() {
  const command = process.argv[2];
  if (!['leer','inspeccionar','preparar','reservar','estado'].includes(command)) throw new Error('Uso: wg-reserva-local.cjs leer|inspeccionar|preparar|estado|reservar --autorizar <caso> --huella <condiciones>');
  if (command==='reservar') validateApproval(JSON.parse(fs.readFileSync(STATE,'utf8')),process.argv.slice(3));
  const env = profile();
  if (command==='preparar') return prepare(env);
  if (command==='reservar') return reserve(env,process.argv.slice(3));
  if (command==='estado') return status(env);
  const {client,catalog} = services(env);
  const yo = await identity(client);
  const products = await catalog.leer();
  if (command==='inspeccionar') {
    const item = candidates(products).find(v=>v.id==='INS-MATE-BLAN');
    if (!item) throw new Error('SKU candidato ya no disponible');
    const raw = await client.leerItem(item.id);
    const detail = raw.item && typeof raw.item==='object' ? raw.item : raw;
    console.log(json({identidad:yo,sku:item.id,camposFicha:Object.keys(detail),precios:detail.precios,
      disponibleWeb:detail.disponibleWeb,porDeposito:detail.porDeposito,deposito:detail.deposito,
      existencia:detail.existencia,comprometido:detail.comprometido,postRemotoEjecutado:false}));
    return;
  }
  console.log(json({identidad:yo,articulosDisponibles:candidates(products).slice(0,6).map(publicItem),postRemotoEjecutado:false}));
}

module.exports={validateApproval,profile,services,identity,fiscalBlockers};
if (require.main===module) main().catch(error=>{
  const response = typeof error.getResponse==='function' ? error.getResponse() : null;
  console.error(json({ok:false,codigo:response?.code || error.clase || error.code || 'PREPARACION_BLOQUEADA',
    motivo:error.sql || error.config || error.code ? 'Preparación detenida; no se imprime contenido privado' : error.motivo || 'No se pudo preparar la reserva; revisar contrato y perfil',postRemotoEjecutado:false}));
  process.exitCode=1;
});
