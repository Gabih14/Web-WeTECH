const test=require('node:test');const assert=require('node:assert/strict');
require('sucrase/register/ts');
const {createWgSandboxApi}=require('../src/services/wgSandbox.ts');
test('sandbox acepta exclusivamente el backend loopback fijado',()=>{
  for(const url of ['https://api.wetech.ar','http://localhost:3000','http://127.0.0.1:3000/otra','http://usuario:clave@127.0.0.1:3000','http://127.0.0.1:3000?token=x'])assert.throws(()=>createWgSandboxApi(url),/solo NestJS/);
});
test('contexto automatico, sin vinculacion, permisos manuales o claves en React y sin reintento de confirmacion',async()=>{
  const original=global.fetch,calls=[];
  const view={contrato:'WG_SANDBOX_LOCAL_V1',modo:'WG PRUEBA LOCAL',puedeCobrar:false,limites:{},uso:{hoy:0,minuto:0},operacion:null};
  global.fetch=async(url,options={})=>{calls.push({url,options});if(url.endsWith('/tienda/contexto'))return Response.json({csrfToken:'a'.repeat(64),expiresAt:new Date(Date.now()+60000).toISOString()});if(url.endsWith('/confirmar'))throw Error('timeout');return Response.json(view);};
  try{const api=createWgSandboxApi('http://127.0.0.1:3000');await api.actual();await api.cotizar({version:1,productos:[{sku:'INS-MATE-BLAN',cantidad:1}],medio:'transfer',factura:'B',documento:{tipo:'CUIT',numero:'30000000007'},entrega:{modo:'pickup'}},{});
    await assert.rejects(api.confirmar('11111111-1111-4111-8111-111111111111'),/timeout/);await api.actual();await api.consultar('11111111-1111-4111-8111-111111111111');await api.nueva();
    assert.equal(calls.filter(c=>c.url.endsWith('/confirmar')).length,1);
    for(const c of calls){assert.equal(c.options.credentials,'include');assert.equal(new Headers(c.options.headers).has('Idempotency-Key'),false);assert.doesNotMatch(c.url,/vincular|autorizar/);if(c.options.body){const b=JSON.parse(c.options.body);for(const k of ['key','externalId','importe','autorizacion','huella'])assert.equal(k in b,false);}}
  }finally{global.fetch=original;}
});
test('respuesta que habilita finanzas se rechaza',async()=>{const original=global.fetch;global.fetch=async()=>Response.json({contrato:'WG_SANDBOX_LOCAL_V1',puedeCobrar:true});try{await assert.rejects(createWgSandboxApi('http://127.0.0.1:3000').actual(),/no verificable/);}finally{global.fetch=original;}});
