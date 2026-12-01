import type { Product } from "../types";

const COMPLEMENT_CATEGORY = "COMPLEMENTOS PARA IMPRESION 3D";
const POLYMER_COMPLEMENT_IDS = new Set([
  "INS-MATE-BLAN",
  "INS-MATE-NEGR",
  "INS-MATE-GENE",
  "INS-BOMB-NEGR",
  "INS-TAZA-NEGR",
  "INS-TAZA-GENE",
  "INS-VASO-MILK",
  "INS-VASO-MILK-GENE",
]);

const normalizeSearchText = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

const isPolymerComplement = (product: Product) => {
  if (product.category.trim().toUpperCase() !== COMPLEMENT_CATEGORY) return false;

  const ids = [
    product.id,
    product.itemId,
    product.parentItemId,
    ...(product.colors?.flatMap((color) => [
      color.itemId,
      ...Object.values(color.itemIds ?? {}),
    ]) ?? []),
  ];

  return ids.some(
    (id) => typeof id === "string" && POLYMER_COMPLEMENT_IDS.has(id.trim().toUpperCase()),
  );
};

export const matchesSearchQuery = (product: Product, query: string) => {
  const terms = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;

  const aliases = isPolymerComplement(product) ? ["polimero", "polimeros"] : [];
  const searchableText = normalizeSearchText(
    [
      product.name,
      product.description,
      product.observaciones,
      product.brand,
      product.line,
      product.material,
      product.grupoWeb,
      product.category,
      product.subcategory,
      product.origin,
      product.difficultyLevel,
      ...aliases,
      ...(product.colors?.flatMap((color) => [
        color.name,
        color.colorGroup?.name,
      ]) ?? []),
      ...(product.weights?.flatMap(({ weight }) => [
        `${weight} kg`,
        `${weight}kg`,
      ]) ?? []),
      ...(product.materialClassifications?.flatMap((classification) => [
        classification.material,
        classification.submaterial,
        ...(classification.grupoWebValues ?? []),
      ]) ?? []),
    ]
      .filter((value): value is string => typeof value === "string")
      .join(" "),
  );

  return terms.every((term) => searchableText.includes(term));
};
