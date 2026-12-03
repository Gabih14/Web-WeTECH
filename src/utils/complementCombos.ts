import type { CartItem, Product } from "../types";
import { getMateComboComponent, isComplement } from "./complementDiscounts";
import { getVariantItemId, getVariantImage } from "./pricing";
import { getCartQuantityForVariant, getVariantStock } from "./cartPurchase";

export type ComplementCombo = {
  product: Product;
  components: CartItem[];
};

export function getComplementComboAvailableQuantity(combo: ComplementCombo, items: CartItem[]): number {
  return Math.max(0, Math.min(...combo.components.map(({ product, color, weight }) =>
    getVariantStock(product, color, weight) - getCartQuantityForVariant(items, product.id, color, weight)
  )));
}

export function buildComplementCombos(products: Product[]): ComplementCombo[] {
  const variants = new Map<string, CartItem>();
  for (const product of products) {
    if (!isComplement({ id: product.id, grupo: product.category })) continue;
    const selections = product.colors?.flatMap((color) =>
      Object.keys(color.stock).map((weight) => ({ color: color.name, weight: Number(weight) }))
    ) ?? [{ color: "", weight: 0 }];
    for (const selection of selections) {
      const id = getVariantItemId(product, selection.color, selection.weight);
      if (getMateComboComponent({ id, grupo: product.category })) {
        variants.set(id, { product, ...selection, quantity: 1 });
      }
    }
  }

  const bombilla = variants.get("INS-BOMB-NEGR");
  if (!bombilla) return [];
  return ["INS-MATE-BLAN", "INS-MATE-NEGR"].flatMap((id) => {
    const mate = variants.get(id);
    if (!mate) return [];
    const name = `Combo mate ${id === "INS-MATE-BLAN" ? "blanco" : "negro"} + bombilla negra`;
    return [{
      product: {
        ...mate.product,
        id: `combo-${id}-INS-BOMB-NEGR`,
        name,
        description: `Incluye 1 mate y 1 bombilla negra. ${mate.product.description} ${bombilla.product.description}`,
        image: getVariantImage(mate.product, mate.color, mate.weight),
        colors: mate.product.colors?.filter((color) => color.name === mate.color),
        weights: mate.product.weights?.filter(({ weight }) => weight === mate.weight),
      },
      components: [mate, bombilla],
    }];
  });
}
