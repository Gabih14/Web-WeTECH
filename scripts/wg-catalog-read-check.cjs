'use strict';
// Diagnostico de lectura: no ofrece rutas de pedidos, clientes ni cobros.
const path=require('node:path');
const {createRequire}=require('node:module');
const {sandboxEnv}=require('./wg-local.cjs');
async function main(){
  require('./corte-wg.cjs').exigirWgPrueba('lectura');
  const back=path.resolve(__dirname,'../../Back/api-we-tech-v2');
  const req=createRequire(path.join(back,'package.json'));
  req('reflect-metadata');
  req('ts-node').register({project:path.join(back,'tsconfig.json'),transpileOnly:true});
  const {ConfigService}=req('@nestjs/config');
  const {WgApiClient}=req(path.join(back,'src/erp/wg/wg-api.client.ts'));
  const {WgCatalogoService}=req(path.join(back,'src/erp/wg/wg-catalogo.service.ts'));
  const env=sandboxEnv(),client=new WgApiClient(new ConfigService(env));
  const identity=await client.identidad();
  console.log(JSON.stringify({etapa:'identidad',nombre:identity.nombre,permisos:identity.permisos}));
  const readOnly={leerItems:async(...args)=>{
    const result=await client.leerItems(...args);
    console.log(JSON.stringify({etapa:'pagina',solicitada:args[0],pagina:result.pagina,porPagina:result.porPagina,total:result.total,cantidad:result.items?.length}));
    return result;
  }};
  const catalog=new WgCatalogoService(new ConfigService(env),{leerCatalogo:()=>{throw Error('NG prohibido');}},readOnly);
  try{
    // La lectura interna conserva la causa que el endpoint publico oculta correctamente.
    const items=await catalog.leerTodo('MINORISTA');
    console.log(JSON.stringify({etapa:'catalogo',ok:true,cantidad:items.size}));
  }catch(e){
    const message=String(e.message).replaceAll(env.WG_API_TOKEN,'[redactado]');
    console.log(JSON.stringify({etapa:'catalogo',ok:false,tipo:e.constructor.name,status:e.status??null,motivo:message}));
    process.exitCode=1;
  }
}
main().catch(e=>{console.log(JSON.stringify({etapa:'conexion',ok:false,tipo:e.constructor.name,status:e.status??null,motivo:e.motivo??'No se pudo verificar la conexion WG'}));process.exitCode=1;});
