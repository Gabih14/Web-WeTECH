const test = require("node:test");
const assert = require("node:assert/strict");
require("sucrase/register/ts");
const { mapWgProducts, wgVariantProducts } = require("../src/utils/wgCatalog.ts");
const { syncCartItemsWithCatalog } = require("../src/utils/cartCatalogSync.ts");
const { calculateCartPricing } = require("../src/utils/cartPricing.ts");
const { WgCheckoutFlow, WG_PENDING_STORAGE_KEY } = require("../src/utils/wgReservation.ts");
const { mockQuote } = require("../src/services/wgReservationMock.ts");
const { buildWgStoreRequest, isWgCart, isWgCartReady, placeWgOrder, wgStoreMessage, wgStoreStorage } = require("../src/utils/wgStore.ts");

const variant = (id, extra = {}) => ({ id, idPadre: "PADRE", descripcion: `Producto ${id}`, visible: true, stock: 3, disponibilidadConfirmada: true,
  precioVtaCotizadoMin: "1000.00", invoicePrice: null, comercialWg: { precios: {}, campos: {} }, ...extra });
const catalog = (variantes, compraHabilitada = true, wholesale = false) => mapWgProducts([{ fuente: "WG", key: "wg:PADRE", nombre: "Producto", grupo: "INSUMOS",
  subgrupo: null, grupoWeb: null, lecturaWg: { observadoEn: "", venceEn: "", compraHabilitada, pendientes: [] }, variantes }], "x.jpg", wholesale);
const line = (product, quantity = 1) => ({ product, color: "", weight: 0, quantity });
const CUIT = "20123456786";
const T0 = new Date("2026-12-28T15:00:00.000Z");

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.get(k) ?? null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}
const reject = (status, code) => { throw Object.assign(new Error("x"), { status, code }); };

function setup({ confirm } = {}) {
  const clock = { now: T0 }, session = new MemoryStorage(), calls = { quote: 0, confirm: [] };
  let transform = (q) => q;
  const flow = new WgCheckoutFlow({
    quote: async (r) => { calls.quote++; return transform(mockQuote(r, clock.now, 30000)); },
    confirm: async (key, body) => {
      calls.confirm.push({ key, body });
      confirm?.(body, calls.confirm.length);
      return { version: 2, intentoId: "intento-1", externalId: "web-1", estado: "RESERVADO", totalCentavos: flow.getState().pending.quote.totalCentavos,
        reserva: { confirmada: true, venceEn: "2026-12-28T15:20:00.000Z" }, error: null, compraHabilitada: false, puedeCobrar: false, pedidoId: 9 };
    },
    get: async () => assert.fail("no se esperaba consulta"), reconcile: async () => assert.fail("no se esperaba conciliacion"),
  }, wgStoreStorage(session), () => clock.now);
  const request = buildWgStoreRequest([line(wgVariantProducts(catalog([variant("SKU-1")])[0])[0], 2)], CUIT);
  const place = (shown, customer = null) => placeWgOrder(flow, { request, shown, customer, now: () => clock.now });
  return { flow, clock, calls, session, request, place, change: (fn) => { transform = fn; } };
}

test("la API decide si se compra: habilitada, pausada o lista mayorista", () => {
  assert.equal(catalog([variant("A")])[0].wgCatalog.compraHabilitada, true);
  assert.equal(catalog([variant("A")], false)[0].wgCatalog.compraHabilitada, false);
  assert.equal(catalog([variant("A", { wholesalePrice: "900.00" })], true, true)[0].wgCatalog.compraHabilitada, false);
});

test("cada variante entra al carrito con su SKU, precio y stock exactos", () => {
  const [a, b] = wgVariantProducts(catalog([variant("A"), variant("B ", { precioVtaCotizadoMin: "2500.00", stock: 8, disponibilidadConfirmada: false })])[0]);
  assert.deepEqual([a.itemId, a.price, a.stock], ["A", 1000, 3]);
  assert.deepEqual([b.itemId, b.price, b.stock], ["B ", 2500, 0]);
  assert.equal(calculateCartPricing([line(a, 2)])[0].lines[0].nombre, "A");
  assert.ok(isWgCart([line(a)]) && isWgCartReady([line(a)]));
  assert.equal(isWgCartReady([line(a), line({ id: "NG", category: "OTRO" })]), false);
});

test("al pasar de NG a WG el carrito guardado conserva el SKU y se actualiza", () => {
  const ng = { product: { id: "p", category: "INSUMOS", price: 1000, stock: 3, parentItemId: "PADRE",
    colors: [{ name: "Rojo", hex: "#f00", stock: { 1: 3 }, prices: { 1: 1000 }, itemIds: { 1: "A" } }] }, color: "Rojo", weight: 1, quantity: 2 };
  const result = syncCartItemsWithCatalog([ng], catalog([variant("A"), variant("B")]));
  assert.equal(result.hasChanges, true);
  assert.deepEqual([result.items[0].product.itemId, result.items[0].color, result.items[0].weight, result.items[0].quantity], ["A", "", 0, 2]);
  assert.equal(syncCartItemsWithCatalog(result.items, catalog([variant("A")])).hasChanges, false);
  assert.equal(syncCartItemsWithCatalog(result.items, catalog([variant("A")], false)).hasChanges, true);
  assert.equal(syncCartItemsWithCatalog(result.items, catalog([variant("B")])).removedItems.length, 1);
});

test("confirma una vez exactamente el total mostrado, sin tocar el ensayo", async () => {
  const t = setup();
  await t.flow.requestQuote(t.request);
  assert.equal(await t.place(t.flow.getState().quote), "enviado");
  assert.equal(t.calls.confirm.length, 1);
  assert.deepEqual(t.calls.confirm[0].body.cliente, {});
  assert.equal(t.calls.confirm[0].body.solicitud.medio, "transfer");
  assert.equal(t.session.getItem(WG_PENDING_STORAGE_KEY), null);
  assert.ok(t.session.getItem(`tienda:${WG_PENDING_STORAGE_KEY}`));
});

test("vencido con el mismo total se renueva solo; con otro total se vuelve a mostrar", async () => {
  const same = setup();
  await same.flow.requestQuote(same.request);
  const shown = same.flow.getState().quote;
  same.clock.now = new Date(T0.getTime() + 60000);
  assert.equal(await same.place(shown), "enviado");
  assert.equal(same.calls.quote, 2);

  const other = setup();
  await other.flow.requestQuote(other.request);
  const old = other.flow.getState().quote;
  other.clock.now = new Date(T0.getTime() + 60000);
  other.change((q) => ({ ...q, totalCentavos: String(BigInt(q.totalCentavos) + 1n), envio: { ...q.envio, tarifaBaseCentavos: "1", costoCentavos: "1", costo: "0.01" }, contratoWg: { ...q.contratoWg, envio: { costo: "0.01" } } }));
  assert.equal(await other.place(old), "cambio");
  assert.equal(other.calls.confirm.length, 0);
});

test("cliente nuevo: pide los datos y confirma con otra clave; ficha existente no se reenvia", async () => {
  const nuevo = setup({ confirm: (body) => { if (!body.cliente.condicionIva) reject(422, "CLIENTE_NUEVO_NOMBRE_REQUERIDO"); } });
  await nuevo.flow.requestQuote(nuevo.request);
  const shown = nuevo.flow.getState().quote;
  assert.equal(await nuevo.place(shown), "cliente_nuevo");
  assert.equal(nuevo.flow.locked, false);
  assert.equal(await nuevo.place(shown, { nombres: "Ana", apellido: "Prueba", condicionIva: "CF" }), "enviado");
  assert.notEqual(nuevo.calls.confirm[0].key, nuevo.calls.confirm[1].key);

  const existente = setup({ confirm: (body) => { if (Object.keys(body.cliente).length) reject(422, "CLIENTE_EXISTENTE_DATOS_NO_ADMITIDOS"); } });
  await existente.flow.requestQuote(existente.request);
  assert.equal(await existente.place(existente.flow.getState().quote, { nombres: "Ana", apellido: "Prueba", condicionIva: "CF" }), "enviado");
  assert.deepEqual(existente.calls.confirm[1].body.cliente, {});
});

test("sin respuesta conserva la clave y reintenta el mismo pedido", async () => {
  const t = setup({ confirm: (_b, n) => { if (n === 1) throw Object.assign(new Error("corte"), { network: true }); } });
  await t.flow.requestQuote(t.request);
  const shown = t.flow.getState().quote;
  assert.equal(await t.place(shown), "enviado");
  assert.equal(t.flow.getState().error.kind, "incierto");
  assert.match(wgStoreMessage(t.flow.getState().error), /duplicado/);
  await t.place(shown);
  assert.equal(t.calls.confirm[0].key, t.calls.confirm[1].key);
  assert.deepEqual(t.calls.confirm[0].body, t.calls.confirm[1].body);
  assert.equal(t.flow.getState().view.estado, "RESERVADO");
});

test("con presentacion cruzada se usan los selectores habituales y el carrito resuelve el SKU de WG", () => {
  const { getPurchaseState } = require("../src/utils/cartPurchase.ts");
  const { usesWgSkuPicker, getWgAvailabilityLabel } = require("../src/utils/wgCatalog.ts");
  const product = (compraHabilitada = true) => ({ id: "M-PLA", itemId: "R1", name: "PLA", category: "FILAMENTO 3D", price: 20000, brand: "M", material: "PLA", parentItemId: "P",
    weights: [{ weight: 0.5, price: 12000 }, { weight: 1, price: 20000 }],
    colors: [{ name: "Rojo", hex: "#f00", stock: { 0.5: 1, 1: 3 }, prices: { 0.5: 12000, 1: 20000 }, itemIds: { 0.5: "R05", 1: "R1" } }],
    wgCatalog: { compraHabilitada, presentacion: true, pendientes: [], variantes: [] } });
  const state = (p) => getPurchaseState({ product: p, items: [], selectedColor: "Rojo", selectedWeight: 1, quantity: 1 });
  assert.equal(state(product()).canAddToCart, true);
  assert.equal(getWgAvailabilityLabel(product()), null);
  assert.equal(state(product(false)).canAddToCart, false);
  assert.equal(usesWgSkuPicker(product(false)), true);

  const item = { product: product(), color: "Rojo", weight: 0.5, quantity: 2 };
  assert.deepEqual(buildWgStoreRequest([item], CUIT).productos, [{ sku: "R05", cantidad: 2 }]);
  // Carrito guardado con el selector por SKU anterior: recupera color y peso.
  const old = line({ id: "wg:R05", itemId: "R05", category: "FILAMENTO 3D", price: 12000, stock: 1, wgCatalog: { compraHabilitada: true, variantes: [{}] } });
  const synced = syncCartItemsWithCatalog([old], [product()]);
  assert.deepEqual([synced.items[0].color, synced.items[0].weight, synced.hasChanges], ["Rojo", 0.5, true]);
  assert.equal(syncCartItemsWithCatalog(synced.items, [product()]).hasChanges, false);
  // Un SKU retirado se quita; no se reemplaza por otro color del mismo producto.
  const gone = { ...item, product: { ...product(), colors: [{ ...product().colors[0], itemIds: { 1: "VIEJO" } }] }, weight: 1 };
  assert.equal(syncCartItemsWithCatalog([gone], [product()]).removedItems.length, 1);
});

test("el contacto escrito viaja aparte de la ficha y sin datos enmascarados", async () => {
  const t = setup({ confirm: (body) => { if (Object.keys(body.cliente).length) reject(422, "CLIENTE_EXISTENTE_DATOS_NO_ADMITIDOS"); } });
  await t.flow.requestQuote(t.request);
  const contact = { nombre: "Prueba Ana", email: "ana@example.com", telefono: "****1234" };
  assert.equal(await placeWgOrder(t.flow, { request: t.request, shown: t.flow.getState().quote, customer: { razonSocial: "X", condicionIva: "CF" }, contact, now: () => t.clock.now }), "enviado");
  assert.deepEqual(t.calls.confirm[1].body.cliente, {});
  assert.deepEqual(t.calls.confirm[1].body.contacto, { nombre: "Prueba Ana", email: "ana@example.com" });
});

test("el estado de WG manda sobre el reloj: pagado deja de esperar y pendiente sigue consultando", () => {
  const { awaitingWgPayment, assertWgReservationView } = require("../src/utils/wgReservation.ts");
  const view = (estado, seguimiento) => ({ version: 2, intentoId: "i", externalId: "test-1", estado, totalCentavos: "1799875",
    reserva: { confirmada: estado === "RESERVADO", venceEn: "2026-12-28T20:03:20.000Z" }, error: null, compraHabilitada: false, puedeCobrar: false, pedidoId: 1,
    ...(seguimiento ? { seguimiento: { estado: seguimiento, comprobante: null } } : {}) });
  for (const estado of ["RESERVADO", "VENCIDO"]) {
    assert.doesNotThrow(() => assertWgReservationView(view(estado, "PAGADO")));
    assert.equal(awaitingWgPayment(view(estado)), true);
    assert.equal(awaitingWgPayment(view(estado, "PENDIENTE")), true);
    for (const fin of ["PAGADO", "CANCELADO", "REVISION"]) assert.equal(awaitingWgPayment(view(estado, fin)), false);
  }
  assert.equal(awaitingWgPayment(null), false);
});

test("pago online: solo si la API lo habilita, y el pedido se sigue consultando aunque venza el link", () => {
  const { awaitingWgPayment, assertWgReservationView } = require("../src/utils/wgReservation.ts");
  const { isWgOnlinePaymentReady } = require("../src/utils/wgStore.ts");
  const item = line(wgVariantProducts(catalog([variant("A")])[0])[0]);
  const enabled = { ...item, product: { ...item.product, wgCatalog: { ...item.product.wgCatalog, pagoOnline: true } } };
  assert.equal(isWgOnlinePaymentReady([]), false);
  assert.equal(isWgOnlinePaymentReady([enabled, item]), false);
  assert.equal(isWgOnlinePaymentReady([enabled]), true);
  assert.equal(buildWgStoreRequest([enabled], CUIT, "online").medio, "online");
  const view = (estado, url, extra = {}) => ({ version: 2, intentoId: "i", externalId: "web-1", estado, totalCentavos: "100",
    reserva: { confirmada: false, venceEn: "2026-12-28T20:03:20.000Z" }, error: null, compraHabilitada: false, puedeCobrar: false, pedidoId: 1,
    pagoOnline: { url, venceEn: "2026-12-28T20:01:20.000Z" }, ...extra });
  assert.doesNotThrow(() => assertWgReservationView(view("PAGO_PREPARADO", "https://pago.example/x")));
  assert.throws(() => assertWgReservationView(view("PAGO_PREPARADO", "javascript:alert(1)")));
  for (const estado of ["PAGO_PREPARADO", "PAGO_INCIERTO", "REVISION"]) assert.equal(awaitingWgPayment(view(estado, null)), true);
  assert.equal(awaitingWgPayment(view("REVISION", null, { seguimiento: { estado: "PAGADO", comprobante: null } })), false);
  assert.equal(awaitingWgPayment(view("REVISION", null, { pedidoId: null })), false);
});

const address = { street: "San Martín", number: "100", addressWithoutNumber: false, city: "Godoy Cruz", postalCode: "5501" };
const { buildWgDelivery, isWgShippingReady } = require("../src/utils/wgStore.ts");
const { classifyWgError } = require("../src/utils/wgReservation.ts");
const { compareWgQuotes } = require("../src/utils/wgQuote.ts");
const pin = { latitud: -32.92861234567, longitud: -68.84 };

test("el envio solo se ofrece si la API lo informa en todo el carrito", () => {
  const item = (envio) => line({ id: "a", wgCatalog: { compraHabilitada: true, variantes: [], ...(envio ? { envio } : {}) } });
  assert.equal(isWgShippingReady([item(true)]), true);
  assert.equal(isWgShippingReady([item(true), item(false)]), false);
  assert.equal(isWgShippingReady([]), false);
});

test("la solicitud de envio lleva direccion y punto, nunca kilometros ni importes", () => {
  const entrega = buildWgDelivery(address, pin, "  Portón\n azul ");
  assert.deepEqual(entrega, { modo: "shipping", revision: 1, pin: { latitud: "-32.9286123", longitud: "-68.84" },
    direccion: { calle: "San Martín", numero: "100", sinNumero: false, localidad: "Godoy Cruz", departamento: "Godoy Cruz",
      provincia: "Mendoza", pais: "AR", codigoPostal: "5501", referencia: "Portón azul" } });
  assert.equal(buildWgDelivery({ ...address, addressWithoutNumber: true, number: "" }, pin).direccion.numero, null);
  assert.ok(buildWgDelivery(address, pin, "x".repeat(500)).direccion.referencia.length <= 200);
  assert.deepEqual(buildWgStoreRequest([], CUIT).entrega, { modo: "pickup" });
});

test("con envio confirma el total del servidor y vuelve a mostrar si cambia la tarifa", async () => {
  const items = [line(wgVariantProducts(catalog([variant("SKU-1")])[0])[0], 2)];
  const request = buildWgStoreRequest(items, CUIT, "transfer", buildWgDelivery(address, pin));
  const ok = setup();
  await ok.flow.requestQuote(request);
  const shown = ok.flow.getState().quote;
  assert.equal(shown.totalCentavos, String(BigInt(shown.subtotalProductosCentavos) + 150000n));
  assert.equal(await placeWgOrder(ok.flow, { request, shown, customer: null, now: () => ok.clock.now }), "enviado");
  assert.equal(ok.calls.confirm[0].body.solicitud.entrega.modo, "shipping");

  // Vencio mientras se revisaba y la tarifa es otra: no se confirma sin mostrarla.
  const other = setup();
  await other.flow.requestQuote(request);
  const old = other.flow.getState().quote;
  other.clock.now = new Date(T0.getTime() + 60000);
  other.change((q) => ({ ...q, totalCentavos: String(BigInt(q.totalCentavos) + 100n), envio: { ...q.envio, tarifaBaseCentavos: "150100", costoCentavos: "150100", costo: "1501.00" }, contratoWg: { ...q.contratoWg, envio: { costo: "1501.00" } } }));
  assert.equal(await placeWgOrder(other.flow, { request, shown: old, customer: null, now: () => other.clock.now }), "cambio");
  assert.equal(other.calls.confirm.length, 0);
  assert.ok(compareWgQuotes(old, other.flow.getState().quote).some((c) => c.concepto === "Envío"));
});

test("los problemas de envio se explican y no dejan una compra en duda", () => {
  const message = (status, code) => wgStoreMessage(classifyWgError(Object.assign(new Error("x"), { status, code })));
  assert.match(message(422, "ENVIO_SIN_COBERTURA"), /no hacemos envíos/);
  assert.match(message(422, "DIRECCION_NO_COINCIDE"), /punto del mapa/);
  assert.match(message(503, "DISTANCIA_NO_VERIFICABLE"), /calcular el envío/);
  assert.match(message(503, "ENVIO_TARIFA_NO_DISPONIBLE"), /calcular el envío/);
});

const { isWgCouponReady } = require("../src/utils/wgStore.ts");
const { assertWgQuote, acceptWgQuote } = require("../src/utils/wgQuote.ts");

/** Presupuesto del servidor con un cupon del 12,5 % como unico descuento. */
const withCoupon = (quote, codigo = "FICTICIO") => {
  const line = quote.lineas[0];
  const units = BigInt(line.precioUnitarioFinalPesos.replace(".", "").padEnd(line.precioUnitarioFinalPesos.split(".")[0].length + 4, "0")) * BigInt(line.cantidad);
  const list = (units * 2n + 100n) / 200n, net = (units * 8750n * 2n + 1000000n) / 2000000n;
  return { ...quote, lineas: [{ ...line, descuentoPorcentaje: "12.50", descuentoOrigen: "cupon", subtotalCentavos: net.toString() }],
    cupon: { codigo, porcentaje: "12.50", aplicacion: "TOTAL", descuentoCentavos: (list - net).toString() },
    subtotalListaCentavos: list.toString(), subtotalProductosCentavos: net.toString(),
    totalCentavos: (net + BigInt(quote.envio.costoCentavos)).toString(),
    contratoWg: { ...quote.contratoWg, items: [{ ...quote.contratoWg.items[0], ajuste: 0 }], descuento: { porcentaje: 12.5, cupon: codigo } } };
};

test("el cupon viaja solo como codigo y solo si la API lo admite", () => {
  const product = (cupones) => ({ ...wgVariantProducts(catalog([variant("SKU-1")])[0])[0], wgCatalog: { cupones } });
  assert.equal(isWgCouponReady([line(product(true))]), true);
  assert.equal(isWgCouponReady([line(product(true)), line(product(undefined))]), false);
  const items = [line(wgVariantProducts(catalog([variant("SKU-1")])[0])[0])];
  const request = buildWgStoreRequest(items, CUIT, "transfer", { modo: "pickup" }, "FICTICIO");
  assert.equal(request.codigoCupon, "FICTICIO");
  assert.ok(!/porcentaje|descuento|importe/.test(JSON.stringify(request)));
  assert.equal("codigoCupon" in buildWgStoreRequest(items, CUIT), false);
});

test("descuento general y ajuste por renglon nunca juntos", async () => {
  const t = setup();
  await t.flow.requestQuote(t.request);
  const quote = withCoupon(t.flow.getState().quote);
  assert.doesNotThrow(() => assertWgQuote(quote));
  const items = [{ ...quote.contratoWg.items[0], ajuste: -12.5 }];
  assert.throws(() => assertWgQuote({ ...quote, contratoWg: { ...quote.contratoWg, items } }));
  assert.throws(() => assertWgQuote({ ...quote, contratoWg: { ...quote.contratoWg, descuento: { porcentaje: 50, cupon: "FICTICIO" } } }));
  assert.throws(() => assertWgQuote({ ...quote, contratoWg: { ...quote.contratoWg, descuento: { porcentaje: 12.5, cupon: null } } }));
  assert.throws(() => assertWgQuote({ ...quote, contratoWg: { ...quote.contratoWg, descuento: { porcentaje: 0, cupon: null } } }));
  assert.throws(() => assertWgQuote({ ...quote, subtotalListaCentavos: "1" }));
  assert.throws(() => acceptWgQuote(quote, { ...t.request, codigoCupon: "OTRO" }, T0));
});

test("confirma con cupon el total mostrado; quitarlo exige otro presupuesto", async () => {
  const t = setup();
  t.change((quote) => withCoupon(quote));
  const request = { ...t.request, codigoCupon: "FICTICIO" };
  await t.flow.requestQuote(request);
  const shown = t.flow.getState().quote;
  assert.equal(t.flow.quoteMatches(t.request), false);
  t.change((quote) => quote);
  assert.equal(await placeWgOrder(t.flow, { request: t.request, shown, customer: null, now: () => t.clock.now }), "cambio");
  t.change((quote) => withCoupon(quote));
  assert.equal(await placeWgOrder(t.flow, { request, shown, customer: null, now: () => t.clock.now }), "enviado");
  assert.equal(t.calls.confirm.length, 1);
  assert.equal(t.calls.confirm[0].body.solicitud.codigoCupon, "FICTICIO");
  assert.equal(t.flow.getState().view.totalCentavos, shown.totalCentavos);
});

test("los rechazos del cupon se explican y no dejan una compra a medias", () => {
  const error = (status, code) => classifyWgError(Object.assign(new Error("x"), { status, code }));
  assert.match(wgStoreMessage(error(422, "COUPON_EXPIRED")), /venci/);
  assert.match(wgStoreMessage(error(422, "COUPON_NOT_FOUND")), /no existe/);
  assert.match(wgStoreMessage(error(422, "COUPON_NOT_AVAILABLE")), /no se puede usar/);
  assert.equal(error(422, "COUPON_EXPIRED").keepKey, false);
  assert.match(wgStoreMessage(error(503, "CUPON_NO_VERIFICABLE")), /verificar el cup/);
});
