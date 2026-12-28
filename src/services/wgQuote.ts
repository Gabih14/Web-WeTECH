import { consumerFetch } from "../utils/consumerRequest";
import {
  assertWgQuote,
  normalizeWgQuoteRequest,
  type WgQuote,
  type WgQuoteRequest,
} from "../utils/wgQuote";

const API_BASE_URL = import.meta.env.VITE_API_URL;

async function post<T>(endpoint: string, body: unknown): Promise<T> {
  const response = await consumerFetch(API_BASE_URL, endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const value = await response.json();
  if (!response.ok) throw Object.assign(new Error(value?.message ?? "No se pudo cotizar WG"), { status: response.status, code: value?.code, result: value });
  return value as T;
}

export async function requestWgQuote(request: WgQuoteRequest): Promise<WgQuote> {
  const quote = await post<unknown>(
    "/checkout-wg/v1/cotizaciones",
    normalizeWgQuoteRequest(request)
  );
  assertWgQuote(quote);
  return quote;
}

export async function revalidateWgQuote(cotizacionId: string, request: WgQuoteRequest) {
  const result = await post<{
    contrato: "WG_REVALIDACION_V1";
    vigente: boolean;
    diferencias: string[];
    cotizacion: unknown;
    puedeCobrar: false;
  }>("/checkout-wg/v1/cotizaciones/revalidar", {
    cotizacionId,
    solicitud: normalizeWgQuoteRequest(request),
  });
  assertWgQuote(result.cotizacion);
  if (result.puedeCobrar !== false) throw new Error("V3 no puede habilitar cobros WG");
  return { ...result, cotizacion: result.cotizacion as WgQuote };
}
