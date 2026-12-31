export type WgInvoiceType = "X" | "A" | "B";
export type WgPaymentMethod = "online" | "transfer";

export type WgShippingAddress = {
  calle: string;
  numero: string | null;
  sinNumero: boolean;
  localidad: string;
  departamento: string;
  provincia: string;
  pais: string;
  codigoPostal: string | null;
  referencia?: string;
};

export type WgQuoteRequest = {
  version: 1;
  productos: { sku: string; cantidad: number }[];
  medio: WgPaymentMethod;
  factura: WgInvoiceType;
  documento: { tipo: "CUIT" | "DNI"; numero: string };
  codigoCupon?: string;
  entrega:
    | { modo: "pickup" }
    | {
        modo: "shipping";
        direccion: WgShippingAddress;
        pin: { latitud: string; longitud: string };
        revision: number;
      };
};

export type WgQuote = {
  contrato: "WG_COTIZACION_V1";
  version: 1;
  cotizacionId: string;
  huellaSolicitud: string;
  emitidaEn: string;
  venceEn: string;
  compraHabilitada: false;
  lista: "MINORISTA";
  factura: WgInvoiceType;
  medio: WgPaymentMethod;
  moneda: "PES";
  lineas: Array<{
    /** SKU exacto de WG: puede conservar espacios en los extremos. */
    sku: string;
    descripcion: string | null;
    cantidad: number;
    monedaOrigen: "PES" | "DOL";
    precioMinoristaOrigen: string;
    cotizacionDolar: string | null;
    precioUnitarioPesos: string;
    /** La inclusión viene explícita de la API; no se deduce del nombre de lista. */
    ivaIncluidoOrigen: boolean;
    precioUnitarioFinalPesos: string;
    alicuota: string | null;
    descuentoPorcentaje: string;
    descuentoOrigen: "ninguno" | "producto" | "cupon" | "combo";
    pesoEstado: "DETERMINADO" | "PESO_NO_DETERMINABLE";
    pesoNetoUnitarioMiligramos: string | null;
    subtotalCentavos: string;
  }>;
  entrega: null | {
    revision: number;
    direccion: WgShippingAddress;
    textoConfirmable: string;
    pin: { latitud: string; longitud: string };
    distanciaMetros: string;
    kilometrosTarifarios: number;
    /** Zona del punto segun el mapa del servidor. */
    zona?: { provincia: string; departamento: string };
  };
  pesoTotalMiligramos: string | null;
  pesoConocidoMiligramos: string;
  envio: {
    tarifaBaseCentavos: string;
    bonificacionCentavos: string;
    costoCentavos: string;
    costo: string;
    gratuitoPorPeso: boolean;
  };
  /** Ausentes en presupuestos guardados antes de conectar cupones. */
  cupon?: null | {
    codigo: string;
    porcentaje: string;
    /** SIN_EFECTO: ya habia un descuento igual o mejor; el cupon no se usa. */
    aplicacion: "TOTAL" | "PARCIAL" | "SIN_EFECTO";
    descuentoCentavos: string;
  };
  subtotalListaCentavos?: string;
  subtotalProductosCentavos: string;
  totalCentavos: string;
  contratoWg: {
    items: { item: string; cantidad: number; precio: string; ajuste: number }[];
    /** Descuento general; con el, los renglones van sin ajuste. */
    descuento?: { porcentaje: number; cupon: string | null };
    envio: { costo: string };
  };
};

export type AcceptedWgQuote = {
  quote: WgQuote;
  requestFingerprint: string;
  acceptedAt: string;
};

const clean = (value: string) => value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();

export const normalizeWgQuoteRequest = (
  request: WgQuoteRequest
): WgQuoteRequest => ({
  ...request,
  productos: [...request.productos]
    .map((product) => ({ sku: product.sku.trim(), cantidad: product.cantidad }))
    .sort((a, b) => a.sku.localeCompare(b.sku)),
  codigoCupon: request.codigoCupon?.trim().toUpperCase() || undefined,
  entrega:
    request.entrega.modo === "pickup"
      ? { modo: "pickup" }
      : {
          ...request.entrega,
          pin: {
            latitud: Number(request.entrega.pin.latitud).toString(),
            longitud: Number(request.entrega.pin.longitud).toString(),
          },
          direccion: {
            ...request.entrega.direccion,
            calle: clean(request.entrega.direccion.calle),
            numero: request.entrega.direccion.sinNumero
              ? null
              : clean(request.entrega.direccion.numero ?? ""),
            localidad: clean(request.entrega.direccion.localidad),
            departamento: clean(request.entrega.direccion.departamento),
            provincia: clean(request.entrega.direccion.provincia),
            pais: clean(request.entrega.direccion.pais).toUpperCase(),
            codigoPostal: request.entrega.direccion.codigoPostal
              ? clean(request.entrega.direccion.codigoPostal)
              : null,
            ...(request.entrega.direccion.referencia
              ? { referencia: clean(request.entrega.direccion.referencia) }
              : {}),
          },
        },
});

export const buildWgQuoteRequestFingerprint = (request: WgQuoteRequest): string =>
  JSON.stringify(normalizeWgQuoteRequest(request));

export const acceptWgQuote = (
  quote: WgQuote,
  request: WgQuoteRequest,
  now = new Date()
): AcceptedWgQuote => {
  assertWgQuote(quote);
  if (Date.parse(quote.venceEn) <= now.getTime()) {
    throw new Error("El presupuesto WG vencio");
  }
  const normalized = normalizeWgQuoteRequest(request);
  // Un combo puede dividir un SKU en dos renglones: se comparan las cantidades totales.
  const quantities = new Map<string, number>();
  for (const { sku, cantidad } of quote.lineas) {
    quantities.set(sku.trim(), (quantities.get(sku.trim()) ?? 0) + cantidad);
  }
  const quotedProducts = [...quantities]
    .map(([sku, cantidad]) => ({ sku, cantidad }))
    .sort((a, b) => a.sku.localeCompare(b.sku));
  const sameDelivery =
    normalized.entrega.modo === "pickup"
      ? quote.entrega === null
      : quote.entrega !== null &&
        quote.entrega.revision === normalized.entrega.revision &&
        JSON.stringify(quote.entrega.pin) === JSON.stringify(normalized.entrega.pin) &&
        JSON.stringify(quote.entrega.direccion) ===
          JSON.stringify(normalized.entrega.direccion);
  if (
    (quote.cupon && quote.cupon.codigo !== normalized.codigoCupon) ||
    quote.factura !== normalized.factura ||
    quote.medio !== normalized.medio ||
    JSON.stringify(quotedProducts) !== JSON.stringify(normalized.productos) ||
    !sameDelivery
  ) {
    throw new Error("El presupuesto WG no corresponde al checkout actual");
  }
  return {
    quote,
    requestFingerprint: buildWgQuoteRequestFingerprint(request),
    acceptedAt: now.toISOString(),
  };
};

export const currentAcceptedWgQuote = (
  accepted: AcceptedWgQuote | null,
  request: WgQuoteRequest,
  now = new Date()
): AcceptedWgQuote | null =>
  accepted &&
  accepted.requestFingerprint === buildWgQuoteRequestFingerprint(request) &&
  Date.parse(accepted.quote.venceEn) > now.getTime()
    ? accepted
    : null;

export type WgQuoteStatus = "vigente" | "condiciones_cambiadas" | "vencido";

/** Un presupuesto solo vale para las condiciones exactas con las que se pidio. */
export const wgQuoteStatus = (
  quote: WgQuote,
  quotedRequest: WgQuoteRequest,
  currentRequest: WgQuoteRequest | null,
  now = new Date()
): WgQuoteStatus => {
  if (
    !currentRequest ||
    buildWgQuoteRequestFingerprint(quotedRequest) !==
      buildWgQuoteRequestFingerprint(currentRequest)
  ) {
    return "condiciones_cambiadas";
  }
  return Date.parse(quote.venceEn) > now.getTime() ? "vigente" : "vencido";
};

export type WgQuoteChange = {
  concepto: string;
  antes: string | null;
  ahora: string | null;
  formato: "centavos" | "pesos" | "porcentaje" | "texto";
};

export function compareWgQuotes(previous: WgQuote, current: WgQuote): WgQuoteChange[] {
  const changes: WgQuoteChange[] = [];
  const add = (
    concepto: string,
    antes: string | null,
    ahora: string | null,
    formato: WgQuoteChange["formato"]
  ) => {
    if (antes !== ahora) changes.push({ concepto, antes, ahora, formato });
  };
  const bySku = (quote: WgQuote) =>
    new Map(
      quote.lineas.map((line) => [
        line.sku.trim() + (line.descuentoOrigen === "combo" ? " (combo)" : ""),
        line,
      ])
    );
  const before = bySku(previous);
  const after = bySku(current);
  for (const sku of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(sku);
    const line = after.get(sku);
    add(`${sku}: cantidad`, old ? String(old.cantidad) : null, line ? String(line.cantidad) : null, "texto");
    add(`${sku}: precio unitario final`, old?.precioUnitarioFinalPesos ?? null, line?.precioUnitarioFinalPesos ?? null, "pesos");
    add(`${sku}: IVA`, old?.alicuota ?? null, line?.alicuota ?? null, "porcentaje");
    add(`${sku}: inclusión de IVA en origen`, old ? String(old.ivaIncluidoOrigen) : null, line ? String(line.ivaIncluidoOrigen) : null, "texto");
    add(`${sku}: descuento`, old?.descuentoPorcentaje ?? null, line?.descuentoPorcentaje ?? null, "porcentaje");
    add(`${sku}: subtotal`, old?.subtotalCentavos ?? null, line?.subtotalCentavos ?? null, "centavos");
  }
  add("Distancia (m)", previous.entrega?.distanciaMetros ?? null, current.entrega?.distanciaMetros ?? null, "texto");
  add("Envío", previous.envio.costoCentavos, current.envio.costoCentavos, "centavos");
  add("Total", previous.totalCentavos, current.totalCentavos, "centavos");
  return changes;
}

/** Decimal textual a entero escalado, sin pasar por number. */
const units = (value: unknown, scale: number): bigint => {
  const match = typeof value === "string" ? /^(\d+)(?:\.(\d+))?$/.exec(value) : null;
  if (!match || (match[2]?.length ?? 0) > scale) throw new Error("Importe WG invalido");
  return BigInt(match[1] + (match[2] ?? "").padEnd(scale, "0"));
};

export function assertWgQuote(value: unknown): asserts value is WgQuote {
  const quote = value as Partial<WgQuote>;
  if (
    !quote ||
    quote.contrato !== "WG_COTIZACION_V1" ||
    quote.version !== 1 ||
    quote.compraHabilitada !== false ||
    quote.lista !== "MINORISTA" ||
    quote.moneda !== "PES" ||
    !/^[a-f0-9]{64}$/.test(quote.huellaSolicitud ?? "") ||
    !Array.isArray(quote.lineas) ||
    !quote.envio ||
    !quote.contratoWg ||
    !Array.isArray(quote.contratoWg.items) ||
    quote.contratoWg.items.some((item) => /^ENV(?:-|$)/i.test(item.item)) ||
    !/^\d+$/.test(quote.totalCentavos ?? "") ||
    !/^\d+$/.test(quote.envio.tarifaBaseCentavos ?? "") ||
    !/^\d+$/.test(quote.envio.bonificacionCentavos ?? "") ||
    !/^\d+$/.test(quote.envio.costoCentavos ?? "")
  ) {
    throw new Error("Contrato de presupuesto WG invalido");
  }
  const lineTotal = quote.lineas.reduce((sum, line) => {
    if (!/^\d+$/.test(line.subtotalCentavos)) throw new Error("Renglon WG invalido");
    return sum + BigInt(line.subtotalCentavos);
  }, 0n);
  // Cada renglon debe poder recalcularse con lo que se le enviaria a WG.
  if (quote.contratoWg.items.length !== quote.lineas.length) {
    throw new Error("Los renglones enviados a WG no coinciden");
  }
  const { items, descuento } = quote.contratoWg;
  const general = descuento?.porcentaje ?? 0;
  if (!(general >= 0 && general <= 100) || (general > 0 && !descuento?.cupon)) {
    throw new Error("Descuento general WG invalido");
  }
  let listTotal = 0n;
  quote.lineas.forEach((line, index) => {
    const item = items[index];
    if (typeof line.ivaIncluidoOrigen !== "boolean") throw new Error("Inclusión de IVA WG no informada");
    const rate = line.alicuota === null ? null : units(line.alicuota, 2);
    if (rate !== null && rate > 10000n) throw new Error("Alícuota WG fuera de rango");
    if (!line.ivaIncluidoOrigen && rate === null) throw new Error("Precio neto WG sin alícuota");
    const sourcePrice = units(line.precioUnitarioPesos, 4);
    const expectedFinal = line.ivaIncluidoOrigen
      ? sourcePrice
      : (sourcePrice * (10000n + rate!) * 2n + 10000n) / 20000n;
    if (units(line.precioUnitarioFinalPesos, 4) !== expectedFinal) throw new Error("El precio final WG no respeta la inclusión de IVA");
    const discount = units(line.descuentoPorcentaje, 2);
    // WG aplicaria el general y el del renglon: nunca pueden viajar los dos.
    if (general > 0 && (line.descuentoOrigen !== "cupon" || Number(line.descuentoPorcentaje) !== general)) {
      throw new Error("El descuento general WG no representa todos los renglones");
    }
    const list = units(item.precio, 4) * BigInt(line.cantidad);
    listTotal += (list * 2n + 100n) / 200n;
    const scaled = list * (10000n - discount);
    if (
      item.item !== line.sku ||
      item.cantidad !== line.cantidad ||
      item.precio !== line.precioUnitarioFinalPesos ||
      item.ajuste !== (general > 0 ? 0 : 0 - Number(line.descuentoPorcentaje)) ||
      (scaled * 2n + 1000000n) / 2000000n !== BigInt(line.subtotalCentavos)
    ) {
      throw new Error("El renglon WG no coincide con su precio, IVA y descuento");
    }
  });
  if (quote.subtotalListaCentavos !== undefined && quote.subtotalListaCentavos !== listTotal.toString()) {
    throw new Error("El subtotal sin descuentos WG no coincide");
  }
  const known = quote.lineas.reduce((sum, line) => {
    if ((line.pesoEstado === "DETERMINADO") !== (line.pesoNetoUnitarioMiligramos !== null)) {
      throw new Error("El peso WG no coincide con su estado");
    }
    return sum + BigInt(line.pesoNetoUnitarioMiligramos ?? "0") * BigInt(line.cantidad);
  }, 0n);
  const complete = quote.lineas.every((line) => line.pesoEstado === "DETERMINADO");
  if (
    quote.pesoConocidoMiligramos !== known.toString() ||
    quote.pesoTotalMiligramos !== (complete ? known.toString() : null)
  ) {
    throw new Error("El peso WG no coincide con sus renglones");
  }
  if (
    quote.subtotalProductosCentavos !== lineTotal.toString() ||
    quote.contratoWg.envio?.costo !== quote.envio.costo ||
    units(quote.envio.costo, 2) !== BigInt(quote.envio.costoCentavos)
  ) {
    throw new Error("El subtotal o el envio WG no coinciden");
  }
  if (lineTotal + BigInt(quote.envio.costoCentavos) !== BigInt(quote.totalCentavos ?? "")) {
    throw new Error("El total WG no coincide con sus renglones");
  }
  if (
    BigInt(quote.envio.tarifaBaseCentavos) -
      BigInt(quote.envio.bonificacionCentavos) !==
    BigInt(quote.envio.costoCentavos)
  ) {
    throw new Error("La bonificacion de envio WG no coincide");
  }
}
