import type { WgQuote } from "../../utils/wgQuote";
import {
  formatCentavos,
  quoteConfirmable,
  secondsLeft,
  WG_STATE_INFO,
  type WgFlowState,
} from "../../utils/wgReservation";

const toneClass = {
  ok: "bg-green-50 text-green-900 border-green-200",
  progreso: "bg-blue-50 text-blue-900 border-blue-200",
  alerta: "bg-amber-50 text-amber-900 border-amber-200",
  error: "bg-red-50 text-red-900 border-red-200",
};
const busyLabel = {
  cotizando: "Cotizando en V3…",
  confirmando: "Confirmando en V4…",
  consultando: "Consultando el intento…",
  conciliando: "Conciliando la reserva con WG…",
};
const button = "rounded px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50";
const time = (iso: string) => new Date(iso).toLocaleString("es-AR");

function QuoteExpiry({ quote, now }: { quote: WgQuote; now: Date }) {
  const left = secondsLeft(quote.venceEn, now);
  return (
    <p data-testid="wg-cotizacion-vence" className={left > 5 ? "text-gray-700" : "font-semibold text-red-700"}>
      Cotización {quote.cotizacionId.slice(0, 8)} · vence {time(quote.venceEn)}{" "}
      {left > 0 ? `(quedan ${left} s)` : "(vencida)"}
    </p>
  );
}

/**
 * Panel del ensayo WG: importe, moneda, vencimiento, estado de la reserva y
 * acciones de recuperacion. El pago con Nave se muestra bloqueado.
 */
export function WgReservationPanel({
  state,
  now,
  accepted,
  quoteMatchesForm,
  customerReady,
  onConfirm,
  onRetry,
  onRefresh,
  onReconcile,
  onDiscard,
  remoteReadOnly = false,
}: {
  state: WgFlowState;
  now: Date;
  accepted: boolean;
  quoteMatchesForm: boolean;
  customerReady: boolean;
  onConfirm: () => void;
  onRetry: () => void;
  onRefresh: () => void;
  onReconcile: () => void;
  onDiscard: () => void;
  remoteReadOnly?: boolean;
}) {
  const { quote, pending, view, busy, error, totalMismatch } = state;
  const priceReview = pending?.revisionPrecio === true;
  const shownQuote = pending?.quote ?? quote;
  const info = view ? WG_STATE_INFO[view.estado] : null;
  const confirmable = !!quote && quoteConfirmable(quote, now);
  const confirmBlock = !quote
    ? "Pedí un presupuesto."
    : !quoteMatchesForm
      ? "Cambiaron los datos: pedí un presupuesto nuevo."
      : !confirmable
        ? "La cotización venció: pedí una nueva."
        : !accepted
          ? "Aceptá el presupuesto para confirmar."
          : !customerReady
            ? "Completá nombre y apellido o razón social."
            : null;

  return (
    <section aria-label="Reserva WG" aria-busy={busy !== null} className="space-y-3 rounded-lg border border-gray-200 bg-white p-4 text-sm">
      <h3 className="font-semibold text-gray-900">Confirmación y reserva (V4)</h3>

      {busy && (
        <p role="status" data-testid="wg-cargando" className="rounded bg-blue-50 p-2 text-blue-900">
          {busyLabel[busy]}
        </p>
      )}
      {error && (
        <p role="alert" data-testid="wg-error" className="rounded bg-red-50 p-2 text-red-800">
          {error.message}
        </p>
      )}

      {shownQuote && (
        <div className="rounded border border-gray-200 p-3">
          <p className="text-xs uppercase text-gray-500">{priceReview ? "Importe histórico: requiere revisión" : "Importe a reservar"}</p>
          <p data-testid="wg-importe" className="text-2xl font-bold">
            {formatCentavos(shownQuote.totalCentavos)}
          </p>
          <p data-testid="wg-moneda" className="text-xs text-gray-600">
            Moneda: {shownQuote.moneda} (pesos argentinos) · {shownQuote.totalCentavos} centavos
          </p>
          {!pending && <QuoteExpiry quote={shownQuote} now={now} />}
        </div>
      )}

      {!pending && (
        <div>
          <button
            type="button"
            data-testid="wg-confirmar"
            className={`${button} bg-yellow-400`}
            disabled={remoteReadOnly || busy !== null || confirmBlock !== null}
            onClick={onConfirm}
          >
            {busy === "confirmando" ? "Confirmando…" : "Confirmar y reservar"}
          </button>
          {confirmBlock && <p className="mt-1 text-xs text-gray-600">{confirmBlock}</p>}
          {remoteReadOnly && <p role="status">Reserva remota bloqueada: falta autorización expresa con SKU, precio, depósito e identidad verificados.</p>}
        </div>
      )}

      {pending && (
        <div className="space-y-2 rounded border border-gray-200 p-3">
          {priceReview && <p role="alert">Presupuesto anterior a la corrección de IVA: solo consultar. Se conservan la clave y el intento para revisión manual.</p>}
          <p className="text-xs text-gray-600">
            Clave de idempotencia guardada: <code data-testid="wg-clave">{pending.key}</code>
          </p>
          {pending.intentoId ? (
            <p className="text-xs text-gray-600">
              Intento <code data-testid="wg-intento">{pending.intentoId}</code>
              {view?.externalId && <> · externalId <code>{view.externalId}</code></>}
              {view?.pedidoId != null && <> · pedido local {String(view.pedidoId)}</>}
            </p>
          ) : (
            <p className="rounded bg-amber-50 p-2 text-amber-900">
              Confirmación enviada sin respuesta registrada. Reintentar usa la misma clave y el mismo cuerpo:
              V4 devuelve el intento existente sin crear otro.
            </p>
          )}

          {view && info && (
            <div data-testid="wg-estado" className={`rounded border p-2 ${toneClass[info.tone]}`}>
              <p className="font-semibold">
                Estado: {info.label} <span className="font-mono text-xs">({view.estado})</span>
              </p>
              <p>Total reservado: {formatCentavos(view.totalCentavos)} PES</p>
              {view.reserva.venceEn && (
                <p data-testid="wg-reserva-vence">Reserva vigente hasta {time(view.reserva.venceEn)}</p>
              )}
              {view.error && <p className="text-xs">Código: {view.error.codigo}{view.error.http ? ` (HTTP ${view.error.http})` : ""}</p>}
            </div>
          )}
          {totalMismatch && (
            <p role="alert" className="rounded bg-red-50 p-2 font-semibold text-red-800">
              El total reservado no coincide con el cotizado. No continuar.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {(!pending.intentoId || info?.action === "reintentar") && (
              <button type="button" data-testid="wg-reintentar" className={`${button} bg-yellow-400`} disabled={remoteReadOnly || priceReview || busy !== null} onClick={onRetry}>
                Reintentar confirmación (misma clave)
              </button>
            )}
            {info?.action === "conciliar" && (
              <button type="button" data-testid="wg-conciliar" className={`${button} bg-yellow-400`} disabled={remoteReadOnly || priceReview || busy !== null} onClick={onReconcile}>
                Conciliar reserva
              </button>
            )}
            {pending.intentoId && (
              <button type="button" data-testid="wg-consultar" className={`${button} border border-gray-400`} disabled={busy !== null} onClick={onRefresh}>
                Consultar estado
              </button>
            )}
            <button type="button" data-testid="wg-descartar" className={`${button} border border-gray-400`} disabled={remoteReadOnly || priceReview || busy !== null} onClick={onDiscard}>
              {info?.final ? "Nuevo ensayo" : "Descartar localmente"}
            </button>
          </div>
          {!info?.final && (
            <p className="text-xs text-gray-600">Descartar no cancela nada en V4 ni en WG: solo olvida la clave en este navegador.</p>
          )}
        </div>
      )}

      <div data-testid="wg-nave-bloqueado" className="rounded border border-dashed border-gray-300 p-3">
        <p>Pago pendiente: {view?.estado === "RESERVADO" ? "reserva registrada; pago sin iniciar" : "requiere una reserva vigente"}.</p>
        <p>Pago confirmado: sin evidencia autoritativa V5 disponible en este recorrido.</p>
        <p>Revisión manual: {view?.estado === "REVISION" || totalMismatch ? "requerida; detener la operación" : "obligatoria ante diferencias o un resultado de pago ambiguo"}.</p>
        <button type="button" className={`${button} bg-gray-200 text-gray-600`} disabled aria-disabled="true">
          Pagar con Nave (bloqueado)
        </button>
        <p className="mt-1 text-xs text-gray-600">
          Pago en pausa durante el ensayo: no se generan enlaces de pago ni se invocan servicios financieros.
        </p>
      </div>
    </section>
  );
}
