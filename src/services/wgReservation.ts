import { consumerFetch } from "../utils/consumerRequest";
import {
  assertWgReservationView,
  IDEMPOTENCY_KEY,
  type WgApiError,
  type WgIntentRequest,
  type WgReservationApi,
  type WgReservationView,
} from "../utils/wgReservation";

/**
 * Cliente V4 del ensayo WG. Solo usa /checkout-wg/v1/intentos: no conoce rutas
 * de pedidos, pagos, Nave ni webhooks, y nunca reintenta por su cuenta.
 */
const INTENTOS = "/checkout-wg/v1/intentos";

async function call(base: string, endpoint: string, init: RequestInit): Promise<WgReservationView> {
  let response: Response;
  try {
    response = await consumerFetch(base, endpoint, init);
  } catch (reason) {
    // Sin respuesta: no prueba que V4 no la haya recibido.
    throw Object.assign(new Error((reason as Error)?.message || "Sin respuesta de V4"), {
      network: true,
    }) as WgApiError;
  }
  let value: unknown = null;
  try {
    value = await response.json();
  } catch {
    value = null;
  }
  if (!response.ok) {
    const body = (value ?? {}) as { code?: unknown; message?: unknown; details?: { intentoId?: unknown } };
    const message = Array.isArray(body.message) ? body.message.join("; ") : String(body.message ?? "");
    const intentoId = body.details?.intentoId;
    throw Object.assign(new Error(message || `V4 respondio ${response.status}`), {
      status: response.status,
      code: typeof body.code === "string" ? body.code : undefined,
      // Solo un id con formato de intento; cualquier otra cosa se ignora.
      ...(typeof intentoId === "string" && INTENT_ID.test(intentoId) ? { details: { intentoId } } : {}),
    }) as WgApiError;
  }
  try {
    assertWgReservationView(value);
  } catch (error) {
    throw Object.assign(error as Error, { contract: true }) as WgApiError;
  }
  return value;
}

const INTENT_ID = /^[A-Za-z0-9-]{1,64}$/;

const intentId = (id: string) => {
  if (!INTENT_ID.test(id)) throw new Error("Identificador de intento invalido");
  return encodeURIComponent(id);
};

/** `base` y `quote` se inyectan: el modulo no lee import.meta y se prueba en Node. */
export function createWgReservationApi(base: string, quote: WgReservationApi["quote"]): WgReservationApi {
  return {
    quote,
    confirm: (key: string, body: WgIntentRequest) => {
      if (!IDEMPOTENCY_KEY.test(key)) throw new Error("Clave de idempotencia invalida");
      return call(base, INTENTOS, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify(body),
      });
    },
    get: (id) => call(base, `${INTENTOS}/${intentId(id)}`, { method: "GET" }),
    reconcile: (id) =>
      call(base, `${INTENTOS}/${intentId(id)}/conciliar-reserva`, { method: "POST", body: "{}" }),
  };
}
