import { Link } from 'react-router-dom';
import type { Product } from '../../types';
import { getWgAvailabilityLabel } from '../../utils/wgCatalog';

// Transfiere solo SKU y cantidad a la cesta existente. Nunca usa el carrito NG.
export function WgCatalogPurchaseAction({product,quantity,itemId}: {product:Product;quantity:number;itemId?:string}) {
  const availability=getWgAvailabilityLabel(product);
  const local=import.meta.env.DEV&&import.meta.env.VITE_API_URL==='http://127.0.0.1:3000';
  if(!local)return <p role="status">{availability==='En stock'?'Compra disponible solo en el laboratorio local':availability}</p>;
  const reason=availability!=='En stock'?availability:
    !Number.isInteger(quantity)||quantity<1||quantity>5?'Elegí entre 1 y 5 unidades':
    quantity>(product.stock??0)?'Stock insuficiente':null;
  if(reason)return <p role="status" className="rounded bg-gray-100 p-3 text-sm text-gray-600">{reason}</p>;
  return <Link className="block rounded-xl bg-yellow-400 p-3 text-center text-sm font-semibold text-gray-900" to="/laboratorio/wg"
    state={itemId?{wgSeleccion:{sku:itemId,cantidad:quantity}}:null}>{itemId?'Agregar al carrito':'Elegir producto'}</Link>;
}
