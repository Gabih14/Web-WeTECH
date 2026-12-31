import { CartItem, Product } from "../types";
import { getCartItemPrice, getVariantInvoicePrice, getVariantItemId } from "./pricing";
import { getVariantStock } from "./cartPurchase";
import { wgVariantProducts } from "./wgCatalog";

const weightKey = (weight: number) => weight.toString();

const findProductByVariantItemId = (
  products: Product[],
  itemId: string,
  weight: number
): Product | undefined => {
  const key = weightKey(weight);

  return products.find((product) => {
    if (product.id === itemId) return true;

    return product.colors?.some((color) => {
      return color.itemIds?.[key] === itemId || color.itemId === itemId;
    });
  });
};

/** SKU -> seleccion de la tienda. Cubre carritos guardados con otra forma de armar el producto. */
const wgSelections = (products: Product[]) => {
  const bySku = new Map<string, { product: Product; color: string; weight: number }>();
  for (const product of products) {
    if (!product.wgCatalog) continue;
    if (!product.wgCatalog.presentacion) {
      for (const variant of wgVariantProducts(product)) bySku.set(variant.itemId!, { product: variant, color: "", weight: 0 });
    } else if (product.colors?.length) {
      for (const color of product.colors)
        for (const [weight, sku] of Object.entries(color.itemIds ?? {}))
          bySku.set(sku, { product, color: color.name, weight: Number(weight) });
    } else if (product.itemId) bySku.set(product.itemId, { product, color: "", weight: 0 });
  }
  return bySku;
};

const sameCartPricingSnapshot = (currentItem: CartItem, freshProduct: Product) => {
  const currentItemId = getVariantItemId(
    currentItem.product,
    currentItem.color,
    currentItem.weight
  );
  const freshItemId = getVariantItemId(
    freshProduct,
    currentItem.color,
    currentItem.weight
  );
  const currentPrice = getCartItemPrice(currentItem);
  const freshPrice = getCartItemPrice({
    ...currentItem,
    product: freshProduct,
  });

  return currentItemId === freshItemId && currentPrice === freshPrice
    && currentItem.product.wgCatalog?.compraHabilitada === freshProduct.wgCatalog?.compraHabilitada
    && currentItem.product.wgCatalog?.pagoOnline === freshProduct.wgCatalog?.pagoOnline
    && currentItem.product.wgCatalog?.envio === freshProduct.wgCatalog?.envio
    && currentItem.product.wgCatalog?.cupones === freshProduct.wgCatalog?.cupones
    && getVariantStock(currentItem.product, currentItem.color, currentItem.weight)
      === getVariantStock(freshProduct, currentItem.color, currentItem.weight)
    && currentItem.product.category === freshProduct.category
    && currentItem.product.parentItemId === freshProduct.parentItemId
    && getVariantInvoicePrice(currentItem.product, currentItem.color, currentItem.weight)
      === getVariantInvoicePrice(freshProduct, currentItem.color, currentItem.weight);
};

export type CartCatalogSyncResult = {
  items: CartItem[];
  removedItems: CartItem[];
  updatedItems: CartItem[];
  hasChanges: boolean;
};

export const syncCartItemsWithCatalog = (
  cartItems: CartItem[],
  products: Product[]
): CartCatalogSyncResult => {
  const removedItems: CartItem[] = [];
  const updatedItems: CartItem[] = [];
  const items: CartItem[] = [];

  const wgItems = wgSelections(products);

  cartItems.forEach((item) => {
    const currentItemId = getVariantItemId(
      item.product,
      item.color,
      item.weight
    );
    const wgItem = wgItems.get(currentItemId);
    // Con WG, un SKU que ya no se publica se quita: nunca se cambia por otro.
    const freshProduct = wgItem?.product ?? (wgItems.size ? undefined :
      findProductByVariantItemId(products, currentItemId, item.weight) ??
      products.find((product) => product.id === item.product.id));

    if (!freshProduct) {
      removedItems.push(item);
      return;
    }

    const freshItem = {
      ...item,
      product: freshProduct,
      ...(wgItem ? { color: wgItem.color, weight: wgItem.weight } : {}),
    };

    if (freshItem.color !== item.color || freshItem.weight !== item.weight || !sameCartPricingSnapshot(item, freshProduct)) {
      updatedItems.push(freshItem);
    }

    items.push(freshItem);
  });

  return {
    items,
    removedItems,
    updatedItems,
    hasChanges: removedItems.length > 0 || updatedItems.length > 0,
  };
};
