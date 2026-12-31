import {
  assertWgQuote,
  buildWgQuoteRequestFingerprint,
  normalizeWgQuoteRequest,
  type WgQuote,
  type WgQuoteRequest,
} from "./wgQuote";

/**
 * Recorrido de ensayo WG: presupuesto V3 -> intento V4 -> reserva.
 * Sin dependencias de React ni del checkout NG. Nunca prepara ni ejecuta pagos.
 */

export type WgCustomer = {
  razonSocial?: string;
  apellido?: string;
  nombres?: string;
  condicionIva?: "CF" | "RM" | "RI" | "EX" | "NC";
  email?: string;
  telefono?: string;
  domicilio?: string;
  localidad?: string;
  provincia?: string;
};

/** Contacto escrito por la persona: queda en el pedido de la tienda, no en la ficha WG. */
export type WgContact = { nombre?: string; email?: string; telefono?: string };

/** Cuerpo de POST /checkout-wg/v1/intentos (SolicitudIntentoPresupuestoWg). */
export type WgIntentRequest = {
  version: 2;
  cotizacionId: string;
  solicitud: WgQuoteRequest;
  cliente: WgCustomer;
  contacto?: WgContact;
};

export const WG_INTENT_STATES = [
  "COTIZADO",
  "RESERVANDO",
  "RESERVA_INCIERTA",
  "RESERVADO",
  "RESERVA_RECHAZADA",
  "VENCIDO",
  "INICIANDO_PAGO",
  "PAGO_INCIERTO",
  "PAGO_PREPARADO",
  "REVISION",
] as const;
export type WgIntentState = (typeof WG_INTENT_STATES)[number];

/** EstadoReservaCheckoutWg + pedidoId, tal como lo devuelve V4. */
export type WgReservationView = {
  version: 2;
  intentoId: string;
  externalId: string;
  estado: WgIntentState;
  totalCentavos: string;
  reserva: { confirmada: boolean; venceEn: string | null };
  error: { codigo: string; http?: number } | null;
  compraHabilitada: false;
  puedeCobrar: false;
  pedidoId?: number | string | null;
  /** Lo que informa WG despues de reservar; manda sobre el reloj de la reserva. */
  /** Solo pago online. Sin url no hay nada para pagar todavia (o ya no). */
  pagoOnline?: { url: string | null; venceEn: string | null };
  seguimiento?: { estado: "PENDIENTE" | "PAGADO" | "CANCELADO" | "REVISION"; comprobante: string | null };
};

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function assertWgReservationView(value: unknown): asserts value is WgReservationView {
  const view = value as Partial<WgReservationView> | null;
  if (
    !view ||
    view.version !== 2 ||
    typeof view.intentoId !== "string" ||
    !view.intentoId ||
    typeof view.externalId !== "string" ||
    !WG_INTENT_STATES.includes(view.estado as WgIntentState) ||
    !/^\d+$/.test(view.totalCentavos ?? "") ||
    !view.reserva ||
    typeof view.reserva.confirmada !== "boolean" ||
    (view.reserva.venceEn !== null && !Number.isFinite(Date.parse(view.reserva.venceEn ?? ""))) ||
    view.reserva.confirmada !== (view.estado === "RESERVADO") ||
    (typeof view.pagoOnline?.url === "string" && !view.pagoOnline.url.startsWith("https://"))
  ) {
    throw new Error("Respuesta de reserva WG invalida");
  }
  // El ensayo nunca debe recibir una reserva que habilite cobros.
  if (view.compraHabilitada !== false || view.puedeCobrar !== false) {
    throw new Error("V4 no puede habilitar cobros en el ensayo WG");
  }
}

/** Mismo patron que exige el backend: /^[A-Za-z0-9._:-]{16,128}$/. */
export const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{16,128}$/;

export function createIdempotencyKey(
  random: () => string = () => globalThis.crypto.randomUUID()
): string {
  const key = `wg-ensayo:${random()}`;
  if (!IDEMPOTENCY_KEY.test(key)) throw new Error("Clave de idempotencia invalida");
  return key;
}

export function buildWgIntentRequest(
  quote: WgQuote,
  quotedRequest: WgQuoteRequest,
  cliente: WgCustomer,
  contacto: WgContact = {}
): WgIntentRequest {
  if (!UUID.test(quote.cotizacionId)) throw new Error("Identificador de presupuesto invalido");
  if (Object.keys(cliente).some((field) => ![
    "razonSocial", "apellido", "nombres", "condicionIva", "email", "telefono",
    "domicilio", "localidad", "provincia",
  ].includes(field))) throw new Error("Campo de cliente no admitido");
  const clean: WgCustomer = {};
  for (const [field, value] of Object.entries(cliente) as [keyof WgCustomer, string | undefined][]) {
    const text = value?.replace(/[\r\n\t]+/g, " ").trim();
    if (text) Object.assign(clean, { [field]: text.slice(0, 200) });
  }
  // Sin nombre puede ser un cliente existente. Solo WG, consultado por el
  // backend, decide si existe; ningun indicador del browser lo acredita.
  if ((clean.razonSocial || clean.apellido || clean.nombres) &&
      !clean.razonSocial && !(clean.apellido && clean.nombres)) {
    throw new Error("Falta el nombre y apellido o la razon social del cliente");
  }
  // Un dato enmascarado o vacio no se envia.
  const contact = Object.fromEntries((['nombre', 'email', 'telefono'] as const)
    .map((field) => [field, contacto[field]?.replace(/[\r\n\t]+/g, ' ').trim()] as const)
    .filter(([, value]) => value && !value.includes('*'))) as WgContact;
  return {
    version: 2,
    cotizacionId: quote.cotizacionId,
    // Exactamente lo cotizado: si difiere, V4 rechaza la confirmacion.
    // Sin claves undefined: el cuerpo en memoria es identico al persistido.
    solicitud: JSON.parse(JSON.stringify(normalizeWgQuoteRequest(quotedRequest))) as WgQuoteRequest,
    cliente: clean,
    ...(Object.keys(contact).length ? { contacto: contact } : {}),
  };
}

/* ---------------------------- Persistencia ---------------------------- */

export type WgStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const WG_PENDING_STORAGE_KEY = "wetech.wg-ensayo.intento.v1";

/**
 * Se guarda ANTES de enviar la confirmacion. Con la misma clave y el mismo
 * cuerpo, V4 devuelve el intento ya creado en lugar de crear otro.
 */
export type WgPendingIntent = {
  version: 1;
  key: string;
  body: WgIntentRequest;
  quote: WgQuote;
  savedAt: string;
  intentoId: string | null;
  lastView: WgReservationView | null;
  /** Solo consulta: no reconstruir ni reenviar un presupuesto monetario antiguo. */
  revisionPrecio?: true;
};

export function savePendingIntent(storage: WgStorage, pending: WgPendingIntent) {
  storage.setItem(WG_PENDING_STORAGE_KEY, JSON.stringify(pending));
}

export function clearPendingIntent(storage: WgStorage) {
  storage.removeItem(WG_PENDING_STORAGE_KEY);
}

export function loadPendingIntent(storage: WgStorage): WgPendingIntent | null {
  const raw = storage.getItem(WG_PENDING_STORAGE_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as WgPendingIntent;
    if (
      value?.version !== 1 ||
      !IDEMPOTENCY_KEY.test(value.key) ||
      value.body?.version !== 2 ||
      value.body.cotizacionId !== value.quote?.cotizacionId ||
      (value.intentoId !== null && typeof value.intentoId !== "string")
    ) {
      throw new Error("invalido");
    }
    try {
      assertWgQuote(value.quote);
    } catch (error) {
      const historical = value.quote;
      if (!historical || historical.moneda !== "PES" || !/^\d+$/.test(historical.totalCentavos) ||
          !Array.isArray(historical.lineas) || !historical.lineas.length ||
          !historical.lineas.some(line => line.ivaIncluidoOrigen === undefined)) throw error;
      // Conservar referencia y clave de un intento recuperable, sin darle validez monetaria.
      value.revisionPrecio = true;
    }
    if (value.lastView) assertWgReservationView(value.lastView);
    return value;
  } catch {
    // Un registro ilegible no puede reutilizarse con seguridad.
    clearPendingIntent(storage);
    return null;
  }
}

/* ------------------------------- Errores ------------------------------ */

export type WgApiError = Error & {
  status?: number;
  code?: string;
  /** `details` del backend, ya validado por el cliente HTTP. */
  details?: { intentoId?: string };
  network?: boolean;
  /** La respuesta llego pero no respeta el contrato. */
  contract?: boolean;
};

export type WgErrorKind =
  | "incierto" // sin respuesta o 5xx: reintentar con la MISMA clave
  | "cerrado" // V4 apagado o reservas deshabilitadas
  | "vencida" // la cotizacion vencio antes de crear el intento
  | "modificada" // precio, stock o solicitud cambiaron: nuevo presupuesto
  | "ya_utilizada" // el presupuesto ya tiene un intento (sin id recuperable)
  | "recuperable" // el presupuesto ya tiene un intento de esta sesion: se adopta
  | "clave_conflicto" // la clave se uso con otro cuerpo
  | "conflicto" // transicion no permitida: refrescar el estado
  | "limite" // laboratorio: ya se uso la unica reserva autorizada
  | "revision" // reserva hecha pero el pedido local requiere revision
  | "configuracion" // backend WG mal configurado o limite no verificable
  | "invalida" // 400/422: V4 no creo nada
  | "sesion" // contexto de tienda perdido o vencido
  | "no_encontrado"
  | "contrato"; // la respuesta no respeta el contrato

export type WgFlowError = {
  kind: WgErrorKind;
  message: string;
  /** Si la clave guardada sigue siendo valida para reintentar. */
  keepKey: boolean;
  /** Intento existente que V4 informa en `details.intentoId`. */
  intentoId?: string;
  /** Motivos que la tienda distingue: ficha del cliente y stock. */
  code?: string;
};

const messages: Record<WgErrorKind, string> = {
  incierto:
    "No sabemos si la confirmación llegó. Reintentá: se reutiliza la misma clave y no se crea una reserva duplicada.",
  cerrado: "El recorrido de reservas WG está cerrado en este backend.",
  vencida: "El presupuesto venció antes de confirmarse. Pedí uno nuevo.",
  modificada: "El presupuesto cambió (precio, stock o datos). Pedí uno nuevo.",
  ya_utilizada: "Este presupuesto ya tiene un intento de compra. Pedí un presupuesto nuevo.",
  recuperable: "Este presupuesto ya tenía un intento de compra: se recupera ese intento.",
  clave_conflicto: "La clave de confirmación ya se usó con otros datos. Pedí un presupuesto nuevo.",
  conflicto: "El estado cambió mientras se operaba. Actualizá el estado.",
  limite: "Ya se usó la única reserva autorizada para este ensayo. No se envió nada a WG.",
  revision: "La reserva existe pero el pedido local requiere revisión manual. Conservá el intento.",
  configuracion: "El backend no pudo verificar su configuración WG. No se envió la reserva; reintentá más tarde.",
  invalida: "Los datos fueron rechazados por el backend.",
  sesion: "Se perdió la sesión de compra. Recargá la página; la clave guardada se conserva.",
  no_encontrado: "El intento no está disponible para esta sesión de compra.",
  contrato: "La respuesta del backend no respeta el contrato WG.",
};

/** Codigos estables de V3/V4 (backend: checkout-wg.errores.ts). */
const BY_CODE: Record<string, WgErrorKind> = {
  COMPRA_WG_DESHABILITADA: "cerrado",
  RECORRIDO_WG_CERRADO: "cerrado",
  COTIZACION_VENCIDA: "vencida",
  COTIZACION_MODIFICADA: "modificada",
  COTIZACION_YA_UTILIZADA: "ya_utilizada",
  CLAVE_INTENTO_REUTILIZADA: "clave_conflicto",
  TRANSICION_NO_PERMITIDA: "conflicto",
  RELOJ_BACK_NO_VERIFICABLE: "conflicto",
  RESERVA_LAB_LIMITE_ALCANZADO: "limite",
  RESERVA_LAB_NO_VERIFICABLE: "configuracion",
  WG_IDENTIDAD_NO_VERIFICADA: "configuracion",
  WG_RESERVA_NO_AUTORIZADA: "configuracion",
  WG_CONSULTA_NO_AUTORIZADA: "configuracion",
  ERR_CONTEXTO_NO_CONFIGURADO: "configuracion",
  PEDIDO_LOCAL_SIN_VINCULO: "revision",
  PEDIDO_LOCAL_NO_VERIFICABLE: "revision",
  INTENTO_NO_RESERVABLE: "invalida",
  EXTERNAL_ID_PREPARADO_INVALIDO: "invalida",
  EXTERNAL_ID_PREPARADO_NO_COINCIDE: "invalida",
  CLAVE_INTENTO_INVALIDA: "invalida",
  SOLICITUD_INTENTO_INVALIDA: "invalida",
  PRESUPUESTO_NO_RESERVABLE: "invalida",
  IVA_INCLUSION_NO_DETERMINABLE: "contrato",
  ALICUOTA_NO_DETERMINABLE: "contrato",
  AMBITO_REQUERIDO: "sesion",
  INTENTO_NO_DISPONIBLE: "no_encontrado",
  COTIZACION_NO_DISPONIBLE: "no_encontrado",
  DISTANCIA_NO_VERIFICABLE: "configuracion",
  ENVIO_TARIFA_NO_DISPONIBLE: "configuracion",
  CUPON_NO_VERIFICABLE: "configuracion",
};

const KEEP_KEY: WgErrorKind[] = [
  "incierto",
  "cerrado",
  "conflicto",
  "recuperable",
  "revision",
  "configuracion",
  "sesion",
  "no_encontrado",
  "contrato",
];

/** Por estado HTTP cuando el codigo es desconocido. Nunca por el texto. */
function kindByStatus(status: number): WgErrorKind {
  if (status === 409) return "conflicto";
  if (status === 400 || status === 422) return "invalida";
  if (status === 401 || status === 403) return "sesion";
  if (status === 404) return "no_encontrado";
  return "incierto"; // 5xx y otros: no prueban que V4 no haya actuado
}

export function classifyWgError(error: unknown): WgFlowError {
  const err = error as WgApiError;
  const intentoId = typeof err?.details?.intentoId === "string" ? err.details.intentoId : undefined;
  const kind = ((): WgErrorKind => {
    if (err?.contract) return "contrato";
    // Sin estado HTTP no hay prueba de que V4 no haya recibido la confirmacion.
    if (err?.network || typeof err?.status !== "number") return "incierto";
    // Codigo conocido manda; si falta o es desconocido, solo el estado HTTP.
    const kind = (err.code && BY_CODE[err.code]) || kindByStatus(err.status);
    if (kind === "ya_utilizada" && intentoId) return "recuperable";
    return kind;
  })();
  const detail = typeof err?.message === "string" ? err.message : "";
  // El texto solo se muestra como ayuda; nunca decide la clasificacion.
  const extra = kind === "invalida" && detail ? ` (${detail})` : "";
  return {
    kind,
    message: messages[kind] + extra,
    keepKey: KEEP_KEY.includes(kind),
    ...(intentoId && ["recuperable", "revision"].includes(kind) ? { intentoId } : {}),
    ...(["invalida", "configuracion"].includes(kind) && err.code && /^(CLIENTE_|COUPON_|CUPON_|ENVIO_|DIRECCION_|DISTANCIA_|SKU_NO_COTIZABLE$)/.test(err.code) ? { code: err.code } : {}),
  };
}

/* ------------------------- Presentacion de estado ----------------------- */

export type WgStateInfo = {
  label: string;
  tone: "ok" | "progreso" | "alerta" | "error";
  /** Accion siguiente que admite V4 para este estado. */
  action: "ninguna" | "reintentar" | "conciliar" | "nuevo_presupuesto";
  final: boolean;
};

export const WG_STATE_INFO: Record<WgIntentState, WgStateInfo> = {
  COTIZADO: { label: "Cotizado, sin reservar", tone: "alerta", action: "reintentar", final: false },
  RESERVANDO: { label: "Reservando en WG", tone: "progreso", action: "conciliar", final: false },
  RESERVA_INCIERTA: { label: "Reserva incierta: conciliar", tone: "alerta", action: "conciliar", final: false },
  RESERVADO: { label: "Reservado", tone: "ok", action: "ninguna", final: true },
  RESERVA_RECHAZADA: { label: "Reserva rechazada (sin stock)", tone: "error", action: "nuevo_presupuesto", final: true },
  VENCIDO: { label: "Reserva vencida", tone: "error", action: "nuevo_presupuesto", final: true },
  INICIANDO_PAGO: { label: "Pago fuera del ensayo", tone: "alerta", action: "ninguna", final: true },
  PAGO_INCIERTO: { label: "Pago fuera del ensayo", tone: "alerta", action: "ninguna", final: true },
  PAGO_PREPARADO: { label: "Pago fuera del ensayo", tone: "alerta", action: "ninguna", final: true },
  REVISION: { label: "En revisión manual", tone: "error", action: "ninguna", final: true },
};

/** Mientras falte el pago, la pagina del pedido vuelve a preguntar. */
export const awaitingWgPayment = (view: WgReservationView | null): boolean =>
  !!view &&
  (view.estado === "RESERVADO" || view.estado === "VENCIDO" ||
    // Con pago online el pedido sigue abierto aunque el link haya vencido.
    (!!view.pagoOnline && view.pedidoId != null)) &&
  (!view.seguimiento || view.seguimiento.estado === "PENDIENTE");

/** Segundos restantes; negativo si ya vencio. */
export const secondsLeft = (iso: string, now: Date) =>
  Math.floor((Date.parse(iso) - now.getTime()) / 1000);

/** Margen para no enviar una cotizacion que vencera en transito. */
export const CONFIRM_MARGIN_MS = 1500;

export const quoteConfirmable = (quote: WgQuote, now: Date) =>
  Date.parse(quote.venceEn) - now.getTime() > CONFIRM_MARGIN_MS;

/* ------------------------------ Controlador ----------------------------- */

export type WgReservationApi = {
  quote(request: WgQuoteRequest): Promise<WgQuote>;
  confirm(key: string, body: WgIntentRequest): Promise<WgReservationView>;
  get(intentoId: string): Promise<WgReservationView>;
  reconcile(intentoId: string): Promise<WgReservationView>;
};

export type WgBusy = null | "cotizando" | "confirmando" | "consultando" | "conciliando";

export type WgFlowState = {
  quote: WgQuote | null;
  quotedRequest: WgQuoteRequest | null;
  pending: WgPendingIntent | null;
  view: WgReservationView | null;
  busy: WgBusy;
  error: WgFlowError | null;
  /** El total reservado no coincide con el cotizado. */
  totalMismatch: boolean;
};

/**
 * Orquesta V3 -> V4 sin React. Una sola operacion a la vez: un doble clic
 * recibe la misma promesa en curso y nunca genera un segundo POST.
 */
export class WgCheckoutFlow {
  private state: WgFlowState;
  private inFlight: Promise<void> | null = null;
  private listeners = new Set<(state: WgFlowState) => void>();

  constructor(
    private readonly api: WgReservationApi,
    private readonly storage: WgStorage,
    private readonly clock: () => Date = () => new Date(),
    private readonly newKey: () => string = () => createIdempotencyKey()
  ) {
    const pending = loadPendingIntent(storage);
    this.state = {
      quote: pending?.quote ?? null,
      quotedRequest: pending?.body.solicitud ?? null,
      pending,
      view: pending?.lastView ?? null,
      busy: null,
      error: null,
      totalMismatch: false,
    };
    if (pending?.lastView) this.state.totalMismatch = pending.lastView.totalCentavos !== pending.quote.totalCentavos;
  }

  getState = (): WgFlowState => this.state;

  subscribe = (listener: (state: WgFlowState) => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(patch: Partial<WgFlowState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }

  private exclusive(busy: Exclude<WgBusy, null>, work: () => Promise<void>): Promise<void> {
    if (this.inFlight) return this.inFlight;
    this.set({ busy, error: null });
    this.inFlight = work()
      .catch((error) => this.fail(error))
      .finally(() => {
        this.inFlight = null;
        this.set({ busy: null });
      });
    return this.inFlight;
  }

  private fail(error: unknown) {
    const classified = classifyWgError(error);
    const { pending } = this.state;
    if (pending && !classified.keepKey) {
      clearPendingIntent(this.storage);
      this.set({ pending: null, error: classified });
      return;
    }
    this.set({ error: classified });
  }

  /** Un intento ya registrado bloquea pedir otro presupuesto hasta descartarlo. */
  get locked() {
    return this.state.pending !== null;
  }

  requestQuote(request: WgQuoteRequest): Promise<void> {
    if (this.locked) {
      this.set({ error: { kind: "conflicto", message: "Hay una confirmación guardada. Recuperala o descartala primero.", keepKey: true } });
      return Promise.resolve();
    }
    return this.exclusive("cotizando", async () => {
      this.set({ quote: null, quotedRequest: null, view: null, totalMismatch: false });
      const quote = await this.api.quote(request);
      this.set({ quote, quotedRequest: normalizeWgQuoteRequest(request) });
    });
  }

  /** Cotizacion vigente para la solicitud actual del formulario. */
  quoteMatches(current: WgQuoteRequest | null) {
    const { quotedRequest } = this.state;
    return (
      !!current &&
      !!quotedRequest &&
      buildWgQuoteRequestFingerprint(current) === buildWgQuoteRequestFingerprint(quotedRequest)
    );
  }

  confirm(cliente: WgCustomer, contacto?: WgContact): Promise<void> {
    if (this.inFlight) return this.inFlight;
    const { quote, quotedRequest, pending } = this.state;
    if (pending) return this.retryConfirm();
    if (!quote || !quotedRequest) return Promise.resolve();
    if (!quoteConfirmable(quote, this.clock())) {
      this.set({ error: { kind: "vencida", message: messages.vencida, keepKey: false } });
      return Promise.resolve();
    }
    let body: WgIntentRequest;
    try {
      body = buildWgIntentRequest(quote, quotedRequest, cliente, contacto);
    } catch (error) {
      this.set({ error: { kind: "invalida", message: (error as Error).message, keepKey: false } });
      return Promise.resolve();
    }
    const next: WgPendingIntent = {
      version: 1,
      key: this.newKey(),
      body,
      quote,
      savedAt: this.clock().toISOString(),
      intentoId: null,
      lastView: null,
    };
    // Persistir antes del POST: si la respuesta se pierde, la clave sobrevive.
    savePendingIntent(this.storage, next);
    this.set({ pending: next });
    return this.exclusive("confirmando", () => this.send(next));
  }

  /** Reenvia la MISMA clave y el MISMO cuerpo: V4 responde con el intento existente. */
  retryConfirm(): Promise<void> {
    const { pending } = this.state;
    if (!pending) return Promise.resolve();
    if (pending.revisionPrecio) return this.blockHistoricalPrice();
    return this.exclusive("confirmando", () => this.send(pending));
  }

  private async send(pending: WgPendingIntent) {
    let view: WgReservationView;
    try {
      view = await this.api.confirm(pending.key, pending.body);
    } catch (error) {
      // V4 informa un intento existente de esta sesion: se adopta y se consulta.
      // Nunca se reenvia la confirmacion ni se crea otro presupuesto.
      const { kind, intentoId } = classifyWgError(error);
      if (!intentoId) throw error;
      if (pending.intentoId && pending.intentoId !== intentoId) {
        throw Object.assign(new Error("V4 informo otro intento para este presupuesto"), { contract: true });
      }
      this.adopt(intentoId);
      if (kind !== "recuperable") throw error;
      view = await this.api.get(intentoId);
    }
    this.record(view);
  }

  private adopt(intentoId: string) {
    const pending = this.state.pending;
    if (!pending || pending.intentoId === intentoId) return;
    const updated: WgPendingIntent = { ...pending, intentoId };
    savePendingIntent(this.storage, updated);
    this.set({ pending: updated });
  }

  refresh(): Promise<void> {
    const id = this.state.pending?.intentoId;
    if (!id) return Promise.resolve();
    return this.exclusive("consultando", async () => this.record(await this.api.get(id)));
  }

  reconcile(): Promise<void> {
    if (this.state.pending?.revisionPrecio) return this.blockHistoricalPrice();
    const id = this.state.pending?.intentoId;
    if (!id) return Promise.resolve();
    return this.exclusive("conciliando", async () => this.record(await this.api.reconcile(id)));
  }

  /** Abandona el intento local. No cancela nada en V4 ni en WG. */
  discard() {
    if (this.inFlight) return;
    if (this.state.pending?.revisionPrecio) { void this.blockHistoricalPrice(); return; }
    clearPendingIntent(this.storage);
    this.set({ pending: null, view: null, quote: null, quotedRequest: null, error: null, totalMismatch: false });
  }

  /** Recupera tras una recarga: consulta si hay intento, o deja listo el reintento. */
  resume(): Promise<void> {
    const { pending } = this.state;
    if (!pending) return Promise.resolve();
    return pending.intentoId ? this.refresh() : Promise.resolve();
  }

  private blockHistoricalPrice(): Promise<void> {
    this.set({ error: { kind: "contrato", message: "Presupuesto anterior a la corrección de IVA: conservar la clave y consultar el intento; requiere revisión manual.", keepKey: true } });
    return Promise.resolve();
  }

  private record(view: WgReservationView) {
    const pending = this.state.pending;
    if (!pending) return;
    try {
      assertWgReservationView(view);
      if (pending.intentoId && pending.intentoId !== view.intentoId) {
        throw new Error("Respuesta de reserva WG invalida: otro intento");
      }
    } catch (error) {
      throw Object.assign(error as Error, { contract: true });
    }
    const updated: WgPendingIntent = { ...pending, intentoId: view.intentoId, lastView: view };
    savePendingIntent(this.storage, updated);
    this.set({
      pending: updated,
      view,
      totalMismatch: view.totalCentavos !== pending.quote.totalCentavos,
    });
  }
}

export const formatCentavos = (value: string) => {
  const amount = BigInt(value);
  const integer = (amount / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `$ ${integer},${String(amount % 100n).padStart(2, "0")}`;
};
