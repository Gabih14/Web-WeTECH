import type { WgCustomer } from "../../utils/wgReservation";
import { formatCentavos } from "../../utils/wgReservation";
import type { WgQuote } from "../../utils/wgQuote";

const IVA_OPTIONS: { value: NonNullable<WgCustomer["condicionIva"]>; label: string }[] = [
  { value: "CF", label: "Consumidor final" },
  { value: "RM", label: "Monotributo" },
  { value: "RI", label: "Responsable inscripto" },
  { value: "EX", label: "Exento" },
  { value: "NC", label: "No categorizado" },
];

type Props = {
  quote: WgQuote | null;
  loading: boolean;
  message: string;
  onRetry: () => void;
  askIva: boolean;
  condicionIva: WgCustomer["condicionIva"];
  onCondicionIva: (value: WgCustomer["condicionIva"]) => void;
};

/** Total final calculado por el servidor: es el importe que se reserva. */
export function WgStoreQuote({ quote, loading, message, onRetry, askIva, condicionIva, onCondicionIva }: Props) {
  return (
    <div className="border-t border-gray-200 pt-4 space-y-3" data-testid="wg-store-quote">
      <h4 className="text-sm font-semibold text-gray-900">Total del pedido</h4>
      {quote && (
        <>
          <ul className="space-y-2 text-sm">
            {quote.lineas.map((line, index) => (
              <li key={`${line.sku}-${index}`} className="flex justify-between gap-4">
                <span className="text-gray-700">
                  {line.cantidad} × {line.descripcion ?? line.sku}
                  {Number(line.descuentoPorcentaje) > 0 && (
                    <span className="ml-1 text-green-700">
                      ({Number(line.descuentoPorcentaje).toLocaleString("es-AR")}% de descuento)
                    </span>
                  )}
                </span>
                <span className="whitespace-nowrap font-medium text-gray-900">{formatCentavos(line.subtotalCentavos)}</span>
              </li>
            ))}
          </ul>
          {quote.subtotalListaCentavos && quote.subtotalListaCentavos !== quote.subtotalProductosCentavos && (
            <>
              <div className="flex justify-between gap-4 border-t border-gray-200 pt-3 text-sm">
                <span className="text-gray-700">Subtotal sin descuentos</span>
                <span className="whitespace-nowrap font-medium text-gray-900">{formatCentavos(quote.subtotalListaCentavos)}</span>
              </div>
              <div className="flex justify-between gap-4 text-sm text-green-700">
                <span>
                  {quote.cupon?.aplicacion === "TOTAL"
                    ? `Cupón ${quote.cupon.codigo} (${Number(quote.cupon.porcentaje).toLocaleString("es-AR")}%)`
                    : quote.cupon?.aplicacion === "PARCIAL"
                      ? `Descuentos (incluye cupón ${quote.cupon.codigo})`
                      : "Descuentos"}
                </span>
                <span className="whitespace-nowrap font-medium">
                  -{formatCentavos((BigInt(quote.subtotalListaCentavos) - BigInt(quote.subtotalProductosCentavos)).toString())}
                </span>
              </div>
            </>
          )}
          {quote.cupon?.aplicacion === "SIN_EFECTO" && (
            <p className="text-sm text-gray-600">
              El cupón {quote.cupon.codigo} no mejora el descuento que ya tenés: no se usa en esta compra.
            </p>
          )}
          {quote.entrega && (
            <div className="flex justify-between gap-4 text-sm">
              <span className="text-gray-700">
                Envío a domicilio
                {quote.envio.gratuitoPorPeso && <span className="ml-1 text-green-700">(gratis desde 10 kg)</span>}
              </span>
              <span className="whitespace-nowrap font-medium text-gray-900">{formatCentavos(quote.envio.costoCentavos)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-gray-200 pt-3 text-base font-bold text-gray-900">
            <span>Total</span>
            <span>{formatCentavos(quote.totalCentavos)}</span>
          </div>
        </>
      )}
      {loading && !quote && <p className="text-sm text-gray-600" role="status">Calculando el total…</p>}
      {message && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900" role="alert">{message}</p>}
      {!quote && !loading && (
        <button type="button" onClick={onRetry} className="text-sm font-medium text-yellow-700 underline">
          Volver a calcular
        </button>
      )}
      {askIva && (
        <label className="block text-sm font-medium text-gray-900">
          Es tu primera compra: indicá tu condición frente al IVA
          <select
            value={condicionIva ?? ""}
            onChange={(event) => onCondicionIva((event.target.value || undefined) as WgCustomer["condicionIva"])}
            className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2"
          >
            <option value="">Seleccionar…</option>
            {IVA_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
