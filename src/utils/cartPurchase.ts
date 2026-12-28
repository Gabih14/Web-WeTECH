import { CartItem, Product } from "../types";
import { usesWgSkuPicker } from "./wgCatalog";

export const isFilamentProduct = (product: Product): boolean =>
  product.category === "FILAMENTO 3D" || product.category === "FILAMENTOS";

export function getDefaultProductWeight(product: Product): number | null {
  return (
    product.weights?.find((variantWeight) => variantWeight.weight === 1)?.weight ??
    product.weights?.[0]?.weight ??
    null
  );
}

function getFilamentVariantStock(
  product: Product,
  color: string,
  weight: number
): number {
  return (
    product.colors?.find((variantColor) => variantColor.name === color)?.stock[
      weight.toString()
    ] ?? 0
  );
}

export function getFirstColorWithStock(product: Product): string | null {
  if (!product.colors || !product.weights) {
    return product.colors?.[0]?.name ?? null;
  }

  const defaultWeight = getDefaultProductWeight(product) ?? 0;
  const firstInStock = product.colors.find(
    (color) => (color.stock[defaultWeight.toString()] ?? 0) > 0
  );

  return firstInStock?.name ?? product.colors[0]?.name ?? null;
}

export function getColorForWeight(
  product: Product,
  weight: number | null,
  preferredColor: string | null,
  colorGroupId: number | null = null
): string | null {
  if (!product.colors || weight === null) {
    return preferredColor ?? product.colors?.[0]?.name ?? null;
  }

  const colorsInGroup = colorGroupId === null
    ? product.colors
    : product.colors.filter((color) => color.colorGroup?.id === colorGroupId);
  const candidates = colorsInGroup.length > 0 ? colorsInGroup : product.colors;
  const hasWeight = (color: NonNullable<Product["colors"]>[number]) =>
    Object.prototype.hasOwnProperty.call(color.stock, weight.toString());

  return candidates.find((color) => color.name === preferredColor && hasWeight(color))?.name
    ?? candidates.find((color) => hasWeight(color) && color.stock[weight.toString()] > 0)?.name
    ?? candidates.find(hasWeight)?.name
    ?? candidates[0]?.name
    ?? null;
}

export function getVariantStock(
  product: Product,
  color: string | null,
  weight: number | null
): number {
  if (color && weight !== null) {
    if (isFilamentProduct(product)) {
      return getFilamentVariantStock(product, color, weight);
    }

    return (
      product.colors?.find((variantColor) => variantColor.name === color)?.stock[
        weight.toString()
      ] ?? 0
    );
  }

  return product.stock ?? 0;
}

export const isCartItemOutOfStock = (item: CartItem): boolean =>
  getVariantStock(item.product, item.color, item.weight) <= 0;

export function getCartQuantityForVariant(
  items: CartItem[],
  productId: string,
  color: string | null,
  weight: number | null
): number {
  const selectedColor = color ?? "";
  const selectedWeight = weight ?? 0;

  return (
    items.find(
      (item) =>
        item.product.id === productId &&
        item.color === selectedColor &&
        item.weight === selectedWeight
    )?.quantity ?? 0
  );
}

export function getPurchaseState(params: {
  product: Product;
  items: CartItem[];
  selectedColor: string | null;
  selectedWeight: number | null;
  quantity: number;
}) {
  const { product, items, selectedColor, selectedWeight, quantity } = params;

  const availableStock = getVariantStock(product, selectedColor, selectedWeight);
  const cartQuantity = getCartQuantityForVariant(
    items,
    product.id,
    selectedColor,
    selectedWeight
  );
  const canAddToCart = !usesWgSkuPicker(product) && availableStock > 0;
  const isOverStock = quantity + cartQuantity > availableStock;

  return {
    availableStock,
    cartQuantity,
    canAddToCart,
    isOverStock,
  };
}

export function hasPurchasableStockInOtherColor(
  product: Product,
  selectedColor: string | null,
  selectedWeight: number | null
): boolean {
  if (!selectedColor || selectedWeight === null || !product.colors) {
    return false;
  }

  return product.colors.some((color) => {
    if (color.name === selectedColor) {
      return false;
    }

    return getVariantStock(product, color.name, selectedWeight) > 0;
  });
}
