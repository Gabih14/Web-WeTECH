import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { apiFetch } from "../services/api";
import SurveyModal from "../components/SurveyModal";
import { formatCurrency } from "../utils/money";
import { useCart } from "../context/CartContext";
import { clearStoredCoupon } from "../utils/couponPrefill";
import { useSEO } from "../hooks/useSEO";
import { useOrderStatusStyles } from "../hooks/useOrderStatusStyles";
import { Confetti, OrderSplash } from "../components/checkout/OrderStatusVisuals";
import { TRANSFER_ACCOUNT, whatsAppUrl } from "../utils/transferAccount";

const PaymentStatus = {
  LOADING: "loading",
  SUCCESS: "success",
  FAIL: "fail",
};

interface Producto {
  id: number;
  nombre: string;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
}

interface PedidoData {
  id: number;
  cliente_cuit: string;
  cliente_nombre: string;
  external_id: string;
  total: number;
  estado: string;
  productos: Producto[];
  creado: string;
  aprobado: string | null;
  costo_envio?: string;
  descuento_cupon?: string;
  codigo_cupon?: string;
  factura_tipo?: "A" | "B" | null;
  factura_iva_importe?: number | string | null;
  delivery_method?: string;
  cliente_mail?: string;
  cliente_ubicacion?: string;
  observaciones_direccion?: string | null;
  payment_method?: string;
  metodo_pago?: string;
  comprobante_numero?: string;
  entrega_estimada?: string;
  entrega_estimada_fecha?: string;
  entrega_zona?: string;
}

const PaymentCallback = () => {
  const { clearCart } = useCart();
  const [status, setStatus] = useState(PaymentStatus.LOADING);
  const [searchParams] = useSearchParams();
  const [pedidoData, setPedidoData] = useState<PedidoData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Controla la animación de pantalla completa
  const [splashVisible, setSplashVisible] = useState(true);
  const [splashExiting, setSplashExiting] = useState(false);
  const [isSurveyOpen, setIsSurveyOpen] = useState(false);

  useSEO({
    title: "Estado de pago | WeTECH",
    description:
      "Consulta el estado de tu pago y pedido en WeTECH.",
    canonicalPath: "/checkout/callback",
    noindex: true,
  });

  const paymentMethod = pedidoData?.payment_method ?? pedidoData?.metodo_pago;
  const isTransferPending =
    paymentMethod === "transfer" && pedidoData?.estado === "PENDIENTE";

  const externalId =
    searchParams.get("external_id") ||
    searchParams.get("order_id") ||
    searchParams.get("id") ||
    searchParams.get("payment_id") ||
    searchParams.get("preference_id") ||
    searchParams.get("collection_id");

  const currentExternalId = useRef(externalId);
  currentExternalId.current = externalId;
  const surveyOrderKey = externalId || "sin-id";

  useOrderStatusStyles();

  // Trigger splash exit after status resolves (or after timeout for LOADING)
  useEffect(() => {
    if (status === PaymentStatus.LOADING && !pedidoData) return; // wait for first data
    // Small delay so the user sees the splash color
    let hideTimer: number | undefined;
    const timer = setTimeout(() => {
      setSplashExiting(true);
      hideTimer = window.setTimeout(() => setSplashVisible(false), 700);
    }, 1800);
    return () => {
      clearTimeout(timer);
      if (hideTimer) {
        clearTimeout(hideTimer);
      }
    };
  }, [status, pedidoData]);

  useEffect(() => {
    if (splashVisible) {
      return;
    }

    const storageKey = `survey_modal_seen_${surveyOrderKey}`;
    const alreadySeen = localStorage.getItem(storageKey);

    if (alreadySeen) {
      return;
    }

    setIsSurveyOpen(true);
    localStorage.setItem(storageKey, "1");
  }, [splashVisible, surveyOrderKey]);

  useEffect(() => {
    const shouldClearCart =
      sessionStorage.getItem("clearCartAfterPaymentSuccess") === "true";

    if (!shouldClearCart) {
      return;
    }

    if (status === PaymentStatus.SUCCESS || isTransferPending) {
      clearCart();
      clearStoredCoupon(window.sessionStorage);
      sessionStorage.removeItem("clearCartAfterPaymentSuccess");
    }

    if (status === PaymentStatus.FAIL) {
      sessionStorage.removeItem("clearCartAfterPaymentSuccess");
    }
  }, [clearCart, isTransferPending, status]);

  const refreshPedidoStatus = async () => {
    if (!externalId || isRefreshing) return;
    try {
      setIsRefreshing(true);
      const data: PedidoData = await apiFetch(`/pedido/${externalId}`);
      if (currentExternalId.current !== externalId) return;
      setPedidoData(data);
      if (data.estado === "APROBADO") setStatus(PaymentStatus.SUCCESS);
      else if (data.estado === "RECHAZADO" || data.estado === "CANCELADO") setStatus(PaymentStatus.FAIL);
      else setStatus(PaymentStatus.LOADING);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al verificar");
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    let active = true;
    setPedidoData(null);
    setError(null);
    setStatus(PaymentStatus.LOADING);
    const fetchPedido = async () => {
      if (!externalId) {
        setError("No encontramos el ID de tu pedido en la URL.");
        setStatus(PaymentStatus.FAIL);
        setSplashExiting(true);
        setTimeout(() => setSplashVisible(false), 700);
        return;
      }
      try {
        const data: PedidoData = await apiFetch(`/pedido/${externalId}`);
        if (!active || currentExternalId.current !== externalId) return;
        setPedidoData(data);
        if (data.estado === "APROBADO") setStatus(PaymentStatus.SUCCESS);
        else if (data.estado === "RECHAZADO" || data.estado === "CANCELADO") setStatus(PaymentStatus.FAIL);
        else setStatus(PaymentStatus.LOADING);
      } catch (err) {
        if (!active || currentExternalId.current !== externalId) return;
        setError('No pudimos verificar el pedido en este navegador. No repitas el pago: consulta al comercio para verificarlo.');
        setStatus(PaymentStatus.LOADING);
        setSplashVisible(false);
      }
    };
    fetchPedido();
    return () => { active = false; };
  }, [externalId]);

  useEffect(() => {
    let interval: number;
    if (pedidoData?.estado === "PENDIENTE") {
      interval = setInterval(async () => {
        try {
          const data: PedidoData = await apiFetch(`/pedido/${externalId}`);
          if (currentExternalId.current !== externalId) return;
          setPedidoData(data);
          if (data.estado === "APROBADO") setStatus(PaymentStatus.SUCCESS);
          else if (data.estado === "RECHAZADO" || data.estado === "CANCELADO") setStatus(PaymentStatus.FAIL);
        } catch {/* silent */}
      }, 30000);
    }
    return () => { if (interval) clearInterval(interval); };
  }, [pedidoData, externalId]);

  // ─── Splash ───────────────────────────────────────────────────────────────
  const splashKind =
    status === PaymentStatus.SUCCESS ? "success" :
    status === PaymentStatus.FAIL    ? "fail" :
    "loading";

  const splashTitle =
    status === PaymentStatus.SUCCESS ? "¡Listo, pedido confirmado!" :
    status === PaymentStatus.FAIL    ? "Algo salió mal" :
    "Verificando tu pago…";

  const splashSub =
    status === PaymentStatus.SUCCESS ? "Tu compra fue procesada correctamente" :
    status === PaymentStatus.FAIL    ? "No se pudo procesar el pago" :
    "Solo un momento, por favor";

  // ─── Helpers ─────────────────────────────────────────────────────────────
  const fmt = (n: number | string) => formatCurrency(n);

  const deliveryLabel =
    pedidoData?.delivery_method === "pickup" ? "Retiro en tienda" :
    pedidoData?.delivery_method === "shipping" ? "Envío a domicilio" : null;
  const deliveryEstimate = pedidoData?.entrega_estimada ||
    (pedidoData?.id
      ? sessionStorage.getItem(`deliveryEstimate:${pedidoData.id}`)
      : null);

  const openWhatsApp = () => {
    const msg = `Hola, adjunto comprobante de transferencia para el pedido #${pedidoData?.id}`;
    window.open(whatsAppUrl(msg), "_blank");
  };

  // ─── Transfer block ───────────────────────────────────────────────────────
  const TransferBlock = () => (
    <div className="transfer-card">
      <p className="transfer-title">📱 Envianos el comprobante</p>
      <p className="transfer-sub">
        Para confirmar tu pedido, transferí el importe y mandanos el comprobante por WhatsApp.
      </p>
      <div className="transfer-data">
        Alias: <strong>{TRANSFER_ACCOUNT.alias}</strong>
        CBU: {TRANSFER_ACCOUNT.cbu}<br />
        <strong>Datos de cuenta {TRANSFER_ACCOUNT.bank}</strong>
        Titular: {TRANSFER_ACCOUNT.holder}<br />
      </div>
      <button className="btn btn-green" onClick={openWhatsApp}>
        <span>💬</span> Enviar comprobante por WhatsApp
      </button>
    </div>
  );

  // ─── Main content ─────────────────────────────────────────────────────────
  const renderContent = () => {
    if (error && !pedidoData) return (
      <div className="error-card" role="status"><h1>No pudimos verificar tu pedido</h1><p>{error}</p><button className="btn btn-blue" onClick={refreshPedidoStatus} disabled={isRefreshing}>Revisar ahora</button></div>
    );
    if (status === PaymentStatus.LOADING) {
      return (
        <>
          <span className="status-badge badge-loading">
            <span className="live-dot" /> Verificando
          </span>
          <h1 className="page-title">Verificando tu pago</h1>
          <p className="page-sub">
            {pedidoData
              ? "Estamos esperando la confirmación de tu pago."
              : "Estamos buscando tu pedido…"}
          </p>

          {pedidoData && (
            <div className="card">
              <p className="card-title">Tu pedido</p>
              <div className="order-row">
                <span className="order-row-label">Número</span>
                <span className="order-row-value">{pedidoData.comprobante_numero}</span>
              </div>
              <div className="order-row">
                <span className="order-row-label">Cliente</span>
                <span className="order-row-value">{pedidoData.cliente_nombre}</span>
              </div>
              <div className="order-total">
                <span>Total</span>
                <span>{fmt(pedidoData.total)}</span>
              </div>
            </div>
          )}

          {pedidoData?.estado === "PENDIENTE" && (
            <div className="pending-notice" role="status">
              <strong>Tenés 4 horas para completar el pago.</strong>{" "}
              Tu pedido quedará reservado durante ese plazo desde el momento en que lo realizaste.
              Si el pago no se acredita a tiempo, el pedido se cancelará automáticamente.
            </div>
          )}

          {isTransferPending && <TransferBlock />}

          <div className="btn-group">
            <button
              className="btn btn-blue"
              onClick={refreshPedidoStatus}
              disabled={isRefreshing}
            >
              <RefreshCw style={{ width: 16, height: 16, ...(isRefreshing ? { animation: "spin 0.9s linear infinite" } : {}) }} />
              {isRefreshing ? "Verificando…" : "Revisar ahora"}
            </button>
          </div>
        </>
      );
    }

    if (status === PaymentStatus.SUCCESS) {
      return (
        <>
          <Confetti />

          <span className="status-badge badge-success">✓ Pago confirmado</span>
          <h1 className="page-title">¡Gracias, {pedidoData?.cliente_nombre?.split(" ")[0]}!</h1>
          <p className="page-sub">Tu pedido está en camino. Pronto vas a recibir novedades.</p>

          {/* Order summary */}
          <div className="card">
            <p className="card-title">Resumen del pedido #{pedidoData?.id}</p>

            {pedidoData?.productos?.map(p => (
              <div key={p.id} className="product-item">
                <div>
                  <span className="product-name">{p.descripcion}</span>
                  <span className="product-qty"> × {p.cantidad}</span>
                </div>
                <span className="product-price">{fmt(p.subtotal)}</span>
              </div>
            ))}

            {pedidoData?.codigo_cupon && (
              <div className="order-row">
                <span className="order-row-label">Cupón {pedidoData.codigo_cupon}</span>
                <span className="order-row-value" style={{ color: "#16a34a" }}>
                  {pedidoData.descuento_cupon
                    ? `Incluido (−${fmt(pedidoData.descuento_cupon)})`
                    : "Aplicado"}
                </span>
              </div>
            )}
            {pedidoData?.factura_iva_importe != null &&
              Number(pedidoData.factura_iva_importe) > 0 && (
                <div className="order-row">
                  <span className="order-row-label">
                    IVA factura {pedidoData.factura_tipo ?? ""}
                  </span>
                  <span className="order-row-value">
                    {fmt(pedidoData.factura_iva_importe)}
                  </span>
                </div>
              )}
            <div className="order-total">
              <span>Total</span>
              <span>{fmt(pedidoData?.total ?? 0)}</span>
            </div>
            {deliveryLabel && (
              <p style={{ fontSize: "0.82rem", color: "#6b7280", marginTop: 10, marginBottom: 0 }}>
                🚚 {deliveryLabel}
              </p>
            )}
            {deliveryEstimate && (
              <p className="order-summary-note" style={{ color: "#111827", fontWeight: 600 }}>
                {deliveryEstimate}
              </p>
            )}
          </div>

          {/* Feedback */}
          <div className="feedback-card">
            <p>¿Cómo fue tu experiencia de compra? Tu opinión nos ayuda mucho 💙</p>
            <a
              href="https://docs.google.com/forms/d/e/1FAIpQLSfQsKpid_G41javou3KaZcoULz0VXpRJQKtGnhdBk8P92CJIQ/viewform?usp=publish-editor"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-blue"
              style={{ textDecoration: "none", display: "inline-flex" }}
            >
              Contarnos tu experiencia
            </a>
          </div>

          <div className="btn-group">
            <button className="btn btn-outline" onClick={() => (window.location.href = "/")}>
              Volver al inicio
            </button>
          </div>
        </>
      );
    }

    // FAIL
    return (
      <>
        <span className="status-badge badge-fail">✕ Pago no procesado</span>
        <h1 className="page-title">
          {pedidoData ? "No pudimos procesar el pago" : "Algo no salió bien"}
        </h1>
        <p className="page-sub">
          {pedidoData
            ? "No te preocupes, podés intentarlo de nuevo o contactarnos para ayudarte."
            : "No encontramos tu pedido. Revisá el link o contactanos."}
        </p>

        {error && <div className="error-card">⚠ {error}</div>}

        {pedidoData && (
          <div className="card">
            <p className="card-title">Pedido {pedidoData.comprobante_numero}</p>
            <div className="order-row">
              <span className="order-row-label">Cliente</span>
              <span className="order-row-value">{pedidoData.cliente_nombre}</span>
            </div>
            <div className="order-total">
              <span>Total</span>
              <span>{fmt(pedidoData.total)}</span>
            </div>
          </div>
        )}

        {/* <div className="btn-group">
          <button className="btn btn-blue" onClick={refreshPedidoStatus} disabled={isRefreshing}>
            <RefreshCw style={{ width: 16, height: 16, ...(isRefreshing ? { animation: "spin 0.9s linear infinite" } : {}) }} />
            {isRefreshing ? "Verificando…" : "Volver a verificar"}
          </button>
          <button className="btn btn-outline" onClick={() => (window.location.href = "/")}>
            Ir al inicio
          </button>
        </div> */}
      </>
    );
  };

  return (
    <div className="pago-root">
      <SurveyModal
        isOpen={isSurveyOpen}
        onClose={() => setIsSurveyOpen(false)}
        clientName={pedidoData?.cliente_nombre}
      />

      {/* SPLASH de pantalla completa */}
      {splashVisible && (
        <OrderSplash kind={splashKind} exiting={splashExiting} title={splashTitle} sub={splashSub} />
      )}

      {/* Contenido principal */}
      {!splashVisible && (
        <div className="content-wrap">
          {renderContent()}
        </div>
      )}
    </div>
  );
};

export default PaymentCallback;
