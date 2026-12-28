const test = require("node:test");
const assert = require("node:assert/strict");
require("sucrase/register/ts");
require("sucrase/dist/register").addHook(".tsx", {
  transforms: ["imports", "typescript", "jsx"], jsxRuntime: "automatic", production: true,
});
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { WgReservationPanel } = require("../src/components/checkout/WgReservationPanel.tsx");
const { WgCheckoutFlow } = require("../src/utils/wgReservation.ts");
const { createWgReservationMock, mockQuote } = require("../src/services/wgReservationMock.ts");

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}
const T0 = new Date("2026-12-22T15:00:00.000Z");
const request = {
  version: 1, productos: [{ sku: "SKU-1", cantidad: 2 }, { sku: "SKU-2", cantidad: 1 }], medio: "online", factura: "B",
  documento: { tipo: "DNI", numero: "30123456" }, entrega: { modo: "pickup" },
};
const cliente = { nombres: "Ana", apellido: "Prueba" };
const noop = () => {};
const baseState = { quote: null, quotedRequest: null, pending: null, view: null, busy: null, error: null, totalMismatch: false };

const render = (state, props = {}) => {
  const html = renderToStaticMarkup(createElement(WgReservationPanel, {
    state, now: T0, accepted: true, quoteMatchesForm: true, customerReady: true,
    onConfirm: noop, onRetry: noop, onRefresh: noop, onReconcile: noop, onDiscard: noop, ...props,
  }));
  const text = html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/\s+/g, " ");
  const button = (id) => {
    const tag = new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`).exec(html)?.[0];
    return tag ? { disabled: / disabled=""/.test(tag) } : null;
  };
  return { html, text, button };
};

function flowFor(scenario) {
  const clock = { now: T0 };
  const flow = new WgCheckoutFlow(
    createWgReservationMock(scenario, new MemoryStorage(), { clock: () => clock.now, delayMs: 0 }),
    new MemoryStorage(), () => clock.now, () => "wg-ensayo:clave-ui-000000000000"
  );
  return { flow, clock };
}

test("muestra importe exacto, moneda y vencimiento de la cotizacion", () => {
  const quote = mockQuote(request, T0, 30000);
  const { text, button } = render({ ...baseState, quote, quotedRequest: request });
  assert.match(text, /\$ 3\.630,00/);
  assert.match(text, /Moneda: PES \(pesos argentinos\) · 363000 centavos/);
  assert.match(text, /quedan 30 s/);
  assert.equal(button("wg-confirmar").disabled, false);
});

test("confirmar queda bloqueado sin aceptar, con datos cambiados, sin cliente o con la cotizacion vencida", () => {
  const quote = mockQuote(request, T0, 30000);
  const state = { ...baseState, quote, quotedRequest: request };
  for (const [props, message] of [
    [{ accepted: false }, /Aceptá el presupuesto/],
    [{ quoteMatchesForm: false }, /Cambiaron los datos/],
    [{ customerReady: false }, /Completá nombre/],
    [{ now: new Date(T0.getTime() + 29000) }, /La cotización venció/],
  ]) {
    const { text, button } = render(state, props);
    assert.equal(button("wg-confirmar").disabled, true);
    assert.match(text, message);
  }
  assert.match(render(state, { now: new Date(T0.getTime() + 31000) }).text, /\(vencida\)/);
});

test("estado de carga: indicador accesible y botones deshabilitados (anti doble clic)", () => {
  const quote = mockQuote(request, T0, 30000);
  const { html, text, button } = render({ ...baseState, quote, quotedRequest: request, busy: "confirmando" });
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /role="status"/);
  assert.match(text, /Confirmando en V4/);
  assert.equal(button("wg-confirmar").disabled, true);
});

test("recorrido completo renderizado: reserva confirmada con vencimiento y Nave bloqueado", async () => {
  const { flow } = flowFor("ok");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  const { html, text, button } = render(flow.getState());
  assert.match(text, /Estado: Reservado \(RESERVADO\)/);
  assert.match(text, /Total reservado: \$ 3\.630,00 PES/);
  assert.match(text, /Reserva vigente hasta/);
  assert.match(text, /wg-ensayo:clave-ui-000000000000/);
  assert.equal(button("wg-confirmar"), null, "no se puede volver a confirmar");
  assert.equal(button("wg-conciliar"), null);
  assert.match(text, /Pagar con Nave \(bloqueado\)/);
  assert.match(html, /<button[^>]*disabled=""[^>]*aria-disabled="true"[^>]*>Pagar con Nave/);
  assert.doesNotMatch(html, /href=/, "sin enlaces de pago");
  assert.doesNotMatch(html, /nave\.|ranty|apinaranja|checkout_url|payment_request/i);
});

test("reserva incierta muestra conciliar; tras conciliar queda reservada", async () => {
  const { flow } = flowFor("incierta");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  let ui = render(flow.getState());
  assert.match(ui.text, /Reserva incierta/);
  assert.equal(ui.button("wg-conciliar").disabled, false);
  await flow.reconcile();
  ui = render(flow.getState());
  assert.match(ui.text, /Estado: Reservado/);
  assert.equal(ui.button("wg-conciliar"), null);
});

test("respuesta perdida: mensaje de recuperacion con reintento de la misma clave", async () => {
  const { flow } = flowFor("red");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  const { html, text, button } = render(flow.getState());
  assert.match(html, /role="alert"/);
  assert.match(text, /No sabemos si la confirmación llegó/);
  assert.match(text, /misma clave y el mismo cuerpo/);
  assert.equal(button("wg-reintentar").disabled, false);
  await flow.retryConfirm();
  assert.match(render(flow.getState()).text, /Estado: Reservado/);
});

test("errores visibles: rechazo, V4 cerrado y vencimiento", async () => {
  let { flow } = flowFor("rechazada");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  let ui = render(flow.getState());
  assert.match(ui.text, /Reserva rechazada/);
  assert.match(ui.text, /Código: RESERVA_RECHAZADA \(HTTP 422\)/);
  assert.match(ui.text, /Nuevo ensayo/);

  ({ flow } = flowFor("cerrado"));
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  assert.match(render(flow.getState()).text, /recorrido de reservas WG está cerrado/);

  const exp = flowFor("ok");
  await exp.flow.requestQuote(request);
  exp.clock.now = new Date(T0.getTime() + 40000);
  await exp.flow.confirm(cliente);
  assert.match(render(exp.flow.getState(), { now: exp.clock.now }).text, /El presupuesto venció antes de confirmarse/);
});

test("tras recargar se ve el intento guardado antes de consultar al backend", async () => {
  const storage = new MemoryStorage();
  const api = createWgReservationMock("ok", new MemoryStorage(), { clock: () => T0, delayMs: 0 });
  const first = new WgCheckoutFlow(api, storage, () => T0, () => "wg-ensayo:clave-ui-000000000000");
  await first.requestQuote(request);
  await first.confirm(cliente);
  const reloaded = new WgCheckoutFlow(api, storage, () => T0);
  const { text, button } = render(reloaded.getState());
  assert.match(text, /Estado: Reservado/);
  assert.match(text, /\$ 3\.630,00/);
  assert.equal(button("wg-consultar").disabled, false);
});

test("total reservado distinto del cotizado: alerta bloqueante", () => {
  const quote = mockQuote(request, T0, 30000);
  const view = { version: 2, intentoId: "i-1", externalId: "test-1", estado: "RESERVADO", totalCentavos: "1",
    reserva: { confirmada: true, venceEn: "2026-12-22T15:30:00.000Z" }, error: null, compraHabilitada: false, puedeCobrar: false };
  const pending = { version: 1, key: "wg-ensayo:clave-ui-000000000000", body: {}, quote, savedAt: T0.toISOString(), intentoId: "i-1", lastView: view };
  assert.match(render({ ...baseState, pending, view, totalMismatch: true }).text, /no coincide con el cotizado/);
});

test("auditoría real bloquea confirmar, recuperar con POST y descartar; permite GET", async () => {
  const quote = mockQuote(request, T0, 30000);
  assert.equal(render({ ...baseState, quote, quotedRequest: request }, { remoteReadOnly: true }).button("wg-confirmar").disabled, true);
  const { flow } = flowFor("incierta");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  const ui = render(flow.getState(), { remoteReadOnly: true });
  assert.equal(ui.button("wg-conciliar").disabled, true);
  assert.equal(ui.button("wg-descartar").disabled, true);
  assert.equal(ui.button("wg-consultar").disabled, false);
  assert.match(ui.text, /Pago confirmado: sin evidencia autoritativa V5/);
});
