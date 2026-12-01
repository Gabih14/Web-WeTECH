const assert = require("node:assert/strict");
const test = require("node:test");
require("sucrase/register/ts");
const { matchesSearchQuery } = require("../src/utils/productSearch.ts");

const CATEGORY = "COMPLEMENTOS PARA IMPRESION 3D";
const product = (itemId, extra = {}) => ({
  id: itemId,
  itemId,
  name: "Complemento",
  description: "Artículo para personalizar",
  image: "producto.webp",
  category: CATEGORY,
  ...extra,
});

test("polímero y polímeros encuentran los complementos plásticos indicados", () => {
  for (const itemId of [
    "INS-MATE-BLAN",
    "INS-MATE-NEGR",
    "INS-BOMB-NEGR",
    "INS-TAZA-NEGR",
    "INS-VASO-MILK",
  ]) {
    assert.equal(matchesSearchQuery(product(itemId), "polímero"), true, itemId);
    assert.equal(matchesSearchQuery(product(itemId), "polímeros"), true, itemId);
  }
});

test("reconoce variantes por su padre o por los SKU agrupados", () => {
  assert.equal(
    matchesSearchQuery(product("TAZA-ROJA", { parentItemId: "INS-TAZA-GENE" }), "polimero"),
    true,
  );
  assert.equal(
    matchesSearchQuery(product("VASO-MILK-FAMILIA", {
      colors: [{ name: "Rojo", hex: "#f00", stock: {}, itemIds: { 0: "INS-VASO-MILK" } }],
    }), "polimeros"),
    true,
  );
});

test("no incluye complementos de aluminio ni productos de otra categoría", () => {
  assert.equal(matchesSearchQuery(product("VASO-ALUM-1L"), "polímero"), false);
  assert.equal(matchesSearchQuery(product("MATE-ALUM-140"), "polímeros"), false);
  assert.equal(
    matchesSearchQuery(product("INS-MATE-BLAN", { category: "OTRO" }), "polímero"),
    false,
  );
});

test("conserva la búsqueda habitual y permite combinar el alias con otros términos", () => {
  const mate = product("INS-MATE-BLAN", { name: "Mate blanco" });
  assert.equal(matchesSearchQuery(mate, "mate blanco"), true);
  assert.equal(matchesSearchQuery(mate, "polímero blanco"), true);
  assert.equal(matchesSearchQuery(mate, "polímero negro"), false);
});
