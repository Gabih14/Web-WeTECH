const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
require("sucrase/register/ts");
const { parseStorePurchases, purchaseBlock, PURCHASES_PAUSED, CART_OUTDATED } = require("../src/utils/storeStatus.ts");
const estado = (compras) => parseStorePurchases({ compras });

test("compras cerradas por la API: no se inicia ninguna, ni WG ni NG", () => {
  const cerrada = estado({ habilitadas: false, recorrido: null, mensaje: "Pausadas" });
  assert.equal(purchaseBlock(cerrada, true), "Pausadas");
  assert.equal(purchaseBlock(cerrada, false), "Pausadas");
  assert.equal(purchaseBlock(estado({ habilitadas: false, recorrido: null }), false), PURCHASES_PAUSED);
});

test("un carrito solo se envia por el recorrido que acepta compras", () => {
  const wg = estado({ habilitadas: true, recorrido: "WG" });
  const ng = estado({ habilitadas: true, recorrido: "NG" });
  assert.equal(purchaseBlock(wg, true), null);
  assert.equal(purchaseBlock(ng, false), null);
  assert.equal(purchaseBlock(wg, false), CART_OUTDATED);
  assert.equal(purchaseBlock(ng, true), CART_OUTDATED);
});

test("una respuesta desconocida no se interpreta como habilitacion", () => {
  for (const value of [null, {}, [], "ok", { compras: {} }, { compras: { habilitadas: "true" } }, { compras: { habilitadas: true, recorrido: "X" } }])
    assert.equal(parseStorePurchases(value), null);
});

test("el checkout consulta el estado antes de enviar y no trata un HTTP fallido como exito", () => {
  const source = readFileSync(join(__dirname, "../src/components/checkout/Checkout.tsx"), "utf8");
  const envio = source.slice(source.indexOf("const completeCheckout = async"));
  assert.ok(envio.indexOf("refreshPurchaseBlock()") > 0);
  assert.ok(envio.indexOf("refreshPurchaseBlock()") < envio.indexOf("confirmWgOrder()"));
  assert.ok(envio.indexOf("refreshPurchaseBlock()") < envio.indexOf("createPaymentRequest()"));
  const pedido = source.slice(source.indexOf('consumerFetch(API_URL, "/pedido"'));
  assert.ok(pedido.indexOf("if (!res.ok)") > 0 && pedido.indexOf("if (!res.ok)") < pedido.indexOf("data?.naveUrl"));
});
