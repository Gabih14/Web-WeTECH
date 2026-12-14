const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');const {transform}=require('sucrase');
require('sucrase/register/ts');const {mapWgProducts}=require('../src/utils/wgCatalog.ts');const {getPurchaseState}=require('../src/utils/cartPurchase.ts');
const variant=(extra={})=>({id:'TEST-SKU',idPadre:'TEST-PADRE',descripcion:'Producto de prueba',visible:true,stock:3,disponibilidadConfirmada:true,precioVtaCotizadoMin:'12345.6789',invoicePrice:null,
 comercialWg:{precios:{MINORISTA:{precio:'12345.6789',moneda:'PES'}},campos:{}},...extra});
const row=(variants=[variant()])=>({fuente:'WG',key:'wg:TEST-PADRE',nombre:'Prueba',grupo:'FILAMENTO 3D',subgrupo:null,grupoWeb:null,
 lecturaWg:{observadoEn:'2026-12-14T00:00:00Z',venceEn:'2026-12-14T00:00:30Z',compraHabilitada:false,pendientes:['peso','colores','imagenes']},variantes:variants});
test('conserva SKU y precio exacto sin fabricar colores, pesos, IVA ni promociones',()=>{
 const [p]=mapWgProducts([row()],'placeholder.jpg');assert.equal(p.wgCatalog.variantes[0].precioVtaCotizadoMin,'12345.6789');assert.equal(p.parentItemId,'TEST-PADRE');
 assert.equal(p.price,12345.6789);for(const key of ['weights','colors','invoicePrice','promotionalPrice'])assert.equal(p[key],undefined);assert.equal(p.image,'placeholder.jpg');
});
test('preview WG no habilita compra aunque el stock sea positivo o venza la lectura',()=>{
 const [p]=mapWgProducts([row()],'placeholder.jpg');const state=getPurchaseState({product:p,items:[],selectedColor:null,selectedWeight:null,quantity:1});assert.equal(state.availableStock,3);assert.equal(state.canAddToCart,false);
 assert.equal(p.wgCatalog.compraHabilitada,false);
});
test('stock cero o sin confirmar nunca se convierte a disponible',()=>{for(const v of [variant({stock:0}),variant({disponibilidadConfirmada:false}),variant({stock:NaN})])assert.equal(mapWgProducts([row([v])],'placeholder.jpg')[0].stock,0);});
test('no colapsa variantes del mismo padre ni inventa una seleccion',()=>{
 const [p]=mapWgProducts([row([variant(),variant({id:'TEST-OTRO'})])],'placeholder.jpg');assert.equal(p.itemId,undefined);assert.equal(p.wgCatalog.variantes.length,2);
});
test('no muestra precios fuera de precision visual ni variantes ocultas',()=>{
 assert.equal(mapWgProducts([row([variant({precioVtaCotizadoMin:'9007199254740991.9999'})])],'placeholder.jpg').length,0);
 assert.equal(mapWgProducts([row([variant({visible:false})])],'placeholder.jpg').length,0);
});
test('NG conserva su habilitacion de compra',()=>assert.equal(getPurchaseState({product:{category:'OTRO',stock:2},items:[],selectedColor:null,selectedWeight:null,quantity:1}).canAddToCart,true));
async function fetchCatalog(catalog) {
 const filename=path.resolve(__dirname,'../src/services/fetchProducts.ts');const source=fs.readFileSync(filename,'utf8').replaceAll('import.meta.env.DEV','false');const endpoints=[];const exports={};
 const req=name=>{if(name==='../services/api')return{apiFetch:async route=>{endpoints.push(route);if(route==='/colors')return[];if(route==='/stk-item/catalogo')return catalog;throw Error('NG reader prohibited');}};if(name.endsWith('.jpg'))return'placeholder.jpg';return require(path.resolve(path.dirname(filename),name));};
 vm.runInThisContext('(function(require,exports){'+transform(source,{transforms:['typescript','imports']}).code+'\n})',{filename})(req,exports);
 return {products:await exports.fetchProducts(),endpoints};
}
test('fetchProducts usa contrato WG sin filtros por SKU NG ni ficha por id',async()=>{
 const result=await fetchCatalog({fuente:'WG',compraHabilitada:false,productos:[row()]});assert.equal(result.products.length,1);assert.deepEqual(result.endpoints.sort(),['/colors','/stk-item/catalogo']);
});
test('catalogo WG vacio se reconoce sin fallback NG',async()=>assert.deepEqual((await fetchCatalog({fuente:'WG',productos:[],compraHabilitada:false})).products,[]));
test('rechaza respuesta WG incompleta o mezcla de fuentes',async()=>{await assert.rejects(fetchCatalog({fuente:'WG'}));await assert.rejects(fetchCatalog({fuente:'WG',productos:[row(),{fuente:'NG'}]}));});

test('addToCart rechaza preview aun con ignoreStock y conserva la estructura NG',()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../src/context/CartContext.tsx'),'utf8');
 const start=source.indexOf('const addToCart = useCallback(');const end=source.indexOf('const removeFromCart',start);
 const snippet=source.slice(start,end).replaceAll('import.meta.env.DEV','true');const code=transform(snippet,{transforms:['typescript']}).code;
 let items=[];const add=vm.runInNewContext(code+'\naddToCart',{useCallback:fn=>fn,setItems:fn=>{items=fn(items);},isFilamentProduct:()=>false});
 add(mapWgProducts([row()],'placeholder.jpg')[0],'',0,1,true);assert.equal(items.length,0);
 const ng={id:'NG-TEST',category:'OTRO',stock:1};add(ng,'',0,1);assert.equal(items.length,1);assert.deepEqual(Object.keys(items[0]).sort(),['color','product','quantity','weight']);
});

test('precio mayorista solo se representa si proviene de la lista protegida, sin fallback minorista',()=>{
 assert.equal(mapWgProducts([row()],'placeholder.jpg',true).length,0);
 const [p]=mapWgProducts([row([variant({wholesalePrice:'10000.1234'})])],'placeholder.jpg',true,5);
 assert.equal(p.isWholesaleCatalog,true);assert.equal(p.wholesalePriceFrom,10000.1234);assert.equal(p.retailPrice,12345.6789);assert.equal(p.wholesaleMinimumPurchaseKg,5);
});

test('al perder acceso mayorista se eliminan tambien los precios privados del snapshot WG',()=>{
 const {stripWholesaleProduct}=require('../src/utils/wholesalePricing.ts');
 const v=variant({wholesalePrice:'10000.1234'});v.comercialWg.precios.MAYORISTA={precio:'10000.1234',moneda:'PES'};
 const [p]=mapWgProducts([row([v])],'placeholder.jpg',true,5);const clean=stripWholesaleProduct(p);
 assert.equal(clean.isWholesaleCatalog,false);assert.ok(!JSON.stringify(clean).includes('MAYORISTA'));assert.ok(!JSON.stringify(clean).includes('10000.1234'));
 assert.equal(clean.wgCatalog.variantes[0].precioVtaCotizadoMin,'12345.6789');
});
