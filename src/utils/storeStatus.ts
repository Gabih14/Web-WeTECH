/** GET /tienda/estado. La decision es de la API: aca solo se evita iniciar una compra cerrada. */
export type StorePurchases = {
  habilitadas: boolean;
  recorrido: "NG" | "WG" | null;
  mensaje?: string;
};

export const PURCHASES_PAUSED = "Las compras están pausadas en este momento. Probá de nuevo más tarde.";
export const CART_OUTDATED = "Actualizamos la tienda. Recargá la página y volvé a armar tu carrito para comprar.";

/** null: la API no informo un estado reconocible. */
export function parseStorePurchases(value: unknown): StorePurchases | null {
  const compras = (value as { compras?: Partial<StorePurchases> } | null)?.compras;
  if (!compras || typeof compras.habilitadas !== "boolean") return null;
  const { habilitadas, recorrido, mensaje } = compras;
  if (habilitadas && recorrido !== "NG" && recorrido !== "WG") return null;
  return {
    habilitadas,
    recorrido: habilitadas ? recorrido! : null,
    ...(typeof mensaje === "string" && mensaje.trim() ? { mensaje: mensaje.trim() } : {}),
  };
}

/**
 * Motivo para no iniciar la compra, o null. Un carrito armado con un sistema no se
 * envia por el otro. Sin estado no se bloquea: el endpoint de compra decide y rechaza.
 */
export function purchaseBlock(status: StorePurchases | null, wgCart: boolean): string | null {
  if (!status) return null;
  if (!status.habilitadas) return status.mensaje ?? PURCHASES_PAUSED;
  return (status.recorrido === "WG") === wgCart ? null : CART_OUTDATED;
}
