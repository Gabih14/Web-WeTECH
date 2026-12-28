import type { WgQuote, WgQuoteChange, WgQuoteStatus } from "../../utils/wgQuote";

const thousands = (integer: string) => integer.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const cents = (value: string) => {
  const amount = BigInt(value);
  return `$ ${thousands((amount / 100n).toString())},${String(amount % 100n).padStart(2, "0")}`;
};
const pesos = (value: string) => {
  const [integer, decimals = ""] = value.split(".");
  return `$ ${thousands(integer)},${decimals.padEnd(2, "0")}`;
};
const percentage = (value: string) => `${value.replace(/\.?0+$/, "").replace(".", ",")} %`;
const weight = (milligrams: string | null) =>
  milligrams === null
    ? "sin peso determinable"
    : `${(Number(milligrams) / 1_000_000).toLocaleString("es-AR", { maximumFractionDigits: 6 })} kg`;

const change = ({ formato }: WgQuoteChange, value: string | null) => {
  if (value === null) return "—";
  if (formato === "centavos") return cents(value);
  if (formato === "pesos") return pesos(value);
  return formato === "porcentaje" ? percentage(value) : value;
};

const statusMessage: Record<Exclude<WgQuoteStatus, "vigente">, string> = {
  condiciones_cambiadas: "Cambiaron las condiciones. Pedí un presupuesto nuevo.",
  vencido: "El presupuesto venció. Revalidalo para continuar.",
};

const discountLabel = { producto: "Descuento", cupon: "Cupón", combo: "Combo mate + bombilla" };

export function WgQuoteReview({ quote, status, changes = [], accepted, onAccept, reservationEnabled = false }: {
  quote: WgQuote;
  status: WgQuoteStatus;
  changes?: WgQuoteChange[];
  accepted: boolean;
  onAccept: () => void;
  reservationEnabled?: boolean;
}) {
  const current = status === "vigente";
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4" aria-label="Presupuesto WG">
      <h3 className="font-semibold text-gray-900">Presupuesto de WeTECH</h3>
      <p className="text-xs text-gray-600">
        Factura {quote.factura} · {quote.medio === "transfer" ? "Transferencia" : "Pago online"} · Vence{" "}
        {new Date(quote.venceEn).toLocaleTimeString("es-AR")}
      </p>
      {!current && (
        <p role="alert" className="mt-3 rounded bg-amber-50 p-2 text-sm text-amber-900">{statusMessage[status]}</p>
      )}
      {changes.length > 0 && (
        <div role="alert" className="mt-3 rounded bg-amber-50 p-2 text-sm text-amber-900">
          <p className="font-medium">El presupuesto cambió. Revisalo antes de aceptarlo:</p>
          <ul>
            {changes.map((item) => (
              <li key={item.concepto}>
                {item.concepto}: {change(item, item.antes)} → {change(item, item.ahora)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul className={`mt-3 space-y-3 text-sm ${current ? "" : "opacity-50"}`}>
        {quote.lineas.map((line) => (
          <li key={`${line.sku}-${line.descuentoOrigen}`} className="flex justify-between gap-3">
            <span className="min-w-0">
              <span className="block break-words">{line.descripcion ?? line.sku} × {line.cantidad}</span>
              <span className="block text-xs text-gray-600">
                {pesos(line.precioUnitarioFinalPesos)} c/u ·{" "}
                {quote.factura === "X" ? "precio final" : line.alicuota === null ? "IVA incluido; alícuota no informada" : `IVA ${percentage(line.alicuota)} incluido`}
                {line.descuentoOrigen !== "ninguno" &&
                  ` · ${discountLabel[line.descuentoOrigen]} ${percentage(line.descuentoPorcentaje)}`}
                {line.cotizacionDolar && ` · Dólar ${pesos(line.cotizacionDolar)}`}
                {" · "}{weight(line.pesoNetoUnitarioMiligramos)}
              </span>
            </span>
            <span className="shrink-0">{cents(line.subtotalCentavos)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-3 border-t pt-2">
          <span>
            {quote.pesoTotalMiligramos === null ? "Peso conocido" : "Peso total"}
            {quote.pesoTotalMiligramos === null && (
              <span className="block text-xs text-gray-600">
                Hay productos sin peso determinable. No suman para el envío gratis.
              </span>
            )}
          </span>
          <span className="shrink-0">{weight(quote.pesoConocidoMiligramos)}</span>
        </li>
        <li className="flex justify-between gap-3">
          <span>
            {quote.entrega ? `Envío a ${quote.entrega.textoConfirmable} (${quote.entrega.kilometrosTarifarios} km)` : "Retiro en el local"}
            {quote.envio.gratuitoPorPeso && (
              <span className="block text-xs text-gray-600">Gratis desde 10 kg. Tarifa: {cents(quote.envio.tarifaBaseCentavos)}</span>
            )}
          </span>
          <span className="shrink-0">{cents(quote.envio.costoCentavos)}</span>
        </li>
        <li className="flex justify-between gap-3 border-t pt-2 font-semibold"><span>Total</span><span>{cents(quote.totalCentavos)}</span></li>
      </ul>
      <button type="button" onClick={onAccept} disabled={accepted || !current} className="mt-4 rounded bg-yellow-400 px-4 py-2 font-medium disabled:opacity-60">
        {accepted ? "Presupuesto aceptado" : "Aceptar presupuesto"}
      </button>
      <p className="mt-2 text-xs text-gray-600">{reservationEnabled ? "Aceptar el presupuesto permite confirmar una reserva en WG PRUEBA. La transferencia sigue pendiente." : "La compra WG permanece deshabilitada hasta validar la reserva real."}</p>
    </section>
  );
}
