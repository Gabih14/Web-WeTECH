import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import WgSandboxCheckout from "./WgSandboxCheckout";
import { WgQuoteReview } from "../components/checkout/WgQuoteReview";
import { WgReservationPanel } from "../components/checkout/WgReservationPanel";
import {
  createWgReservationMock,
  resetWgReservationMock,
  WG_MOCK_SCENARIOS,
  type WgMockScenario,
} from "../services/wgReservationMock";
import {
  acceptWgQuote,
  currentAcceptedWgQuote,
  wgQuoteStatus,
  type AcceptedWgQuote,
  type WgInvoiceType,
  type WgPaymentMethod,
  type WgQuoteRequest,
} from "../utils/wgQuote";
import { WgCheckoutFlow, type WgCustomer, type WgStorage } from "../utils/wgReservation";

const inputClass = "mt-1 w-full rounded border border-gray-300 px-2 py-1";
const addressFields = [
  ["calle", "Calle"], ["numero", "Número"], ["localidad", "Localidad"], ["departamento", "Departamento"],
  ["provincia", "Provincia"], ["codigoPostal", "Código postal"], ["latitud", "Latitud del pin"], ["longitud", "Longitud del pin"],
] as const;
type AddressForm = Record<(typeof addressFields)[number][0], string>;
const customerFields = [
  ["nombres", "Nombres"], ["apellido", "Apellido"], ["razonSocial", "Razón social"],
  ["email", "Email"], ["telefono", "Teléfono"],
] as const;

/** Separa el intento guardado del modo simulado y del backend real. */
const namespaced = (storage: Storage, prefix: string): WgStorage => ({
  getItem: (key) => storage.getItem(`${prefix}:${key}`),
  setItem: (key, value) => storage.setItem(`${prefix}:${key}`, value),
  removeItem: (key) => storage.removeItem(`${prefix}:${key}`),
});

const parseProducts = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = /^(.+?)\s+(\d+)$/.exec(line);
      return match ? { sku: match[1], cantidad: Number(match[2]) } : null;
    });

/**
 * Ensayo interno del checkout WG (solo desarrollo): V3 cotiza, V4 confirma y
 * reserva. No usa el carrito, /pedido, Checkout ni PaymentCallback. Sin pagos.
 */
export default function WgCheckoutTrial() {
  const [params] = useSearchParams();
  return params.get("backend") === "real" ? <WgSandboxCheckout /> : <WgCheckoutMockTrial />;
}

function WgCheckoutMockTrial() {
  const [params] = useSearchParams();
  const real = false;
  const requested = params.get("mock") as WgMockScenario | null;
  const scenario: WgMockScenario = requested && requested in WG_MOCK_SCENARIOS ? requested : "ok";
  const mode = real ? "real" : `mock-${scenario}`;

  const flow = useMemo(() => {
    const pendingStorage = namespaced(window.sessionStorage, `wg-ensayo:${mode}`);
    const api = createWgReservationMock(scenario, namespaced(window.sessionStorage, "wg-ensayo:mock-servidor"));
    return new WgCheckoutFlow(api, pendingStorage);
  }, [mode, real, scenario]);
  const state = useSyncExternalStore(flow.subscribe, flow.getState);

  const [products, setProducts] = useState(real ? "INS-MATE-BLAN 1" : "SKU-PRUEBA-1 2\nSKU-PRUEBA-2 1");
  const [medio, setMedio] = useState<WgPaymentMethod>("transfer");
  const [factura, setFactura] = useState<WgInvoiceType>("B");
  const [documento, setDocumento] = useState(real ? "" : "20123456786");
  const [cupon, setCupon] = useState("");
  const [shipping, setShipping] = useState(false);
  const [address, setAddress] = useState<{ form: AddressForm; revision: number }>({
    form: { calle: "", numero: "", localidad: "", departamento: "", provincia: "", codigoPostal: "", latitud: "", longitud: "" },
    revision: 1,
  });
  const [customer, setCustomer] = useState<WgCustomer>(real ? {} : { nombres: "Ensayo", apellido: "WeTECH", email: "ensayo@example.com" });
  const [accepted, setAccepted] = useState<AcceptedWgQuote | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [acceptError, setAcceptError] = useState<string | null>(null);

  useEffect(() => {
    void flow.resume();
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [flow]);

  const request = useMemo<WgQuoteRequest | null>(() => {
    const productos = parseProducts(products);
    if (real && (productos.length !== 1 || productos[0]?.cantidad !== 1 || shipping || cupon.trim())) return null;
    const numero = documento.replace(/\D/g, "");
    if (!productos.length || productos.some((p) => !p || p.cantidad < 1) || !numero) return null;
    const { calle, numero: altura, localidad, departamento, provincia, codigoPostal, latitud, longitud } = address.form;
    return {
      version: 1,
      productos: productos as { sku: string; cantidad: number }[],
      medio,
      factura,
      documento: { tipo: numero.length === 11 ? "CUIT" : "DNI", numero },
      ...(cupon.trim() ? { codigoCupon: cupon } : {}),
      entrega: shipping
        ? {
            modo: "shipping",
            direccion: {
              calle, numero: altura.trim() || null, sinNumero: !altura.trim(), localidad, departamento,
              provincia, pais: "AR", codigoPostal: codigoPostal.trim() || null,
            },
            pin: { latitud, longitud },
            revision: address.revision,
          }
        : { modo: "pickup" },
    };
  }, [products, documento, medio, factura, cupon, shipping, address, real]);

  const locked = state.pending !== null;
  const matches = locked || flow.quoteMatches(request);
  const quoteStatus =
    state.quote && state.quotedRequest ? wgQuoteStatus(state.quote, state.quotedRequest, request, now) : null;
  const isAccepted = !!request && currentAcceptedWgQuote(accepted, request, now) !== null;
  // La existencia se verifica en backend. Un CUIT puede enviarse sin ficha;
  // un resultado incierto o cliente nuevo incompleto bloqueara V4.
  const customerReady = !!request && (request.documento.tipo === "CUIT" ||
    !!(customer.razonSocial?.trim() || (customer.nombres?.trim() && customer.apellido?.trim())));

  const quote = (event: FormEvent) => {
    event.preventDefault();
    if (!request) return;
    setAccepted(null);
    setAcceptError(null);
    void flow.requestQuote(request);
  };
  const discard = () => {
    flow.discard();
    setAccepted(null);
  };

  return (
    <div className="mx-auto max-w-6xl p-4">
      <h1 className="text-2xl font-bold">Ensayo de checkout WG (V3 → V4)</h1>
      <p className="text-sm text-gray-600">
        Ruta interna, solo en desarrollo. No usa el carrito ni el checkout NG, y no inicia pagos.
      </p>
      <div
        data-testid="wg-modo"
        className={`my-3 rounded p-2 text-sm ${real ? "bg-red-50 text-red-900" : "bg-green-50 text-green-900"}`}
      >

          <>
            Modo simulado (sin red): {WG_MOCK_SCENARIOS[scenario]}. Escenarios:{" "}
            {Object.keys(WG_MOCK_SCENARIOS).map((name) => (
              <a key={name} className="mr-2 underline" href={`?mock=${name}`}>{name}</a>
            ))}
            <button
              type="button"
              className="ml-2 underline"
              onClick={() => {
                resetWgReservationMock(namespaced(window.sessionStorage, "wg-ensayo:mock-servidor"));
                discard();
              }}
            >
              reiniciar simulación
            </button>
          </>

      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <form onSubmit={quote} className="space-y-3 rounded-lg border border-gray-200 bg-white p-4 text-sm">
          <fieldset disabled={locked || state.busy !== null} className="space-y-3">
            <label className="block">Productos (un renglón por SKU: <code>SKU cantidad</code>)
              <textarea name="productos" rows={3} className={inputClass} value={products} onChange={(e) => setProducts(e.target.value)} />
            </label>
            <p className="text-sm text-gray-600">Si ya sos cliente, dejá los datos de la ficha vacíos: se verificará el CUIT en WG. Para un cliente nuevo, completá nombre y condición IVA.</p>
            <div className="grid grid-cols-2 gap-3">
              <label>Medio de pago
                <select disabled={real} className={inputClass} value={medio} onChange={(e) => setMedio(e.target.value as WgPaymentMethod)}>
                  <option value="transfer">Transferencia</option><option value="online">Online (Nave en pausa)</option>
                </select>
              </label>
              <label>Factura
                <select className={inputClass} value={factura} onChange={(e) => setFactura(e.target.value as WgInvoiceType)}>
                  <option>X</option><option>A</option><option>B</option>
                </select>
              </label>
              <label>CUIT o DNI
                <input className={inputClass} value={documento} onChange={(e) => setDocumento(e.target.value)} />
              </label>
              <label>Cupón
                <input disabled={real} className={inputClass} value={cupon} onChange={(e) => setCupon(e.target.value)} />
              </label>
            </div>
            <label className="flex items-center gap-2">
              <input disabled={real} type="checkbox" checked={shipping} onChange={(e) => setShipping(e.target.checked)} /> Con envío
            </label>
            {shipping && (
              <div className="grid grid-cols-2 gap-3">
                {addressFields.map(([field, label]) => (
                  <label key={field}>{label}
                    <input
                      className={inputClass} value={address.form[field]}
                      onChange={(e) => {
                        const { value } = e.target;
                        setAddress(({ form, revision }) => ({ form: { ...form, [field]: value }, revision: revision + 1 }));
                      }}
                    />
                  </label>
                ))}
              </div>
            )}
            <h2 className="pt-2 font-semibold">Cliente (para el ALTA en WG)</h2>
            <div className="grid grid-cols-2 gap-3">
              {customerFields.map(([field, label]) => (
                <label key={field}>{label}
                  <input
                    className={inputClass} value={customer[field] ?? ""}
                    onChange={(e) => setCustomer((previous) => ({ ...previous, [field]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
            <button type="submit" disabled={!request} className="rounded bg-yellow-400 px-4 py-2 font-medium disabled:opacity-60">
              {state.busy === "cotizando" ? "Cotizando…" : "Pedir presupuesto (V3)"}
            </button>
            {!request && <p className="text-xs text-gray-600">Cargá al menos un producto válido y el documento.</p>}
          </fieldset>
        </form>

        <div className="space-y-3">
          {acceptError && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">{acceptError}</p>}
          {state.quote && state.quotedRequest && !locked && quoteStatus && (
            <WgQuoteReview
              quote={state.quote}
              status={quoteStatus}
              accepted={isAccepted}
              onAccept={() => {
                try {
                  setAccepted(acceptWgQuote(state.quote!, state.quotedRequest!));
                  setAcceptError(null);
                } catch (reason) {
                  setAcceptError((reason as Error).message);
                }
              }}
            />
          )}
          <WgReservationPanel
            remoteReadOnly={real}
            state={state}
            now={now}
            accepted={isAccepted}
            quoteMatchesForm={matches}
            customerReady={customerReady}
            onConfirm={() => void flow.confirm(customer)}
            onRetry={() => void flow.retryConfirm()}
            onRefresh={() => void flow.refresh()}
            onReconcile={() => void flow.reconcile()}
            onDiscard={discard}
          />
        </div>
      </div>
    </div>
  );
}
