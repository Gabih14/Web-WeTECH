import { useEffect, useState } from "react";
import SurveyModal from "../SurveyModal";
import { useOrderStatusStyles } from "../../hooks/useOrderStatusStyles";
import { Confetti, OrderSplash, type SplashKind } from "./OrderStatusVisuals";
import type { WgCheckoutFlow, WgFlowState } from "../../utils/wgReservation";
import { awaitingWgPayment, formatCentavos, WG_STATE_INFO } from "../../utils/wgReservation";
import { wgStoreMessage } from "../../utils/wgStore";
import { TRANSFER_ACCOUNT, whatsAppUrl } from "../../utils/transferAccount";

const PRIMARY = "btn btn-blue disabled:cursor-not-allowed disabled:opacity-50";
const SECONDARY = "btn btn-outline disabled:cursor-not-allowed disabled:opacity-50";
const SURVEY_URL = "https://docs.google.com/forms/d/e/1FAIpQLSfQsKpid_G41javou3KaZcoULz0VXpRJQKtGnhdBk8P92CJIQ/viewform?usp=publish-editor";
const SPLASH: Record<SplashKind, [string, string]> = {
  loading: ["Confirmando tu pedido…", "Solo un momento, por favor"],
  success: ["¡Listo, pedido confirmado!", "Recibimos tu pago"],
  fail: ["No pudimos completar tu pedido", "Te contamos qué pasó"],
};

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
  useOrderStatusStyles();
  const outcome = view?.seguimiento?.estado;
  const paid = outcome === "PAGADO";
  const failed = !paid && (outcome === "CANCELADO" || view?.estado === "RESERVA_RECHAZADA");
  // El resultado se anuncia a pantalla completa una vez y despues queda el detalle.
  const announce = paid ? "success" : failed ? "fail" : null;
  const [splash, setSplash] = useState<"visible" | "exiting" | "hidden">("hidden");
  const [surveyOpen, setSurveyOpen] = useState(false);
  const surveyKey = view ? `survey_modal_seen_${view.externalId}` : null;
  useEffect(() => {
    if (!announce) return;
    setSplash("visible");
    const exit = window.setTimeout(() => setSplash("exiting"), 1800);
    const hide = window.setTimeout(() => {
      setSplash("hidden");
      if (announce !== "success" || !surveyKey || localStorage.getItem(surveyKey)) return;
      localStorage.setItem(surveyKey, "1");
      setSurveyOpen(true);
    }, 2500);
    return () => { window.clearTimeout(exit); window.clearTimeout(hide); };
  }, [announce, surveyKey]);
  if (!pending) return null;
  const splashKind: SplashKind | null = !view && busy ? "loading" : splash !== "hidden" ? announce : null;
  const total = formatCentavos(view?.totalCentavos ?? pending.quote.totalCentavos);
  const number = view?.pedidoId ?? view?.externalId ?? null;
  const contact = whatsAppUrl(`Hola, necesito ayuda con mi pedido${number ? ` #${number}` : ""}`);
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
  const delivery = pending.quote.entrega;
  const close = () => { flow.discard(); onClose(); };

  let title = "Estamos confirmando tu pedido";
  let text = "Esperá unos segundos y no cierres esta página.";
  if (paid) {
    title = "¡Recibimos tu pago!";
    text = delivery
      ? "Tu pedido está confirmado y lo vamos a enviar a tu domicilio."
      : "Tu pedido está confirmado. Escribinos para coordinar el retiro.";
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

  const badge = paid ? "success" : failed ? "fail" : "loading";
  const badgeText = paid ? "✓ Pago confirmado" : failed ? (outcome === "CANCELADO" ? "✕ Pedido cancelado" : "✕ Pedido no realizado")
    : review || view?.estado === "REVISION" || error?.kind === "revision" ? "En revisión"
    : payExpired || view?.estado === "VENCIDO" ? "Vencido"
    : registering ? "Registrando el pago"
    : view?.estado === "RESERVADO" || payUrl ? "Pago pendiente" : "Verificando";

  return (
    <div className="pago-root" data-testid="wg-store-order">
      <SurveyModal isOpen={surveyOpen} onClose={() => setSurveyOpen(false)} />
      {splashKind && <OrderSplash kind={splashKind} exiting={splashKind !== "loading" && splash === "exiting"} title={SPLASH[splashKind][0]} sub={SPLASH[splashKind][1]} />}
      {paid && splash === "hidden" && <Confetti />}
      <div className="content-wrap">
        <div role="status">
          <span className={`status-badge badge-${badge}`}>{badge === "loading" && <span className="live-dot" />} {badgeText}</span>
          <h1 className="page-title">{title}</h1>
          <p className="page-sub">{text}</p>
        </div>
        <div className="card">
          <p className="card-title">Resumen del pedido{number ? <span className="break-all"> #{number}</span> : null}</p>
          {pending.quote.lineas.map((line, index) => (
            <div key={`${line.sku}-${index}`} className="product-item">
              <div>
                <span className="product-name">{line.descripcion ?? line.sku}</span>
                <span className="product-qty"> × {line.cantidad}</span>
              </div>
              <span className="product-price">{formatCentavos(line.subtotalCentavos)}</span>
            </div>
          ))}
          {delivery && (
            <div className="product-item">
              <span className="product-name">Envío a domicilio</span>
              <span className="product-price">{pending.quote.envio.gratuitoPorPeso ? "Gratis" : formatCentavos(pending.quote.envio.costoCentavos)}</span>
            </div>
          )}
          <div className="order-total"><span>Total</span><span>{total}</span></div>
          {paid && view?.seguimiento?.comprobante && <div className="order-row"><span className="order-row-label">Comprobante</span><span className="order-row-value">{view.seguimiento.comprobante}</span></div>}
          {payUrl && view?.pagoOnline?.venceEn && (
            <div className="order-row">
              <span className="order-row-label">Pagá antes de las</span>
              <span className="order-row-value">{new Date(view.pagoOnline.venceEn).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}</span>
            </div>
          )}
          {payable && view.reserva.venceEn && (
            <div className="order-row">
              <span className="order-row-label">Reservado hasta</span>
              <span className="order-row-value">{new Date(view.reserva.venceEn).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}</span>
            </div>
          )}
          {!failed && (
            <p className="order-summary-note">
              {delivery
                ? `🚚 Envío a ${delivery.direccion.calle} ${delivery.direccion.sinNumero ? "s/n" : delivery.direccion.numero}, ${delivery.direccion.localidad}`
                : "🏬 Retiro en tienda"}
            </p>
          )}
        </div>
        {totalMismatch && (
          <p className="error-card" role="alert">
            El total reservado no coincide con el que aceptaste. {online ? "No pagues" : "No transfieras"} y escribinos.
          </p>
        )}
        {payable && !totalMismatch && (
          <div className="transfer-card">
            <p className="transfer-title">📱 Envianos el comprobante</p>
            <p className="transfer-sub">Transferí el importe exacto y mandanos el comprobante por WhatsApp antes de que venza la reserva.</p>
            <div className="transfer-data">
              Alias: <strong>{TRANSFER_ACCOUNT.alias}</strong>
              CBU: {TRANSFER_ACCOUNT.cbu}<br />
              <strong>Datos de cuenta {TRANSFER_ACCOUNT.bank}</strong>
              Titular: {TRANSFER_ACCOUNT.holder}
            </div>
            <a className="btn btn-green" target="_blank" rel="noopener noreferrer"
              href={whatsAppUrl(`Hola, adjunto comprobante de transferencia para el pedido #${number}`)}>
              <span>💬</span> Enviar comprobante por WhatsApp
            </a>
          </div>
        )}
        {error && <p className="pending-notice" role="alert">{wgStoreMessage(error)}</p>}
        {paid && (
          <div className="feedback-card">
            <p>¿Cómo fue tu experiencia de compra? Tu opinión nos ayuda mucho 💙</p>
            <a href={SURVEY_URL} target="_blank" rel="noopener noreferrer" className="btn btn-blue">Contarnos tu experiencia</a>
          </div>
        )}
        <div className="btn-group">
          {payUrl && <a className={PRIMARY} href={payUrl}>Ir a pagar</a>}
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
            <a className={SECONDARY} href={contact} target="_blank" rel="noopener noreferrer">Escribinos por WhatsApp</a>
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
