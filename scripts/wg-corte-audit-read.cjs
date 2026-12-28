'use strict';
// SOLO lectura SQL local, archivos locales y Git. Nunca importa el dump ni conecta WG/Nave.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{createRequire}=require('node:module'),{execFileSync}=require('node:child_process');
const {sandboxEnv}=require('./wg-local.cjs');
const ROOT=path.resolve(__dirname,'..'),BACK=path.resolve(ROOT,'../Back/api-we-tech-v2');
const EXT='test-dc20a9aeee464652a807c419aa3d9038';
const stable=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:a>b?1:0)):x);
const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true}).trim();
async function main(){
  const evidence={fecha:new Date().toISOString(),soloLectura:true,git:{},documentos:[],tablas:[],bases:[],reserva27:null,privado:null};
  for(const [name,cwd,base]of[['frontend',ROOT,'49ad70b'],['backend',BACK,'8d663b1']])evidence.git[name]={rama:git(cwd,'branch','--show-current'),head:git(cwd,'rev-parse','HEAD'),referencia:base,status:git(cwd,'status','--porcelain').split('\n').filter(Boolean),archivos:git(cwd,'diff','--name-only',base).split('\n').filter(Boolean)};
  const docs=path.resolve(ROOT,'../NG a WG/Docs del local');
  for(const file of fs.readdirSync(docs).filter(n=>n.startsWith('20261227 - Gabriel -')))evidence.documentos.push({nombre:file,bytes:fs.statSync(path.join(docs,file)).size,sha256:sha(fs.readFileSync(path.join(docs,file)))});
  const dump=fs.readFileSync(path.join(docs,'20261227 - Gabriel - Cinco tablas para tu base de pruebas.sql'),'utf8');
  const tableBlocks=[...dump.matchAll(/CREATE TABLE `([^`]+)` \(([\s\S]*?)\) ENGINE=([^;]+);/g)];
  const req=createRequire(path.join(BACK,'package.json')),mysql=req('mysql2/promise'),env=sandboxEnv();
  const connections=[];
  try{
    for(const prefix of ['DB','BACK_DB']){
      if(env[prefix+'_HOST']!=='127.0.0.1'||env[prefix+'_PORT']!=='3306')throw Error('Destino SQL no local');
      const c=await mysql.createConnection({host:env[prefix+'_HOST'],port:3306,user:env[prefix+'_USERNAME'],password:env[prefix+'_PASSWORD'],database:env[prefix+'_NAME']});connections.push(c);
      const [[identity]]=await c.query('SELECT DATABASE() db,@@hostname hostname,@@server_uuid uuid,VERSION() version');
      if(identity.uuid!=='915c0e5e-6709-11f0-9792-bcfce7505c0e'||identity.hostname!=='hachelon'||identity.version!=='8.0.43'||identity.db!==(prefix==='DB'?'wetech-nac-v3':'we_tech_back_v2')||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(c.connection.stream.remoteAddress))throw Error('Identidad SQL no autorizada');
      await c.query('SET SESSION TRANSACTION READ ONLY');await c.query('START TRANSACTION READ ONLY');
      evidence.bases.push({...identity,socket:c.connection.stream.remoteAddress+':'+c.connection.stream.remotePort});
    }
    const [catalog,back]=connections;
    for(const [i,match]of tableBlocks.entries()){
      const name=match[1];if(!/^[a-z_]+$/.test(name))throw Error('Tabla no esperada');
      const segment=dump.slice(match.index,tableBlocks[i+1]?.index??dump.length);
      const columns=[...match[2].matchAll(/^\s*`([^`]+)` (.+?)(?:,)?\r?$/gm)].map(m=>({nombre:m[1],definicion:m[2]}));
      const [actual]=await catalog.query('SELECT COLUMN_NAME nombre,COLUMN_TYPE tipo,IS_NULLABLE nullable,COLLATION_NAME collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? ORDER BY ORDINAL_POSITION',[name]);
      const [[count]]=await catalog.query('SELECT COUNT(*) cantidad FROM `'+name+'`');
      evidence.tablas.push({nombre:name,filasDump:(segment.match(/^\(/gm)||[]).length,filasLocales:count.cantidad,engineDump:match[3],columnasDump:columns,columnasLocales:actual,faltanLocales:columns.map(c=>c.nombre).filter(n=>!actual.some(c=>c.nombre===n)),adicionalesLocales:actual.map(c=>c.nombre).filter(n=>!columns.some(c=>c.nombre===n))});
    }
    const [[clients]]=await catalog.query('SELECT COUNT(*) cantidad FROM vta_cliente');evidence.clientesLocalesSoloCantidad=clients.cantidad;
    const [pedido]=await back.query('SELECT id,external_id,estado,metodo_pago,erp_camino,CAST(total AS CHAR) total,CAST(total_wg_centavos AS CHAR) totalCentavos FROM pedido WHERE external_id=?',[EXT]);
    const [intento]=await back.query('SELECT id,external_id,pedido_id,estado,CAST(total_centavos AS CHAR) totalCentavos,CAST(creado_ms AS CHAR) creadoMs,CAST(actualizado_ms AS CHAR) actualizadoMs,JSON_EXTRACT(reserva,\'$.confirmada\') confirmada FROM checkout_wg_intento WHERE external_id=?',[EXT]);
    const [[pago]]=await back.query('SELECT COUNT(*) cantidad FROM checkout_wg_pago WHERE external_id=?',[EXT]);
    const [[outbox]]=await back.query('SELECT COUNT(*) cantidad FROM erp_outbox WHERE external_id=?',[EXT]);
    evidence.reserva27={pedido,intento,pagos:pago.cantidad,outbox:outbox.cantidad};
    const [constraints]=await back.query('SELECT TABLE_NAME tabla,CONSTRAINT_NAME nombre,CONSTRAINT_TYPE tipo,ENFORCED activa FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (\'pedido\',\'checkout_wg_intento\',\'checkout_wg_pago\',\'erp_outbox\',\'checkout_wg_reserva_lab_uso\')');evidence.restricciones=constraints;
    const privateRoot='C:/wetech/wg-sandbox-local';
    const read=file=>{const value=JSON.parse(fs.readFileSync(path.join(privateRoot,file),'utf8'));const mac=crypto.createHmac('sha256',env.TIENDA_CONTEXTO_SECRET).update('wetech-sandbox-v1:'+stable(value.data)).digest('hex');if(mac!==value.mac)throw Error('Evidencia privada no verificable');return value.data;};
    const index=read('external-'+EXT+'.json'),op=read('op-'+index.id+'.json');
    if(op.externalId!==EXT)throw Error('Identidad de evidencia distinta');
    const observations=fs.readdirSync(privateRoot).filter(n=>n.startsWith('get-'+op.id+'-')).sort().map(read);
    evidence.privado={operacion:op.id,externalId:op.externalId,creadaMs:op.creadaMs,huellaClave:sha(JSON.stringify(op.key)),productos:op.quote.lineas.map(l=>({sku:l.sku,descripcion:l.descripcion,cantidad:l.cantidad,subtotalCentavos:l.subtotalCentavos})),totalCentavos:op.quote.totalCentavos,observaciones:observations.map(o=>({at:o.at,data:o.data})),inicio:read('inicio-'+op.id+'.json').at,post:read('post-'+op.id+'.json').at};
    evidence.manifiesto=[];
    for(const [repo,cwd]of[['backend',BACK],['frontend',ROOT]]){
      const files=[...new Set([...git(cwd,'diff','--name-only','HEAD').split('\n'),...git(cwd,'ls-files','--others','--exclude-standard').split('\n')])].filter(n=>/^(src|scripts|tests)\//.test(n)&&/\.(ts|tsx|cjs|mjs)$/.test(n));
      for(const file of files)evidence.manifiesto.push({repo,archivo:file,sha256:sha(fs.readFileSync(path.join(cwd,file)))});
    }
  }finally{for(const c of connections){await c.rollback().catch(()=>{});await c.end();}}
  let output=path.join(ROOT,'docs/evidence/'+(process.argv.includes('--final')?'wg-corte-auditoria-final-20261228.json':'wg-corte-auditoria-20261228.json'));
  if(fs.existsSync(output))output=output.replace(/\.json$/, '-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');
  fs.writeFileSync(output,JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({evidencia:output,bases:evidence.bases,tablas:evidence.tablas.map(t=>({tabla:t.nombre,dump:t.filasDump,local:t.filasLocales,faltan:t.faltanLocales,adicionales:t.adicionalesLocales})),reserva27:evidence.reserva27,privado:{...evidence.privado,observaciones:evidence.privado.observaciones.length}},null,2));
}
main().catch(()=>{console.error('Auditoria detenida. No se aplicaron cambios SQL ni escrituras remotas; revisar identidad, esquema o evidencia privada.');process.exitCode=1;});
