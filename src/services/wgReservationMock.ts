import { normalizeWgQuoteRequest, type WgQuote, type WgQuoteRequest } from "../utils/wgQuote";
import type {
  WgApiError,
  WgIntentRequest,
  WgIntentState,
  WgReservationApi,
  WgReservationView,
  WgStorage,
} from "../utils/wgReservation";

/**
 * Simulacion local de V3 + V4 para el ensayo WG. No hace ninguna llamada de red.
 * Reproduce las reglas del backend: replay por clave + cuerpo, una cotizacion
 * por intento, vencimiento de la cotizacion y conciliacion sin reenviar el ALTA.
 */
export const WG_MOCK_SCENARIOS = {
  ok: "Reserva confirmada",
  incierta: "Reserva incierta; la conciliación la confirma",
  rechazada: "WG rechaza por falta de stock",
  red: "Se pierde la respuesta de la confirmación (el intento sí se crea)",
  cerrado: "V4 cerrado (503)",
  revision: "WG responde algo que exige revisión manual",
  vencimiento: "Cotización con vigencia de 6 segundos",
} as const;
export type WgMockScenario = keyof typeof WG_MOCK_SCENARIOS;

type Intent = {
  id: string;
  keyAndBody: string;
  cotizacionId: string;
  estado: WgIntentState;
  totalCentavos: string;
  venceEn: string | null;
  conciliaciones: number;
};
type ServerState = { quotes: Record<string, WgQuote>; intents: Record<string, Intent>; dropped: number };

const SERVER_KEY = "wetech.wg-ensayo.mock-servidor.v1";
const uuid = () => globalThis.crypto.randomUUID();
function fail(status: number, code: string, message: string, details?: WgApiError["details"]): never {
  throw Object.assign(new Error(message), { status, code, ...(details ? { details } : {}) }) as WgApiError;
}

export function mockQuote(request: WgQuoteRequest, now: Date, validityMs: number): WgQuote {
  const solicitud = normalizeWgQuoteRequest(request);
  const conIva = solicitud.factura !== "X";
  const precio = conIva ? "1210.00" : "1000.00";
  const unitCents = conIva ? 121000n : 100000n;
  const lineas = solicitud.productos.map(({ sku, cantidad }) => ({
    sku,
    descripcion: `Producto simulado ${sku}`,
    cantidad,
    monedaOrigen: "PES" as const,
    precioMinoristaOrigen: "1000.0000",
    cotizacionDolar: null,
    precioUnitarioPesos: "1000.0000",
    ivaIncluidoOrigen: false,
    precioUnitarioFinalPesos: precio,
    alicuota: conIva ? "21.00" : "0.00",
    descuentoPorcentaje: "0.00",
    descuentoOrigen: "ninguno" as const,
    pesoEstado: "DETERMINADO" as const,
    pesoNetoUnitarioMiligramos: "1000000",
    subtotalCentavos: (unitCents * BigInt(cantidad)).toString(),
  }));
  const subtotal = lineas.reduce((sum, line) => sum + BigInt(line.subtotalCentavos), 0n);
  const shipping = solicitud.entrega.modo === "shipping";
  const envioCentavos = shipping ? 150000n : 0n;
  const peso = lineas.reduce((sum, line) => sum + 1000000n * BigInt(line.cantidad), 0n).toString();
  const costo = shipping ? "1500.00" : "0.00";
  return {
    contrato: "WG_COTIZACION_V1",
    version: 1,
    cotizacionId: uuid(),
    huellaSolicitud: (uuid() + uuid()).replace(/-/g, ""),
    emitidaEn: now.toISOString(),
    venceEn: new Date(now.getTime() + validityMs).toISOString(),
    compraHabilitada: false,
    lista: "MINORISTA",
    factura: solicitud.factura,
    medio: solicitud.medio,
    moneda: "PES",
    lineas,
    entrega:
      solicitud.entrega.modo === "shipping"
        ? {
            revision: solicitud.entrega.revision,
            direccion: solicitud.entrega.direccion,
            textoConfirmable: `${solicitud.entrega.direccion.calle} ${solicitud.entrega.direccion.numero ?? "s/n"}, ${solicitud.entrega.direccion.localidad}`,
            pin: solicitud.entrega.pin,
            distanciaMetros: "4200",
            kilometrosTarifarios: 5,
          }
        : null,
    pesoTotalMiligramos: peso,
    pesoConocidoMiligramos: peso,
    envio: {
      tarifaBaseCentavos: envioCentavos.toString(),
      bonificacionCentavos: "0",
      costoCentavos: envioCentavos.toString(),
      costo,
      gratuitoPorPeso: false,
    },
    subtotalProductosCentavos: subtotal.toString(),
    totalCentavos: (subtotal + envioCentavos).toString(),
    contratoWg: {
      items: lineas.map((line) => ({ item: line.sku, cantidad: line.cantidad, precio, ajuste: 0 })),
      envio: { costo },
    },
  };
}

export function createWgReservationMock(
  scenario: WgMockScenario,
  storage: WgStorage,
  options: { clock?: () => Date; delayMs?: number } = {}
): WgReservationApi {
  const clock = options.clock ?? (() => new Date());
  const delayMs = options.delayMs ?? 600;
  const load = (): ServerState => {
    try {
      return JSON.parse(storage.getItem(SERVER_KEY) ?? "") as ServerState;
    } catch {
      return { quotes: {}, intents: {}, dropped: 0 };
    }
  };
  const save = (state: ServerState) => storage.setItem(SERVER_KEY, JSON.stringify(state));
  const wait = () => (delayMs > 0 ? new Promise((resolve) => setTimeout(resolve, delayMs)) : Promise.resolve());
  const view = (intent: Intent): WgReservationView => ({
    version: 2,
    intentoId: intent.id,
    externalId: "test-" + intent.cotizacionId.replace(/-/g, ""),
    estado: intent.estado,
    totalCentavos: intent.totalCentavos,
    reserva: { confirmada: intent.estado === "RESERVADO", venceEn: intent.venceEn },
    error:
      intent.estado === "RESERVA_INCIERTA"
        ? { codigo: "RESULTADO_INCIERTO" }
        : intent.estado === "RESERVA_RECHAZADA"
          ? { codigo: "RESERVA_RECHAZADA", http: 422 }
          : intent.estado === "REVISION"
            ? { codigo: "CONTRATO_EN_REVISION", http: 409 }
            : null,
    compraHabilitada: false,
    puedeCobrar: false,
    pedidoId: null,
  });
  const reservationExpiry = () => new Date(clock().getTime() + 30 * 60_000).toISOString();
  const closed = () => {
    if (scenario === "cerrado") fail(503, "COMPRA_WG_DESHABILITADA", "La reserva en WG no esta habilitada");
  };

  return {
    async quote(request) {
      await wait();
      const state = load();
      const quote = mockQuote(request, clock(), scenario === "vencimiento" ? 6_000 : 30_000);
      state.quotes[quote.cotizacionId] = quote;
      save(state);
      return structuredClone(quote);
    },

    async confirm(key, body: WgIntentRequest) {
      await wait();
      closed();
      if (!/^[A-Za-z0-9._:-]{16,128}$/.test(key)) fail(400, "CLAVE_INTENTO_INVALIDA", "Clave de intento invalida");
      const state = load();
      const replay = Object.values(state.intents).find((intent) => intent.keyAndBody.startsWith(key + "\n"));
      if (replay) {
        if (replay.keyAndBody !== key + "\n" + JSON.stringify(body)) {
          fail(409, "CLAVE_INTENTO_REUTILIZADA", "La clave del intento ya tiene otro contenido");
        }
        return view(replay); // El replay vale aunque la cotizacion haya vencido.
      }
      // Como V4: el presupuesto usado se informa ANTES de revisar su vigencia,
      // con el intento existente para recuperarlo.
      const usado = Object.values(state.intents).find((intent) => intent.cotizacionId === body.cotizacionId);
      if (usado) {
        fail(409, "COTIZACION_YA_UTILIZADA", "El presupuesto ya tiene un intento de compra", { intentoId: usado.id });
      }
      const quote = state.quotes[body.cotizacionId];
      if (!quote) fail(404, "COTIZACION_NO_DISPONIBLE", "Cotizacion WG no disponible");
      if (Date.parse(quote.venceEn) <= clock().getTime()) {
        fail(409, "COTIZACION_VENCIDA", "El presupuesto vencio. Pedi uno nuevo.");
      }
      const estado: WgIntentState =
        scenario === "incierta"
          ? "RESERVA_INCIERTA"
          : scenario === "rechazada"
            ? "RESERVA_RECHAZADA"
            : scenario === "revision"
              ? "REVISION"
              : "RESERVADO";
      const intent: Intent = {
        id: uuid(),
        keyAndBody: key + "\n" + JSON.stringify(body),
        cotizacionId: body.cotizacionId,
        estado,
        totalCentavos: quote.totalCentavos,
        venceEn: estado === "RESERVADO" ? reservationExpiry() : null,
        conciliaciones: 0,
      };
      state.intents[intent.id] = intent;
      // Escenario red: el intento queda creado, pero la primera respuesta se pierde.
      const drop = scenario === "red" && state.dropped === 0;
      if (drop) state.dropped = 1;
      save(state);
      if (drop) throw Object.assign(new TypeError("Failed to fetch"), { network: true }) as WgApiError;
      return view(intent);
    },

    async get(id) {
      await wait();
      closed();
      const intent = load().intents[id];
      if (!intent) fail(404, "INTENTO_NO_DISPONIBLE", "Intento no disponible");
      return view(intent);
    },

    async reconcile(id) {
      await wait();
      closed();
      const state = load();
      const intent = state.intents[id];
      if (!intent) fail(404, "INTENTO_NO_DISPONIBLE", "Intento no disponible");
      if (["RESERVANDO", "RESERVA_INCIERTA"].includes(intent.estado)) {
        intent.conciliaciones += 1;
        intent.estado = "RESERVADO";
        intent.venceEn = reservationExpiry();
        save(state);
      }
      return view(intent);
    },
  };
}

export const resetWgReservationMock = (storage: WgStorage) => storage.removeItem(SERVER_KEY);
