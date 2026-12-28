'use strict';
const fs=require('node:fs'),path=require('node:path');
const {profile,services,identity}=require('./wg-reserva-local.cjs');
const backend=path.resolve(__dirname,'../../Back/api-we-tech-v2');
const {congelarPresupuestoWg,verificarAltaWg}=require(path.join(backend,'src/erp/checkout-wg/checkout-wg.presupuesto.ts'));
// Compilar solo el validador puro del frontend en memoria, sin cambiar el loader del backend.
const Module=require('node:module');
const frontFile=path.resolve(__dirname,'../src/utils/wgQuote.ts');
const frontModule=new Module(frontFile,module);
frontModule.filename=frontFile;
frontModule.paths=Module._nodeModulePaths(path.dirname(frontFile));
frontModule._compile(require('sucrase').transform(fs.readFileSync(frontFile,'utf8'),{transforms:['typescript','imports']}).code,frontFile);
const {assertWgQuote}=frontModule.exports;
async function main(){
 const {client,catalog,v3}=services(profile());const yo=await identity(client);
 const products=await catalog.leer();const all=products.flatMap(p=>p.variantes).filter(v=>v.disponibilidadConfirmada&&v.comercialWg.disponibleWeb>=1&&v.comercialWg.precios.MINORISTA?.moneda==='PES');
 const targets=new Map();
 for(const item of [all.find(v=>v.id==='INS-MATE-BLAN'),...['10.50','21.00'].map(rate=>all.find(v=>v.id!=='INS-MATE-BLAN'&&v.comercialWg.precios.MINORISTA.fiscal?.alicuota?.valor===rate))])if(item)targets.set(item.id,item);
 const results=[];
 for(const item of targets.values()){
  const request={version:1,productos:[{sku:item.id,cantidad:1}],medio:item.id==='INS-MATE-BLAN'?'transfer':'online',factura:'B',documento:{tipo:'DNI',numero:'99999999'},entrega:{modo:'pickup'}};
  const quote=await v3.quote(request,'auditoria-local-precios');
  assertWgQuote(quote);
  const frozen=congelarPresupuestoWg({version:2,cotizacionId:quote.cotizacionId,solicitud:request,cliente:{razonSocial:'Ensayo precio WG'}},quote,'test-'+'e'.repeat(32),Date.now());
  const summary=verificarAltaWg(frozen.alta,quote,frozen.alta.externalId);
  results.push({sku:item.id,precioApi:item.comercialWg.precios.MINORISTA.precio,ivaincApi:item.comercialWg.precios.MINORISTA.fiscal.ivainc,
   linea:quote.lineas[0],totalV3Centavos:quote.totalCentavos,totalV4:summary.total,frontendValida:true,postRemotoEjecutado:false});
 }
 const output={fecha:new Date().toISOString(),identidad:yo,muestras:results,postRemotoEjecutado:false};
 fs.writeFileSync(path.join(__dirname,'../docs/evidence/wg-precios-validacion-viva-20261224.json'),JSON.stringify(output,null,2)+'\n');
 console.log(JSON.stringify(output,null,2));
}
main().catch(error=>{console.error(JSON.stringify({ok:false,codigo:error.clase||error.code||'VERIFICACION_BLOQUEADA',postRemotoEjecutado:false}));process.exitCode=1;});
