import type { CartItem } from "../types";
import { getVariantItemId } from "./pricing";
import { compareWgQuotes, type WgQuote, type WgQuoteRequest } from "./wgQuote";
import type { WgCheckoutFlow, WgContact, WgCustomer, WgFlowError, WgStorage } from "./wgReservation";

/**
 * Compra real contra WG. Se activa sola cuando la API informa el catalogo WG con
 * compra habilitada; no depende del modo de compilacion ni del dominio.
 */
export const isWgCart = (items: CartItem[]) =>
  items.some((item) => item.product.wgCatalog !== undefined);

/** Un carrito mezclado o con compras cerradas no se puede confirmar. */
export const isWgCartReady = (items: CartItem[]) =>
  items.length > 0 && items.every((item) => item.product.wgCatalog?.compraHabilitada === true);

/** La API informa si ademas de transferencia se puede pagar online. */
export const isWgOnlinePaymentReady = (items: CartItem[]) =>
  items.length > 0 && items.every((item) => item.product.wgCatalog?.pagoOnline === true);

export function buildWgStoreRequest(
  items: CartItem[],
  cuit: string,
  medio: WgQuoteRequest["medio"] = "transfer"
): WgQuoteRequest {
  const quantities = new Map<string, number>();
  for (const item of items) {
    const sku = getVariantItemId(item.product, item.color, item.weight);
    quantities.set(sku, (quantities.get(sku) ?? 0) + item.quantity);
  }
  return {
    version: 1,
    productos: [...quantities].map(([sku, cantidad]) => ({ sku, cantidad })),
    // Alcance conectado de punta a punta; la API rechaza cualquier otro.
    medio,
    factura: "X",
    documento: { tipo: "CUIT", numero: cuit },
    entrega: { modo: "pickup" },
  };
}

/** Separado del recorrido de ensayo para que uno nunca recupere intentos del otro. */
export const wgStoreStorage = (storage: WgStorage): WgStorage => ({
  getItem: (key) => storage.getItem(`tienda:${key}`),
  setItem: (key, value) => storage.setItem(`tienda:${key}`, value),
  removeItem: (key) => storage.removeItem(`tienda:${key}`),
});

/** Margen para que la API revalide y consulte al cliente antes de que venza. */
const QUOTE_MARGIN_MS = 8000;

export type WgOrderOutcome =
  | "enviado" // hay un intento: el estado lo muestra la pantalla del pedido
  | "cambio" // el importe no es el que la persona vio: volver a mostrar
  | "cliente_nuevo" // WG no tiene ficha: faltan nombre y condicion de IVA
  | "error";

/**
 * Confirma solo el presupuesto que la persona tiene en pantalla. Los presupuestos
 * duran segundos: si vencio se pide otro, y si cambio algo se vuelve a mostrar.
 */
export async function placeWgOrder(
  flow: WgCheckoutFlow,
  { request, shown, customer, contact, now = () => new Date() }: {
    request: WgQuoteRequest;
    shown: WgQuote | null;
    /** Solo para clientes nuevos; una ficha existente no se reenvia. */
    customer: WgCustomer | null;
    /** Para avisar por este pedido, aunque la ficha de WG no se modifique. */
    contact?: WgContact;
    now?: () => Date;
  }
): Promise<WgOrderOutcome> {
  if (flow.locked) {
    await flow.retryConfirm();
    return "enviado";
  }
  let quote = flow.getState().quote;
  if (!quote || !flow.quoteMatches(request) || Date.parse(quote.venceEn) - now().getTime() < QUOTE_MARGIN_MS) {
    await flow.requestQuote(request);
    quote = flow.getState().quote;
    if (!quote) return "error";
  }
  if (!shown || compareWgQuotes(shown, quote).length > 0) return "cambio";
  await flow.confirm(customer ?? {}, contact);
  let code = flow.getState().error?.code;
  if (customer && code === "CLIENTE_EXISTENTE_DATOS_NO_ADMITIDOS") {
    await flow.confirm({}, contact);
    code = flow.getState().error?.code;
  }
  if (code === "CLIENTE_NUEVO_NOMBRE_REQUERIDO" || code === "CLIENTE_NUEVO_IVA_REQUERIDO") return "cliente_nuevo";
  return flow.locked ? "enviado" : "error";
}

/** Textos para quien compra, sin detalles internos. */
export function wgStoreMessage(error: WgFlowError | null): string {
  if (!error) return "";
  if (error.code?.startsWith("CLIENTE_CUIT")) return "Revisá el CUIT/CUIL ingresado.";
  if (error.code?.startsWith("CLIENTE_IVA")) return "La condición de IVA no coincide con la registrada para ese CUIT. Revisala.";
  if (error.code === "SKU_NO_COTIZABLE") return "Un producto del carrito se quedó sin stock suficiente. Revisá las cantidades.";
  switch (error.kind) {
    case "vencida":
    case "modificada":
    case "ya_utilizada":
    case "clave_conflicto":
      return "El precio o el stock se actualizaron. Revisá el total y volvé a confirmar.";
    case "cerrado":
      return "Las compras están pausadas en este momento. Probá de nuevo más tarde.";
    case "sesion":
      return "Se perdió la sesión de compra. Recargá la página para continuar.";
    case "revision":
      return "Recibimos tu pedido, pero necesitamos revisarlo. Escribinos antes de volver a comprar.";
    case "incierto":
    case "contrato":
      return "No pudimos confirmar la respuesta. Reintentá: no se va a generar un pedido duplicado.";
    case "invalida":
      return "No pudimos validar los datos del pedido. Revisalos e intentá nuevamente.";
    default:
      return "No pudimos completar la operación. Intentá nuevamente en unos minutos.";
  }
}
