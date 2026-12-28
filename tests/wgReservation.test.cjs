const test = require("node:test");
const assert = require("node:assert/strict");
require("sucrase/register/ts");
const {
  WgCheckoutFlow, assertWgReservationView, buildWgIntentRequest, classifyWgError, createIdempotencyKey,
  loadPendingIntent, IDEMPOTENCY_KEY, WG_PENDING_STORAGE_KEY,
} = require("../src/utils/wgReservation.ts");
const { createWgReservationMock, mockQuote } = require("../src/services/wgReservationMock.ts");
const { createWgReservationApi } = require("../src/services/wgReservation.ts");
const { assertWgQuote } = require("../src/utils/wgQuote.ts");

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}
const request = {
  version: 1, productos: [{ sku: "SKU-1", cantidad: 2 }, { sku: "SKU-2", cantidad: 1 }], medio: "transfer", factura: "B",
  documento: { tipo: "CUIT", numero: "20123456786" }, entrega: { modo: "pickup" },
};
const cliente = { nombres: "Ana", apellido: "Prueba", email: "ana@example.com" };
const T0 = new Date("2026-12-22T15:00:00.000Z");

function setup(scenario = "ok", { at = T0 } = {}) {
  const clock = { now: at };
  const server = new MemoryStorage();
  const storage = new MemoryStorage();
  const mock = createWgReservationMock(scenario, server, { clock: () => clock.now, delayMs: 0 });
  const calls = { quote: 0, confirm: [], get: 0, reconcile: 0 };
  const api = {
    quote: (r) => { calls.quote++; return mock.quote(r); },
    confirm: (key, body) => {
      // La clave debe estar persistida ANTES de que salga el POST.
      const saved = JSON.parse(storage.getItem(WG_PENDING_STORAGE_KEY));
      calls.confirm.push({ key, persistedKey: saved?.key, persistedBody: JSON.stringify(saved?.body) === JSON.stringify(body) });
      return mock.confirm(key, body);
    },
    get: (id) => { calls.get++; return mock.get(id); },
    reconcile: (id) => { calls.reconcile++; return mock.reconcile(id); },
  };
  let n = 0;
  const flow = new WgCheckoutFlow(api, storage, () => clock.now, () => `wg-ensayo:clave-${++n}-0000000000`);
  return { clock, server, storage, api, calls, flow, mock, reload: () => new WgCheckoutFlow(api, storage, () => clock.now, () => `wg-ensayo:recargada-${++n}-00000000`) };
}
const intentsIn = (server) => Object.keys(JSON.parse(server.getItem("wetech.wg-ensayo.mock-servidor.v1")).intents).length;

test("la cotizacion simulada cumple el contrato V3 del frontend", () => {
  for (const factura of ["X", "A", "B"]) assert.doesNotThrow(() => assertWgQuote(mockQuote({ ...request, factura }, T0, 30000)));
  const envio = { ...request, entrega: { modo: "shipping", revision: 3, pin: { latitud: "-32.89", longitud: "-68.84" },
    direccion: { calle: "Sarmiento", numero: "10", sinNumero: false, localidad: "Mendoza", departamento: "Capital", provincia: "Mendoza", pais: "AR", codigoPostal: "5500" } } };
  assert.equal(mockQuote(envio, T0, 30000).totalCentavos, String(121000 * 3 + 150000));
});

test("clave de idempotencia con el formato exigido por V4", () => {
  const key = createIdempotencyKey(() => "123e4567-e89b-42d3-a456-426614174000");
  assert.match(key, IDEMPOTENCY_KEY);
  assert.throws(() => createIdempotencyKey(() => "no valida con espacios"));
});

test("el cuerpo V4 confirma lo cotizado, permite ficha vacia y rechaza nombre parcial", () => {
  const quote = mockQuote(request, T0, 30000);
  const body = buildWgIntentRequest(quote, { ...request, codigoCupon: " promo " }, { ...cliente, telefono: "  " });
  assert.equal(body.version, 2);
  assert.equal(body.cotizacionId, quote.cotizacionId);
  assert.equal(body.solicitud.codigoCupon, "PROMO");
  assert.deepEqual(body.solicitud.productos.map((p) => p.sku), ["SKU-1", "SKU-2"]);
  assert.equal("telefono" in body.cliente, false);
  assert.equal(JSON.stringify(body).includes("totalCentavos"), false, "el navegador no envia importes");
  assert.throws(() => buildWgIntentRequest(quote, request, { nombres: "Solo nombre" }), /nombre/);
  assert.deepEqual(buildWgIntentRequest(quote, request, {}).cliente, {});
  assert.doesNotThrow(() => buildWgIntentRequest(quote, request, { razonSocial: "WeTECH SRL" }));
});

test("recorrido feliz: V3 cotiza, la clave se persiste antes del POST y V4 reserva", async () => {
  const { flow, calls, storage } = setup("ok");
  await flow.requestQuote(request);
  const { quote } = flow.getState();
  await flow.confirm(cliente);
  const state = flow.getState();
  assert.equal(calls.confirm.length, 1);
  assert.equal(calls.confirm[0].persistedKey, calls.confirm[0].key);
  assert.equal(calls.confirm[0].persistedBody, true);
  assert.equal(state.view.estado, "RESERVADO");
  assert.equal(state.view.reserva.confirmada, true);
  assert.ok(state.view.reserva.venceEn);
  assert.equal(state.view.totalCentavos, quote.totalCentavos);
  assert.equal(state.totalMismatch, false);
  assert.equal(state.view.puedeCobrar, false);
  assert.equal(loadPendingIntent(storage).intentoId, state.view.intentoId);
});

test("doble clic en confirmar envia un solo POST con una sola clave", async () => {
  const { flow, calls, server } = setup("ok");
  await flow.requestQuote(request);
  const a = flow.confirm(cliente);
  const b = flow.confirm(cliente);
  const c = flow.retryConfirm();
  assert.equal(flow.getState().busy, "confirmando");
  await Promise.all([a, b, c]);
  assert.equal(calls.confirm.length, 1);
  assert.equal(intentsIn(server), 1);
  // Un clic posterior sobre un intento ya registrado reutiliza la misma clave.
  await flow.confirm(cliente);
  assert.equal(calls.confirm.length, 2);
  assert.equal(calls.confirm[1].key, calls.confirm[0].key);
  assert.equal(intentsIn(server), 1);
});

test("doble clic en pedir presupuesto hace una sola cotizacion", async () => {
  const { flow, calls } = setup("ok");
  await Promise.all([flow.requestQuote(request), flow.requestQuote(request)]);
  assert.equal(calls.quote, 1);
});

test("vencimiento: no se envia una cotizacion vencida o a punto de vencer", async () => {
  const { flow, calls, clock } = setup("ok");
  await flow.requestQuote(request);
  clock.now = new Date(T0.getTime() + 29000); // quedan 1 s, menos que el margen
  await flow.confirm(cliente);
  assert.equal(calls.confirm.length, 0);
  assert.equal(flow.getState().error.kind, "vencida");
  assert.equal(flow.getState().pending, null);
});

test("vencimiento en transito: V4 responde COTIZACION_VENCIDA y se descarta la clave", async () => {
  const { flow, calls, clock, storage, api } = setup("ok");
  await flow.requestQuote(request);
  const original = api.confirm;
  api.confirm = (key, body) => { clock.now = new Date(T0.getTime() + 31000); return original(key, body); };
  await flow.confirm(cliente);
  assert.equal(calls.confirm.length, 1);
  assert.equal(flow.getState().error.kind, "vencida");
  assert.equal(flow.getState().pending, null);
  assert.equal(storage.getItem(WG_PENDING_STORAGE_KEY), null);
});

test("respuesta perdida: se conserva la clave y el reintento recupera el mismo intento", async () => {
  const { flow, calls, server } = setup("red");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  let state = flow.getState();
  assert.equal(state.error.kind, "incierto");
  assert.equal(state.pending.intentoId, null);
  assert.equal(intentsIn(server), 1, "V4 si creo el intento");
  await flow.retryConfirm();
  state = flow.getState();
  assert.equal(state.error, null);
  assert.equal(state.view.estado, "RESERVADO");
  assert.equal(calls.confirm[1].key, calls.confirm[0].key);
  assert.equal(intentsIn(server), 1, "sin reserva duplicada");
});

test("recarga con respuesta perdida y cotizacion ya vencida: el replay igual recupera el intento", async () => {
  const { flow, calls, clock, reload, server } = setup("red");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  clock.now = new Date(T0.getTime() + 10 * 60000);
  const after = reload();
  assert.equal(after.getState().pending.key, calls.confirm[0].key);
  await after.resume(); // sin intentoId: no consulta nada automaticamente
  assert.equal(calls.get, 0);
  await after.confirm(cliente);
  assert.equal(after.getState().view.estado, "RESERVADO");
  assert.equal(calls.confirm[1].key, calls.confirm[0].key);
  assert.equal(intentsIn(server), 1);
});

test("recarga con intento registrado: consulta el estado sin reenviar la confirmacion", async () => {
  const { flow, calls, reload } = setup("ok");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  const id = flow.getState().view.intentoId;
  const after = reload();
  assert.equal(after.getState().view.intentoId, id, "estado visible antes de consultar");
  await after.resume();
  assert.equal(calls.get, 1);
  assert.equal(calls.confirm.length, 1);
  assert.equal(after.getState().view.estado, "RESERVADO");
  // Con un intento guardado no se puede pedir otro presupuesto sin descartarlo.
  await after.requestQuote(request);
  assert.equal(calls.quote, 1);
  assert.equal(after.getState().error.kind, "conflicto");
});

test("reserva incierta: conciliar consulta V4 y la confirma", async () => {
  const { flow, calls } = setup("incierta");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  assert.equal(flow.getState().view.estado, "RESERVA_INCIERTA");
  await Promise.all([flow.reconcile(), flow.reconcile()]);
  assert.equal(calls.reconcile, 1, "doble clic en conciliar");
  assert.equal(flow.getState().view.estado, "RESERVADO");
  assert.equal(calls.confirm.length, 1, "conciliar nunca reenvia el ALTA");
});

test("reserva rechazada y revision quedan como estados finales visibles", async () => {
  for (const [scenario, estado] of [["rechazada", "RESERVA_RECHAZADA"], ["revision", "REVISION"]]) {
    const { flow } = setup(scenario);
    await flow.requestQuote(request);
    await flow.confirm(cliente);
    assert.equal(flow.getState().view.estado, estado);
    assert.equal(flow.getState().view.reserva.confirmada, false);
  }
});

test("V4 cerrado (503): conserva la clave y no crea nada", async () => {
  const { flow, server } = setup("cerrado");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  assert.equal(flow.getState().error.kind, "cerrado");
  assert.ok(flow.getState().pending);
  assert.equal(intentsIn(server), 0);
});

test("misma clave con otro cuerpo: se rechaza y se descarta la clave", async () => {
  const { flow, storage, mock } = setup("ok");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  const saved = loadPendingIntent(storage);
  await assert.rejects(mock.confirm(saved.key, { ...saved.body, cliente: { razonSocial: "Otro" } }), (e) => classifyWgError(e).kind === "clave_conflicto");
});

test("presupuesto ya utilizado con otra clave: COTIZACION_YA_UTILIZADA", async () => {
  const { flow, storage, mock } = setup("ok");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  const saved = loadPendingIntent(storage);
  await assert.rejects(mock.confirm("wg-ensayo:otra-clave-000000", saved.body), (e) => classifyWgError(e).kind === "recuperable" && e.details.intentoId === saved.intentoId);
});

test("respuesta fuera de contrato: puedeCobrar true o total distinto", async () => {
  const { flow, api } = setup("ok");
  await flow.requestQuote(request);
  const original = api.confirm;
  api.confirm = async (k, b) => ({ ...(await original(k, b)), puedeCobrar: true });
  await flow.confirm(cliente);
  assert.equal(flow.getState().error.kind, "contrato");
  assert.ok(flow.getState().pending, "la clave se conserva para conciliar");
  api.confirm = async (k, b) => ({ ...(await original(k, b)), totalCentavos: "1" });
  await flow.retryConfirm();
  assert.equal(flow.getState().totalMismatch, true);
});

test("clasificacion de errores HTTP de V3/V4", () => {
  const e = (status, code, message = "") => Object.assign(new Error(message), { status, code });
  const cases = [
    [Object.assign(new TypeError("Failed to fetch"), { network: true }), "incierto", true],
    [new Error("No se pudo iniciar el contexto de compra"), "incierto", true],
    [e(500, "ERR_INTERNAL"), "incierto", true],
    [e(502), "incierto", true],
    [e(503, "COMPRA_WG_DESHABILITADA"), "cerrado", true],
    [e(503, "RECORRIDO_WG_CERRADO", "cualquier texto"), "cerrado", true],
    [e(409, "COTIZACION_VENCIDA"), "vencida", false],
    [e(409, "COTIZACION_YA_UTILIZADA"), "ya_utilizada", false],
    [e(409, "CLAVE_INTENTO_REUTILIZADA"), "clave_conflicto", false],
    [e(409, "TRANSICION_NO_PERMITIDA"), "conflicto", true],
    [e(409, "COTIZACION_MODIFICADA"), "modificada", false],
    [e(409, "RESERVA_LAB_LIMITE_ALCANZADO"), "limite", false],
    [e(503, "RESERVA_LAB_NO_VERIFICABLE"), "configuracion", true],
    [e(409, "PEDIDO_LOCAL_SIN_VINCULO"), "revision", true],
    [e(403, "WG_IDENTIDAD_NO_VERIFICADA"), "configuracion", true],
    [e(404, "INTENTO_NO_DISPONIBLE"), "no_encontrado", true],
    [e(404, "COTIZACION_NO_DISPONIBLE"), "no_encontrado", true],
    [e(400, "SOLICITUD_INTENTO_INVALIDA", "documento es invalido"), "invalida", false],
    [e(422, "PRESUPUESTO_NO_RESERVABLE"), "invalida", false],
    [e(401), "sesion", true],
    [e(403), "sesion", true],
    [e(404), "no_encontrado", true],
    [Object.assign(new Error("x"), { contract: true }), "contrato", true],
  ];
  for (const [error, kind, keepKey] of cases) {
    const result = classifyWgError(error);
    assert.equal(result.kind, kind, error.message);
    assert.equal(result.keepKey, keepKey, kind);
  }
});

test("almacenamiento corrupto se descarta en lugar de reutilizarse", () => {
  const storage = new MemoryStorage();
  storage.setItem(WG_PENDING_STORAGE_KEY, "{no es json");
  assert.equal(loadPendingIntent(storage), null);
  assert.equal(storage.getItem(WG_PENDING_STORAGE_KEY), null);
  storage.setItem(WG_PENDING_STORAGE_KEY, JSON.stringify({ version: 1, key: "corta", body: {}, quote: {} }));
  assert.equal(loadPendingIntent(storage), null);
});

test("la vista V4 se valida", () => {
  const view = { version: 2, intentoId: "a", externalId: "test-x", estado: "RESERVADO", totalCentavos: "100",
    reserva: { confirmada: true, venceEn: "2026-12-22T15:30:00.000Z" }, error: null, compraHabilitada: false, puedeCobrar: false };
  assert.doesNotThrow(() => assertWgReservationView(view));
  assert.throws(() => assertWgReservationView({ ...view, estado: "PAGADO" }));
  assert.throws(() => assertWgReservationView({ ...view, reserva: { confirmada: false, venceEn: null } }));
  assert.throws(() => assertWgReservationView({ ...view, compraHabilitada: true }));
  assert.throws(() => assertWgReservationView({ ...view, totalCentavos: "1.5" }));
});

/* --------------------------- Cliente HTTP V4 --------------------------- */

function withFetch(handler, run) {
  const previous = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url, init, headers: new Headers(init.headers) });
    if (url.endsWith("/tienda/contexto")) {
      return new Response(JSON.stringify({ csrfToken: "c".repeat(64), expiresAt: new Date(Date.now() + 3600e3).toISOString() }), { status: 200 });
    }
    return handler(url, init);
  };
  return run(requests).finally(() => { globalThis.fetch = previous; });
}
const okView = (estado = "RESERVADO") => ({ version: 2, intentoId: "11111111-2222-4333-8444-555555555555", externalId: "test-ab", estado,
  totalCentavos: "363000", reserva: { confirmada: estado === "RESERVADO", venceEn: estado === "RESERVADO" ? "2026-12-22T15:30:00.000Z" : null },
  error: null, compraHabilitada: false, puedeCobrar: false, pedidoId: 9 });

test("cliente V4: POST con Idempotency-Key y CSRF, sin Authorization ni rutas de pago", async () => {
  const base = "http://v4-prueba.test";
  await withFetch(async () => new Response(JSON.stringify(okView()), { status: 200 }), async (requests) => {
    const api = createWgReservationApi(base, async () => { throw new Error("no usado"); });
    const body = buildWgIntentRequest(mockQuote(request, T0, 30000), request, cliente);
    const view = await api.confirm("wg-ensayo:clave-1-0000000000", body);
    await api.get(view.intentoId);
    await api.reconcile(view.intentoId);
    const [, post, get, reconcile] = requests;
    assert.equal(post.url, base + "/checkout-wg/v1/intentos");
    assert.equal(post.init.method, "POST");
    assert.equal(post.headers.get("Idempotency-Key"), "wg-ensayo:clave-1-0000000000");
    assert.equal(post.headers.get("X-Tienda-CSRF"), "c".repeat(64));
    assert.equal(post.headers.get("Authorization"), null);
    assert.equal(post.init.credentials, "include");
    assert.deepEqual(JSON.parse(post.init.body), body);
    assert.equal(get.url, `${base}/checkout-wg/v1/intentos/${view.intentoId}`);
    assert.equal(get.init.method, "GET");
    assert.equal(reconcile.url, `${base}/checkout-wg/v1/intentos/${view.intentoId}/conciliar-reserva`);
    assert.equal(reconcile.init.method, "POST");
    for (const r of requests) assert.doesNotMatch(r.url, /nave|pago|payment|pedido|webhook/i);
  });
});

test("cliente V4: errores con estado y codigo, red sin estado, contrato invalido", async () => {
  const api = (handler) => withFetch(handler, async () => {
    const client = createWgReservationApi("http://v4-prueba.test", async () => null);
    const body = buildWgIntentRequest(mockQuote(request, T0, 30000), request, cliente);
    try { await client.confirm("wg-ensayo:clave-1-0000000000", body); return null; } catch (e) { return e; }
  });
  let error = await api(async () => new Response(JSON.stringify({ code: "COTIZACION_VENCIDA", message: "El presupuesto vencio" }), { status: 409 }));
  assert.equal(error.status, 409);
  assert.equal(error.code, "COTIZACION_VENCIDA");
  error = await api(async () => { throw new TypeError("Failed to fetch"); });
  assert.equal(error.network, true);
  assert.equal(classifyWgError(error).kind, "incierto");
  error = await api(async () => new Response("<html>", { status: 502 }));
  assert.equal(error.status, 502);
  error = await api(async () => new Response(JSON.stringify({ ...okView(), puedeCobrar: true }), { status: 200 }));
  assert.equal(error.contract, true);
  await assert.rejects(async () => createWgReservationApi("http://x", async () => null).confirm("corta", {}), /idempotencia/);
  await assert.rejects(async () => createWgReservationApi("http://x", async () => null).get("../pedido"), /invalido/);
});

/* ------------------- Codigos estructurados y recuperacion ------------------ */

const apiError = (status, code, extra = {}) => Object.assign(new Error("texto irrelevante"), { status, code, ...extra });
const ID_A = "11111111-2222-4333-8444-555555555555";

test("la clasificacion no depende del texto del error", () => {
  const textos = ["La clave del intento ya tiene otro contenido", "Recorrido HTTP WG cerrado", "otro contenido cerrado", ""];
  for (const texto of textos) {
    const conflicto = classifyWgError(Object.assign(new Error(texto), { status: 409, code: "ERR_INTERNAL" }));
    assert.equal(conflicto.kind, "conflicto", texto);
    const caido = classifyWgError(Object.assign(new Error(texto), { status: 503, code: "ERR_INTERNAL" }));
    assert.equal(caido.kind, "incierto", texto);
  }
  // Codigo desconocido: decide solo el estado HTTP.
  assert.equal(classifyWgError(apiError(409, "CODIGO_NUEVO")).kind, "conflicto");
  assert.equal(classifyWgError(apiError(422, "CODIGO_NUEVO")).kind, "invalida");
  assert.equal(classifyWgError(apiError(500, "CODIGO_NUEVO")).kind, "incierto");
});

test("sesion invalida vs configuracion del backend", () => {
  assert.equal(classifyWgError(apiError(401, "ERR_INTERNAL")).kind, "sesion");
  assert.equal(classifyWgError(apiError(403, "ERR_INTERNAL")).kind, "sesion");
  assert.equal(classifyWgError(apiError(400, "AMBITO_REQUERIDO")).kind, "sesion");
  for (const code of ["WG_IDENTIDAD_NO_VERIFICADA", "WG_RESERVA_NO_AUTORIZADA", "WG_CONSULTA_NO_AUTORIZADA"]) {
    const r = classifyWgError(apiError(403, code));
    assert.equal(r.kind, "configuracion", code);
    assert.equal(r.keepKey, true);
  }
  assert.equal(classifyWgError(apiError(503, "ERR_CONTEXTO_NO_CONFIGURADO")).kind, "configuracion");
});

test("V4 cerrado por cualquiera de sus codigos conserva la clave", () => {
  for (const code of ["COMPRA_WG_DESHABILITADA", "RECORRIDO_WG_CERRADO"]) {
    const r = classifyWgError(apiError(503, code));
    assert.deepEqual([r.kind, r.keepKey], ["cerrado", true]);
  }
});

test("cotizacion reutilizada: con intentoId es recuperable, sin el se pide otro presupuesto", () => {
  const conId = classifyWgError(apiError(409, "COTIZACION_YA_UTILIZADA", { details: { intentoId: ID_A } }));
  assert.deepEqual([conId.kind, conId.keepKey, conId.intentoId], ["recuperable", true, ID_A]);
  const sinId = classifyWgError(apiError(409, "COTIZACION_YA_UTILIZADA"));
  assert.deepEqual([sinId.kind, sinId.keepKey, sinId.intentoId], ["ya_utilizada", false, undefined]);
  // El id solo se expone para recuperar, no en otros errores.
  assert.equal(classifyWgError(apiError(409, "TRANSICION_NO_PERMITIDA", { details: { intentoId: ID_A } })).intentoId, undefined);
});

/** Segundo navegador/clave perdida: mismo presupuesto, otra clave guardada. */
async function lostKeySetup(scenario = "ok") {
  const ctx = setup(scenario);
  await ctx.flow.requestQuote(request);
  await ctx.flow.confirm(cliente);
  const original = loadPendingIntent(ctx.storage);
  const storage = new MemoryStorage();
  storage.setItem(WG_PENDING_STORAGE_KEY, JSON.stringify({ ...original, key: "wg-ensayo:clave-perdida-000000", intentoId: null, lastView: null }));
  const flow = new WgCheckoutFlow(ctx.api, storage, () => ctx.clock.now, () => "wg-ensayo:no-usada-00000000000");
  return { ...ctx, original, storage, flow };
}

test("recuperacion: COTIZACION_YA_UTILIZADA adopta el intento existente sin otro POST ni reserva", async () => {
  const { flow, storage, original, calls, server } = await lostKeySetup();
  const posts = calls.confirm.length;
  const gets = calls.get;
  await flow.retryConfirm();
  const state = flow.getState();
  assert.equal(state.error, null);
  assert.equal(state.pending.intentoId, original.intentoId);
  assert.equal(state.view.intentoId, original.intentoId);
  assert.equal(state.view.estado, "RESERVADO");
  assert.equal(loadPendingIntent(storage).intentoId, original.intentoId, "persistido para recargas");
  assert.equal(calls.confirm.length, posts + 1, "un solo POST, el que recibio el 409");
  assert.equal(calls.get, gets + 1);
  assert.equal(intentsIn(server), 1);
});

test("recuperacion: funciona aunque la cotizacion ya haya vencido", async () => {
  const { flow, clock, original } = await lostKeySetup();
  clock.now = new Date(clock.now.getTime() + 60 * 60 * 1000);
  await flow.retryConfirm();
  assert.equal(flow.getState().error, null);
  assert.equal(flow.getState().view.intentoId, original.intentoId);
});

test("recuperacion: un intentoId distinto al ya conocido es fuera de contrato", async () => {
  const storage = new MemoryStorage();
  const quote = mockQuote(request, T0, 30000);
  const body = buildWgIntentRequest(quote, request, cliente);
  storage.setItem(WG_PENDING_STORAGE_KEY, JSON.stringify({ version: 1, key: "wg-ensayo:clave-1-0000000000", body, quote,
    savedAt: T0.toISOString(), intentoId: "99999999-2222-4333-8444-555555555555", lastView: null }));
  let gets = 0;
  const api = {
    quote: async () => quote,
    confirm: async () => { throw apiError(409, "COTIZACION_YA_UTILIZADA", { details: { intentoId: ID_A } }); },
    get: async () => { gets++; throw new Error("no debe consultarse"); },
    reconcile: async () => { throw new Error("no"); },
  };
  const flow = new WgCheckoutFlow(api, storage, () => T0);
  await flow.retryConfirm();
  assert.equal(flow.getState().error.kind, "contrato");
  assert.equal(flow.getState().pending.intentoId, "99999999-2222-4333-8444-555555555555");
  assert.equal(gets, 0);
});

test("revision del pedido local: adopta el intentoId, muestra el error y conserva la clave", async () => {
  const storage = new MemoryStorage();
  const quote = mockQuote(request, T0, 30000);
  const api = {
    quote: async () => quote,
    confirm: async () => { throw apiError(409, "PEDIDO_LOCAL_SIN_VINCULO", { details: { intentoId: ID_A } }); },
    get: async () => { throw new Error("no"); },
    reconcile: async () => { throw new Error("no"); },
  };
  const flow = new WgCheckoutFlow(api, storage, () => T0, () => "wg-ensayo:clave-1-0000000000");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  const state = flow.getState();
  assert.equal(state.error.kind, "revision");
  assert.equal(state.pending.intentoId, ID_A);
  assert.equal(loadPendingIntent(storage).intentoId, ID_A);
});

test("limite de laboratorio: no reintenta, descarta la clave y lo informa", async () => {
  const storage = new MemoryStorage();
  const quote = mockQuote(request, T0, 30000);
  let posts = 0;
  const api = {
    quote: async () => quote,
    confirm: async () => { posts++; throw apiError(409, "RESERVA_LAB_LIMITE_ALCANZADO"); },
    get: async () => { throw new Error("no"); },
    reconcile: async () => { throw new Error("no"); },
  };
  const flow = new WgCheckoutFlow(api, storage, () => T0, () => "wg-ensayo:clave-1-0000000000");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  assert.equal(flow.getState().error.kind, "limite");
  assert.equal(flow.getState().pending, null);
  assert.equal(posts, 1);
});

test("conflicto de transicion conserva clave e intento para refrescar", async () => {
  const { flow, api, storage } = setup("ok");
  await flow.requestQuote(request);
  await flow.confirm(cliente);
  const id = flow.getState().pending.intentoId;
  api.get = async () => { throw apiError(409, "TRANSICION_NO_PERMITIDA"); };
  await flow.refresh();
  assert.equal(flow.getState().error.kind, "conflicto");
  assert.equal(loadPendingIntent(storage).intentoId, id);
});

test("cliente V4: propaga details.intentoId valido e ignora uno con otro formato", async () => {
  const run = (details) => withFetch(
    async () => new Response(JSON.stringify({ code: "COTIZACION_YA_UTILIZADA", message: "x", details }), { status: 409 }),
    async () => {
      const client = createWgReservationApi("http://v4-prueba.test", async () => null);
      const body = buildWgIntentRequest(mockQuote(request, T0, 30000), request, cliente);
      try { await client.confirm("wg-ensayo:clave-1-0000000000", body); return null; } catch (e) { return e; }
    });
  let error = await run({ intentoId: ID_A });
  assert.deepEqual(error.details, { intentoId: ID_A });
  assert.equal(classifyWgError(error).kind, "recuperable");
  for (const malo of [{ intentoId: "../pedido" }, { intentoId: 5 }, "texto", null]) {
    error = await run(malo);
    assert.equal(error.details, undefined);
    assert.equal(classifyWgError(error).kind, "ya_utilizada");
  }
});
