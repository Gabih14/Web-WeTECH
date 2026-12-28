import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Product } from '../../types';
import { formatPrice } from '../../utils/money';
import { getWgAvailabilityLabel, wgVariantProducts } from '../../utils/wgCatalog';

type Props = { product:Product; quantity:number; itemId?:string; cartQuantity?:(product:Product)=>number; onAdd?:(product:Product)=>void; justAdded?:boolean };

function WgAddToCart({product,quantity,cartQuantity,onAdd,justAdded}: Props) {
  const variants=wgVariantProducts(product);
  const [selected,setSelected]=useState('');
  const variant=variants.length===1?variants[0]:variants.find(v=>v.id===selected);
  const stock=variant?.stock??0;
  const reason=!variant?null:stock<=0?'Sin stock':
    !Number.isInteger(quantity)||quantity<1?'Elegí una cantidad válida':
    quantity+(cartQuantity?.(variant)??0)>stock?`Stock disponible: ${stock}`:null;
  return <div className="space-y-2">
    {variants.length>1&&<select aria-label={`Opción de ${product.name}`} value={selected} onChange={e=>setSelected(e.target.value)}
      onClick={e=>e.stopPropagation()} className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm">
      <option value="">Elegí una opción</option>
      {variants.map(v=><option key={v.id} value={v.id} disabled={!v.stock}>{`${v.name} · $${formatPrice(v.price??0)}${v.stock?'':' · Sin stock'}`}</option>)}
    </select>}
    {reason&&<p role="status" className="text-sm text-gray-600">{reason}</p>}
    <button type="button" disabled={!variant||reason!==null} onClick={()=>variant&&onAdd?.(variant)}
      className="min-h-11 w-full rounded-xl bg-yellow-400 px-3 py-2 text-sm font-semibold text-gray-900 hover:bg-yellow-500 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500">
      {justAdded?'¡Agregado!':'Agregar al carrito'}
    </button>
  </div>;
}

/** La compra la habilita la API (wgCatalog.compraHabilitada), igual en local y publicado. */
export function WgCatalogPurchaseAction(props: Props) {
  const {product,quantity,itemId}=props;
  const availability=getWgAvailabilityLabel(product);
  if(product.wgCatalog?.compraHabilitada)
    return availability==='En stock'?<WgAddToCart {...props}/>:<p role="status" className="rounded bg-gray-100 p-3 text-sm text-gray-600">{availability}</p>;
  // Sin compra habilitada: solo el laboratorio local, que transfiere SKU y cantidad a su cesta.
  const local=import.meta.env.DEV&&import.meta.env.VITE_API_URL==='http://127.0.0.1:3000';
  if(!local)return <p role="status">{availability==='En stock'?'Las compras están pausadas en este momento':availability}</p>;
  const reason=availability!=='En stock'?availability:
    !Number.isInteger(quantity)||quantity<1||quantity>5?'Elegí entre 1 y 5 unidades':
    quantity>(product.stock??0)?'Stock insuficiente':null;
  if(reason)return <p role="status" className="rounded bg-gray-100 p-3 text-sm text-gray-600">{reason}</p>;
  return <Link className="block rounded-xl bg-yellow-400 p-3 text-center text-sm font-semibold text-gray-900" to="/laboratorio/wg"
    state={itemId?{wgSeleccion:{sku:itemId,cantidad:quantity}}:null}>{itemId?'Agregar al carrito':'Elegir producto'}</Link>;
}
