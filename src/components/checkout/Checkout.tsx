import { consumerFetch } from "../../utils/consumerRequest";
import React, { useCallback, useRef, useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Tag, AlertCircle, X, ChevronRight, ChevronLeft, Lock, CheckCircle } from "lucide-react";
import { useCart } from "../../context/CartContext";
import { Product, Coupon, type ShippingQuote } from "../../types";
import { CheckoutPersonal } from "./CheckoutPersonal";
import { CheckoutAdress } from "./CheckoutAdress";
import { ShippingInfoModal } from "./ShippingInfoModal";
import { StepIndicator } from "./StepIndicator";
import { WgStoreOrder } from "./WgStoreOrder";
import { WgStoreQuote } from "./WgStoreQuote";
import { useWgStoreCheckout } from "../../hooks/useWgStoreCheckout";
import { formatCentavos, type WgCustomer } from "../../utils/wgReservation";
import { buildWgQuoteRequestFingerprint, type WgQuote } from "../../utils/wgQuote";
import { fetchStorePurchases } from "../../services/api";
import { purchaseBlock } from "../../utils/storeStatus";
import { buildWgStoreRequest, isWgCart, isWgCartReady, isWgOnlinePaymentReady, isWgShippingReady, isWgCouponReady, buildWgDelivery, placeWgOrder, wgStoreMessage } from "../../utils/wgStore";
import CartModal from "../cart/CartModal";
import { CouponStatusModal } from "./CouponStatusModal";

import { buildCartOrderProducts, calculateCartPricing } from "../../utils/cartPricing";
import { getCouponPercentageForPaymentMethod, isCouponApplicableToProductCategory } from "../../utils/checkoutDiscount";
import {
  getVariantImage,
  getVariantInvoicePrice,
  getVariantPrice,
} from "../../utils/pricing";
import { formatPrice } from "../../utils/money";
import { calculateCheckoutLinePricing } from "../../utils/checkoutPricing";
import {
  buildOrderAmounts,
  hasValidOrderLineAmounts,
  hasValidShippingOrder,
} from "../../utils/orderPricing";
import {
  calculateInvoiceLine,
  requiresInvoice,
  round2,
} from "../../utils/invoice";
import type { FacturaTipo } from "../../utils/invoice";

import {
  ApiError,
  CouponValidationApiError,
  fetchClienteByCuit,
  isCouponValidationFailure,
  validateCoupon,
  verifyCoupon,
  type CouponValidationFailure,
  type CouponValidationSuccess,
} from "../../services/api";
import { fetchProducts } from "../../services/fetchProducts";
import {
  hasAtLeastTwoWords,
  formatCustomerNameForOrder,
  getDocumentType,
  isValidCuitCuil,
  normalizeCuitCuil,
  normalizePhoneDigits,
  splitPersonalNameFromRazonSocial,
  stripArgentinaMobilePrefix,
} from "../../utils/validation";
import { buildOrderAddressPayload, normalizeMapsUrl } from "../../utils/orderAddress";
import {
  buildShippingOrderPayloadFields,
  buildShippingAddressFingerprint,
  isShippingQuoteCurrent,
  resolveShippingDepartment,
  type PrefilledShippingAddress,
  type ShippingAddress,
  type ShippingPin,
} from "../../utils/shippingQuote";
import {
  clearStoredCoupon,
  getCouponCodeFromSearch,
  readStoredCoupon,
} from "../../utils/couponPrefill";
import { useSEO } from "../../hooks/useSEO";
import { useAuth } from "@clerk/react";
import { useEcommerceUser } from "../../context/EcommerceUserContext";
import { formatKg, getWholesaleCartState } from "../../utils/wholesalePricing";
import { useDeliverySchedule } from "../../hooks/useDeliverySchedule";
import {
  calculateDeliveryEstimate,
  getKnownShippingZone,
  getShippingZone,
  loadDeliverySchedule,
  scheduleCovers,
} from "../../utils/deliveryEstimate";
import { getCouponExpiryCopy } from "../../utils/couponPresentation";
import { isCartItemOutOfStock } from "../../utils/cartPurchase";
import {
  buildOrderContact,
  contactAfterLookup,
  emptyCheckoutContacts,
  emptyCheckoutCustomer,
  isCompleteContact,
  rejectedExistingContacts,
} from "../../utils/checkoutContact";

function useMediaQuery(query: string): boolean {
  const getMatches = () => {
    if (typeof window === "undefined" || !window.matchMedia) {
      return false;
    }

    return window.matchMedia(query).matches;
  };

  const [matches, setMatches] = useState(getMatches);

  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) {
      return;
    }

    const mediaQueryList = window.matchMedia(query);
    const listener = (event: MediaQueryListEvent) => setMatches(event.matches);

    setMatches(mediaQueryList.matches);

    if (mediaQueryList.addEventListener) {
      mediaQueryList.addEventListener("change", listener);
      return () => mediaQueryList.removeEventListener("change", listener);
    }

    mediaQueryList.addListener(listener);
    return () => mediaQueryList.removeListener(listener);
  }, [query]);

  return matches;
}

export default function Checkout() {
  const { getToken } = useAuth();
  const { isWholesale, denyWholesaleAccess } = useEcommerceUser();
  useSEO({
    title: "Checkout | WeTECH",
    description:
      "Finaliza tu compra en WeTECH de forma simple y segura. Confirma tus datos, envio y metodo de pago.",
    canonicalPath: "/checkout",
    noindex: true,
  });

  const [confirmedAddress, setConfirmedAddress] = useState<string | null>(null);
  const [prefilledShippingAddress, setPrefilledShippingAddress] = useState<PrefilledShippingAddress | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useMediaQuery("(max-width: 768px)"); // Detecta si es móvil
  const { items, syncCartWithProducts, clearCart } = useCart();
  const { flow: wgFlow, state: wgState } = useWgStoreCheckout();
  const wgMode = isWgCart(items);
  const wgReady = isWgCartReady(items);
  const wgOnline = isWgOnlinePaymentReady(items);
  const wgShipping = isWgShippingReady(items);
  const couponsEnabled = !wgMode || isWgCouponReady(items);
  // El presupuesto en pantalla es el que se acepta; vencerse no lo cambia.
  const [wgShownQuote, setWgShownQuote] = useState<WgQuote | null>(null);
  const [wgNotice, setWgNotice] = useState("");
  const [wgAskIva, setWgAskIva] = useState(false);
  // El telefono guardado llega enmascarado: el repartidor necesita uno completo.
  const [wgDeliveryPhone, setWgDeliveryPhone] = useState("");
  const [wgIva, setWgIva] = useState<WgCustomer["condicionIva"]>();
  const hasOutOfStockItems = items.some(isCartItemOutOfStock);
  const wholesale = getWholesaleCartState(items);
  const [shippingData, setShippingData] = useState<ShippingQuote | null>(null);
  const { schedule: deliverySchedule } = useDeliverySchedule();
  const [isReviewCartOpen, setIsReviewCartOpen] = useState(false);
  const [deliveryMethod, setDeliveryMethod] = useState<"pickup" | "shipping">(
    "pickup"
  );
  const [sameBillingAddress] = useState(true); // por defecto sí
  const [isLoading, setIsLoading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"online" | "transfer">("transfer");
  // TODO: Reactivar seleccion de facturacion en CheckoutPersonal cuando el flujo este listo.
  const [facturaTipo] = useState<FacturaTipo>("none");
  const [formData, setFormData] = useState({
    cuit: "",
    ...emptyCheckoutCustomer(),
    observaciones: "",
  });

  const [error, setError] = useState<{ code: string; message: string; retryable: boolean } | null>(null);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [showDevelopmentModal, setShowDevelopmentModal] = useState(false);
  const [checkoutPassword, setCheckoutPassword] = useState("");
  const [checkoutPasswordError, setCheckoutPasswordError] = useState("");
  const [isClienteLookupLoading, setIsClienteLookupLoading] = useState(false);
  const [clienteLookupCuit, setClienteLookupCuit] = useState("");
  const [prefilledClienteNotice, setPrefilledClienteNotice] = useState("");
  const [contacts, setContacts] = useState(emptyCheckoutContacts);
  const [canEditSavedContacts, setCanEditSavedContacts] = useState(false);
  const [isPrefilledAddressLocked, setIsPrefilledAddressLocked] = useState(false);
  const [clienteLookupMessage, setClienteLookupMessage] = useState("");
  const [clienteRetryAt, setClienteRetryAt] = useState<number | null>(null);
  const [isClienteRetryReady, setIsClienteRetryReady] = useState(true);
  const checkoutInFlightRef = useRef(false);
  const clienteLookupRequestRef = useRef(0);
  const clienteLookupInFlightRef = useRef<string | null>(null);
  const clienteAutoAdvanceCuitRef = useRef<string | null>(null);
  const formDataRef = useRef(formData);
  formDataRef.current = formData;

  // Estados para el wizard de pasos
  const [currentStep, setCurrentStep] = useState(1);
  const [showShippingInfo, setShowShippingInfo] = useState(false);
  const steps = [
    { number: 1, title: "Información Personal", description: "Datos de contacto" },
    { number: 2, title: "Método de Pago", description: "Selecciona cómo pagar" },
    { number: 3, title: "Entrega", description: "Dirección y envío" },
    { number: 4, title: "Confirmación", description: "Última revisión" },
  ];

  const IS_CHECKOUT_PASSWORD_ENABLED =
    import.meta.env.VITE_CHECKOUT_PASSWORD_ENABLED !== "false";
  const CHECKOUT_ACCESS_PASSWORD =
    import.meta.env.VITE_CHECKOUT_ACCESS_PASSWORD || "desarrollo";
  const isCuitValid = isValidCuitCuil(formData.cuit);
  const documentType = getDocumentType(formData.cuit);
  const showCuitHelp = formData.cuit.trim().length > 0 && !isCuitValid;
  const normalizedFormCuit = normalizeCuitCuil(formData.cuit);
  const areCheckoutFieldsDisabled = !isCuitValid;
  const areEditableCheckoutFieldsDisabled = areCheckoutFieldsDisabled;
  const orderContact = buildOrderContact(contacts, formData.email, formData.phone);
  const isPersonalDataComplete = Boolean(
    isCuitValid &&
    (documentType === "cuil"
      ? formData.firstName.trim() && formData.lastName.trim()
      : hasAtLeastTwoWords(formData.name)) &&
    orderContact
  );

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  // La API informa si acepta compras y por que recorrido; se consulta otra vez al confirmar.
  const [purchaseNotice, setPurchaseNotice] = useState<string | null>(null);
  const refreshPurchaseBlock = useCallback(async () => {
    const block = purchaseBlock(await fetchStorePurchases(), wgMode);
    setPurchaseNotice(block);
    return block;
  }, [wgMode]);

  useEffect(() => {
    if (items.length > 0) void refreshPurchaseBlock();
  }, [currentStep, items.length, refreshPurchaseBlock]);

  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const wgDelivery = deliveryMethod === "shipping"
    ? shippingData?.wg && isShippingQuoteCurrent(shippingData, formData)
      ? buildWgDelivery(formData, shippingData.wg.pin, formData.observaciones)
      : null
    : { modo: "pickup" as const };
  const wgRequest = wgMode && isCuitValid && wgDelivery
    ? buildWgStoreRequest(items, normalizedFormCuit, paymentMethod, wgDelivery,
        couponsEnabled ? appliedCoupon?.code : undefined)
    : null;
  const wgFingerprint = wgRequest ? buildWgQuoteRequestFingerprint(wgRequest) : "";
  const wgRequestRef = useRef(wgRequest);
  wgRequestRef.current = wgRequest;

  const loadWgQuote = useCallback(async () => {
    const request = wgRequestRef.current;
    if (!request || wgFlow.locked) return;
    setWgNotice("");
    await wgFlow.requestQuote(request);
    const { quote, error: quoteError } = wgFlow.getState();
    // Una respuesta de un carrito anterior no se muestra como total vigente.
    if (!wgFlow.quoteMatches(wgRequestRef.current)) {
      if (quoteError) setWgNotice(wgStoreMessage(quoteError));
      return;
    }
    setWgShownQuote(quote);
  }, [wgFlow]);

  useEffect(() => {
    setWgShownQuote(null);
    if (wgReady && wgFingerprint && currentStep === 4) void loadWgQuote();
  }, [currentStep, loadWgQuote, wgFingerprint, wgReady]);

  const quoteWgShipping = async (address: ShippingAddress, pin: ShippingPin) => {
    const request = buildWgStoreRequest(
      items, normalizedFormCuit, paymentMethod, buildWgDelivery(address, pin, formData.observaciones)
    );
    await wgFlow.requestQuote(request);
    const { quote, error: quoteError } = wgFlow.getState();
    if (!quote?.entrega || !wgFlow.quoteMatches(request)) {
      return { error: {
        message: wgStoreMessage(quoteError) || "No se pudo calcular el costo de envío.",
        retryable: quoteError?.code !== "ENVIO_SIN_COBERTURA",
      } };
    }
    return { quote: {
      distanciaEnvio: quote.entrega.kilometrosTarifarios,
      provinciaEnvio: "Mendoza",
      departamentoEnvio: resolveShippingDepartment(address.city),
      addressFingerprint: buildShippingAddressFingerprint(address),
      itemId: "ENVIO", // Solo para mostrar: a WG no viaja ningun articulo de envio.
      costoTotal: Number(quote.envio.costoCentavos) / 100,
      wg: { pin, gratis: quote.envio.gratuitoPorPeso, departamento: quote.entrega.zona?.departamento ?? "" },
    } };
  };

  useEffect(() => {
    setWgAskIva(false);
    setWgIva(undefined);
    setWgDeliveryPhone("");
  }, [normalizedFormCuit]);

  // Alcance conectado con WG: envio y pago online solo si la API los habilita.
  useEffect(() => {
    if (!wgMode) return;
    if (!wgOnline) setPaymentMethod("transfer");
    if (!wgShipping) setDeliveryMethod("pickup");
  }, [wgMode, wgOnline, wgShipping]);

  // Vaciar el carrito una sola vez por pedido, tambien si se confirmo tras recargar.
  useEffect(() => {
    const view = wgState.view;
    if (!view || (view.estado !== "RESERVADO" && !(view.pagoOnline && view.pedidoId != null))) return;
    const key = "tienda:wg.carrito-vaciado";
    if (sessionStorage.getItem(key) === view.intentoId) return;
    sessionStorage.setItem(key, view.intentoId);
    clearCart();
  }, [clearCart, wgState.view]);

  const confirmWgOrder = async () => {
    if (!wgRequest || !wgReady) return;
    if (wgAskIva && !wgIva) {
      setWgNotice("Elegí tu condición frente al IVA para continuar.");
      return;
    }
    const customer: WgCustomer | null = wgAskIva ? {
      ...(documentType === "cuil"
        ? { apellido: formData.lastName, nombres: formData.firstName }
        : { razonSocial: formData.name }),
      condicionIva: wgIva,
      email: contacts.email.mode === "existing" ? undefined : formData.email,
      telefono: contacts.telefono.mode === "existing" ? undefined : formData.phone,
      // Retiro: sin domicilio. La factura A, que lo exige, no se ofrece en la tienda.
      ...(deliveryMethod === "shipping" ? {
        domicilio: `${formData.street} ${formData.addressWithoutNumber ? "s/n" : formData.number}`,
        localidad: formData.city,
        provincia: "Mendoza",
      } : {}),
    } : null;
    setWgNotice("");
    const outcome = await placeWgOrder(wgFlow, {
      request: wgRequest, shown: wgShownQuote, customer,
      contact: {
        nombre: documentType === "cuil" ? `${formData.lastName} ${formData.firstName}` : formData.name,
        email: contacts.email.mode === "existing" ? undefined : formData.email,
        telefono: contacts.telefono.mode !== "existing" ? formData.phone
          : deliveryMethod === "shipping" ? wgDeliveryPhone : undefined,
      },
    });
    const { quote, error: orderError, view, totalMismatch } = wgFlow.getState();
    // Solo hay link si WG confirmo la reserva por el total aceptado.
    if (outcome === "enviado" && view?.pagoOnline?.url && !totalMismatch) {
      window.location.assign(view.pagoOnline.url);
      return;
    }
    if (outcome === "cambio") {
      setWgShownQuote(quote);
      setWgNotice("El total se actualizó. Revisalo y volvé a confirmar.");
    } else if (outcome === "cliente_nuevo") {
      setWgAskIva(true);
      setWgNotice("Nos falta un dato para registrar tu primera compra.");
    } else if (outcome === "error") {
      setWgNotice(wgStoreMessage(orderError));
    }
  };

  const refreshCartPricesFromCatalog = useCallback(async () => {
    const freshProducts = await fetchProducts({ isWholesale, getToken, onWholesaleDenied: denyWholesaleAccess });
    return syncCartWithProducts(freshProducts);
  }, [denyWholesaleAccess, getToken, isWholesale, syncCartWithProducts]);

  useEffect(() => {
    let isMounted = true;

    refreshCartPricesFromCatalog()
      .then((syncResult) => {
        if (!isMounted || !syncResult.hasChanges) return;

        setError({
          code: "PRECIOS_ACTUALIZADOS",
          message:
            "Actualizamos los precios y el stock del carrito con el catálogo vigente. Revisá el carrito antes de confirmar el pedido.",
          retryable: true,
        });
        setShowErrorModal(true);
      })
      .catch((error) => {
        console.error("No se pudo actualizar el carrito con el catálogo vigente.", error);
      });

    return () => {
      isMounted = false;
    };
  }, [refreshCartPricesFromCatalog]);

  // Sincroniza billing con envío si el check está marcado
  useEffect(() => {
    if (sameBillingAddress) {
      setFormData((prev) => ({
        ...prev,
        billingStreet: prev.street,
        billingNumber: prev.addressWithoutNumber ? "" : prev.number,
        billingCity: prev.city,
        billingPostalCode: prev.postalCode,
      }));
    }
  }, [
    sameBillingAddress,
    formData.street,
    formData.number,
    formData.addressWithoutNumber,
    formData.city,
    formData.postalCode,
  ]);

  const urlCouponCode = getCouponCodeFromSearch(location.search);
  const [couponCode, setCouponCode] = useState(() =>
    urlCouponCode || readStoredCoupon(window.sessionStorage)
  );
  const [appliedCouponValidation, setAppliedCouponValidation] =
    useState<CouponValidationSuccess | null>(null);
  const [couponIssue, setCouponIssue] = useState<{
    couponCode: string;
    result: CouponValidationFailure;
  } | null>(null);
  const [couponError, setCouponError] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const autoAppliedCouponRef = useRef<string | null>(null);
  const couponInputRef = useRef<HTMLInputElement>(null);

  const applyCoupon = useCallback(async (couponCodeOverride?: string) => {
    const codeToApply = couponCodeOverride ?? couponCode;

    if (!codeToApply.trim()) {
      setCouponError("Ingresá un código de cupón.");
      couponInputRef.current?.focus();
      return;
    }

    if (!isCuitValid) {
      setCouponError("Completá un CUIT/CUIL válido antes de aplicar el cupón.");
      return;
    }

    setCouponLoading(true);
    setCouponError("");

    const normalizedCouponCode = codeToApply.trim().toUpperCase();
    setCouponCode(normalizedCouponCode);

    try {
      const validation = await validateCoupon(
        normalizedCouponCode,
        normalizedFormCuit
      );
      const couponData = await verifyCoupon(normalizedCouponCode);

      if (!couponData || !couponData.activo) {
        setCouponIssue({
          couponCode: normalizedCouponCode,
          result: {
            code: "COUPON_NOT_FOUND",
            message: "Cupón no encontrado o inactivo",
            status: 404,
            retryable: false,
          },
        });
        setAppliedCoupon(null);
        setAppliedCouponValidation(null);
        return;
      }

      const couponCategory = validation.categoriaAplicable ?? couponData.categoriaAplicable;
      const hasApplicableProduct = items.some((item) =>
        isCouponApplicableToProductCategory({
          couponCategory,
          productCategory: item.product.category,
        })
      );

      if (couponCategory && !hasApplicableProduct) {
        setCouponIssue({
          couponCode: normalizedCouponCode,
          result: {
            code: "COUPON_NOT_APPLICABLE",
            message: "Cupón no aplicable al carrito",
            details: { categoriaAplicable: couponCategory },
            status: 400,
            retryable: false,
          },
        });
        setAppliedCoupon(null);
        setAppliedCouponValidation(null);
        return;
      }

      setAppliedCoupon({
        ...couponData,
        code: validation.codigoCupon.trim().toUpperCase(),
        categoriaAplicable: couponCategory,
        fechaHasta: validation.fechaVencimiento
          ? new Date(validation.fechaVencimiento)
          : null,
      });
      setAppliedCouponValidation(validation);
      setCouponError("");
    } catch (error) {
      setAppliedCoupon(null);
      setAppliedCouponValidation(null);
      if (error instanceof CouponValidationApiError) {
        setCouponIssue({
          couponCode: normalizedCouponCode,
          result: error.result,
        });
      } else {
        console.error("No se pudo validar el cupón.", error);
        setCouponError("No pudimos validar el cupón. Intentá nuevamente.");
      }
    } finally {
      setCouponLoading(false);
    }
  }, [couponCode, isCuitValid, items, normalizedFormCuit]);

  useEffect(() => {
    const couponCodeToApply =
      urlCouponCode || readStoredCoupon(window.sessionStorage);

    if (
      !couponsEnabled ||
      !couponCodeToApply ||
      !isCuitValid ||
      autoAppliedCouponRef.current === couponCodeToApply
    ) {
      return;
    }

    autoAppliedCouponRef.current = couponCodeToApply;
    setCouponCode(couponCodeToApply);
    void applyCoupon(couponCodeToApply);
  }, [applyCoupon, couponsEnabled, isCuitValid, urlCouponCode]);

  const removeCoupon = () => {
    setAppliedCoupon(null);
    setAppliedCouponValidation(null);
    setCouponCode("");
    setCouponError("");
    clearStoredCoupon(window.sessionStorage);
  };

  const continueWithoutCoupon = useCallback(() => {
    setAppliedCoupon(null);
    setAppliedCouponValidation(null);
    setCouponCode("");
    setCouponError("");
    setCouponIssue(null);
    clearStoredCoupon(window.sessionStorage);
  }, []);

  const useAnotherCoupon = useCallback(() => {
    setAppliedCoupon(null);
    setAppliedCouponValidation(null);
    setCouponCode("");
    setCouponError("");
    setCouponIssue(null);
    clearStoredCoupon(window.sessionStorage);
    window.requestAnimationFrame(() => couponInputRef.current?.focus());
  }, []);

  const getPrice = (
    product: Product,
    color: string,
    weight: number
  ): number | undefined => {
    if (!requiresInvoice(facturaTipo)) {
      return getVariantPrice(product, color, weight, wholesale.reached);
    }

    return getVariantInvoicePrice(product, color, weight);
  };

  const calculateCheckoutLinePricingForInvoiceMode = (
    precioBaseUnitario: number,
    cantidad: number,
    descuentoPorcentaje: number
  ) => {
    if (!requiresInvoice(facturaTipo)) {
      return calculateCheckoutLinePricing(
        precioBaseUnitario,
        cantidad,
        descuentoPorcentaje
      );
    }

    if (cantidad <= 0) {
      return {
        subtotalBruto: 0,
        subtotalNeto: 0,
        precioUnitarioNeto: 0,
      };
    }

    const invoiceLine = calculateInvoiceLine({
      precioMinoristaConIva: precioBaseUnitario,
      cantidad,
      descuentoPorcentaje,
    });

    return {
      subtotalBruto: invoiceLine.subtotal,
      subtotalNeto: invoiceLine.subtotalFinal,
      precioUnitarioNeto: invoiceLine.precio_unitario,
    };
  };

  const pricedGroups = React.useMemo(
    () => calculateCartPricing(items, { paymentMethod, coupon: couponsEnabled ? appliedCoupon : null, facturaTipo }),
    [items, paymentMethod, appliedCoupon, facturaTipo, couponsEnabled]
  );
  const effectiveCouponPercentage = getCouponPercentageForPaymentMethod(appliedCoupon, paymentMethod);
  const pricedLines = pricedGroups.flatMap(({ item, lines }) => lines.map((line) => ({ item: { ...item, quantity: line.cantidad }, line })));
  const buildOrderProductsPricing = () => pricedLines.map(({ line }) => line);

  const buildCurrentOrderAmounts = () =>
    buildOrderAmounts({
      products: buildOrderProductsPricing(),
      shipping:
        deliveryMethod === "shipping" &&
        shippingData
        ? {
            nombre: shippingData.itemId,
            costo: shippingData.costoTotal,
            ajustePorcentaje: isFreeShippingByWeight ? 100 : 0,
          }
        : undefined,
      facturaTipo,
    });

  const buildSubmittedOrderAmounts = () => {
    const amounts = buildCurrentOrderAmounts();
    return {
      ...amounts,
      productos: [
        ...buildCartOrderProducts(pricedGroups, facturaTipo),
        ...amounts.productos.slice(pricedLines.length),
      ],
    };
  };

  /* PAYMENT REQUEST */
  const createPaymentRequest = async () => {
    if (hasOutOfStockItems || items.length === 0) return;
    if (!isValidCuitCuil(formData.cuit) || !orderContact || isClienteLookupLoading) {
      setCurrentStep(1);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    try {
      const syncResult = await refreshCartPricesFromCatalog();

      if (syncResult.hasChanges) {
        setError({
          code: "PRECIOS_ACTUALIZADOS",
          message:
            "Los precios o el stock del carrito cambiaron. Revisá el carrito y volvé a confirmar el pedido.",
          retryable: true,
        });
        setShowErrorModal(true);
        return;
      }
    } catch (error) {
      console.error("No se pudo validar el carrito con el catálogo vigente.", error);
      setError({
        code: "CATALOGO_NO_DISPONIBLE",
        message:
          "No pudimos validar los precios vigentes del carrito. Intentá confirmar el pedido nuevamente en unos minutos.",
        retryable: true,
      });
      setShowErrorModal(true);
      return;
    }
    const orderAddress = buildOrderAddressPayload({
      originalAddress: {
        street: formData.street,
        number: formData.number,
        city: formData.city,
        postalCode: formData.postalCode,
        addressWithoutNumber: formData.addressWithoutNumber,
      },
      googleFormattedAddress: confirmedAddress,
      googleMapsUrl: formData.googleMapsUrl,
    });

    const cleanCuit = normalizeCuitCuil(formData.cuit); // Remover guiones y caracteres no numéricos
    const clienteNombre = formatCustomerNameForOrder({
      documentType,
      name: formData.name,
      firstName: formData.firstName,
      lastName: formData.lastName,
    });

    const orderAmounts = buildSubmittedOrderAmounts();
    const { productos, total: orderTotal, costoEnvio } = orderAmounts;
    let submittedDeliveryEstimate = deliveryEstimate;
    if (deliveryMethod === "shipping") {
      try {
        const currentSchedule = await loadDeliverySchedule();
        submittedDeliveryEstimate = calculateDeliveryEstimate(
          currentSchedule.now,
          getShippingZone(shippingData?.departamentoEnvio || formData.city),
          currentSchedule.config
        );
      } catch {
        // Conserva la última estimación válida si falla este refresco puntual.
      }
    }

    if (!hasValidOrderLineAmounts(productos, facturaTipo)) {
      setError({
        code: "IMPORTES_INCONSISTENTES",
        message:
          "No pudimos validar los importes del pedido. Actualizá el carrito e intentá nuevamente.",
        retryable: true,
      });
      setShowErrorModal(true);
      return;
    }

    if (
      deliveryMethod === "shipping" &&
      (!isShippingQuoteCurrent(shippingData, formData) ||
        !hasValidShippingOrder({
          shippingItemId: shippingData?.itemId ?? "",
          distanciaEnvio: shippingData?.distanciaEnvio ?? Number.NaN,
          productos: buildCurrentOrderAmounts().productos,
          total: orderTotal,
          visualTotal: finalTotal,
          facturaTipo,
        }))
    ) {
      setError({
        code: "COTIZACION_ENVIO_INVALIDA",
        message:
          "La cotización del envío cambió o no es válida. Volvé a calcularla antes de confirmar el pedido.",
        retryable: true,
      });
      setShowErrorModal(true);
      return;
    }

    const body = {
      cliente_nombre: clienteNombre,
      cliente_cuit: cleanCuit,
      total: orderTotal,
      ...buildShippingOrderPayloadFields(
        deliveryMethod,
        shippingData,
        costoEnvio
      ),
      descuento_cupon: orderAmounts.descuentoCupon,
      codigo_cupon: shouldSendCouponInOrder ? appliedCoupon?.code || "" : "",
      metodo_pago: paymentMethod,
      contacto: orderContact,
      ...orderAddress,
      tipo_envio: deliveryMethod,
      observaciones: formData.observaciones,
      productos,
      ...(submittedDeliveryEstimate
        ? {
            entrega_estimada: submittedDeliveryEstimate.summary,
            entrega_estimada_fecha: submittedDeliveryEstimate.estimatedDate,
            entrega_zona: submittedDeliveryEstimate.zone,
          }
        : {}),
      ...(requiresInvoice(facturaTipo) ? { factura_tipo: facturaTipo } : {}),
    };
    const API_URL = import.meta.env.VITE_API_URL; // Se usará cuando el pago esté activo
    try {
      const res = await consumerFetch(API_URL, "/pedido", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      const data = await res.json();
      //console.log("Respuesta del servidor:", data);
      if (!res.ok) {
        const rejectedContacts = rejectedExistingContacts(res.status, data?.message, contacts);
        if (rejectedContacts.length) {
          setContacts((prev) => {
            const next = { ...prev };
            for (const field of rejectedContacts) next[field] = { hint: null, mode: "edit" };
            return next;
          });
          setFormData((prev) => ({
            ...prev,
            ...(rejectedContacts.includes("email") ? { email: "" } : {}),
            ...(rejectedContacts.includes("telefono") ? { phone: "" } : {}),
          }));
          setClienteLookupMessage("No pudimos usar el contacto guardado. Completá el dato que falta para continuar; se actualizará también tu ficha.");
          setCurrentStep(1);
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        if (isCouponValidationFailure(data)) {
          setCouponIssue({
            couponCode: appliedCoupon?.code || couponCode.trim().toUpperCase(),
            result: data,
          });
          return;
        }
        setError(data?.code === "ERR_ORDER_TOTAL_MISMATCH" ? {
          code: data.code,
          message: "Los importes cambiaron. Revisá el carrito y el total antes de volver a confirmar el pedido.",
          retryable: false,
        } : data);
        setShowErrorModal(true);
        return;
      }

      // Manejo de la respuesta exitosa
      if (data?.naveUrl) {
        if (data?.id && submittedDeliveryEstimate) {
          sessionStorage.setItem(
            `deliveryEstimate:${data.id}`,
            submittedDeliveryEstimate.summary
          );
        }
        return data.naveUrl;
      } else if (data?.code && data?.message) {
        // Manejo de errores
        setError(data);
        setShowErrorModal(true);
      } else {
        throw new Error("No se recibió URL de Nave");
      }
    } catch (error) {
      console.error("Error en la solicitud de pago:", error);
      setError({ code: "ERR_INTERNAL", message: "Error en la solicitud de pago", retryable: false });
      setShowErrorModal(true);
    }

  };

  /* END PAYMENT REQUEST */

  /* const handleSameBillingChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const checked = e.target.checked;
    setSameBillingAddress(checked);

    if (checked) {
      setFormData((prev) => ({
        ...prev,
        billingStreet: prev.street,
        billingNumber: prev.number,
        billingCity: prev.city,
        billingPostalCode: prev.postalCode,
      }));
    }
  }; */

  const completeCheckout = async () => {
    if (checkoutInFlightRef.current || hasOutOfStockItems || items.length === 0) {
      return;
    }

    checkoutInFlightRef.current = true;
    setIsLoading(true);
    //navigate("/under-development");
    // Forzar redibujado
    await new Promise((resolve) => setTimeout(resolve, 100));
    // Un pedido WG ya enviado se sigue consultando aunque se hayan cerrado las compras.
    if (!wgFlow.locked && await refreshPurchaseBlock()) {
      checkoutInFlightRef.current = false;
      setIsLoading(false);
      return;
    }
    if (wgMode) {
      try {
        await confirmWgOrder();
      } finally {
        checkoutInFlightRef.current = false;
        setIsLoading(false);
      }
      return;
    }
    const checkoutUrl = await createPaymentRequest();

    if (checkoutUrl) {
      sessionStorage.setItem("clearCartAfterPaymentSuccess", "true");
      window.location.assign(checkoutUrl); // Redirecciona al checkout externo
    } else {
      checkoutInFlightRef.current = false;
      setIsLoading(false);
      console.log("Error al generar el pago");
    }
    // Referencia no-op para evitar warning de TS mientras está en under-development
    if (false) {
      await createPaymentRequest();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (currentStep < 4) {
      if (canProceedToNextStep()) {
        setCurrentStep((step) => Math.min(step + 1, 4));
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      return;
    }
  };

  const handleConfirmOrder = async () => {
    if (!wholesale.canCheckout || hasOutOfStockItems || items.length === 0) return;
    if (currentStep !== 4) {
      return;
    }

    if (!IS_CHECKOUT_PASSWORD_ENABLED) {
      await completeCheckout();
      return;
    }

    setCheckoutPassword("");
    setCheckoutPasswordError("");
    setShowDevelopmentModal(true);
  };

  const handleDevelopmentPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (checkoutPassword !== CHECKOUT_ACCESS_PASSWORD) {
      setCheckoutPasswordError("Contraseña incorrecta. Intenta nuevamente.");
      return;
    }

    setShowDevelopmentModal(false);
    setCheckoutPassword("");
    setCheckoutPasswordError("");
    await completeCheckout();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value, checked } = e.target;
    const changesLocation = ["street", "number", "city", "addressWithoutNumber"].includes(name);

    if (changesLocation || name === "postalCode") {
      setPrefilledShippingAddress(null);
    }

    if (name === "addressWithoutNumber") {
      setFormData((prev) => ({
        ...prev,
        addressWithoutNumber: checked,
        number: checked ? "" : prev.number,
        billingNumber: checked ? "" : prev.billingNumber,
        googleMapsUrl: "",
      }));
      return;
    }

    const nextValue =
      name === "phone" && !value.includes("*")
        ? stripArgentinaMobilePrefix(value) || normalizePhoneDigits(value)
        : value;

    if (name === "email" || name === "phone") {
      const field = name === "email" ? "email" : "telefono";
      setContacts((prev) => ({
        ...prev,
        [field]: contactAfterLookup(prev[field].hint, nextValue),
      }));
    }

    if (name === "cuit") {
      clienteLookupRequestRef.current += 1;
      clienteLookupInFlightRef.current = null;
      clienteAutoAdvanceCuitRef.current = null;
      setContacts(emptyCheckoutContacts());
      setCanEditSavedContacts(false);
      setIsPrefilledAddressLocked(false);
      setPrefilledShippingAddress(null);
      setConfirmedAddress(null);
      setShippingData(null);
      setClienteLookupMessage("");
      setClienteRetryAt(null);
      setIsClienteRetryReady(true);
      setClienteLookupCuit("");
      setPrefilledClienteNotice("");
    }

    setFormData((prev) => {
      if (name === "cuit") {
        const next = {
          ...prev, ...emptyCheckoutCustomer(), cuit: nextValue, observaciones: "",
        };
        formDataRef.current = next;
        return next;
      }

      return { ...prev, [name]: nextValue, ...(changesLocation ? { googleMapsUrl: "" } : {}) };
    });
  };

  useEffect(() => {
    if (!clienteRetryAt) return;

    const remaining = clienteRetryAt - Date.now();
    if (remaining <= 0) {
      setIsClienteRetryReady(true);
      return;
    }

    setIsClienteRetryReady(false);
    const timer = window.setTimeout(() => setIsClienteRetryReady(true), remaining);
    return () => window.clearTimeout(timer);
  }, [clienteRetryAt]);

  const lookupClienteByCuit = useCallback(async (cuit: string) => {
    if (clienteLookupInFlightRef.current === cuit) return;

    const requestId = clienteLookupRequestRef.current + 1;
    clienteLookupRequestRef.current = requestId;
    clienteLookupInFlightRef.current = cuit;
    const formAtRequestStart = formDataRef.current;
    setIsClienteLookupLoading(true);
    setClienteLookupMessage("");
    setClienteRetryAt(null);

    try {
      const clienteData = await fetchClienteByCuit(cuit);
      if (
        clienteLookupRequestRef.current !== requestId ||
        normalizeCuitCuil(formDataRef.current.cuit) !== cuit
      ) return;

      setClienteLookupCuit(cuit);
      setContacts({
        email: contactAfterLookup(clienteData.emailHint, formDataRef.current.email),
        telefono: contactAfterLookup(clienteData.telefonoHint, formDataRef.current.phone),
      });
      setIsPrefilledAddressLocked(false);
      const savedAddress = clienteData.direccionSeparada;
      const addressFields = ["street", "number", "city", "postalCode", "addressWithoutNumber", "googleMapsUrl"] as const;
      // Keep a manually entered address and its location together.
      const canPrefillAddress = Boolean(savedAddress) && addressFields.every(
        (field) => !formAtRequestStart[field] &&
          formDataRef.current[field] === formAtRequestStart[field]
      );
      const addressWithoutNumber = /^s\s*\/?\s*n\.?$|^sin n[uú]mero$/i.test(savedAddress?.numero ?? "");
      const shippingAddress = savedAddress && canPrefillAddress ? {
        street: savedAddress.calle,
        number: addressWithoutNumber ? "" : savedAddress.numero,
        city: savedAddress.ciudad,
        postalCode: savedAddress.codigoPostal,
        addressWithoutNumber,
      } : null;
      const googleMapsUrl = normalizeMapsUrl(clienteData.direccionLink?.link) ?? "";
      setPrefilledShippingAddress(shippingAddress && shippingAddress.street &&
        (shippingAddress.number || shippingAddress.addressWithoutNumber) && shippingAddress.city
        ? { ...shippingAddress, pin: clienteData.direccionLink?.pin } : null);
      const fetchedDocumentType = getDocumentType(cuit);
      const fetchedPersonalName = splitPersonalNameFromRazonSocial(
        clienteData.nombre
      );
      const prefilledClienteName =
        fetchedDocumentType === "cuil"
          ? `${fetchedPersonalName.firstName} ${fetchedPersonalName.lastName}`.trim()
          : clienteData.nombre.trim();
      const prefilledClienteLabel =
        prefilledClienteName || "este cliente";

      setFormData((prev) => {
        if (normalizeCuitCuil(prev.cuit) !== cuit) return prev;
        const unchanged = (field: keyof typeof formAtRequestStart) =>
          prev[field] === formAtRequestStart[field];
        return {
          ...prev,
          ...(shippingAddress && addressFields.every(unchanged)
            ? { ...shippingAddress, googleMapsUrl } : {}),
          observaciones: unchanged("observaciones") && !prev.observaciones && clienteData.observaciones
            ? clienteData.observaciones : prev.observaciones,
          name: unchanged("name") && fetchedDocumentType === "cuit" && clienteData.nombre
            ? clienteData.nombre : prev.name,
          firstName: unchanged("firstName") && fetchedDocumentType === "cuil" && fetchedPersonalName.firstName
            ? fetchedPersonalName.firstName : prev.firstName,
          lastName: unchanged("lastName") && fetchedDocumentType === "cuil" && fetchedPersonalName.lastName
            ? fetchedPersonalName.lastName : prev.lastName,
        };
      });
      setPrefilledClienteNotice(
        `Información precargada para ${prefilledClienteLabel}. Podés revisar los datos y usar Editar para modificarlos.`
      );
    } catch (lookupError) {
      if (
        clienteLookupRequestRef.current !== requestId ||
        normalizeCuitCuil(formDataRef.current.cuit) !== cuit
      ) return;

      setClienteLookupCuit(cuit);
      setPrefilledClienteNotice("");
      setContacts(emptyCheckoutContacts());
      setIsPrefilledAddressLocked(false);

      if (lookupError instanceof ApiError && lookupError.status === 404) {
        // Sin ficha en WG: el alta necesita la condicion de IVA desde el principio.
        if (wgMode) setWgAskIva(true);
        setClienteLookupMessage(
          "No encontramos datos para este CUIT. Podés completar todos los campos manualmente."
        );
      } else if (lookupError instanceof ApiError && lookupError.status === 429) {
        const retryAfter = lookupError.retryAfter;
        const seconds = retryAfter ? Number(retryAfter) : Number.NaN;
        const retryAt = Number.isFinite(seconds)
          ? Date.now() + Math.max(0, seconds) * 1000
          : retryAfter
            ? Date.parse(retryAfter)
            : Number.NaN;
        setClienteRetryAt(Number.isFinite(retryAt) ? retryAt : null);
        setIsClienteRetryReady(!Number.isFinite(retryAt) || retryAt <= Date.now());
        setClienteLookupMessage(
          "Se alcanzó el límite de consultas. Podés seguir manualmente o reintentar cuando esté habilitado."
        );
      } else {
        setClienteLookupMessage(
          "No pudimos consultar los datos. Conservamos lo que escribiste y podés continuar manualmente."
        );
      }
    } finally {
      if (clienteLookupRequestRef.current === requestId && clienteLookupInFlightRef.current === cuit) {
        clienteLookupInFlightRef.current = null;
      }
      if (clienteLookupRequestRef.current === requestId) {
        setIsClienteLookupLoading(false);
      }
    }
  }, [wgMode]);

  useEffect(() => {
    const cuit = normalizeCuitCuil(formData.cuit);

    if (!isValidCuitCuil(cuit)) {
      clienteLookupRequestRef.current += 1;
      setClienteLookupCuit("");
      setIsClienteLookupLoading(false);
      setPrefilledClienteNotice("");
      return;
    }

    if (clienteLookupCuit === cuit) {
      setIsClienteLookupLoading(false);
      return;
    }

    clienteLookupRequestRef.current += 1;
    setIsClienteLookupLoading(true);
    const lookupTimer = window.setTimeout(() => {
      void lookupClienteByCuit(cuit);
    }, 250);

    return () => {
      window.clearTimeout(lookupTimer);
    };
  }, [clienteLookupCuit, formData.cuit, lookupClienteByCuit]);

  useEffect(() => {
    if (
      isClienteLookupLoading || !prefilledClienteNotice ||
      clienteLookupCuit !== normalizedFormCuit ||
      clienteAutoAdvanceCuitRef.current === clienteLookupCuit
    ) return;

    // Only advance after lookup; returning with Editar must keep the form open.
    clienteAutoAdvanceCuitRef.current = clienteLookupCuit;
    if (
      currentStep === 1 && !canEditSavedContacts && isPersonalDataComplete &&
      !hasOutOfStockItems && items.length > 0
    ) {
      setCurrentStep(2);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [
    isClienteLookupLoading, prefilledClienteNotice, clienteLookupCuit,
    normalizedFormCuit, currentStep, canEditSavedContacts, isPersonalDataComplete,
    hasOutOfStockItems, items.length,
  ]);

  if (wgState.pending) {
    return <WgStoreOrder flow={wgFlow} state={wgState} onClose={() => {
      setWgShownQuote(null);
      if (items.length === 0) navigate("/");
      else setCurrentStep(1);
    }} />;
  }

  if (items.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-gray-900">Carrito vacío</h2>
          <p className="mt-2 text-gray-600">No hay productos en tu carrito</p>
          <button
            type="button"
            onClick={() => navigate("/")}
            className="mt-4 inline-flex items-center text-black hover:text-yellow-800"
          >
            <ArrowLeft className="h-5 w-5 mr-2" />
            Volver a la tienda
          </button>
        </div>
      </div>
    );
  }

  const handleCuitBlur = () => {
    const cuit = normalizeCuitCuil(formData.cuit);

    if (
      !isValidCuitCuil(cuit) ||
      clienteLookupCuit === cuit ||
      isClienteLookupLoading
    ) {
      return;
    }

    void lookupClienteByCuit(cuit);
  };

  const retryClienteLookup = () => {
    const cuit = normalizeCuitCuil(formData.cuit);
    if (!isValidCuitCuil(cuit) || !isClienteRetryReady) return;
    setClienteLookupCuit("");
    void lookupClienteByCuit(cuit);
  };

  const calculateOriginalTotal = () => {
    return items.reduce((sum, item) => {
      const price = getPrice(item.product, item.color, item.weight);
      const itemTotal = price
        ? calculateCheckoutLinePricingForInvoiceMode(
            price,
            item.quantity,
            0
          ).subtotalBruto
        : 0;
      return sum + itemTotal;
    }, 0);
  };

  const originalTotal = calculateOriginalTotal();
  const isCouponWinningDiscount = !!appliedCoupon && pricedLines.some(({ line }) => line.couponApplied);
  const checkoutTotal = buildOrderAmounts({ products: buildOrderProductsPricing(), facturaTipo }).total;
  const rawAppliedDiscountAmount = Math.max(
    originalTotal - checkoutTotal,
    0
  );
  const appliedDiscountAmount = requiresInvoice(facturaTipo)
    ? round2(rawAppliedDiscountAmount)
    : Math.round(rawAppliedDiscountAmount);
  const cartWeightKg = items.reduce(
    (sum, item) => sum + item.weight * item.quantity,
    0
  );
  // Con WG lo decide el servidor, con los pesos que informa WG.
  const isFreeShippingByWeight =
    deliveryMethod === "shipping" && (wgMode
      ? wgShownQuote?.envio.gratuitoPorPeso ?? shippingData?.wg?.gratis ?? false
      : cartWeightKg >= 10);
  const shippingTotal = isFreeShippingByWeight
    ? 0
    : wgShownQuote
      ? Number(wgShownQuote.envio.costoCentavos) / 100
      : shippingData?.costoTotal || 0;
  // WG: sin zona conocida o sin feriados cargados no se promete una fecha.
  const deliveryZone = wgMode
    ? getKnownShippingZone(shippingData?.wg?.departamento ?? "")
    : getShippingZone(shippingData?.departamentoEnvio || formData.city);
  const calculatedEstimate =
    deliveryMethod === "shipping" && deliverySchedule && deliveryZone
      ? calculateDeliveryEstimate(deliverySchedule.now, deliveryZone, deliverySchedule.config)
      : null;
  const deliveryEstimate =
    wgMode && calculatedEstimate && deliverySchedule &&
      !scheduleCovers(deliverySchedule.config, calculatedEstimate.estimatedDate)
      ? null
      : calculatedEstimate;
  const currentOrderAmounts = buildCurrentOrderAmounts();
  const couponDiscount = currentOrderAmounts.descuentoCupon;
  const finalTotal = currentOrderAmounts.total;
  const formattedFinalTotal = requiresInvoice(facturaTipo)
    ? finalTotal.toLocaleString("es-ES", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : formatPrice(finalTotal);
  const shouldSendCouponInOrder = isCouponWinningDiscount;
  const discount = paymentMethod === "online"
    ? Math.max(0, originalTotal - buildOrderAmounts({
        products: calculateCartPricing(items, { facturaTipo }).flatMap((group) => group.lines),
        facturaTipo,
      }).total)
    : 0;

  // Con presupuesto WG el resumen se arma desde el total del servidor: es el que se reserva.
  const wgProductsTotal = wgShownQuote ? Number(wgShownQuote.subtotalProductosCentavos) / 100 : null;
  const summarySubtotal = wgProductsTotal === null ? originalTotal
    : wgShownQuote?.subtotalListaCentavos ? Number(wgShownQuote.subtotalListaCentavos) / 100
    : Math.max(originalTotal, wgProductsTotal);
  const summaryCoupon = wgShownQuote
    ? wgShownQuote.cupon && wgShownQuote.cupon.aplicacion !== "SIN_EFECTO"
      ? { code: wgShownQuote.cupon.codigo, amount: Number(wgShownQuote.cupon.descuentoCentavos) / 100 }
      : null
    : isCouponWinningDiscount && appliedCoupon ? { code: appliedCoupon.code, amount: couponDiscount } : null;
  // WG factura con centavos: con presupuesto se muestran exactos.
  const summaryMoney = (value: number) =>
    wgShownQuote ? formatCentavos(String(Math.round(value * 100))) : `$${formatPrice(value)}`;
  const summaryDiscount = wgProductsTotal === null ? appliedDiscountAmount : summarySubtotal - wgProductsTotal;

  const asksWgDeliveryPhone =
    wgMode && deliveryMethod === "shipping" && contacts.telefono.mode === "existing";
  const needsWgDeliveryPhone =
    asksWgDeliveryPhone && !isCompleteContact("telefono", wgDeliveryPhone);

  // Funciones de navegación del wizard
  const canProceedToNextStep = (): boolean => {
    if (hasOutOfStockItems || items.length === 0) return false;
    switch (currentStep) {
      case 1: // Información Personal
        return isPersonalDataComplete && !isClienteLookupLoading;
      case 2: // Método de Pago
        return !!paymentMethod;
      case 3: // Entrega
        if (wgMode && deliveryMethod === "pickup") return true;
        if (
          !formData.street ||
          (!formData.number && !formData.addressWithoutNumber) ||
          !formData.city ||
          !formData.postalCode
        ) {
          return false;
        }

        if (deliveryMethod === "pickup") {
          return true;
        }
        // Si es shipping, debe tener dirección confirmada y costo calculado
        return !!(
          isShippingQuoteCurrent(shippingData, formData) &&
          confirmedAddress &&
          (!wgMode || (shippingData.wg && !needsWgDeliveryPhone))
        );
      case 4: // Resumen
        return true;
      default:
        return false;
    }
  };

  const nextStep = () => {
    if (canProceedToNextStep() && currentStep < 4) {
      if (currentStep === 3 && deliveryMethod === "shipping") {
        setShowShippingInfo(true);
        return;
      }
      setCurrentStep(currentStep + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const prevStep = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Renderizar el contenido del paso actual
  const renderCurrentStep = () => {
    switch (currentStep) {
      case 1:
        return (
          <CheckoutPersonal
            formData={formData}
            handleInputChange={handleInputChange}
            handleCuitBlur={handleCuitBlur}
            documentType={documentType}
            showCuitHelp={showCuitHelp}
            arePersonalFieldsDisabled={areEditableCheckoutFieldsDisabled}
            isClienteLookupLoading={isClienteLookupLoading}
            isPrefilledClienteLocked={false}
            onEditPrefilledCliente={() => undefined}
            contacts={contacts}
            canEditSavedContacts={canEditSavedContacts}
            lookupMessage={clienteLookupMessage}
            showRetryLookup={clienteLookupMessage.startsWith("Se alcanzó")}
            canRetryLookup={isClienteRetryReady}
            onRetryLookup={retryClienteLookup}
          />
        );
      case 2:
        return (
          <div className="bg-white p-4 sm:p-6 rounded-lg shadow-sm border border-gray-200">
            <h3 className="text-lg font-medium text-gray-900 mb-4">
              Método de Pago
            </h3>
            <div className="space-y-3">
              {/* Opción Transferencia (Habilitada con descuento) */}
              <label
                className={`flex items-start p-3 sm:p-4 border-2 rounded-lg cursor-pointer transition-all hover:border-gray-400 hover:bg-gray-50/60 bg-white ${
                  paymentMethod === "transfer"
                    ? "border-yellow-400"
                    : "border-gray-200"
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  value="transfer"
                  checked={paymentMethod === "transfer"}
                  onChange={(e) => setPaymentMethod(e.target.value as "online" | "transfer")}
                  className="mt-1 h-4 w-4 text-green-600 focus:ring-green-500 flex-shrink-0"
                />
                <div className="ml-3 flex-1 min-w-0">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm sm:text-base font-medium text-gray-900">
                        Transferencia Bancaria
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-800">
                        Con descuento
                      </span>
                    </div>
                  </div>
                  <p className="text-xs sm:text-sm text-gray-600 mt-2 leading-relaxed">
                    Descuentos por cantidad en productos seleccionados
                  </p>
                  {paymentMethod === "transfer" && (
                    <div className="mt-3 p-3 sm:p-4 bg-blue-50 border border-blue-200 rounded-lg">
                      <div className="flex gap-2 sm:gap-3">
                        <AlertCircle className="h-4 w-4 sm:h-5 sm:w-5 text-blue-600 flex-shrink-0 mt-0.5" />
                        <div className="text-xs sm:text-sm text-blue-800 min-w-0">
                          <p className="font-medium mb-1">Importante:</p>
                          <ul className="list-disc list-inside space-y-1">
                            <li>{wgMode ? "Vas a ver los datos bancarios al confirmar el pedido" : "Recibirás los datos bancarios por email"}</li>
                            <li>El pedido se procesará al confirmar el pago</li>
                            <li>Tiempo de acreditación: 24-48 horas hábiles</li>
                            {!wgMode && <li>Descuentos aplicables: 15% (1+ unidad), 17% (5+), 20% (10+), 22% (50+)</li>}
                          </ul>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </label>

              {/* Opción Pago en línea (Nave): con WG la habilita la API. */}
              {(!wgMode || wgOnline) && <label
                className={`flex items-start p-3 sm:p-4 border-2 rounded-lg cursor-pointer transition-all hover:border-gray-400 hover:bg-gray-50/60 bg-white ${
                  paymentMethod === "online"
                    ? "border-yellow-400"
                    : "border-gray-200"
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  value="online"
                  checked={paymentMethod === "online"}
                  onChange={(e) => setPaymentMethod(e.target.value as "online" | "transfer")}
                  className="mt-1 h-4 w-4 text-yellow-600 focus:ring-yellow-500 flex-shrink-0"
                />
                <div className="ml-3 flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm sm:text-base font-medium text-gray-900">
                      Pago en línea
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-800">
                      Precio de lista
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-gray-500 mt-1 leading-relaxed">
                    Tarjeta de crédito/débito o billeteras virtuales
                  </p>
                </div>
              </label>}
            </div>

          </div>
        );
      case 3:
        return (
          <>
          <CheckoutAdress
            formData={formData}
            handleInputChange={handleInputChange}
            setShippingData={setShippingData}
            deliveryMethod={deliveryMethod}
            setDeliveryMethod={setDeliveryMethod}
            confirmedAddress={confirmedAddress}
            setConfirmedAddress={setConfirmedAddress}
            prefilledShippingAddress={prefilledShippingAddress}
            onConsumePrefilledShippingAddress={() => setPrefilledShippingAddress(null)}
            areCheckoutFieldsDisabled={areEditableCheckoutFieldsDisabled}
            isPrefilledAddressLocked={isPrefilledAddressLocked}
            onEditPrefilledAddress={() => setIsPrefilledAddressLocked(false)}
            allowShipping={!wgMode || wgShipping}
            quoteWgShipping={wgMode ? quoteWgShipping : undefined}
          />
          {asksWgDeliveryPhone && (
            <label className="mt-4 block rounded-lg bg-white p-6 text-sm font-medium text-gray-700 shadow-md">
              Teléfono para coordinar la entrega
              <input
                type="tel"
                autoComplete="tel-national"
                value={wgDeliveryPhone}
                onChange={(event) => setWgDeliveryPhone(
                  stripArgentinaMobilePrefix(event.target.value) || normalizePhoneDigits(event.target.value)
                )}
                className="mt-1 block w-full rounded-md border-2 border-gray-300 p-2 shadow-sm focus:border-yellow-500 focus:ring-yellow-500"
                placeholder="Ej: 2615123456"
              />
              <span className="mt-1 block text-xs font-normal text-gray-600">
                Código de área sin 0 y número sin 15. Se usa solo para este pedido.
              </span>
            </label>
          )}
          </>
        );
      case 4:
        return (
          <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200 space-y-6">
            <div>
              <h3 className="text-lg font-medium text-gray-900 mb-4">
                Última revisión antes de confirmar
              </h3>
              <p className="text-sm text-gray-600 mb-6">
                Este es el último paso. Al tocar el botón final vamos a generar tu pedido
                {paymentMethod === "online"
                  ? " y te enviaremos a la plataforma de pago."
                  : " y te enviaremos las instrucciones para transferir."}
              </p>
            </div>

            <div className="bg-yellow-50 border border-yellow-300 rounded-lg p-4">
              <div className="flex gap-2">
                <AlertCircle className="h-5 w-5 text-yellow-700 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-yellow-900">
                  <p className="font-semibold mb-1">
                    Estás por confirmar el pedido
                  </p>
                  <p>
                    Revisá tus datos, la entrega y el total. Si algo no está bien,
                    usá "Editar" antes de continuar.
                  </p>
                </div>
              </div>
            </div>

            {/* Información Personal */}
            <div className="border-t border-gray-200 pt-4">
              <div className="flex justify-between items-start mb-2">
                <h4 className="text-sm font-semibold text-gray-900">
                  Información Personal
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setCanEditSavedContacts(true);
                    setCurrentStep(1);
                  }}
                  className="text-xs text-yellow-600 hover:text-yellow-700 font-medium"
                >
                  Editar
                </button>
              </div>
              <dl className="text-sm space-y-1">
                <div className="flex justify-between">
                  <dt className="text-gray-600">CUIT / CUIL:</dt>
                  <dd className="text-gray-900 font-medium">{formData.cuit}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-gray-600">
                    {documentType === "cuil" ? "Nombre:" : "Razón social:"}
                  </dt>
                  <dd className="text-gray-900 font-medium">
                    {documentType === "cuil"
                      ? `${formData.firstName} ${formData.lastName}`.trim()
                      : formData.name}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-gray-600">Email:</dt>
                  <dd className="text-gray-900 font-medium">
                    {contacts.email.mode === "existing" ? contacts.email.hint : formData.email}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-gray-600">Teléfono:</dt>
                  <dd className="text-gray-900 font-medium">
                    {contacts.telefono.mode === "existing" ? contacts.telefono.hint : `+54 9 ${formData.phone}`}
                  </dd>
                </div>
                {/*
                  TODO: Reactivar resumen de facturacion cuando se implemente el flujo completo.
                  <div className="flex justify-between">
                  <dt className="text-gray-600">Facturacion:</dt>
                  <dd className="text-gray-900 font-medium">
                    {requiresInvoice(facturaTipo)
                      ? `Factura ${facturaTipo}`
                      : "Sin factura"}
                  </dd>
                </div>
                */}
              </dl>
            </div>

            {/* Método de Pago */}
            <div className="border-t border-gray-200 pt-4">
              <div className="flex justify-between items-start mb-2">
                <h4 className="text-sm font-semibold text-gray-900">
                  Método de Pago
                </h4>
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  className="text-xs text-yellow-600 hover:text-yellow-700 font-medium"
                >
                  Editar
                </button>
              </div>
              <p className="text-sm text-gray-900 font-medium">
                {paymentMethod === "online" ? "Pago en línea" : "Transferencia bancaria"}
              </p>
              <p className="text-xs text-gray-600 mt-1">
                {paymentMethod === "online" 
                  ? "Tarjeta de crédito/débito o billeteras virtuales"
                  : wgMode ? "Vas a ver los datos bancarios al confirmar" : "Se enviarán los datos bancarios por email"}
              </p>
              
              {/* Recordatorio para transferencia */}
              {paymentMethod === "transfer" && (
                <div className="mt-3 bg-blue-50 border border-blue-200 rounded-lg p-3">
                  <div className="flex gap-2">
                    <AlertCircle className="h-4 w-4 text-blue-600 flex-shrink-0 mt-0.5" />
                    <div className="text-xs text-blue-800">
                      <p className="font-medium mb-1">Recordatorio:</p>
                      <p>Una vez confirmado el pedido, deberás enviar el comprobante de transferencia por WhatsApp para que tu pedido sea procesado.</p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Método de Entrega */}
            <div className="border-t border-gray-200 pt-4">
              <div className="flex justify-between items-start mb-2">
                <h4 className="text-sm font-semibold text-gray-900">
                  Método de Entrega
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setIsPrefilledAddressLocked(false);
                    setCurrentStep(3);
                  }}
                  className="text-xs text-yellow-600 hover:text-yellow-700 font-medium"
                >
                  Editar
                </button>
              </div>
              <p className="text-sm text-gray-900 font-medium mb-2">
                {deliveryMethod === "pickup" ? "Retiro en Local" : "Envío a Domicilio"}
              </p>
              {deliveryMethod === "pickup" ? (
                <div className="text-xs text-gray-600 space-y-1">
                  <p>Santiago de Liniers 670</p>
                  <p>Godoy Cruz, Mendoza</p>
                  <p className="mt-2">
                    <span className="font-medium">Horario:</span> Lunes a Viernes 10:00 - 19:00
                  </p>
                  <p>Sábados: 10:00 - 14:00</p>
                </div>
              ) : (
                <div className="text-xs text-gray-600 space-y-1">
                  <p>{confirmedAddress}</p>
                  {deliveryEstimate && (
                    <p className="mt-2 font-semibold text-gray-900">
                      {deliveryEstimate.summary}
                    </p>
                  )}
                  {formData.observaciones && (
                    <p className="mt-2">
                      <span className="font-medium">Observaciones:</span> {formData.observaciones}
                    </p>
                  )}
                </div>
              )}
            </div>

            {wgMode && (
              <WgStoreQuote
                quote={wgShownQuote}
                loading={wgState.busy === "cotizando"}
                message={wgReady ? wgNotice : "Las compras están pausadas en este momento. Probá de nuevo más tarde."}
                onRetry={() => void loadWgQuote()}
                askIva={wgAskIva}
                condicionIva={wgIva}
                onCondicionIva={setWgIva}
              />
            )}

            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <div className="flex gap-2">
                <AlertCircle className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-blue-800">
                  <p className="font-medium mb-1">Importante:</p>
                  <p>
                    {paymentMethod === "online"
                      ? 'Al hacer clic en "Confirmar e ir a pagar" serás redirigido a la plataforma de pago seguro para completar tu compra.'
                      : 'Al hacer clic en "Confirmar y generar pedido" registraremos tu pedido. Luego deberás enviar el comprobante de transferencia por WhatsApp para que sea procesado.'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        ); // El resumen se muestra en la columna derecha
      default:
        return null;
    }
  };

  const renderCouponBlock = () => !couponsEnabled ? null : (
    <div className="mt-6">
      <div className="flex items-center space-x-2">
        <div className="flex-1">
          <input
            ref={couponInputRef}
            type="text"
            value={couponCode}
            onChange={(e) => {
              setCouponCode(e.target.value);
              setCouponError("");
            }}
            placeholder="Código de cupón"
            className="w-full px-3 py-2 border rounded-md"
            aria-label="Código de cupón"
            aria-describedby={couponError ? "coupon-error" : undefined}
          />
        </div>
        <button
          type="button"
          onClick={() => void applyCoupon()}
          disabled={couponLoading}
          className="bg-gray-100 text-gray-700 px-4 py-2 rounded-md hover:bg-gray-200 transition-colors flex items-center disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {couponLoading ? (
            <>
              <div className="w-4 h-4 border-2 border-gray-700 border-t-transparent rounded-full animate-spin mr-2"></div>
              Verificando...
            </>
          ) : (
            <>
              <Tag className="h-4 w-4 mr-2" />
              Aplicar
            </>
          )}
        </button>
      </div>
      {couponError && (
        <p id="coupon-error" className="text-red-600 text-sm mt-1" role="alert">{couponError}</p>
      )}
      {appliedCoupon && (
        <div className="mt-2 flex items-center justify-between bg-green-50 p-2 rounded-md">
          <span className="text-green-700 text-sm">
            Cupón <strong className="font-mono">{appliedCoupon.code}</strong>
            {wgShownQuote?.cupon?.aplicacion === "SIN_EFECTO" ? ": no se usa, ya tenés un descuento igual o mejor" : <>
              {" "}aplicado
              {appliedCouponValidation?.fechaVencimiento
                ? ` · ${getCouponExpiryCopy(appliedCouponValidation.fechaVencimiento)}`
                : ""}
              {` (${effectiveCouponPercentage}%)`}
            </>}
          </span>
          <button
            type="button"
            onClick={removeCoupon}
            className="text-green-700 hover:text-green-800 text-sm"
          >
            Eliminar
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 overflow-x-hidden">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="flex items-center text-black hover:text-yellow-800 mb-6"
      >
        <ArrowLeft className="h-5 w-5 mr-2" />
        Volver
      </button>

      {/* Step Indicator */}
      <StepIndicator currentStep={currentStep} steps={steps} />

      {prefilledClienteNotice && (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800">
          <CheckCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-green-700" />
          <p className="flex-1 leading-6">{prefilledClienteNotice}</p>
          <button
            type="button"
            onClick={() => setPrefilledClienteNotice("")}
            className="rounded-full p-1 text-green-700 transition hover:bg-green-100 hover:text-green-900"
            aria-label="Cerrar aviso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid lg:grid-cols-2 lg:gap-x-12 xl:gap-x-16">
        <div>
          <form onSubmit={handleSubmit} className="space-y-6">
            {hasOutOfStockItems && (
              <div className="rounded-lg bg-gray-100 p-4 text-sm text-gray-700" role="alert">
                <p>Hay productos sin stock en tu carrito. Eliminálos para continuar.</p>
                <button type="button" onClick={() => setIsReviewCartOpen(true)} className="mt-2 font-medium underline">
                  Revisar carrito
                </button>
              </div>
            )}
            {/* Renderizar el paso actual */}
            <div className="animate-fadeIn">
              {renderCurrentStep()}
            </div>

            {/* Botones de navegación */}
            <div className="flex gap-4">
              {currentStep > 1 && (
                <button
                  type="button"
                  onClick={prevStep}
                  className="flex-1 flex items-center justify-center py-3 px-4 rounded-md border-2 border-gray-300 bg-white text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  <ChevronLeft className="h-5 w-5 mr-2" />
                  Anterior
                </button>
              )}
              
              {currentStep < 4 ? (
                <button
                  type="button"
                  onClick={nextStep}
                  disabled={!canProceedToNextStep()}
                  className={`flex-1 flex items-center justify-center py-3 px-4 rounded-md transition-colors ${
                    currentStep === 1 ? 'w-full' : ''
                  } ${
                    canProceedToNextStep()
                      ? 'bg-yellow-400 hover:bg-yellow-500 text-gray-900'
                      : 'bg-gray-300 text-gray-500 cursor-not-allowed'
                  }`}
                >
                  Continuar
                  <ChevronRight className="h-5 w-5 ml-2" />
                </button>
              ) : (
                <>
                <button
                  type="button"
                  onClick={handleConfirmOrder}
                  className="flex-1 py-3 px-4 rounded-md transition-colors bg-yellow-400 hover:bg-yellow-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
                  disabled={isLoading || !isCuitValid || !wholesale.canCheckout || hasOutOfStockItems || items.length === 0 || (purchaseNotice !== null && !wgFlow.locked) || (wgMode && (!wgReady || !wgShownQuote))}
                >
                  {isLoading ? (
                    <div className="flex items-center justify-center">
                      <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span className="ml-2">Cargando...</span>
                    </div>
                  ) : paymentMethod === "online" ? (
                    `Confirmar e ir a pagar`
                  ) : (
                    `Confirmar y generar pedido`
                  )}
                </button>
                {wholesale.isWholesale && wholesale.missingKg > 0 && (
                  <p className="w-full text-sm text-amber-700" role="status">
                    Compra mínima mayorista: {formatKg(wholesale.minimumPurchaseKg)} kg de filamentos. Te faltan {formatKg(wholesale.missingKg)} kg de filamentos para acceder al precio mayorista.
                  </p>
                )}
                </>
              )}
            </div>

            {purchaseNotice && (
              <p className="mt-3 text-center text-sm font-semibold text-amber-700" role="status">
                {purchaseNotice}
              </p>
            )}

            {/* Mensaje de validación para paso 3 */}
            {currentStep === 3 && !canProceedToNextStep() && !isLoading && (
              <div className="mt-2 text-center text-sm text-red-600 font-semibold">
                {!formData.street ||
                (!formData.number && !formData.addressWithoutNumber) ||
                !formData.city ||
                !formData.postalCode
                  ? "Debes completar la dirección o marcar sin número antes de continuar."
                  : deliveryMethod === "shipping" &&
                      !isShippingQuoteCurrent(shippingData, formData)
                    ? "Debes calcular el costo de envío antes de continuar."
                    : deliveryMethod === "shipping" && !confirmedAddress
                      ? "Debes confirmar tu dirección antes de continuar."
                      : needsWgDeliveryPhone
                        ? "Completá un teléfono para coordinar la entrega."
                        : null}
              </div>
            )}

            {currentStep === 4 && (
              <div className="text-xs text-gray-500 text-center mt-4">
                El pedido se genera al presionar el botón de confirmación. Al confirmar tu compra aceptas nuestros términos y condiciones.
              </div>
            )}
          </form>
        </div>

        <div className="mt-10 lg:mt-0">
          <div className="bg-white p-6 rounded-lg shadow-md sticky top-4">
            <h2 className="text-lg font-medium text-gray-900 mb-4">
              Resumen del Pedido
            </h2>
            {items.length > 0 ? (
              <div className="flow-root">
                {isMobile && renderCouponBlock()}
                <ul className="divide-y divide-gray-200">
                  {pricedLines.map(({ item, line }, index) => {
                    const price = line.precioBaseUnitario;
                    const pricing = calculateCheckoutLinePricingForInvoiceMode(price, item.quantity, line.ajustePorcentaje);
                    const discountedLineTotal = pricing.subtotalNeto;
                    const colorHex = item.color
                      ? item.product.colors?.find(
                        (c) =>
                          c.name.toLowerCase() === item.color.toLowerCase()
                      )?.hex
                      : undefined;

                    const itemImage = getVariantImage(
                      item.product,
                      item.color,
                      item.weight
                    );

                    const uniqueKey = `${item.product.id}-${item.color || 'default'}-${item.weight}-${index}`;

                    return (
                      <li key={uniqueKey} className="py-4 flex">
                        <div className="flex-shrink-0 w-24 h-24">
                          <img
                            src={itemImage}
                            alt={item.product.name}
                            className="w-full h-full rounded-md object-center object-cover"
                          />
                        </div>
                        <div className="ml-4 flex-1">
                          <div className="flex justify-between">
                            <div>
                              <h3 className="text-sm font-medium text-gray-900">
                                {item.product.name}
                              </h3>
                              {item.color && item.color.trim() !== "" && (
                                <div className="mt-1 flex items-center text-xs text-gray-600">
                                  <span className="mr-1">Color:</span>
                                  {colorHex && (
                                    <span
                                      className="inline-block w-3 h-3 rounded-full mr-1 border border-gray-300"
                                      style={{ backgroundColor: colorHex }}
                                    ></span>
                                  )}
                                  <span className="font-medium">
                                    {item.color}
                                  </span>
                                </div>
                              )}
                              {line.ajustePorcentaje > 0 &&
                                pricing.subtotalNeto < pricing.subtotalBruto && (
                                  <span className="inline-block bg-red-100 text-red-800 text-xs font-semibold px-2 py-1 rounded-full mt-1">
                                    -
                                    {line.ajustePorcentaje.toLocaleString("es-AR")}%
                                     OFF
                                  </span>
                                )}
                            </div>
                            <div className="ml-4 text-sm font-medium text-gray-900">
                              {pricing.subtotalNeto < pricing.subtotalBruto ? (
                                <div className="flex flex-wrap items-center">
                                  <span className="text-base sm:text-lg font-bold mr-2">
                                    $
                                    {formatPrice(discountedLineTotal)}
                                  </span>
                                  <span className="text-sm sm:text-base text-gray-400 font-bold line-through">
                                    $
                                    {formatPrice(pricing.subtotalBruto)}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-base sm:text-lg font-bold">
                                  $
                                  {formatPrice(pricing.subtotalBruto)}
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="mt-1 text-sm text-gray-500">
                            Cantidad: {item.quantity} · {line.combo ? "Combo por transferencia" : line.couponApplied ? "Cupón" : paymentMethod === "transfer" ? pricedGroups.some((group) => group.lines.some((part) => part.nombre === line.nombre && part.combo)) ? "Sobrantes por transferencia" : "Individual por transferencia" : "Precio online"}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {!isMobile && renderCouponBlock()}
                <dl className="border-t border-gray-200 py-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <dt className="text-sm text-gray-600">Subtotal</dt>
                    <dd className="text-sm font-medium text-gray-900">
                      {summaryMoney(summarySubtotal)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-sm text-gray-600">Envío</dt>
                    <dd className="text-sm font-medium text-gray-900">
                      {summaryMoney(shippingTotal)}
                    </dd>
                  </div>
                  {isFreeShippingByWeight && (
                    <div className="flex items-center justify-between text-sm text-green-700">
                      <span>Envío gratis por compra desde 10 kg</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-lg font-medium">Descuento:</span>
                    <span className="text-lg font-bold text-red-500">
                      -{summaryMoney(summaryDiscount)}
                    </span>
                  </div>
                  {paymentMethod === "online" && discount > 0 && (
                    <div className="flex justify-between items-center mb-2 text-sm text-gray-500">
                      <span>Descuento disponible con transferencia:</span>
                      <span className="font-medium">
                        -$
                        {formatPrice(discount)}
                      </span>
                    </div>
                  )}
                  {summaryCoupon && (
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-sm font-medium text-green-700">{wgShownQuote ? "Incluye cupón" : "Cupón"} {summaryCoupon.code}:</span>
                      <span className="text-sm font-bold text-green-700">
                        -{summaryMoney(summaryCoupon.amount)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t border-gray-200 pt-4">
                    <dt className="text-base font-medium text-gray-900">
                      Total
                    </dt>
                    <dd className="text-xl font-bold text-black">
                      {wgShownQuote ? formatCentavos(wgShownQuote.totalCentavos) : `$${formattedFinalTotal}`}
                    </dd>
                  </div>
                </dl>
                {wgMode && !wgShownQuote && <p className="text-xs text-gray-500">El total final, con los descuentos que correspondan, se confirma en el último paso.</p>}
              </div>
            ) : (
              <div className="text-center py-8">
                <p className="text-gray-600">No hay productos en tu carrito.</p>
                <button
                  type="button"
                  onClick={() => navigate("/")}
                  className="mt-4 inline-flex items-center text-indigo-600 hover:text-indigo-800"
                >
                  <ArrowLeft className="h-5 w-5 mr-2" />
                  Volver a la tienda
                </button>
              </div>
            )}
          </div>

          {/* Invitación al formulario de feedback */}
          <div className="bg-gradient-to-br from-blue-50 to-indigo-50 p-4 sm:p-6 rounded-lg shadow-sm border border-blue-200 mt-6">
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 w-10 h-10 bg-blue-600 rounded-full flex items-center justify-center">
                <span className="text-white text-xl">💬</span>
              </div>
              <div className="flex-1">
                <h3 className="text-base sm:text-lg font-semibold text-gray-900 mb-2">
                  ¿Nos ayudas a mejorar?
                </h3>
                <p className="text-sm text-gray-700 mb-3 leading-relaxed">
                  Tu opinión sobre la experiencia de compra es muy valiosa para nosotros.
                </p>
                <a
                  href="https://docs.google.com/forms/d/e/1FAIpQLSfQsKpid_G41javou3KaZcoULz0VXpRJQKtGnhdBk8P92CJIQ/viewform?usp=publish-editor"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition-all transform hover:scale-105 hover:shadow-md"
                >
                  Compartir mi opinión
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modal de desarrollo */}
      {showDevelopmentModal && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div
            className="bg-white rounded-xl shadow-2xl max-w-md w-full mx-4 transform transition-all animate-slideUp"
            role="dialog"
            aria-modal="true"
            aria-labelledby="development-title"
          >
            <form onSubmit={handleDevelopmentPasswordSubmit}>
              <div className="relative px-6 pt-6 pb-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowDevelopmentModal(false);
                    setCheckoutPassword("");
                    setCheckoutPasswordError("");
                  }}
                  className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-full hover:bg-gray-100"
                  aria-label="Cerrar"
                  disabled={isLoading}
                >
                  <X size={20} />
                </button>

                <div className="flex items-start gap-4">
                  <div className="flex-shrink-0 w-12 h-12 bg-yellow-100 rounded-full flex items-center justify-center">
                    <Lock className="text-yellow-700" size={24} />
                  </div>

                  <div className="flex-1 pt-1">
                    <h3
                      id="development-title"
                      className="text-xl font-semibold text-gray-900 mb-1"
                    >
                      Página en desarrollo
                    </h3>
                    <p className="text-gray-600 leading-relaxed">
                      Esta página aún no está disponible. Si deseas realizar un pedido, por favor contáctanos por WhatsApp o acercate a la tienda.
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-6 pb-6">
                <label
                  htmlFor="checkout-password"
                  className="block text-sm font-medium text-gray-700 mb-2"
                >
                  Contraseña
                </label>
                <input
                  id="checkout-password"
                  type="password"
                  value={checkoutPassword}
                  onChange={(e) => {
                    setCheckoutPassword(e.target.value);
                    setCheckoutPasswordError("");
                  }}
                  className="w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:border-yellow-400"
                  autoComplete="off"
                  autoFocus
                  disabled={isLoading}
                />
                {checkoutPasswordError && (
                  <p className="text-sm text-red-600 mt-2">
                    {checkoutPasswordError}
                  </p>
                )}
              </div>

              <div className="px-6 pb-6 flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowDevelopmentModal(false);
                    setCheckoutPassword("");
                    setCheckoutPasswordError("");
                  }}
                  className="flex-1 px-4 py-3 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-all font-medium"
                  disabled={isLoading}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 px-4 py-3 text-gray-900 bg-yellow-400 rounded-lg hover:bg-yellow-500 transition-all font-medium disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed"
                  disabled={isLoading || !checkoutPassword}
                >
                  {isLoading ? "Procesando..." : "Continuar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showShippingInfo && (
        <ShippingInfoModal
          open={showShippingInfo}
          onClose={() => setShowShippingInfo(false)}
          onConfirm={() => {
            setShowShippingInfo(false);
            setCurrentStep(4);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          knownZone={getKnownShippingZone(shippingData?.departamentoEnvio || formData.city)}
        />
      )}

      {/* Modal de error mejorado */}
      {couponIssue && (
        <CouponStatusModal
          couponCode={couponIssue.couponCode}
          issue={couponIssue.result}
          onContinueWithoutCoupon={continueWithoutCoupon}
          onUseAnotherCoupon={useAnotherCoupon}
        />
      )}

      {showErrorModal && error && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div 
            className="bg-white rounded-xl shadow-2xl max-w-md w-full mx-4 transform transition-all animate-slideUp"
            role="dialog"
            aria-modal="true"
            aria-labelledby="error-title"
          >
            {/* Header con ícono y botón cerrar */}
            <div className="relative px-6 pt-6 pb-4">
              <button
                type="button"
                onClick={() => {
                  setShowErrorModal(false);
                }}
                className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-full hover:bg-gray-100"
                aria-label="Cerrar"
              >
                <X size={20} />
              </button>
              
              <div className="flex items-start gap-4">
                <div className="flex-shrink-0 w-12 h-12 bg-red-100 rounded-full flex items-center justify-center">
                  <AlertCircle className="text-red-600" size={24} />
                </div>
                
                <div className="flex-1 pt-1">
                  <h3 
                    id="error-title"
                    className="text-xl font-semibold text-gray-900 mb-1"
                  >
                    Error en el pago
                  </h3>
                  <p className="text-gray-600 leading-relaxed">
                    {error.message}
                  </p>
                </div>
              </div>
            </div>

            {/* Mensaje adicional */}
            <div className="px-6 pb-6">
              <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                <p className="text-sm text-gray-700">
                  {error.code === "ERR_ORDER_TOTAL_MISMATCH" ? "Revisá las cantidades, promociones y el medio de pago. No se confirmó un importe diferente." : error.retryable
                    ? "💡 Puedes intentar realizar el pago nuevamente." 
                    : "⏰ Por favor, intenta más tarde o contacta con soporte."}
                </p>
              </div>
            </div>

            {/* Botones de acción */}
            <div className="px-6 pb-6">
              <button
                type="button"
                onClick={() => {
                  setShowErrorModal(false);
                  if (error.code === "ERR_ORDER_TOTAL_MISMATCH") setIsReviewCartOpen(true);
                }}
                className="w-full px-4 py-3 text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-all font-medium shadow-sm hover:shadow-md"
              >
                {error.code === "ERR_ORDER_TOTAL_MISMATCH" ? "Revisar carrito" : "Aceptar"}
              </button>
            </div>
          </div>
        </div>
      )}
      <CartModal isOpen={isReviewCartOpen} onClose={() => setIsReviewCartOpen(false)} />
    </div>
  );
}
