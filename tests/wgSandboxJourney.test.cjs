const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const React=require('react'),{transform}=require('sucrase');
require('sucrase/register/ts');
require('sucrase/dist/register').addHook('.tsx',{transforms:['imports','typescript','jsx'],jsxRuntime:'automatic',production:true});
const {mockQuote}=require('../src/services/wgReservationMock.ts');
const {addSandboxSelection}=require('../src/utils/wgSandboxBasket.ts');
const products=[{sku:'INS-MATE-BLAN',nombre:'Inserto Mate | Blanco',disponible:119}];
const OP='11111111-1111-4111-8111-111111111111';
function compile(relative,overrides){
  const filename=path.resolve(__dirname,relative),exports={};
  const source=fs.readFileSync(filename,'utf8').replaceAll('import.meta.env.VITE_API_URL',JSON.stringify('http://127.0.0.1:3000'));
  const req=name=>Object.hasOwn(overrides,name)?overrides[name]:require(name.startsWith('.')?path.resolve(path.dirname(filename),name):name);
  vm.runInThisContext('(function(require,exports){'+transform(source,{transforms:['typescript','jsx','imports'],jsxRuntime:'automatic',production:true}).code+'\n})',{filename})(req,exports);
  return exports.default;
}
// Ejecuta callbacks reales de React y el cliente HTTP real contra fetch simulado.
// Ninguna solicitud llega a NestJS, WG, bancos o produccion.
function harness({incoming=null,catalogFails=false,timeout=false}={}){
  const oldFetch=global.fetch,oldWindow=global.window,calls=[],cells=[],effects=[];
  let index=0,tree,location={state:incoming?{wgSeleccion:incoming}:null},fail=catalogFails;
  let server={contrato:'WG_SANDBOX_LOCAL_V1',modo:'WG PRUEBA LOCAL',puedeCobrar:false,limites:{centavos:'20000000'},uso:{hoy:0,minuto:0},operacion:null};
  global.window={setInterval:()=>1,clearInterval:()=>{}};
  global.fetch=async(url,options={})=>{
    assert.equal(new URL(url).origin,'http://127.0.0.1:3000');calls.push({url,options});
    if(url.endsWith('/tienda/contexto'))return Response.json({csrfToken:'a'.repeat(64),expiresAt:new Date(Date.now()+600000).toISOString()});
    if(url.endsWith('/catalogo')){if(fail){fail=false;return Response.json({message:'Catalogo temporalmente no disponible'},{status:503});}return Response.json(products);}
    if(url.endsWith('/cotizar')){
      const body=JSON.parse(options.body);assert.deepEqual(body.solicitud.productos,[{sku:'INS-MATE-BLAN',cantidad:1}]);
      for(const key of ['externalId','importe','clave','autorizacion'])assert.equal(key in body,false);
      const q=mockQuote(body.solicitud,new Date(),60000);
      Object.assign(q.lineas[0],{descripcion:products[0].nombre,precioMinoristaOrigen:'699.0000',precioUnitarioPesos:'699.0000',ivaIncluidoOrigen:true,precioUnitarioFinalPesos:'699.00',subtotalCentavos:'69900'});
      q.subtotalProductosCentavos=q.totalCentavos='69900';q.contratoWg.items[0].precio='699.00';
      server.operacion={id:OP,externalId:'test-fixture-sin-red',iniciada:false,estado:'COTIZADO',cotizacion:q,resultado:null,verificacion:null};
    }
    if(url.endsWith('/confirmar')){
      assert.deepEqual(JSON.parse(options.body),{});
      Object.assign(server.operacion,{iniciada:true,estado:'RESERVADO',resultado:{intentoId:OP,pedidoId:999,totalCentavos:'69900',reserva:{confirmada:true,venceEn:new Date(Date.now()+3600000).toISOString()}}});
      if(timeout)throw Error('timeout simulado');
    }
    return Response.json(server);
  };
  const next=()=>index++;
  const memo=(fn,deps)=>{const i=next();if(!cells[i]||deps.some((v,j)=>!Object.is(v,cells[i].deps[j])))cells[i]={value:fn(),deps};return cells[i].value;};
  const hooks={...React,useState:initial=>{const i=next();if(!cells[i])cells[i]={value:typeof initial==='function'?initial():initial};return[cells[i].value,v=>{cells[i].value=typeof v==='function'?v(cells[i].value):v;}];},useRef:initial=>{const i=next();if(!cells[i])cells[i]={current:initial};return cells[i];},useMemo:memo,useCallback:(fn,deps)=>memo(()=>fn,deps),useEffect:(fn,deps)=>{const i=next();if(!cells[i]||deps.some((v,j)=>!Object.is(v,cells[i].deps[j]))){cells[i]={deps};effects.push(fn);}}};
  const Page=compile('../src/pages/WgSandboxCheckout.tsx',{react:hooks,'react-router-dom':{useLocation:()=>location,useNavigate:()=>()=>{location={state:null};}}});
  const render=()=>{index=0;tree=Page();while(effects.length)effects.shift()();return tree;};
  const flush=async()=>{for(let n=0;n<8;n++){await new Promise(r=>setImmediate(r));render();}};
  const expand=node=>{if(!node||typeof node!=='object')return[node];if(Array.isArray(node))return node.flatMap(expand);if(typeof node.type==='function')return expand(node.type(node.props));return[node,...expand(node.props?.children)];};
  const text=node=>{if(node==null||typeof node==='boolean')return'';if(typeof node!=='object')return String(node);if(Array.isArray(node))return node.map(text).join('');if(typeof node.type==='function')return text(node.type(node.props));return text(node.props?.children);};
  const find=predicate=>{const node=expand(tree).find(n=>n&&typeof n==='object'&&predicate(n));assert.ok(node,'Control React no encontrado');return node;};
  return{calls,render,flush,text:()=>text(tree),find,click:label=>find(n=>n.type==='button'&&text(n)===label).props.onClick(),close:()=>{global.fetch=oldFetch;global.window=oldWindow;}};
}
test('seleccion importada usa la cesta existente, no duplica y rechaza stock/cantidades invalidos',()=>{
  const line={sku:'INS-MATE-BLAN',cantidad:1},basket=addSandboxSelection([],line,products);
  assert.strictEqual(addSandboxSelection(basket,line,products),basket);
  for(const input of [null,{sku:'otro',cantidad:1},{...line,cantidad:0},{...line,cantidad:6}])assert.throws(()=>addSandboxSelection([],input,products));
  assert.throws(()=>addSandboxSelection([],line,[{...products[0],disponible:0}]),/no esta disponible/);
});
test('recorrido React: 503, reintento, seleccionar, agregar, cotizar 69900, aceptar y confirmar una vez',async()=>{
  const h=harness({catalogFails:true});try{
    h.render();await h.flush();assert.match(h.text(),/temporalmente no disponible/);
    assert.equal(h.find(n=>n.type==='button'&&n.props.children==='Agregar al carrito').props.disabled,true);
    h.click('Reintentar catalogo');await h.flush();
    h.find(n=>n.type==='select'&&n.props['aria-label']==='Producto WG').props.onChange({target:{value:'INS-MATE-BLAN'}});h.render();
    h.click('Agregar al carrito');h.render();assert.match(h.text(),/Inserto Mate \| Blanco/);
    h.find(n=>n.type==='input'&&n.props.name==='cuit').props.onChange({target:{value:'30000000007'}});h.render();
    h.click('Cotizar compra');await h.flush();
    const confirm=()=>h.find(n=>n.props['data-testid']==='wg-confirmar');assert.equal(confirm().props.disabled,true);
    h.click('Aceptar presupuesto');h.render();assert.equal(confirm().props.disabled,false);
    confirm().props.onClick();confirm().props.onClick();await h.flush();
    assert.match(h.text(),/RESERVADO/);assert.match(h.text(),/699,00/);assert.equal(confirm().props.disabled,true);
    assert.equal(h.calls.filter(c=>c.url.endsWith('/confirmar')).length,1);
    assert.equal(h.calls.some(c=>/cobro|pago|nave|\/pedido\//.test(c.url)),false);
  }finally{h.close();}
});
test('tarjeta de catalogo incorpora SKU en la cesta tras leer WG, sin confirmar automaticamente',async()=>{
  const h=harness({incoming:{sku:'INS-MATE-BLAN',cantidad:1}});try{h.render();await h.flush();assert.match(h.text(),/INS-MATE-BLAN/);assert.equal(h.find(n=>n.type==='button'&&n.props.children==='Agregar al carrito').props.disabled,true);assert.equal(h.calls.some(c=>/cotizar|confirmar/.test(c.url)),false);}finally{h.close();}
});
test('timeout de confirmacion solo permite recuperar por consulta, sin otro confirmar',async()=>{
  const h=harness({incoming:{sku:'INS-MATE-BLAN',cantidad:1},timeout:true});try{
    h.render();await h.flush();h.find(n=>n.type==='input'&&n.props.name==='cuit').props.onChange({target:{value:'30000000007'}});h.render();h.click('Cotizar compra');await h.flush();h.click('Aceptar presupuesto');h.render();h.click('Confirmar reserva');await h.flush();
    assert.match(h.text(),/timeout simulado/);assert.equal(h.find(n=>n.props['data-testid']==='wg-confirmar').props.disabled,true);
    h.click('Consultar estado');await h.flush();h.click('Consultar WG / recuperar');await h.flush();
    assert.match(h.text(),/RESERVADO/);assert.equal(h.calls.filter(c=>c.url.endsWith('/confirmar')).length,1);
  }finally{h.close();}
});
