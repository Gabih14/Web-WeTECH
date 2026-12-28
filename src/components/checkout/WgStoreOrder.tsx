import { useEffect } from "react";
import type { WgCheckoutFlow, WgFlowState } from "../../utils/wgReservation";
import { awaitingWgPayment, formatCentavos, WG_STATE_INFO } from "../../utils/wgReservation";
import { wgStoreMessage } from "../../utils/wgStore";
import { TRANSFER_ACCOUNT, whatsAppUrl } from "../../utils/transferAccount";

const PRIMARY = "w-full rounded-md bg-yellow-400 px-4 py-3 font-medium text-gray-900 hover:bg-yellow-500 disabled:cursor-not-allowed disabled:bg-gray-300";
const SECONDARY = "w-full rounded-md border border-gray-300 bg-white px-4 py-3 text-gray-700 hover:bg-gray-50 disabled:opacity-50";

/** Pedido WG en curso. Nunca ofrece repetir la compra mientras el resultado sea incierto. */
export function WgStoreOrder({ flow, state, onClose }: {
  flow: WgCheckoutFlow;
  state: WgFlowState;
  onClose: () => void;
}) {
  const { view, pending, busy, error, totalMismatch } = state;
  // WG no avisa los pagos: se consulta mientras la persona mira su pedido.
  const online = !!view?.pagoOnline;
  const awaiting = !!pending && awaitingWgPayment(view);
  useEffect(() => {
    if (!awaiting) return;
    const timer = window.setInterval(() => { if (!document.hidden) void flow.refresh(); }, online ? 15_000 : 30_000);
    return () => window.clearInterval(timer);
  }, [awaiting, flow, online]);
  if (!pending) return null;
  const total = formatCentavos(view?.totalCentavos ?? pending.quote.totalCentavos);
  const number = view?.pedidoId ?? view?.externalId ?? null;
  const contact = whatsAppUrl(`Hola, necesito ayuda con mi pedido${number ? ` #${number}` : ""}`);
  const outcome = view?.seguimiento?.estado;
  const paid = outcome === "PAGADO";
  const review = outcome === "REVISION" || outcome === "CANCELADO";
  const payable = view?.estado === "RESERVADO" && !online && !paid && !review;
  const onlineOrder = online && view?.pedidoId != null && !paid && !review;
  const registering = onlineOrder && view?.error?.codigo === "PAGO_VERIFICADO_PENDIENTE_WG";
  const payExpired = onlineOrder && !registering && !!view?.pagoOnline?.venceEn && Date.parse(view.pagoOnline.venceEn) <= Date.now();
  const payUrl = onlineOrder && !registering && !payExpired && !totalMismatch ? view?.pagoOnline?.url : null;
  // Reservado, pero Nave no llego a dar el link: se puede volver a pedir.
  const payRetry = onlineOrder && !registering && !payExpired && !payUrl && !totalMismatch &&
    ["RESERVADO", "INICIANDO_PAGO", "PAGO_INCIERTO"].includes(view?.estado ?? "");
  const action = !view ? "reintentar" : payRetry ? "conciliar" : WG_STATE_INFO[view.estado].action;
  const close = () => { flow.discard(); onClose(); };

  let title = "Estamos confirmando tu pedido";
  let text = "Esperá unos segundos y no cierres esta página.";
  if (paid) {
    title = "¡Recibimos tu pago!";
    text = "Tu pedido está confirmado. Escribinos para coordinar el retiro.";
  } else if (outcome === "CANCELADO") {
    title = "Tu pedido fue cancelado";
    text = "Si ya transferiste, escribinos antes de volver a comprar.";
  } else if (outcome === "REVISION") {
    title = "Estamos revisando tu pedido";
    text = "Escribinos antes de volver a comprar para no duplicarlo.";
  } else if (registering) {
    title = "Recibimos tu pago";
    text = "Lo estamos registrando. Esta página se actualiza sola.";
  } else if (payExpired) {
    title = "Se terminó el tiempo para pagar";
    text = "Si ya pagaste, no vuelvas a comprar: esta página se actualiza cuando se registre el pago.";
  } else if (payUrl) {
    title = "¡Pedido reservado!";
    text = "Falta el pago. Si ya pagaste, esperá unos segundos: esta página se actualiza sola.";
  } else if (payRetry) {
    title = busy ? "Estamos preparando tu pago" : "No pudimos abrir el pago";
    text = "Tu pedido está reservado y no se cobró nada. Reintentá desde acá.";
  } else if (view?.estado === "RESERVADO") {
    title = "¡Pedido reservado!";
    text = "Transferí el importe exacto y envianos el comprobante para que lo preparemos.";
  } else if (view?.estado === "RESERVA_RECHAZADA") {
    title = "No pudimos reservar tu pedido";
    text = "Algún producto se quedó sin stock. No se generó ningún pedido.";
  } else if (view?.estado === "VENCIDO") {
    title = "La reserva venció";
    text = "Si ya transferiste, no vuelvas a comprar: escribinos y esta página se actualiza cuando registremos el pago.";
  } else if (view?.estado === "REVISION" || error?.kind === "revision") {
    title = "Estamos revisando tu pedido";
    text = "Escribinos antes de volver a comprar para no duplicarlo.";
  } else if (!busy) {
    title = "Todavía no pudimos confirmar tu pedido";
    text = "Verificalo desde acá: no se va a generar un pedido duplicado.";
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-8" data-testid="wg-store-order">
      <div className="space-y-5 rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <div role="status">
          <h2 className="text-2xl font-bold text-gray-900">{title}</h2>
          <p className="mt-2 text-gray-600">{text}</p>
        </div>
        <dl className="space-y-2 border-t border-gray-200 pt-4 text-sm">
          {number && <div className="flex justify-between gap-4"><dt className="text-gray-600">Pedido</dt><dd className="break-all font-medium">#{number}</dd></div>}
          <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd>{total}</dd></div>
          {paid && view?.seguimiento?.comprobante && <div className="flex justify-between gap-4"><dt className="text-gray-600">Comprobante</dt><dd className="font-medium">{view.seguimiento.comprobante}</dd></div>}
          {payUrl && view?.pagoOnline?.venceEn && (
            <div className="flex justify-between">
              <dt className="text-gray-600">Pagá antes de las</dt>
              <dd className="font-medium">{new Date(view.pagoOnline.venceEn).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}</dd>
            </div>
          )}
          {payable && view.reserva.venceEn && (
            <div className="flex justify-between">
              <dt className="text-gray-600">Reservado hasta</dt>
              <dd className="font-medium">{new Date(view.reserva.venceEn).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}</dd>
            </div>
          )}
        </dl>
        {totalMismatch && (
          <p className="rounded-md bg-red-50 p-3 text-sm text-red-800" role="alert">
            El total reservado no coincide con el que aceptaste. {online ? "No pagues" : "No transfieras"} y escribinos.
          </p>
        )}
        {payable && !totalMismatch && (
          <div className="rounded-lg bg-yellow-50 p-4 text-sm text-yellow-950">
            <p>Alias: <strong>{TRANSFER_ACCOUNT.alias}</strong></p>
            <p>CBU: {TRANSFER_ACCOUNT.cbu}</p>
            <p>Banco: {TRANSFER_ACCOUNT.bank} · Titular: {TRANSFER_ACCOUNT.holder}</p>
            <p className="mt-2">La reserva vence en el horario indicado: enviá el comprobante antes.</p>
          </div>
        )}
        {error && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900" role="alert">{wgStoreMessage(error)}</p>}
        <div className="space-y-3">
          {payUrl && <a className={`${PRIMARY} block text-center`} href={payUrl}>Ir a pagar</a>}
          {payable && !totalMismatch && (
            <a className={`${PRIMARY} block text-center`} target="_blank" rel="noopener noreferrer"
              href={whatsAppUrl(`Hola, adjunto comprobante de transferencia para el pedido #${number}`)}>
              Enviar comprobante por WhatsApp
            </a>
          )}
          {action === "reintentar" && error?.kind !== "revision" && (
            <button type="button" className={PRIMARY} disabled={!!busy} onClick={() => void flow.retryConfirm()}>
              {busy ? "Confirmando…" : "Verificar pedido"}
            </button>
          )}
          {action === "conciliar" && (
            <button type="button" className={PRIMARY} disabled={!!busy} onClick={() => void flow.reconcile()}>
              {busy ? "Verificando…" : payRetry ? "Reintentar el pago" : "Verificar pedido"}
            </button>
          )}
          {awaiting && (
            <button type="button" className={SECONDARY} disabled={!!busy} onClick={() => void flow.refresh()}>Actualizar estado</button>
          )}
          {(!busy && (paid || error || totalMismatch || review || payExpired || view?.estado === "REVISION" || (view?.estado === "VENCIDO" && !paid))) && (
            <a className={`${SECONDARY} block text-center`} href={contact} target="_blank" rel="noopener noreferrer">Escribinos por WhatsApp</a>
          )}
          {/* Solo con resultado definitivo, o si el servidor rechazo la compra sin crearla. */}
          {((view && (action === "nuevo_presupuesto" || paid || payExpired || view.estado === "RESERVADO")) || (!view && error?.kind === "cerrado")) && (
            <button type="button" className={SECONDARY} disabled={!!busy} onClick={close}>
              {paid || payExpired || view?.estado === "RESERVADO" ? "Hacer otra compra" : "Volver al carrito"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
