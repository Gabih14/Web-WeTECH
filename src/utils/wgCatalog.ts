import type { Product } from '../types';

// Contrato interno Nest-React. No describe campos nuevos del API WG.
export interface WgVariant {
  id: string; idPadre: string | null; descripcion: string | null; visible: boolean;
  stock: number; disponibilidadConfirmada: boolean;
  precioVtaCotizadoMin: string | null; invoicePrice: string | null;
  wholesalePrice?: string | null;
  comercialWg: { precios: Record<string, {precio: string; moneda: string; fiscal?: unknown}>; campos: Record<string, unknown> };
}
export interface WgProduct {
  fuente: 'WG'; key: string; nombre: string; grupo: string | null; subgrupo: string | null; grupoWeb: string | null;
  lecturaWg: { observadoEn: string; venceEn: string; compraHabilitada: boolean; presentacion?: boolean; pagoOnline?: boolean; envio?: boolean; cupones?: boolean; pendientes: string[] };
  variantes: WgVariant[];
}
// Solo visualizacion; el texto exacto se conserva para la conciliacion posterior.
function visualPrice(value: string | null | undefined): number | undefined {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,29})(?:\.\d{1,4})?$/.test(value)) return undefined;
  const [e,d='']=value.split('.');
  if (BigInt(e+d.padEnd(4,'0')) > BigInt(Number.MAX_SAFE_INTEGER)) return undefined;
  return Number(value);
}
export function mapWgProducts(rows: WgProduct[], fallbackImage: string, wholesale = false, minimumPurchaseKg = 0): Product[] {
  return rows.flatMap(row => {
    if(row.fuente !== 'WG' || !row.lecturaWg || !Array.isArray(row.variantes)) throw new Error('Catalogo WG no conforme');
    const variants=row.variantes.filter(v => v.visible === true && visualPrice(v.precioVtaCotizadoMin) !== undefined && (!wholesale || visualPrice(v.wholesalePrice) !== undefined));
    if (!variants.length) return [];
    const first=variants[0];
    const prices=variants.map(v=>visualPrice(v.precioVtaCotizadoMin)!);
    return [{ id: row.key, name: row.nombre, description: first.descripcion ?? row.nombre,
      image: fallbackImage, images: [fallbackImage], category: row.grupo ?? '', subcategory: row.subgrupo ?? undefined,
      grupoWeb: row.grupoWeb ?? undefined, itemId: variants.length === 1 ? first.id : undefined,
      parentItemId: first.idPadre, price: Math.min(...prices), retailPrice: Math.min(...prices),
      isWholesaleCatalog: wholesale,
      wholesalePriceFrom: wholesale ? Math.min(...variants.map(v=>visualPrice(v.wholesalePrice)!)) : undefined,
      wholesaleMinimumPurchaseKg: wholesale ? minimumPurchaseKg : undefined,
      stock: variants.reduce((sum,v) => sum + (v.disponibilidadConfirmada === true && Number.isFinite(v.stock) && v.stock >= 0 ? v.stock : 0), 0),
      // Sin peso/color/imagen confirmados no se fabrican dimensiones ni SKU seleccionables.
      // Lo decide la API; la lista mayorista solo se muestra.
      wgCatalog: { ...row.lecturaWg, compraHabilitada: !wholesale && row.lecturaWg.compraHabilitada === true, variantes: variants.map(v=>({...v})) },
    }];
  });
}
/**
 * La API ya cruzo colores, pesos y fotos: la tienda usa sus selectores, precios y
 * descuentos habituales. Sin eso solo se puede elegir por SKU.
 */
export const usesWgSkuPicker = (product: Product): boolean =>
  product.wgCatalog !== undefined && !(product.wgCatalog.presentacion && product.wgCatalog.compraHabilitada);

/** Un producto comprable por SKU: el carrito existente lo maneja sin colores ni pesos inventados. */
export function wgVariantProducts(product: Product): Product[] {
  if (product.wgCatalog?.presentacion) return [];
  return (product.wgCatalog?.variantes ?? []).map(v => {
    const price = visualPrice(v.precioVtaCotizadoMin);
    return {
      id: `wg:${v.id}`, itemId: v.id, name: v.descripcion ?? product.name, description: v.descripcion ?? product.description,
      image: product.image, images: product.images, category: product.category, subcategory: product.subcategory,
      grupoWeb: product.grupoWeb, parentItemId: v.idPadre, price, retailPrice: price,
      stock: v.disponibilidadConfirmada === true && Number.isFinite(v.stock) && v.stock > 0 ? v.stock : 0,
      wgCatalog: { ...product.wgCatalog!, variantes: [v] },
    };
  });
}
export const isWgPreview = (product: Product): boolean => product.wgCatalog !== undefined;

// Solo presentacion: no habilita el carrito NG ni sustituye la revalidacion V3.
export function getWgAvailabilityLabel(product: Product): string | null {
  if (!product.wgCatalog || !usesWgSkuPicker(product)) return null;
  if ((product.stock ?? 0) > 0) return 'En stock';
  const variants = product.wgCatalog.variantes;
  return variants.length > 0 && variants.every(v => v.disponibilidadConfirmada === true)
    ? 'Sin stock'
    : 'Disponibilidad no confirmada por WG';
}
