const assert = require("node:assert/strict");
const test = require("node:test");
require("sucrase/register/ts");

const { buildComplementCombos, getComplementComboAvailableQuantity } = require("../src/utils/complementCombos.ts");
const { COMPLEMENT_CATEGORY } = require("../src/utils/complementDiscounts.ts");
const { getVariantItemId } = require("../src/utils/pricing.ts");
const { calculateCartPricing } = require("../src/utils/cartPricing.ts");
const { matchesSearchQuery } = require("../src/utils/productSearch.ts");

const product = (id, stock = 20) => ({
  id, name: id, category: COMPLEMENT_CATEGORY, description: "Polímero", image: `${id}.jpg`, price: 1000, stock,
});
const white = product("INS-MATE-BLAN");
const black = product("INS-MATE-NEGR");
const straw = product("INS-BOMB-NEGR", 12);

test("muestra ambos combos con sus productos reales y permite buscarlos", () => {
  const combos = buildComplementCombos([white, black, straw]);
  assert.equal(combos.length, 2);
  assert.deepEqual(combos.map((combo) => combo.components.map((item) => item.product)), [[white, straw], [black, straw]]);
  assert.ok(combos.every((combo) => combo.components.every((item) => item.quantity === 1)));
  assert.equal(matchesSearchQuery(combos[0].product, "combo mate blanco bombilla"), true);
  assert.equal(matchesSearchQuery(combos[1].product, "combo mate blanco"), false);
});

test("solo construye combos si existen ambos componentes de complementos", () => {
  assert.deepEqual(buildComplementCombos([white]), []);
  assert.deepEqual(buildComplementCombos([straw]), []);
  assert.deepEqual(buildComplementCombos([white, { ...straw, category: "OTROS" }]), []);
  assert.equal(buildComplementCombos([white, straw]).length, 1);
});

test("limita el combo al menor stock restante, contando ítems individuales y otros combos", () => {
  const [combo] = buildComplementCombos([white, straw]);
  assert.equal(getComplementComboAvailableQuantity(combo, []), 12);
  assert.equal(getComplementComboAvailableQuantity(combo, [{ product: straw, color: "", weight: 0, quantity: 11 }]), 1);
  assert.equal(getComplementComboAvailableQuantity(combo, [{ product: white, color: "", weight: 0, quantity: 20 }]), 0);
  assert.equal(getComplementComboAvailableQuantity(combo, [{ product: straw, color: "", weight: 0, quantity: 15 }]), 0);
  assert.equal(getComplementComboAvailableQuantity(buildComplementCombos([white, { ...straw, stock: 0 }])[0], []), 0);
});

test("resuelve SKU, color, peso e imagen de cada variante sin agregar el producto sintético", () => {
  const mates = { ...white, id: "mates", itemId: "INS-MATE-BLAN", colors: [
    { name: "Blanco", stock: { 0: 3 }, itemIds: { 0: white.id }, imagesByWeight: { 0: "blanco.jpg" } },
    { name: "Negro", stock: { 0: 8 }, itemIds: { 0: black.id } },
  ], weights: [{ weight: 0, price: 1000 }] };
  const combos = buildComplementCombos([mates, straw]);
  assert.deepEqual(combos.map((combo) => getVariantItemId(combo.components[0].product, combo.components[0].color, combo.components[0].weight)), [white.id, black.id]);
  assert.deepEqual(combos.map((combo) => getComplementComboAvailableQuantity(combo, [])), [3, 8]);
  assert.equal(combos[0].product.image, "blanco.jpg");
  assert.deepEqual(combos[0].product.colors.map((color) => color.name), ["Blanco"]);
});

for (const [quantity, percentage] of [[1, 11.7], [9, 11.7], [10, 23.5]]) {
  test(`${quantity} combos mantienen SKU originales y descuentos del carrito`, () => {
    const [combo] = buildComplementCombos([white, straw]);
    const items = combo.components.map((item) => ({ ...item, quantity }));
    const lines = calculateCartPricing(items).flatMap((group) => group.lines);
    assert.deepEqual(lines.map((line) => line.nombre), [white.id, straw.id]);
    assert.ok(lines.every((line) => line.cantidad === quantity && line.combo && line.ajustePorcentaje === percentage));
    assert.ok(calculateCartPricing(items, { paymentMethod: "online" }).every((group) => group.lines.every((line) => !line.combo && line.ajustePorcentaje === 0)));
  });
}
