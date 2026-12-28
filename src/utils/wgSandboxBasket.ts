import type { SandboxProduct } from '../services/wgSandbox';
export type SandboxBasketLine={sku:string;cantidad:number};
export function addSandboxSelection(basket:SandboxBasketLine[],selection:unknown,products:SandboxProduct[]):SandboxBasketLine[]{
  if(!selection||typeof selection!=='object')throw Error('Seleccion de producto invalida');
  const {sku,cantidad}=selection as SandboxBasketLine;
  const product=products.find(p=>p.sku===sku);
  if(!product||!Number.isFinite(product.disponible)||product.disponible<1)throw Error('El producto no esta disponible en el catalogo WG actual');
  if(!Number.isInteger(cantidad)||cantidad<1||cantidad>5)throw Error('Elegi entre 1 y 5 unidades por producto');
  if(cantidad>product.disponible)throw Error('Stock insuficiente para la cantidad seleccionada');
  // Repetir la navegacion no duplica ni incrementa una linea existente.
  if(basket.some(p=>p.sku===sku))return basket;
  if(basket.length>=3||basket.reduce((n,p)=>n+p.cantidad,0)+cantidad>10)throw Error('La cesta admite 3 SKU y hasta 10 unidades');
  return [...basket,{sku,cantidad}];
}
