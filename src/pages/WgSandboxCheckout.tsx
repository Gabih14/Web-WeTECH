import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createWgSandboxApi, type SandboxProduct, type SandboxView } from '../services/wgSandbox';
import { WgQuoteReview } from '../components/checkout/WgQuoteReview';
import { formatCentavos, type WgCustomer } from '../utils/wgReservation';
import type { WgQuoteRequest } from '../utils/wgQuote';
import { useLocation, useNavigate } from 'react-router-dom';
import { addSandboxSelection } from '../utils/wgSandboxBasket';

export default function WgSandboxCheckout(){
  const api=useMemo(()=>createWgSandboxApi(import.meta.env.VITE_API_URL),[]);
  const location=useLocation(),navigate=useNavigate();
  const selectionHandled=useRef(false);
  const [view,setView]=useState<SandboxView|null>(null),[products,setProducts]=useState<SandboxProduct[]>([]),[basket,setBasket]=useState<{sku:string;cantidad:number}[]>([]);
  const [sku,setSku]=useState(''),[cuit,setCuit]=useState(''),[factura,setFactura]=useState<'A'|'B'>('B'),[customer,setCustomer]=useState<WgCustomer>({});
  const [busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[accepted,setAccepted]=useState(false),[uncertain,setUncertain]=useState(false),[now,setNow]=useState(Date.now());
  const [catalogError,setCatalogError]=useState<string|null>(null),[catalogLoading,setCatalogLoading]=useState(false);
  const loadCatalog=useCallback(async()=>{setCatalogLoading(true);setCatalogError(null);try{const p=await api.catalogo();setProducts(p);setSku(current=>p.some(v=>v.sku===current)?current:p[0]?.sku??'');}catch(e){setProducts([]);setSku('');setCatalogError((e as Error).message);}finally{setCatalogLoading(false);}},[api]);
  const lock=useRef(false);
  const work=useCallback(async(fn:()=>Promise<SandboxView>,confirming=false)=>{if(lock.current)return;lock.current=true;setBusy(true);setError(null);
    try{const v=await fn();setView(v);if(confirming||v.operacion?.iniciada)setUncertain(true);else setUncertain(false);}
    catch(e){setError((e as Error).message);if(confirming)setUncertain(true);}finally{setBusy(false);lock.current=false;}},[]);
  useEffect(()=>{void work(api.actual);void loadCatalog();const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(t);},[api,work,loadCatalog]);
  useEffect(()=>{
    const selection=location.state?.wgSeleccion;
    if(selectionHandled.current||!selection||!view||catalogLoading||catalogError||!products.length)return;
    selectionHandled.current=true;
    try{if(view.operacion)throw Error('Hay una compra preparada. Consulta su estado o elegi Nueva compra antes de agregar productos.');setBasket(addSandboxSelection(basket,selection,products));}
    catch(e){setError((e as Error).message);}
    navigate('/laboratorio/wg',{replace:true,state:null});
  },[location.state,view,catalogLoading,catalogError,products,basket,navigate]);
  const op=view?.operacion,q=op?.cotizacion,quoteActive=!!q&&Date.parse(q.venceEn)-now>1500;
  const add=()=>{try{setBasket(addSandboxSelection(basket,{sku,cantidad:1},products));}catch(e){setError((e as Error).message);}};
  const productName=(sku:string)=>products.find(p=>p.sku===sku)?.nombre||sku;
  const quote=()=>{setAccepted(false);const solicitud:WgQuoteRequest={version:1,productos:basket,medio:'transfer',factura,documento:{tipo:'CUIT',numero:cuit.replace(/[-\s]/g,'')},entrega:{modo:'pickup'}};void work(()=>api.cotizar(solicitud,customer));};
  const nueva=()=>{setAccepted(false);void work(async()=>{const v=await api.nueva();setBasket([]);return v;});};
  const input='rounded border border-gray-300 px-3 py-2 w-full';
  return <div className="mx-auto max-w-5xl space-y-4 p-4" data-testid="wg-sandbox">
    <div className="rounded border-2 border-amber-500 bg-amber-50 p-4"><h1 className="text-2xl font-bold">WG PRUEBA · Checkout local</h1><p>Reservas reales de prueba. Transferencia pendiente. Sin pagos bancarios, Nave ni cobros automáticos.</p></div>
    {error&&<p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {catalogError&&<div role="alert" className="rounded bg-red-50 p-3 text-red-800"><p>{catalogError}</p><button type="button" disabled={catalogLoading} onClick={()=>void loadCatalog()}>Reintentar catalogo</button></div>}
    <p>Hasta 3 SKU, 5 unidades por SKU y 10 unidades por compra. Máximo {formatCentavos(view?.limites.centavos??'20000000')} PES por pedido. Límite: 5 altas/minuto y 20/día. Usadas hoy: {view?.uso.hoy??0}.</p>
    <fieldset disabled={busy||!!op} className="space-y-3 rounded border bg-white p-4">
      <legend className="font-semibold">Productos y cliente</legend>
      <div className="flex gap-2"><select aria-label="Producto WG" className={input} value={sku} onChange={e=>setSku(e.target.value)}><option value="">Seleccionar producto</option>{products.map(p=><option key={p.sku} value={p.sku}>{p.sku} · {p.nombre} · Disponible {p.disponible}</option>)}</select><button type="button" className="rounded border px-3" disabled={catalogLoading||!!catalogError||!sku||basket.length>=3||basket.some(p=>p.sku===sku)} onClick={add}>Agregar al carrito</button></div>
      <ul>{basket.map((p,i)=><li key={p.sku} className="my-2 flex items-center gap-3"><span className="grow">{productName(p.sku)} <span className="text-sm text-gray-500">({p.sku})</span></span><input aria-label={'Cantidad '+p.sku} type="number" min={1} max={5} className="w-20 rounded border p-2" value={p.cantidad} onChange={e=>setBasket(basket.map((x,j)=>j===i?{...x,cantidad:Number(e.target.value)}:x))}/><button type="button" onClick={()=>setBasket(basket.filter((_,j)=>j!==i))}>Quitar</button></li>)}</ul>
      <label className="block">CUIT del cliente<input name="cuit" className={input} value={cuit} onChange={e=>setCuit(e.target.value)} autoComplete="off"/></label>
      <p className="text-sm text-gray-600">El backend consulta WG. Si el cliente existe, usa únicamente su CUIT y conserva su ficha. Si es nuevo, requiere los datos declarados a continuación.</p>
      <div className="grid gap-3 sm:grid-cols-2"><label>Nombre y apellido o razón social<input className={input} value={customer.razonSocial??''} onChange={e=>setCustomer({...customer,razonSocial:e.target.value})}/></label>
      <label>Condición IVA (cliente nuevo)<select className={input} value={customer.condicionIva??''} onChange={e=>setCustomer({...customer,condicionIva:e.target.value as WgCustomer['condicionIva']})}><option value="">Consultar cliente existente</option>{['CF','RI','RM','EX','NC'].map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Email (opcional)<input className={input} type="email" value={customer.email??''} onChange={e=>setCustomer({...customer,email:e.target.value})}/></label><label>Factura<select className={input} value={factura} onChange={e=>setFactura(e.target.value as 'A'|'B')}><option>B</option><option>A</option></select></label></div>
      <p>Entrega: retiro en tienda · Medio: transferencia pendiente · Sin cupón.</p>
      <button type="button" className="rounded bg-yellow-400 px-4 py-2" disabled={!basket.length||!cuit} onClick={quote}>Cotizar compra</button>
    </fieldset>
    {q&&<WgQuoteReview quote={q} status={quoteActive?'vigente':'vencido'} accepted={accepted} onAccept={()=>setAccepted(true)} reservationEnabled/>}
    {op&&<section className="space-y-2 rounded border bg-white p-4"><p data-testid="wg-estado">Estado: {op.estado}</p><p data-testid="wg-importe">Total backend: {formatCentavos(q!.totalCentavos)} PES</p><p>ExternalId: {op.externalId}</p>
      <div className="flex flex-wrap gap-2"><button data-testid="wg-confirmar" className="rounded bg-yellow-400 px-4 py-2 disabled:opacity-50" disabled={busy||op.iniciada||uncertain||!accepted||!quoteActive} onClick={()=>void work(()=>api.confirmar(op.id),true)}>Confirmar reserva</button>
      <button className="rounded border px-4 py-2" disabled={busy} onClick={()=>void work(api.actual)}>Consultar estado</button><button data-testid="wg-recuperar" className="rounded border px-4 py-2" disabled={busy||!op.iniciada} onClick={()=>void work(()=>api.consultar(op.id))}>Consultar WG / recuperar</button>
      <button data-testid="wg-nueva" className="rounded border px-4 py-2" disabled={busy} onClick={nueva}>{op.iniciada?'Nueva compra':'Editar / volver a cotizar'}</button></div>
      {op.resultado&&<p>Intento {op.resultado.intentoId} · Pedido local {op.resultado.pedidoId??'pendiente'} · Reserva {op.resultado.reserva.confirmada?'confirmada':'sin confirmar'} · Vence {op.resultado.reserva.venceEn??'sin confirmar'}</p>}
      {op.verificacion&&<p>Último GET: HTTP {op.verificacion.data.http??'sin respuesta'} · Pedido WG {op.verificacion.data.pedidoWG??'sin confirmar'} · {op.verificacion.data.estado??'estado incierto'} · Saldo {op.verificacion.data.saldo??'no informado'}</p>}
      {op.iniciada&&op.estado!=='RESERVADO'&&<p role="status">Conservar esta operación y consultar WG. Un timeout o 404 no habilita otro ALTA.</p>}
    </section>}
    <p className="text-sm text-gray-600">El contexto y la idempotencia se administran automáticamente. Recargar recupera la compra actual; no confirma ni paga. Las acreditaciones simuladas y la conciliación V5 conservan su circuito separado de laboratorio.</p>
  </div>;
}
