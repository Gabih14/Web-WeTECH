import type { CartItem } from "../types";
import { getVariantItemId } from "./pricing";
import { resolveShippingDepartment, type ShippingAddress, type ShippingPin } from "./shippingQuote";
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

/** La API informa si ademas de retiro hay envio a domicilio. */
export const isWgShippingReady = (items: CartItem[]) =>
  items.length > 0 && items.every((item) => item.product.wgCatalog?.envio === true);

/** La API informa si acepta codigos de cupon. */
export const isWgCouponReady = (items: CartItem[]) =>
  items.length > 0 && items.every((item) => item.product.wgCatalog?.cupones === true);

/**
 * Direccion y punto elegidos por la persona. No lleva kilometros, zona ni importe: el
 * servidor los calcula y define el precio.
 */
export function buildWgDelivery(
  address: ShippingAddress,
  pin: ShippingPin,
  notes = ""
): Extract<WgQuoteRequest["entrega"], { modo: "shipping" }> {
  const coordinate = (value: number) => Number(value.toFixed(7)).toString();
  const referencia = notes.replace(/\s+/g, " ").trim().slice(0, 200).trim();
  return {
    modo: "shipping",
    revision: 1,
    pin: { latitud: coordinate(pin.latitud), longitud: coordinate(pin.longitud) },
    direccion: {
      calle: address.street,
      numero: address.addressWithoutNumber ? null : address.number,
      sinNumero: address.addressWithoutNumber,
      localidad: address.city,
      departamento: resolveShippingDepartment(address.city),
      provincia: "Mendoza",
      pais: "AR",
      codigoPostal: address.postalCode.trim() || null,
      ...(referencia ? { referencia } : {}),
    },
  };
}

export function buildWgStoreRequest(
  items: CartItem[],
  cuit: string,
  medio: WgQuoteRequest["medio"] = "transfer",
  entrega: WgQuoteRequest["entrega"] = { modo: "pickup" },
  /** Solo el codigo: el porcentaje y el importe los define el servidor. */
  codigoCupon?: string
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
    entrega,
    ...(codigoCupon ? { codigoCupon } : {}),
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

const COUPON_MESSAGES: Record<string, string> = {
  COUPON_NOT_FOUND: "El cupón no existe o ya no está activo.",
  COUPON_EXPIRED: "El cupón venció.",
  COUPON_ALREADY_USED: "El cupón ya fue usado.",
  COUPON_OWNER_MISMATCH: "El cupón corresponde a otro CUIT/CUIL.",
  COUPON_NOT_APPLICABLE: "El cupón no corresponde a los productos del carrito.",
};

/** Textos para quien compra, sin detalles internos. */
export function wgStoreMessage(error: WgFlowError | null): string {
  if (!error) return "";
  if (error.code?.startsWith("CLIENTE_CUIT")) return "Revisá el CUIT/CUIL ingresado.";
  if (error.code?.startsWith("CLIENTE_IVA")) return "La condición de IVA no coincide con la registrada para ese CUIT. Revisala.";
  if (error.code === "SKU_NO_COTIZABLE") return "Un producto del carrito se quedó sin stock suficiente. Revisá las cantidades.";
  if (error.code?.startsWith("COUPON_")) return `${COUPON_MESSAGES[error.code] ?? "El cupón no se puede usar en esta compra."} Quitalo o probá con otro para continuar.`;
  if (error.code === "CUPON_NO_VERIFICABLE") return "No pudimos verificar el cupón en este momento. Probá de nuevo o quitalo para continuar.";
  if (error.code === "ENVIO_SIN_COBERTURA") return "Todavía no hacemos envíos a esa dirección. Podés retirar en el local.";
  if (error.code === "DIRECCION_NO_COINCIDE") return "La dirección escrita no coincide con el punto del mapa. Corregí la calle y la ciudad, o mové el punto.";
  if (error.code === "DISTANCIA_NO_VERIFICABLE" || error.code === "ENVIO_TARIFA_NO_DISPONIBLE")
    return "No pudimos calcular el envío en este momento. Probá de nuevo en unos minutos o elegí retiro en el local.";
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
