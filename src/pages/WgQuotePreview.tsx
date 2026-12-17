import { useEffect, useMemo, useState, type FormEvent } from "react";
import { WgQuoteReview } from "../components/checkout/WgQuoteReview";
import { apiFetch } from "../services/api";
import { requestWgQuote, revalidateWgQuote } from "../services/wgQuote";
import type { WgProduct, WgVariant } from "../utils/wgCatalog";
import {
  acceptWgQuote,
  compareWgQuotes,
  currentAcceptedWgQuote,
  wgQuoteStatus,
  type AcceptedWgQuote,
  type WgInvoiceType,
  type WgPaymentMethod,
  type WgQuote,
  type WgQuoteChange,
  type WgQuoteRequest,
} from "../utils/wgQuote";

const MAX_RESULTS = 30;
const addressFields = [
  ["calle", "Calle"], ["numero", "Número"], ["localidad", "Localidad"], ["departamento", "Departamento"],
  ["provincia", "Provincia"], ["codigoPostal", "Código postal"], ["latitud", "Latitud del pin"], ["longitud", "Longitud del pin"],
] as const;
type DeliveryForm = Record<(typeof addressFields)[number][0], string>;
type ShownQuote = { quote: WgQuote; request: WgQuoteRequest; changes: WgQuoteChange[] };

const emptyDelivery: DeliveryForm = {
  calle: "", numero: "", localidad: "", departamento: "", provincia: "", codigoPostal: "", latitud: "", longitud: "",
};
const inputClass = "mt-1 w-full rounded border border-gray-300 px-2 py-1";

/**
 * Validación interna del presupuesto WG (solo desarrollo). La selección vive en
 * esta página: no usa el carrito, el checkout ni rutas de pedidos o pagos.
 */
export default function WgQuotePreview() {
  const [variants, setVariants] = useState<WgVariant[]>([]);
  const [search, setSearch] = useState("");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [medio, setMedio] = useState<WgPaymentMethod>("transfer");
  const [factura, setFactura] = useState<WgInvoiceType>("X");
  const [documento, setDocumento] = useState("");
  const [cupon, setCupon] = useState("");
  const [shipping, setShipping] = useState(false);
  const [delivery, setDelivery] = useState({ form: emptyDelivery, revision: 1 });
  const [shown, setShown] = useState<ShownQuote | null>(null);
  const [accepted, setAccepted] = useState<AcceptedWgQuote | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch("/stk-item/catalogo")
      .then((response) => {
        if (!active) return;
        if (response?.fuente !== "WG" || response.compraHabilitada !== false) {
          throw new Error("El backend no está en modo catálogo WG de prueba.");
        }
        setVariants(
          (response.productos as WgProduct[])
            .flatMap((product) => product.variantes)
            .filter((variant) => variant.comercialWg.precios.MINORISTA)
        );
      })
      .catch((reason: Error) => active && setError(reason.message));
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const request = useMemo<WgQuoteRequest | null>(() => {
    const productos = Object.entries(quantities)
      .filter(([, cantidad]) => cantidad > 0)
      .map(([sku, cantidad]) => ({ sku, cantidad }));
    const numero = documento.replace(/\D/g, "");
    if (!productos.length || !numero) return null;
    const { latitud, longitud, calle, numero: altura, localidad, departamento, provincia, codigoPostal } = delivery.form;
    return {
      version: 1,
      productos,
      medio,
      factura,
      documento: { tipo: numero.length === 11 ? "CUIT" : "DNI", numero },
      ...(cupon.trim() ? { codigoCupon: cupon } : {}),
      entrega: shipping
        ? {
            modo: "shipping",
            direccion: {
              calle, numero: altura.trim() || null, sinNumero: !altura.trim(),
              localidad, departamento, provincia, pais: "AR", codigoPostal: codigoPostal.trim() || null,
            },
            pin: { latitud, longitud },
            revision: delivery.revision,
          }
        : { modo: "pickup" },
    };
  }, [quantities, documento, medio, factura, cupon, shipping, delivery]);

  const status = shown && wgQuoteStatus(shown.quote, shown.request, request, now);
  const isAccepted = request !== null && currentAcceptedWgQuote(accepted, request, now) !== null;
  const results = useMemo(() => {
    const term = search.trim().toLowerCase();
    return variants
      .filter((variant) => `${variant.id} ${variant.descripcion ?? ""}`.toLowerCase().includes(term))
      .slice(0, MAX_RESULTS);
  }, [variants, search]);

  const run = async (action: (current: WgQuoteRequest) => Promise<ShownQuote>) => {
    if (!request) return;
    setBusy(true);
    setError(null);
    try {
      setShown(await action(request));
    } catch (reason) {
      setShown(null);
      setError(reason instanceof Error ? reason.message : "No se pudo cotizar");
    } finally {
      setAccepted(null);
      setNow(new Date());
      setBusy(false);
    }
  };
  const quote = (event: FormEvent) => {
    event.preventDefault();
    void run(async (current) => ({ quote: await requestWgQuote(current), request: current, changes: [] }));
  };
  const revalidate = () =>
    run(async (current) => {
      const previous = shown!.quote;
      const result = await revalidateWgQuote(previous.cotizacionId, current);
      return {
        quote: result.cotizacion,
        request: current,
        changes: result.vigente ? [] : compareWgQuotes(previous, result.cotizacion),
      };
    });

  return (
    <div className="mx-auto max-w-5xl p-4">
      <h1 className="text-2xl font-bold">Validación de presupuesto WG</h1>
      <p className="mb-4 text-sm text-gray-600">Prueba interna. No agrega productos al carrito ni crea pedidos o pagos.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <form onSubmit={quote} className="space-y-3 rounded-lg border border-gray-200 bg-white p-4 text-sm">
          <label className="block">Buscar producto
            <input className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {results.map((variant) => (
              <li key={variant.id} className="flex items-center justify-between gap-2">
                <label htmlFor={`wg-${variant.id}`} className="min-w-0 break-words">
                  {variant.descripcion ?? variant.id}
                  <span className="block text-xs text-gray-500">{variant.id}</span>
                </label>
                <input
                  id={`wg-${variant.id}`} type="number" min={0} step={1} className="w-20 rounded border border-gray-300 px-2 py-1"
                  value={quantities[variant.id] ?? 0}
                  onChange={(e) => setQuantities((previous) => ({ ...previous, [variant.id]: Math.max(0, Math.trunc(Number(e.target.value) || 0)) }))}
                />
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-3">
            <label>Medio de pago
              <select name="medio" className={inputClass} value={medio} onChange={(e) => setMedio(e.target.value as WgPaymentMethod)}>
                <option value="transfer">Transferencia</option><option value="online">Online</option>
              </select>
            </label>
            <label>Factura
              <select name="factura" className={inputClass} value={factura} onChange={(e) => setFactura(e.target.value as WgInvoiceType)}>
                <option>X</option><option>A</option><option>B</option>
              </select>
            </label>
            <label>CUIT o DNI
              <input name="documento" className={inputClass} value={documento} onChange={(e) => setDocumento(e.target.value)} />
            </label>
            <label>Cupón
              <input name="cupon" className={inputClass} value={cupon} onChange={(e) => setCupon(e.target.value)} />
            </label>
          </div>
          <label className="flex items-center gap-2">
            <input name="envio" type="checkbox" checked={shipping} onChange={(e) => setShipping(e.target.checked)} /> Con envío
          </label>
          {shipping && (
            <div className="grid grid-cols-2 gap-3">
              {addressFields.map(([field, label]) => (
                <label key={field}>{label}
                  <input
                    name={field} className={inputClass} value={delivery.form[field]}
                    onChange={(e) => {
                      const { value } = e.target;
                      setDelivery(({ form, revision }) => ({ form: { ...form, [field]: value }, revision: revision + 1 }));
                    }}
                  />
                </label>
              ))}
            </div>
          )}
          <button type="submit" disabled={!request || busy} className="rounded bg-yellow-400 px-4 py-2 font-medium disabled:opacity-60">
            Pedir presupuesto
          </button>
        </form>
        <div className="space-y-3">
          {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">{error}</p>}
          {shown && status && (
            <>
              <WgQuoteReview
                quote={shown.quote} status={status} changes={shown.changes} accepted={isAccepted}
                onAccept={() => {
                  try {
                    setAccepted(acceptWgQuote(shown.quote, shown.request));
                  } catch (reason) {
                    setError((reason as Error).message);
                  }
                }}
              />
              <button type="button" onClick={() => void revalidate()} disabled={!request || busy} className="rounded border border-gray-400 px-4 py-2 text-sm disabled:opacity-60">
                Revalidar presupuesto
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
