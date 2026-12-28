const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { transform } = require('sucrase');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
require('sucrase/register/ts');
const { mapWgProducts, getWgAvailabilityLabel } = require('../src/utils/wgCatalog.ts');
function product(stock=3, confirmed=true) {
  return mapWgProducts([{fuente:'WG',key:'wg:mate',nombre:'Mate blanco WG',grupo:'INSUMOS',subgrupo:null,grupoWeb:null,
    lecturaWg:{compraHabilitada:false,pendientes:[]},variantes:[{id:'INS-MATE-BLAN',idPadre:null,descripcion:'Mate blanco WG',visible:true,stock,disponibilidadConfirmada:confirmed,precioVtaCotizadoMin:'699.00',invoicePrice:null,comercialWg:{precios:{},campos:{}}}]}], 'mate.jpg')[0];
}
function loadTsx(relative, overrides={}) {
  const filename=path.resolve(__dirname,relative), exports={};
  const source=fs.readFileSync(filename,'utf8').replaceAll('import.meta.env.DEV','true').replaceAll('import.meta.env.VITE_API_URL',JSON.stringify('http://127.0.0.1:3000'));
  const req=name=>Object.hasOwn(overrides,name)?overrides[name]:require(name.startsWith('.')?path.resolve(path.dirname(filename),name):name);
  const code=transform(source,{transforms:['typescript','jsx','imports'],jsxRuntime:'automatic',production:true}).code;
  vm.runInThisContext('(function(require,exports){'+code+'\n})',{filename})(req,exports);
  return exports;
}
test('etiquetas reflejan stock confirmado y no alteran precio, nombre ni bloqueo del carrito general',()=>{
  const p=product();assert.equal(p.name,'Mate blanco WG');assert.equal(p.price,699);
  assert.equal(getWgAvailabilityLabel(p),'En stock');
  assert.equal(getWgAvailabilityLabel(product(0)),'Sin stock');
  assert.equal(getWgAvailabilityLabel(product(3,false)),'Disponibilidad no confirmada por WG');
  const {getPurchaseState}=require('../src/utils/cartPurchase.ts');
  assert.equal(getPurchaseState({product:p,items:[],selectedColor:null,selectedWeight:null,quantity:1}).canAddToCart,false);
  assert.equal(getWgAvailabilityLabel({stock:3}),null);
});
test('React muestra el nombre WG en selector y cesta sin inventar un estado de validacion',()=>{
  const products=[{sku:'INS-MATE-BLAN',nombre:'Mate blanco WG',disponible:3}];
  let state=0;const first=[null,products,[{sku:'INS-MATE-BLAN',cantidad:1}]];
  const hooks={...React,useMemo:fn=>fn(),useCallback:fn=>fn,useRef:v=>({current:v}),useEffect:()=>{},useState:initial=>[state<first.length?first[state++]:typeof initial==='function'?initial():initial,()=>{}]};
  const {default:Page}=loadTsx('../src/pages/WgSandboxCheckout.tsx',{
    react:hooks,'../services/wgSandbox':{createWgSandboxApi:()=>({})},'../components/checkout/WgQuoteReview':{WgQuoteReview:()=>null},
    'react-router-dom':{useLocation:()=>({state:null}),useNavigate:()=>()=>{}},
  });
  const html=renderToStaticMarkup(React.createElement(Page));
  assert.match(html,/Mate blanco WG/);assert.equal((html.match(/Mate blanco WG/g)||[]).length,2);
  assert.doesNotMatch(html,/Producto en validaci[oó]n/i);assert.match(html,/INS-MATE-BLAN/);
  assert.doesNotMatch(html,/data-testid="wg-confirmar"/);
});

test('tarjeta React conserva nombre y bloqueo, mostrando el motivo de disponibilidad',()=>{
  const router={'react-router-dom':{useLocation:()=>({pathname:'/'}),Link:({children,to,state,...props})=>React.createElement('a',{...props,href:to},children)}};
  const {WgCatalogPurchaseAction}=loadTsx('../src/components/products/WgCatalogPurchaseAction.tsx',router);
  const {ProductCard}=loadTsx('../src/components/products/ProductCard.tsx',{
    '../../context/CartContext':{useCart:()=>({items:[],addToCart:()=>assert.fail('No se debe comprar al renderizar')})},
    'react-router-dom':{useLocation:()=>({pathname:'/'}),Link:({children,to,state,...props})=>React.createElement('a',{...props,href:to},children)},
    '../../hooks/useAddToCartFeedback':{useAddToCartFeedback:()=>({justAdded:false,triggerAddedFeedback:()=>{}})},
    './ColorSwatch':{ColorSwatch:()=>null},'./StockWaitRequestModal':{StockWaitRequestModal:()=>null},
    './WgCatalogPurchaseAction':{WgCatalogPurchaseAction},
  });
  for(const [p,label] of [[product(),'Agregar al carrito'],[product(0),'Sin stock'],[product(3,false),'Disponibilidad no confirmada por WG']]) {
    const html=renderToStaticMarkup(React.createElement(ProductCard,{product:p}));
    assert.match(html,/Mate blanco WG/);assert.ok(html.includes(label));
    assert.doesNotMatch(html,/Producto en validaci[oó]n/i);
    if(p.stock>0)assert.match(html,/href="\/laboratorio\/wg"/);else assert.doesNotMatch(html,/href="\/laboratorio\/wg"/);
    assert.doesNotMatch(html,/Usar checkout WG/);
  }
});

test('accion WG transfiere solo SKU y cantidad al laboratorio y exige elegir variante si es ambiguo',()=>{
  const {WgCatalogPurchaseAction}=loadTsx('../src/components/products/WgCatalogPurchaseAction.tsx',{'react-router-dom':{Link:()=>null}});
  const link=WgCatalogPurchaseAction({product:product(),quantity:2,itemId:'INS-MATE-BLAN'});
  assert.equal(link.props.to,'/laboratorio/wg');
  assert.deepEqual(link.props.state,{wgSeleccion:{sku:'INS-MATE-BLAN',cantidad:2}});
  assert.equal(link.props.children,'Agregar al carrito');
  const ambiguous=WgCatalogPurchaseAction({product:product(),quantity:1});
  assert.equal(ambiguous.props.children,'Elegir producto');assert.equal(ambiguous.props.state,null);
  for(const quantity of [0,6,NaN])assert.equal(WgCatalogPurchaseAction({product:product(),quantity,itemId:'INS-MATE-BLAN'}).props.role,'status');
});
