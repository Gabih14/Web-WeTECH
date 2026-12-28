const test = require("node:test");
const assert = require("node:assert/strict");
require("sucrase/register/ts");
const { acceptWgQuote, assertWgQuote, buildWgQuoteRequestFingerprint, compareWgQuotes, currentAcceptedWgQuote, wgQuoteStatus } = require("../src/utils/wgQuote.ts");

const request = {
  version: 1, productos: [{ sku: "SKU-1", cantidad: 2 }], medio: "transfer", factura: "A",
  documento: { tipo: "CUIT", numero: "20123456789" }, codigoCupon: " promo ", entrega: { modo: "pickup" },
};
const quote = {
  contrato: "WG_COTIZACION_V1", version: 1, cotizacionId: "q1", huellaSolicitud: "a".repeat(64),
  emitidaEn: "2026-12-14T19:00:00.000Z", venceEn: "2026-12-14T19:01:00.000Z", compraHabilitada: false,
  lista: "MINORISTA", factura: "A", medio: "transfer", moneda: "PES",
  lineas: [{ sku: "SKU-1", descripcion: "Producto", cantidad: 2, monedaOrigen: "PES", precioMinoristaOrigen: "100.0000", cotizacionDolar: null,
    precioUnitarioPesos: "100.0000", ivaIncluidoOrigen: false, precioUnitarioFinalPesos: "121.00", alicuota: "21.00", descuentoPorcentaje: "15.00", descuentoOrigen: "producto",
    pesoEstado: "DETERMINADO", pesoNetoUnitarioMiligramos: "1000000", subtotalCentavos: "20570" }],
  entrega: null, pesoTotalMiligramos: "2000000", pesoConocidoMiligramos: "2000000", envio: { tarifaBaseCentavos: "0", bonificacionCentavos: "0", costoCentavos: "0", costo: "0.00", gratuitoPorPeso: false },
  subtotalProductosCentavos: "20570", totalCentavos: "20570",
  contratoWg: { items: [{ item: "SKU-1", cantidad: 2, precio: "121.00", ajuste: -15 }], envio: { costo: "0.00" } },
};

test("valida y acepta el presupuesto sin habilitar compra", () => {
  assert.doesNotThrow(() => assertWgQuote(quote));
  const accepted = acceptWgQuote(quote, request, new Date("2026-12-14T19:00:30Z"));
  assert.equal(accepted.quote.compraHabilitada, false);
  assert.ok(currentAcceptedWgQuote(accepted, request, new Date("2026-12-14T19:00:40Z")));
});

test("carrito, direccion, medio, cupon o factura invalidan por la huella local", () => {
  const accepted = acceptWgQuote(quote, request, new Date("2026-12-14T19:00:30Z"));
  for (const changed of [
    { ...request, productos: [{ sku: "SKU-1", cantidad: 3 }] },
    { ...request, medio: "online" },
    { ...request, factura: "X" },
    { ...request, codigoCupon: "OTRO" },
    { ...request, entrega: { modo: "shipping", revision: 1, pin: { latitud: "-32.9", longitud: "-68.8" }, direccion: { calle: "Sarmiento", numero: "1", sinNumero: false, localidad: "Mendoza", departamento: "Capital", provincia: "Mendoza", pais: "AR", codigoPostal: "5500" } } },
  ]) assert.equal(currentAcceptedWgQuote(accepted, changed, new Date("2026-12-14T19:00:40Z")), null);
  assert.notEqual(buildWgQuoteRequestFingerprint(request), buildWgQuoteRequestFingerprint({ ...request, medio: "online" }));
});

test("rechaza ENV duplicado y totales manipulados", () => {
  assert.throws(() => assertWgQuote({ ...quote, contratoWg: { ...quote.contratoWg, items: [{ item: "ENV-10K", cantidad: 1, precio: "1", ajuste: 0 }] } }));
  assert.throws(() => assertWgQuote({ ...quote, totalCentavos: "1" }));
});

test("rechaza un precio WG sin IVA aunque el total cierre", () => {
  const items = [{ ...quote.contratoWg.items[0], precio: "100.0000" }];
  assert.throws(() => assertWgQuote({ ...quote, contratoWg: { ...quote.contratoWg, items } }));
  assert.throws(() => assertWgQuote({ ...quote, contratoWg: { ...quote.contratoWg, envio: { costo: "1.00" } } }));
});

test("acepta el SKU WG exacto con espacio final sin perderlo", () => {
  const spaced = { ...quote, lineas: [{ ...quote.lineas[0], sku: "SKU-1 " }],
    contratoWg: { ...quote.contratoWg, items: [{ ...quote.contratoWg.items[0], item: "SKU-1 " }] } };
  const accepted = acceptWgQuote(spaced, request, new Date("2026-12-14T19:00:30Z"));
  assert.equal(accepted.quote.contratoWg.items[0].item, "SKU-1 ");
});

test("acepta un SKU dividido entre combo y sobrantes", () => {
  const line = (origen, descuentoPorcentaje, subtotalCentavos) =>
    ({ ...quote.lineas[0], cantidad: 1, descuentoOrigen: origen, descuentoPorcentaje, subtotalCentavos });
  const split = { ...quote, lineas: [line("combo", "25.00", "9075"), line("producto", "15.00", "10285")],
    subtotalProductosCentavos: "19360", totalCentavos: "19360",
    contratoWg: { ...quote.contratoWg, items: [-25, -15].map((ajuste) => ({ item: "SKU-1", cantidad: 1, precio: "121.00", ajuste })) } };
  assert.doesNotThrow(() => acceptWgQuote(split, request, new Date("2026-12-14T19:00:30Z")));
  assert.throws(() => acceptWgQuote(split, { ...request, productos: [{ sku: "SKU-1", cantidad: 1 }] }, new Date("2026-12-14T19:00:30Z")));
});

test("acepta un producto sin peso y rechaza un peso inventado", () => {
  const lineas = [{ ...quote.lineas[0], pesoEstado: "PESO_NO_DETERMINABLE", pesoNetoUnitarioMiligramos: null }];
  const unknown = { ...quote, lineas, pesoTotalMiligramos: null, pesoConocidoMiligramos: "0" };
  assert.doesNotThrow(() => assertWgQuote(unknown));
  assert.throws(() => assertWgQuote({ ...unknown, pesoConocidoMiligramos: "10000000" }));
  assert.throws(() => assertWgQuote({ ...unknown, pesoTotalMiligramos: "0" }));
});

test("distingue presupuesto vigente, vencido y con condiciones cambiadas", () => {
  const now = new Date("2026-12-14T19:00:30Z");
  assert.equal(wgQuoteStatus(quote, request, { ...request, codigoCupon: "PROMO" }, now), "vigente");
  assert.equal(wgQuoteStatus(quote, request, { ...request, factura: "B" }, now), "condiciones_cambiadas");
  assert.equal(wgQuoteStatus(quote, request, null, now), "condiciones_cambiadas");
  assert.equal(wgQuoteStatus(quote, request, request, new Date("2026-12-14T19:01:00Z")), "vencido");
});

test("muestra solo los importes que cambiaron al revalidar", () => {
  assert.deepEqual(compareWgQuotes(quote, quote), []);
  const next = { ...quote, envio: { ...quote.envio, costoCentavos: "100" }, totalCentavos: "20670" };
  assert.deepEqual(compareWgQuotes(quote, next).map((change) => change.concepto), ["Envío", "Total"]);
});

test("la pagina de validacion no toca carrito ni pedidos y no llega a produccion", async () => {
  const fs = require("node:fs");
  const source = fs.readFileSync(require.resolve("../src/pages/WgQuotePreview.tsx"), "utf8");
  assert.doesNotMatch(source, /CartContext|addToCart|ignoreStock|["'`]\/pedido|localStorage/);
  const { build } = await import("vite");
  const output = await build({ build: { write: false, emptyOutDir: false }, logLevel: "silent" });
  const code = [output].flat().flatMap((x) => x.output ?? []).filter((x) => x.type === "chunk").map((x) => x.code).join("\n");
  assert.equal(code.includes("validacion-wg"), false);
  assert.equal(code.includes("cotizaciones/revalidar"), false);
});
