'use strict';
// Solo GET de catálogos autorizados; no lee la base WG ni modifica precios.
const fs = require('node:fs');
const path = require('node:path');
const {profile,services,identity} = require('./wg-reserva-local.cjs');
async function main() {
  const {client}=services(profile());
  const yo=await identity(client);
  const result={fecha:new Date().toISOString(),identidad:yo,listas:{},fuente:'API WG PRUEBA',postRemotoEjecutado:false};
  for(const list of ['MINORISTA','MAYORISTA']) {
    const rows=[];
    let denied=null;
    for(let page=1;page<=50;page++) {
      let body;
      try { body=await client.leerItems(page,200,list); }
      catch(error) { if(error.status===403){denied=403;break;} throw error; }
      if(!Array.isArray(body.items)||body.pagina!==page||body.porPagina!==200||!Number.isSafeInteger(body.total))throw Error('Contrato de paginación no válido');
      rows.push(...body.items);
      if(rows.length===body.total)break;
      if(rows.length>body.total||body.items.length<200||page===50)throw Error('Catálogo incompleto');
    }
    const groups=new Map();
    const samples=[];
    for(const item of rows) for(const [name,price] of Object.entries(item.precios||{})) {
      const inclusion=Object.hasOwn(price,'ivainc')?price.ivainc:'AUSENTE';
      const rate=Object.hasOwn(price,'alicuota')?price.alicuota:'AUSENTE';
      const key=JSON.stringify([name,price.moneda,inclusion,rate]);
      const group=groups.get(key)||{lista:name,moneda:price.moneda,ivainc:inclusion,alicuota:rate,cantidad:0};
      group.cantidad++;
      groups.set(key,group);
      if(group.cantidad<=2||item.id==='INS-MATE-BLAN')samples.push({sku:item.id,descripcion:item.descripcion,lista:name,
        precio:price.precio,moneda:price.moneda,ivainc:inclusion,alicuota:rate,vigencia:price.vigencia??null});
    }
    result.listas[list]={articulos:rows.length,httpDenegado:denied,grupos:[...groups.values()],muestras:samples};
  }
  const file=path.join(__dirname,'../docs/evidence/wg-precios-muestras-20261224.json');
  fs.writeFileSync(file,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
}
main().catch(error=>{console.error(JSON.stringify({ok:false,codigo:error.clase||error.code||'AUDITORIA_BLOQUEADA',postRemotoEjecutado:false}));process.exitCode=1;});
