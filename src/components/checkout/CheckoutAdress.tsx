import { consumerFetch } from "../../utils/consumerRequest";
import { MapPin, Store, Truck, AlertCircle, X, CheckCircle, Pencil } from "lucide-react"; //MapPin,
import { useCallback, useEffect, useRef, useState } from "react";
import { ShippingInfoModal } from "./ShippingInfoModal";
import { ApiError, apiFetch } from "../../services/api";
import type { ShippingQuote } from "../../types";
import {
  buildShippingAddressFingerprint,
  deliveryUnavailableMessage,
  resolveShippingDepartment,
  type PrefilledShippingAddress,
  type ShippingAddress,
  type ShippingPin,
} from "../../utils/shippingQuote";
import { normalizeMapsUrl } from "../../utils/orderAddress";
import {
  getKnownShippingZone,
} from "../../utils/deliveryEstimate";

type Props = {
  formData: ShippingAddress & {
    observaciones: string;
    googleMapsUrl: string;
  };
  handleInputChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  setShippingData: (data: ShippingQuote | null) => void;
  deliveryMethod: "pickup" | "shipping";
  setDeliveryMethod: (method: "pickup" | "shipping") => void;
  confirmedAddress: string | null;
  setConfirmedAddress: (address: string | null) => void;
  prefilledShippingAddress: PrefilledShippingAddress | null;
  onConsumePrefilledShippingAddress: () => void;
  areCheckoutFieldsDisabled: boolean;
  isPrefilledAddressLocked: boolean;
  onEditPrefilledAddress: () => void;
  allowShipping?: boolean;
  /** Pedidos WG: el servidor calcula el envio con la direccion y el punto del mapa. */
  quoteWgShipping?: (
    address: ShippingAddress,
    pin: ShippingPin
  ) => Promise<{ quote: ShippingQuote; error?: never } | { quote?: never; error: ShippingError }>;
};

type DistanceResponse = {
  distance?: string;
  duration?: string;
  destinationResolved?: string;
  originResolved?: string;
  pin?: ShippingPin;
  raw?: {
    distance?: {
      text: string;
      value: number;
    };
    duration?: {
      text: string;
      value: number;
    };
    status?: string;
  };
  error?: string;
  detail?: string;
  needsMoreSpecificAddress?: boolean;
};

type ShippingError = {
  message: string;
  retryable: boolean;
  title?: string;
  variant?: "error" | "warning";
  helperText?: string;
  actionText?: string;
};

type MapSelection = {
  address: string;
  distanceKm: number;
  pin: ShippingPin;
};

type LatLngLiteral = {
  lat: number;
  lng: number;
};

type GoogleLatLng = {
  lat: () => number;
  lng: () => number;
};

type GoogleMapsApi = {
  maps: {
    Map: new (
      element: HTMLElement,
      options: {
        center: LatLngLiteral;
        zoom: number;
        mapId?: string;
        mapTypeControl?: boolean;
        streetViewControl?: boolean;
        fullscreenControl?: boolean;
      }
    ) => GoogleMap;
    Geocoder: new () => GoogleGeocoder;
    marker: {
      AdvancedMarkerElement: new (options: {
        map: GoogleMap;
        position: LatLngLiteral;
        title?: string;
        gmpDraggable?: boolean;
      }) => GoogleAdvancedMarker;
    };
    routes: {
      RouteMatrix: {
        computeRouteMatrix: (request: {
          origins: string[];
          destinations: LatLngLiteral[];
          travelMode: "DRIVING";
          fields: string[];
        }) => Promise<{
          matrix: {
            rows: Array<{
              items: Array<{
                condition?: string;
                distanceMeters?: number;
                error?: unknown;
              }>;
            }>;
          };
        }>;
      };
    };
  };
};

type GoogleMap = {
  setCenter: (position: LatLngLiteral) => void;
};

type GoogleAdvancedMarker = {
  position?: LatLngLiteral | GoogleLatLng | null;
  title: string;
  gmpDraggable: boolean;
  map?: GoogleMap | null;
  addListener: (
    eventName: string,
    callback: () => void
  ) => GoogleMapsEventListener;
};

type GoogleMapsEventListener = {
  remove: () => void;
};

type GoogleGeocoder = {
  geocode: (
    request: { address?: string; location?: LatLngLiteral },
    callback: (
      results: Array<{
        formatted_address: string;
        geometry: { location: GoogleLatLng };
      }> | null,
      status: string
    ) => void
  ) => void;
};

declare global {
  interface Window {
    google?: GoogleMapsApi;
    __checkoutGoogleMapsPromise?: Promise<GoogleMapsApi>;
    __checkoutGoogleMapsReady?: () => void;
  }
}

const getShippingErrorMessage = (data: DistanceResponse) => {
  const parts = [data.error, data.detail].filter(Boolean);
  return parts.length
    ? parts.join(". ")
    : "No se pudo calcular la distancia. Verifica la dirección.";
};

const ENABLE_SHIPPING_MAP_PREVIEW = true;
const ENABLE_DISTANCE_SIMULATION = true;
const STORE_ADDRESS = "Santiago de Liniers 670, Godoy Cruz, Mendoza, Argentina";
const MANUAL_MAP_FALLBACK_POSITION = { lat: -32.9286, lng: -68.8458 };
const buildGoogleMapsSearchUrl = (address: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    address
  )}`;

const canCalculateDistance = (address: ShippingAddress) => Boolean(
  address.street.trim() &&
  (address.number.trim() || address.addressWithoutNumber) &&
  address.city.trim()
);

const hasRequiredGoogleMapsLibraries = (
  google: GoogleMapsApi | undefined
): google is GoogleMapsApi =>
  Boolean(
    google?.maps?.Map &&
    google.maps.Geocoder &&
    google.maps.marker?.AdvancedMarkerElement &&
    google.maps.routes?.RouteMatrix
  );

const loadGoogleMaps = (apiKey: string): Promise<GoogleMapsApi> => {
  if (hasRequiredGoogleMapsLibraries(window.google)) {
    return Promise.resolve(window.google);
  }

  if (window.__checkoutGoogleMapsPromise) {
    return window.__checkoutGoogleMapsPromise;
  }

  window.__checkoutGoogleMapsPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-checkout-google-maps="true"]'
    );

    if (existingScript) {
      if (window.google?.maps) {
        reject(
          new Error(
            "Google Maps se cargo sin las librerias requeridas. Recarga la pagina."
          )
        );
        return;
      }

      existingScript.addEventListener("load", () => {
        if (hasRequiredGoogleMapsLibraries(window.google)) {
          resolve(window.google);
        } else {
          reject(new Error("Google Maps no cargo las librerias requeridas."));
        }
      });
      existingScript.addEventListener("error", () => reject(new Error("No se pudo cargar Google Maps.")));
      return;
    }

    const script = document.createElement("script");
    const query = new URLSearchParams({
      key: apiKey,
      loading: "async",
      language: "es",
      region: "AR",
      v: "weekly",
      libraries: "marker,routes,geocoding",
      callback: "__checkoutGoogleMapsReady",
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${query.toString()}`;
    script.async = true;
    script.dataset.checkoutGoogleMaps = "true";
    window.__checkoutGoogleMapsReady = () => {
      if (hasRequiredGoogleMapsLibraries(window.google)) {
        resolve(window.google);
      } else {
        reject(new Error("Google Maps no cargo las librerias requeridas."));
      }
    };
    script.onerror = () => reject(new Error("No se pudo cargar Google Maps."));
    document.head.appendChild(script);
  });

  return window.__checkoutGoogleMapsPromise;
};

const getDistanceFromStore = (
  google: GoogleMapsApi,
  destination: LatLngLiteral
) => {
  const { RouteMatrix } = google.maps.routes;

  return RouteMatrix.computeRouteMatrix({
    origins: [STORE_ADDRESS],
    destinations: [destination],
    travelMode: "DRIVING",
    fields: ["distanceMeters", "condition"],
  }).then(({ matrix }) => {
    const route = matrix.rows?.[0]?.items?.[0];

    if (
      !route ||
      route.error ||
      route.condition !== "ROUTE_EXISTS" ||
      typeof route.distanceMeters !== "number"
    ) {
      throw new Error("No se pudo calcular la distancia desde el mapa.");
    }

    return route.distanceMeters / 1000;
  });
};

const getMarkerPosition = (
  marker: GoogleAdvancedMarker | null
): LatLngLiteral | null => {
  const position = marker?.position;
  if (!position) return null;

  return {
    lat: typeof position.lat === "function" ? position.lat() : position.lat,
    lng: typeof position.lng === "function" ? position.lng() : position.lng,
  };
};

const GoogleMapPicker = ({
  address,
  apiKey,
  mapId,
  editable,
  heightClass,
  onLocationChange,
}: {
  address: string;
  apiKey: string;
  mapId: string;
  editable: boolean;
  heightClass: string;
  onLocationChange: (selection: MapSelection) => void;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GoogleMap | null>(null);
  const markerRef = useRef<GoogleAdvancedMarker | null>(null);
  const geocoderRef = useRef<GoogleGeocoder | null>(null);
  const addressRef = useRef(address);
  const editableRef = useRef(editable);
  const onLocationChangeRef = useRef(onLocationChange);
  const selectionRequestRef = useRef(0);
  const [loadError, setLoadError] = useState("");

  addressRef.current = address;
  editableRef.current = editable;
  onLocationChangeRef.current = onLocationChange;

  useEffect(() => {
    if (!markerRef.current) return;

    markerRef.current.title = editable
      ? "Arrastra el marcador hasta tu domicilio"
      : "Ubicacion detectada";
    markerRef.current.gmpDraggable = editable;
  }, [editable]);

  useEffect(() => {
    let isMounted = true;
    let dragListener: GoogleMapsEventListener | null = null;
    const initialAddress = addressRef.current;

    const updateSelection = async (
      google: GoogleMapsApi,
      position: LatLngLiteral
    ) => {
      if (!editableRef.current) return;
      if (!geocoderRef.current) return;

      const requestId = ++selectionRequestRef.current;

      geocoderRef.current.geocode({ location: position }, async (results, status) => {
        if (
          !isMounted ||
          requestId !== selectionRequestRef.current ||
          status !== "OK" ||
          !results?.[0]
        ) {
          return;
        }

        try {
          const distanceKm = await getDistanceFromStore(google, position);
          if (
            !isMounted ||
            requestId !== selectionRequestRef.current
          ) {
            return;
          }

          setLoadError("");
          onLocationChangeRef.current({
            address: results[0].formatted_address,
            distanceKm,
            pin: { latitud: position.lat, longitud: position.lng },
          });
        } catch (error) {
          console.error("No se pudo procesar la ubicacion");
          if (isMounted) setLoadError("No se pudo recalcular la distancia desde el mapa.");
        }
      });
    };

    loadGoogleMaps(apiKey)
      .then((google) => {
        if (!isMounted || !containerRef.current) return;

        geocoderRef.current = new google.maps.Geocoder();
        const initializeMap = (position: LatLngLiteral) => {
          if (!isMounted || !containerRef.current) return;

          if (!mapRef.current) {
            mapRef.current = new google.maps.Map(containerRef.current, {
              center: position,
              zoom: 16,
              mapId,
              mapTypeControl: false,
              streetViewControl: false,
              fullscreenControl: false,
            });
          } else {
            mapRef.current.setCenter(position);
          }

          if (!markerRef.current) {
            markerRef.current = new google.maps.marker.AdvancedMarkerElement({
              map: mapRef.current,
              position,
              title: editableRef.current
                ? "Arrastra el marcador hasta tu domicilio"
                : "Ubicacion detectada",
              gmpDraggable: editableRef.current,
            });

            dragListener = markerRef.current.addListener("dragend", () => {
              const markerPosition = getMarkerPosition(markerRef.current);
              if (!markerPosition) return;

              updateSelection(google, markerPosition);
            });
          } else {
            markerRef.current.position = position;
            markerRef.current.title = editableRef.current
              ? "Arrastra el marcador hasta tu domicilio"
              : "Ubicacion detectada";
            markerRef.current.gmpDraggable = editableRef.current;
          }
        };

        geocoderRef.current.geocode({ address: initialAddress }, (results, status) => {
          if (!isMounted || status !== "OK" || !results?.[0]) {
            console.error("GoogleMapPicker: no se pudo geocodificar la direccion.");
            initializeMap(MANUAL_MAP_FALLBACK_POSITION);
            setLoadError("No se pudo ubicar esta direccion automaticamente. Arrastra el pin hasta tu domicilio.");
            return;
          }

          const location = results[0].geometry.location;
          initializeMap({ lat: location.lat(), lng: location.lng() });
        });
      })
      .catch(() => {
        console.error("GoogleMapPicker: no se pudo cargar Google Maps.");
        if (isMounted) setLoadError("No se pudo cargar el mapa interactivo.");
      });

    return () => {
      isMounted = false;
      selectionRequestRef.current += 1;
      dragListener?.remove();
      if (markerRef.current) {
        markerRef.current.map = null;
      }
      markerRef.current = null;
      mapRef.current = null;
      geocoderRef.current = null;
    };
  }, [apiKey, mapId]);

  return (
    <>
      <div ref={containerRef} className={`${heightClass} w-full`} />
      {loadError && (
        <p className="border-t border-yellow-100 bg-yellow-50 px-3 py-2 text-xs text-yellow-800">
          {loadError}
        </p>
      )}
    </>
  );
};

export const CheckoutAdress = ({
  formData,
  handleInputChange,
  setShippingData,
  deliveryMethod,
  setDeliveryMethod,
  confirmedAddress,
  setConfirmedAddress,
  prefilledShippingAddress,
  onConsumePrefilledShippingAddress,
  areCheckoutFieldsDisabled,
  isPrefilledAddressLocked,
  onEditPrefilledAddress,
  allowShipping = true,
  quoteWgShipping,
}: Props) => {

  const [showShippingInfo, setShowShippingInfo] = useState(false);
  const [showShippingErrorModal, setShowShippingErrorModal] = useState(false);
  const [shippingError, setShippingError] = useState<ShippingError | null>(null);
  const [pendingResolvedAddress, setPendingResolvedAddress] = useState<string | null>(null);
  const [pendingDistance, setPendingDistance] = useState<number | null>(null);
  const [pendingPin, setPendingPin] = useState<ShippingPin | null>(null);
  const [isManualMapEnabled, setIsManualMapEnabled] = useState(false);
  const streetInputRef = useRef<HTMLInputElement>(null);
  const manualMapSectionRef = useRef<HTMLDivElement>(null);
  const shippingRequestRef = useRef(0);
  const isMountedRef = useRef(false);
  const consumedPrefilledAddressRef = useRef<PrefilledShippingAddress | null>(null);
  const addressFingerprintRef = useRef("");
  const knownShippingZone = getKnownShippingZone(formData.city);
  const currentAddressFingerprint = buildShippingAddressFingerprint(formData);
  addressFingerprintRef.current = currentAddressFingerprint;
  const isShippingFormComplete = canCalculateDistance(formData);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);
  // Función para calcular el costo de envío
  const calculateShippingCost = async (
    distance: number,
    address: ShippingAddress,
    pin: ShippingPin | null | undefined
  ): Promise<{ quote: ShippingQuote; error?: never } | { quote?: never; error: ShippingError }> => {
    if (quoteWgShipping) {
      return pin
        ? quoteWgShipping(address, pin)
        : { error: { message: "No pudimos ubicar la dirección en el mapa. Revisala e intentá de nuevo.", retryable: true } };
    }
    try {
      // Redondear la distancia al entero más cercano para el endpoint
      const roundedDistance = Math.round(distance);
      const department = resolveShippingDepartment(address.city);
      const query = new URLSearchParams({
        provincia: "Mendoza",
        departamento: department,
      });
      const response = await apiFetch(
        `/stk-item/costo/${roundedDistance}?${query.toString()}`
      );
      console.log("Costo de envío recibido:");
      const itemId = typeof response?.itemId === "string"
        ? response.itemId.trim()
        : "";
      const costoTotal = Number(response?.costoTotal);

      if (!itemId || !Number.isFinite(costoTotal) || costoTotal < 0) {
        throw new Error("La API devolvió una cotización de envío inválida.");
      }

      return {
        quote: {
          distanciaEnvio: roundedDistance,
          provinciaEnvio: "Mendoza",
          departamentoEnvio: department,
          addressFingerprint: buildShippingAddressFingerprint(address),
          itemId,
          costoTotal,
        },
      };
    } catch (error) {
      console.error("Error al obtener costo de envío:");
      if (
        error instanceof ApiError && error.status === 404 &&
        error.responseMessage === "No hay un delivery disponible para la distancia y ubicacion indicadas"
      ) {
        return { error: { message: deliveryUnavailableMessage(address.city), retryable: false } };
      }
      return { error: { message: "No se pudo calcular el costo de envío.", retryable: true } };
    }
  };
  const [calculatingShipping, setCalculatingShipping] = useState(false);
  const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";
  const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  const GOOGLE_MAPS_MAP_ID =
    import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";
  const hasLoggedMissingGoogleMapsApiKeyRef = useRef(false);
  const mapQuery = encodeURIComponent(
    pendingResolvedAddress ||
    confirmedAddress ||
    `${formData.street}${formData.addressWithoutNumber ? "" : ` ${formData.number}`}, ${formData.city}, Mendoza, Argentina`
  );
  const mapUrl = `https://www.google.com/maps?q=${mapQuery}&output=embed`;
  const externalMapUrl = buildGoogleMapsSearchUrl(
    pendingResolvedAddress ||
      confirmedAddress ||
      `${formData.street}${formData.addressWithoutNumber ? "" : ` ${formData.number}`}, ${formData.city}, Mendoza, Argentina`
  );
  const areAddressInputsDisabled =
    areCheckoutFieldsDisabled || isPrefilledAddressLocked;
  const shouldHideCalculateShippingButton = Boolean(pendingResolvedAddress);

  const scrollManualMapIntoView = () => {
    window.requestAnimationFrame(() => {
      manualMapSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
  };

  const resetConfirmedShipping = () => {
    shippingRequestRef.current += 1;
    setCalculatingShipping(false);
    setPendingResolvedAddress(null);
    setPendingDistance(null);
    setPendingPin(null);
    setIsManualMapEnabled(false);
    setConfirmedAddress(null);
    setShippingData(null);
    setShowShippingErrorModal(false);
  };

  const editAddressFromMap = () => {
    if (areCheckoutFieldsDisabled) return;

    onEditPrefilledAddress();
    resetConfirmedShipping();
    window.requestAnimationFrame(() => {
      streetInputRef.current?.focus();
      streetInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  const handleMapSelection = useCallback(
    (selection: MapSelection) => {
      shippingRequestRef.current += 1;
      setCalculatingShipping(false);
      setConfirmedAddress(null);
      setShippingData(null);
      setIsManualMapEnabled(true);
      setPendingResolvedAddress(selection.address);
      setPendingDistance(selection.distanceKm);
      setPendingPin(selection.pin);
    },
    [setConfirmedAddress, setShippingData]
  );

  const renderMap = (
    title: string,
    heightClass = "h-64",
    editable = false
  ) => {
    if (!GOOGLE_MAPS_API_KEY) {
      if (!hasLoggedMissingGoogleMapsApiKeyRef.current) {
        console.warn("CheckoutAdress: VITE_GOOGLE_MAPS_API_KEY no esta configurada. Se usa iframe de Google Maps sin selector interactivo.");
        hasLoggedMissingGoogleMapsApiKeyRef.current = true;
      }

      return (
        <iframe
          title={title}
          src={mapUrl}
          className={`${heightClass} w-full`}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      );
    }

    return (
      <GoogleMapPicker
        address={decodeURIComponent(mapQuery)}
        apiKey={GOOGLE_MAPS_API_KEY}
        mapId={GOOGLE_MAPS_MAP_ID}
        editable={editable}
        heightClass={heightClass}
        onLocationChange={handleMapSelection}
      />
    );
  };

  const handleAddressInputChange = (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    if (areAddressInputsDisabled) return;

    handleInputChange(event as React.ChangeEvent<HTMLInputElement>);

    if (
      ["street", "number", "city", "postalCode", "addressWithoutNumber"].includes(event.target.name)
    ) {
      resetConfirmedShipping();
    }
  };

  const confirmPendingAddress = async () => {
    if (!pendingResolvedAddress || pendingDistance === null) {
      return;
    }

    const requestId = ++shippingRequestRef.current;
    const addressFingerprint = addressFingerprintRef.current;
    const isCurrentRequest = () =>
      isMountedRef.current && requestId === shippingRequestRef.current &&
      addressFingerprint === addressFingerprintRef.current;
    setCalculatingShipping(true);
    setShippingError(null);

    try {
      const { quote: shippingInfo, error } = await calculateShippingCost(pendingDistance, formData, pendingPin);
      if (!isCurrentRequest()) return;
      if (shippingInfo) {
        setConfirmedAddress(pendingResolvedAddress);
        setShippingData(shippingInfo);
        setPendingResolvedAddress(null);
        setPendingDistance(null);
        setPendingPin(null);
        setIsManualMapEnabled(false);
      } else {
        setShippingError(error);
        setShowShippingErrorModal(true);
        setShippingData(null);
      }
    } finally {
      if (isMountedRef.current && requestId === shippingRequestRef.current) {
        setCalculatingShipping(false);
      }
    }
  };

  const isCalculateShippingDisabled =
    calculatingShipping || !isShippingFormComplete;
  const calculateShippingHelpText = !isShippingFormComplete
    ? "Completá calle, altura (o marcá Sin número) y ciudad para calcular el envío."
    : "Calculamos distancia y costo antes de continuar.";
  // Función para obtener la distancia desde la API de Google
  const fetchDistance = async (address: PrefilledShippingAddress, useSavedLocation = false) => {
    resetConfirmedShipping();
    const requestId = ++shippingRequestRef.current;
    const addressFingerprint = buildShippingAddressFingerprint(address);
    const isCurrentRequest = () =>
      isMountedRef.current && requestId === shippingRequestRef.current &&
      addressFingerprint === addressFingerprintRef.current;
    setCalculatingShipping(true);
    try {
      if (!canCalculateDistance(address)) {
        setShippingError({
          message: "Completá calle, altura (o marcá Sin número) y ciudad para calcular el envío.",
          retryable: true,
        });
        setShowShippingErrorModal(true);
        return;
      }

      let data: DistanceResponse;

      // Simulación en desarrollo
      if (ENABLE_DISTANCE_SIMULATION && import.meta.env.DEV && !quoteWgShipping) {
          // Simular respuesta de la API
          data = {
            distance: "11 km",
            duration: "11 mins",
            destinationResolved: "33 Orientales 369, M5501AQG Mendoza, Argentina",
            originResolved: "Santiago de Liniers 670, M5501 Godoy Cruz, Mendoza, Argentina",
            raw: {
              distance: {
                text: "3.6 km",
                value: 3640,
              },
              duration: {
                text: "11 mins",
                value: 661,
              },
              status: "OK",
            },
          };
          console.log("Respuesta simulada (desarrollo):");
      } else {
        // Fetch real en producción
        const response = await consumerFetch(API_URL, "/maps/distance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            address: address.addressWithoutNumber
              ? address.street
              : `${address.street} ${address.number}`,
            city: address.city,
            province: "Mendoza",
            country: "Argentina",
            postalCode: address.postalCode || undefined,
            pin: address.pin,
          }),
        });
        data = await response.json();
        if (!isCurrentRequest()) return;
        console.log("Respuesta del backend:");

        if (
          data.needsMoreSpecificAddress || !response.ok || data.error || data.detail ||
          !data.distance || !data.destinationResolved
        ) {
          const needsCorrection = data.needsMoreSpecificAddress ?? true;
          const canSelectOnMap = needsCorrection && Boolean(GOOGLE_MAPS_API_KEY);
          if (needsCorrection) onEditPrefilledAddress();
          setIsManualMapEnabled(canSelectOnMap);
          setShippingError({
            message: needsCorrection
              ? "No pudimos ubicar la dirección. Completala o corregila y volvé a calcular el envío."
              : getShippingErrorMessage(data),
            retryable: needsCorrection,
            title: needsCorrection ? "Revisá la dirección de entrega" : "Error al calcular envío",
            variant: needsCorrection ? "warning" : "error",
            helperText: canSelectOnMap
              ? "También podés arrastrar el pin en el mapa hasta el lugar exacto de entrega."
              : undefined,
            actionText: canSelectOnMap ? "Ir al mapa" : undefined,
          });
          setShowShippingErrorModal(true);
          return;
        }
      }

      if (data && data.distance && data.destinationResolved) {
        if (!isCurrentRequest()) return;
        const previewDistanceText = data.distance;
        const previewDistanceValue = parseFloat(previewDistanceText.replace(" km", ""));

        if (!Number.isFinite(previewDistanceValue)) {
          setShippingError({ message: "No se pudo interpretar la distancia de envÃ­o.", retryable: true });
          setShowShippingErrorModal(true);
          return;
        }

        if (ENABLE_SHIPPING_MAP_PREVIEW && !useSavedLocation) {
          setPendingResolvedAddress(data.destinationResolved);
          setPendingDistance(previewDistanceValue);
          setPendingPin(address.pin ?? data.pin ?? null);
          return;
        }

        const isConfirmed = useSavedLocation || window.confirm(
          `¿Este es tu domicilio?\n\n${data.destinationResolved}\n\nPresiona "Aceptar" si es correcto, o "Cancelar" para volver a intentarlo con datos más precisos.`
        );

        if (!isConfirmed) {
          setCalculatingShipping(false);
          setConfirmedAddress(null);
          return;
        }

        setIsManualMapEnabled(false);

        const { quote: shippingInfo, error } = await calculateShippingCost(
          previewDistanceValue, address, address.pin ?? data.pin
        );
        if (!isCurrentRequest()) return;
        if (shippingInfo) {
          setConfirmedAddress(data.destinationResolved);
          setShippingData(shippingInfo);
        } else {
          setShippingError(error);
          setShowShippingErrorModal(true);
          setShippingData(null);
        }
      } else {
        setShippingError({ message: getShippingErrorMessage(data), retryable: true });
        setIsManualMapEnabled(true);
        setShowShippingErrorModal(true);
      }
    } catch (error) {
      if (!isCurrentRequest()) return;
      console.error("Error al obtener la distancia:");
      setShippingError({ message: "Hubo un error al calcular la distancia. Inténtalo de nuevo.", retryable: true });
      setIsManualMapEnabled(false);
      setShowShippingErrorModal(true);
    } finally {
      if (isMountedRef.current && requestId === shippingRequestRef.current) {
        setCalculatingShipping(false);
      }
    }
  };

  // La cotización puede esperar hasta que el cliente elija envío en este paso.
  useEffect(() => {
    if (
      deliveryMethod !== "shipping" ||
      !prefilledShippingAddress ||
      consumedPrefilledAddressRef.current === prefilledShippingAddress ||
      buildShippingAddressFingerprint(prefilledShippingAddress) !== currentAddressFingerprint
    ) return;

    consumedPrefilledAddressRef.current = prefilledShippingAddress;
    onConsumePrefilledShippingAddress();
    void fetchDistance(prefilledShippingAddress, Boolean(normalizeMapsUrl(formData.googleMapsUrl)));
  });

  // Cuando cambia el método de entrega:
  const handleDeliveryMethod = (method: "pickup" | "shipping") => {
    setDeliveryMethod(method);
    if (method === "pickup") {
      resetConfirmedShipping();
    }
    // Si es shipping, el costo se calcula con fetchDistance
  };

  return (
    <div className="bg-white p-6 rounded-lg shadow-md">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-medium text-gray-900">
            Método de Entrega
          </h2>
          {isPrefilledAddressLocked && (
            <p className="mt-1 text-sm text-gray-600">
              La direccion precargada queda protegida hasta que elijas editarla.
            </p>
          )}
        </div>
        {isPrefilledAddressLocked && (
          <button
            type="button"
            onClick={onEditPrefilledAddress}
            className="inline-flex items-center justify-center gap-2 rounded-md border border-yellow-500 bg-white px-3 py-2 text-sm font-medium text-yellow-800 transition hover:bg-yellow-50"
          >
            <Pencil className="h-4 w-4" />
            Editar direccion
          </button>
        )}
      </div>
      <div className="space-y-4">
        <div className="flex flex-col md:flex-row w-full gap-2">
          <button
            type="button"
            onClick={() => handleDeliveryMethod("pickup")}
            className={`flex-1 flex items-center justify-center px-4 py-3 rounded-lg border-2 transition-all
      ${deliveryMethod === "pickup"
                ? "border-yellow-600 bg-yellow-50 text-yellow-700"
                : "border-gray-300 hover:border-gray-400"
              }
    `}
          >
            <Store className="h-5 w-5 mr-2" />
            Retiro en Local
          </button>
          {allowShipping && <button
            type="button"
            onClick={() => handleDeliveryMethod("shipping")}
            className={`flex-1 flex items-center justify-center px-4 py-3 rounded-lg border-2 transition-all
      ${deliveryMethod === "shipping"
                ? "border-yellow-600 bg-yellow-50 text-yellow-700"
                : "border-gray-300 hover:border-gray-400"
              }
    `}
          >
            <Truck className="h-5 w-5 mr-2" />
            Envío a Domicilio
          </button>}
        </div>

        {deliveryMethod === "pickup" && (
          <div className="bg-gray-50 p-4 rounded-lg">
            <h3 className="font-medium text-gray-900">Dirección del Local</h3>
            <p className="mt-2 text-gray-600">
              Santiago de Liniers 670
              <br />
              Godoy Cruz, Mendoza
              <br />
              Horario: Lunes a Viernes{" "}
              <span className="font-bold">10:00 - 19:00</span>
              <br />
              Sábados: <span className="font-bold">10:00 - 14:00</span>
              <br />
              <br />
              <a
                href="https://maps.app.goo.gl/NbjkqZgv72pkWcTR8"
                target="_blank"
                rel="noopener noreferrer"
                className="bg-yellow-500 text-white px-4 py-2 rounded-lg shadow hover:bg-yellow-700 transition"
              >
                Ver en Google Maps
              </a>
            </p>
          </div>
        )}

        {/* Con WG, retirar no necesita domicilio. */}
        {(!quoteWgShipping || deliveryMethod === "shipping") && <div className="space-y-4">
          <p className="text-sm text-gray-600 bg-blue-50 p-3 rounded-md border border-blue-100">
            <MapPin className="inline-block h-4 w-4 mr-1 text-blue-500" />
            Completá tu dirección para que podamos registrar correctamente el pedido.
          </p>
          {deliveryMethod === "shipping" && (
            <p className="text-sm text-gray-600 bg-blue-50 p-3 rounded-md border border-blue-100">
              <MapPin className="inline-block h-4 w-4 mr-1 text-blue-500" />
              Solo se muestran las provincias donde se realizan envíos
            </p>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="country"
                className="block text-sm font-medium text-gray-700"
              >
                País
              </label>
              <input
                type="text"
                id="country"
                value="Argentina"
                disabled
                className="mt-1 p-2 block w-full rounded-md border-gray-300 bg-gray-100 cursor-not-allowed shadow-sm"
              />
            </div>
            <div>
              <label
                htmlFor="province"
                className="block text-sm font-medium text-gray-700"
              >
                Provincia
              </label>
              <input
                type="text"
                id="province"
                value="Mendoza"
                disabled
                className="mt-1 p-2 block w-full rounded-md border-gray-300 bg-gray-100 cursor-not-allowed shadow-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="street"
                className="block text-sm font-medium text-gray-700"
              >
                Calle
              </label>
              <input
                ref={streetInputRef}
                type="text"
                id="street"
                name="street"
                value={formData.street}
                onChange={handleAddressInputChange}
                required
                disabled={areAddressInputsDisabled}
                className="mt-1 p-2 block w-full rounded-md border-2 border-gray-300 shadow-sm focus:border-yellow-500 focus:ring-yellow-500 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                placeholder="Ej: Santiago de Liniers"
              />
            </div>
            <div>
              <label
                htmlFor="number"
                className="block text-sm font-medium text-gray-700"
              >
                Número
              </label>
              <input
                type="text"
                id="number"
                name="number"
                value={formData.number}
                onChange={handleAddressInputChange}
                required={!formData.addressWithoutNumber}
                disabled={areAddressInputsDisabled || formData.addressWithoutNumber}
                className="mt-1 p-2 block w-full rounded-md border-2 border-gray-300 shadow-sm focus:border-yellow-500 focus:ring-yellow-500 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                placeholder="Ej: 670"
              />
              <label className="mt-2 flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  name="addressWithoutNumber"
                  checked={formData.addressWithoutNumber}
                  onChange={handleAddressInputChange}
                  disabled={areAddressInputsDisabled}
                  className="h-4 w-4 rounded border-gray-300 text-yellow-600 focus:ring-yellow-500 disabled:cursor-not-allowed"
                />
                Sin número
              </label>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="city"
                className="block text-sm font-medium text-gray-700"
              >
                Ciudad
              </label>
              <input
                type="text"
                id="city"
                name="city"
                value={formData.city}
                onChange={handleAddressInputChange}
                required
                disabled={areAddressInputsDisabled}
                className="mt-1 p-2 block w-full rounded-md border-2 border-gray-300 shadow-sm focus:border-yellow-500 focus:ring-yellow-500 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                placeholder="Ej: Godoy Cruz"
              />
            </div>
            <div>
              <label
                htmlFor="postalCode"
                className="block text-sm font-medium text-gray-700"
              >
                Código Postal
              </label>
              <input
                type="text"
                id="postalCode"
                name="postalCode"
                value={formData.postalCode}
                onChange={handleAddressInputChange}
                required
                disabled={areAddressInputsDisabled}
                className="mt-1 p-2 block w-full rounded-md border-2 border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                placeholder="Ej: 5501"
              />
              {deliveryMethod === "shipping" && !formData.postalCode.trim() && (
                <p className="mt-1 text-xs text-gray-600">Completá el código postal para continuar con el pedido.</p>
              )}
            </div>
          </div>
          <div>
            <label
              htmlFor="observaciones"
              className="block text-sm font-medium text-gray-700"
            >
              Observaciones (opcional)
            </label>
            <textarea
              id="observaciones"
              name="observaciones"
              value={formData.observaciones}
              onChange={handleAddressInputChange}
              rows={3}
              disabled={areAddressInputsDisabled}
              className="mt-1 p-2 block w-full rounded-md border-2 border-gray-300 shadow-sm focus:border-yellow-500 focus:ring-yellow-500 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
              placeholder="Ej: Casa con portón azul, timbre 2B"
            />
          </div>
          {ENABLE_SHIPPING_MAP_PREVIEW &&
            deliveryMethod === "shipping" &&
            isShippingFormComplete &&
            isManualMapEnabled &&
            GOOGLE_MAPS_API_KEY &&
            !confirmedAddress && (
              <div
                ref={manualMapSectionRef}
                className="overflow-hidden rounded-lg border-2 border-yellow-400 bg-white shadow-lg shadow-yellow-200/60 ring-4 ring-yellow-100"
              >
                {renderMap(
                  "Seleccion manual de ubicacion en Google Maps",
                  "h-72",
                  true
                )}
                <p className="border-t border-yellow-200 bg-yellow-50 px-3 py-2 text-sm text-yellow-900">
                  No pudimos ubicar la dirección automáticamente.
                  <strong> Arrastrá el pin hasta tu domicilio.</strong>
                </p>
              </div>
            )}
          {deliveryMethod === "shipping" && (
            <>
              {!shouldHideCalculateShippingButton && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      void fetchDistance(formData);
                    }}
                    disabled={isCalculateShippingDisabled || calculatingShipping}
                    aria-busy={calculatingShipping}
                    className="
    group inline-flex min-h-12 w-full items-center justify-center gap-2
    rounded-lg border-2 border-yellow-500 bg-yellow-300
    px-4 py-3 text-sm font-semibold text-gray-900
    shadow-lg shadow-yellow-300/40
    transition-all duration-200
    hover:-translate-y-0.5 hover:bg-yellow-400 hover:shadow-xl hover:shadow-yellow-300/50
    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-500 focus-visible:ring-offset-2
    active:scale-[0.98]
    disabled:cursor-not-allowed disabled:border-gray-200 disabled:bg-gray-100 disabled:text-gray-400 disabled:shadow-none
    disabled:hover:translate-y-0 disabled:active:scale-100
    motion-reduce:transform-none motion-reduce:transition-none
    sm:min-h-14 sm:px-5 sm:text-base
  "
                  >
                    {calculatingShipping ? (
                      <>
                        <span
                          className="h-4 w-4 rounded-full border-2 border-gray-700 border-t-transparent animate-spin motion-reduce:animate-none sm:h-5 sm:w-5"
                          aria-hidden="true"
                        />
                        <span>Calculando envío...</span>
                      </>
                    ) : confirmedAddress ? (
                      <>
                        <CheckCircle
                          className="h-5 w-5 flex-shrink-0 text-green-700 transition-transform duration-200 group-hover:scale-105 group-disabled:text-gray-400 motion-reduce:transition-none"
                          aria-hidden="true"
                        />
                        <span>Recalcular envío</span>
                      </>
                    ) : (
                      <>
                        <Truck
                          className="h-5 w-5 flex-shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 group-disabled:text-gray-400 motion-reduce:transform-none motion-reduce:transition-none"
                          aria-hidden="true"
                        />
                        <span>Calcular costo de envío</span>
                      </>
                    )}
                  </button>
                  {!confirmedAddress && (
                    <p
                      className={`text-xs leading-5 sm:text-sm ${isCalculateShippingDisabled
                          ? "text-gray-500"
                          : "text-gray-700"
                        }`}
                    >
                      {calculateShippingHelpText}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowShippingInfo(true);
                    }}
                    className="text-left text-xs font-semibold text-yellow-800 underline decoration-yellow-500 decoration-2 underline-offset-2 hover:text-gray-950 sm:text-sm"
                  >
                    Información de envíos
                  </button>
                </div>
              )}
              {confirmedAddress && (
                <div className="mt-2 p-3 rounded bg-green-50 border border-green-200 text-green-700 text-sm">
                  <strong>Ubicación confirmada:</strong>
                  <div>{confirmedAddress}</div>
                </div>
              )}
              {ENABLE_SHIPPING_MAP_PREVIEW && pendingResolvedAddress && (
                <div className="mt-3 rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-sm text-gray-800">
                  <div className="flex items-start gap-2">
                    <MapPin className="mt-0.5 h-5 w-5 flex-shrink-0 text-yellow-700" />
                    <div>
                      <strong>
                        {isManualMapEnabled
                          ? "Revisa la ubicacion seleccionada:"
                          : "Revisa la ubicacion detectada:"}
                      </strong>
                      <div>{pendingResolvedAddress}</div>
                      {pendingDistance !== null && (
                        <div className="mt-1 text-xs text-gray-600">
                          Distancia estimada: {pendingDistance.toFixed(1)} km
                        </div>
                      )}
                    </div>
                  </div>
                  {!isManualMapEnabled && (
                    <div className="mt-3 overflow-hidden rounded-lg border border-yellow-200 bg-white">
                      {renderMap(
                        "Ubicacion detectada en Google Maps",
                        "h-64",
                        false
                      )}
                      <p className="border-t border-yellow-200 px-3 py-2 text-xs text-yellow-900">
                        El mapa es una referencia visual de la direccion detectada.
                      </p>
                    </div>
                  )}
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={confirmPendingAddress}
                      disabled={calculatingShipping}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-green-600 px-4 py-2 font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:bg-gray-300"
                    >
                      <CheckCircle className="h-4 w-4" />
                      Confirmar ubicacion
                    </button>
                    <a
                      href={externalMapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-yellow-500 bg-white px-4 py-2 font-semibold text-yellow-800 transition hover:bg-yellow-100"
                    >
                      <MapPin className="h-4 w-4" />
                      Ver mapa ampliado
                    </a>
                    <button
                      type="button"
                      onClick={editAddressFromMap}
                      className="inline-flex flex-1 items-center justify-center rounded-lg border border-gray-300 bg-white px-4 py-2 font-semibold text-gray-700 transition hover:bg-gray-50"
                    >
                      Modificar ubicacion
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          {/* Modal */}
          {showShippingInfo && (
            <ShippingInfoModal
              open={showShippingInfo}
              onClose={() => {
                setShowShippingInfo(false);
              }}
              knownZone={knownShippingZone}
            />
          )}

          {/* Modal de error de envío */}
          {showShippingErrorModal && shippingError && !showShippingInfo && (
            <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4">
              <div
                className="bg-white rounded-xl shadow-2xl max-w-md w-full mx-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="shipping-error-title"
              >
                <div className="relative px-6 pt-6 pb-4">
                  <button
                    type="button"
                    onClick={() => {
                      setShowShippingErrorModal(false);
                    }}
                    className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-full hover:bg-gray-100"
                    aria-label="Cerrar"
                  >
                    <X size={20} />
                  </button>
                  <div className="flex items-start gap-4">
                    <div
                      className={`flex-shrink-0 w-12 h-12 rounded-full flex items-center justify-center ${
                        shippingError.variant === "warning"
                          ? "bg-yellow-100"
                          : "bg-red-100"
                      }`}
                    >
                      <AlertCircle
                        className={
                          shippingError.variant === "warning"
                            ? "text-yellow-700"
                            : "text-red-600"
                        }
                        size={24}
                      />
                    </div>
                    <div className="flex-1 pt-1">
                      <h3
                        id="shipping-error-title"
                        className="text-xl font-semibold text-gray-900 mb-1"
                      >
                        {shippingError.title || "Error al calcular envío"}
                      </h3>
                      <p className="text-gray-600 leading-relaxed">
                        {shippingError.message}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="px-6 pb-6">
                  <div
                    className={`rounded-lg p-4 border ${
                      shippingError.variant === "warning"
                        ? "border-yellow-200 bg-yellow-50"
                        : "border-gray-200 bg-gray-50"
                    }`}
                  >
                    <p className="text-sm text-gray-700">
                      {shippingError.helperText ||
                        (shippingError.retryable
                          ? "Podés intentar calcular nuevamente."
                          : "Por favor, intenta más tarde o contacta con soporte.")}
                    </p>
                  </div>
                </div>
                <div className="px-6 pb-6">
                  <button
                    type="button"
                    onClick={() => {
                      setShowShippingErrorModal(false);
                      if (isManualMapEnabled) {
                        scrollManualMapIntoView();
                      }
                    }}
                    className={`w-full px-4 py-3 rounded-lg transition-all font-medium shadow-sm hover:shadow-md ${
                      shippingError.variant === "warning"
                        ? "bg-yellow-500 text-gray-900 hover:bg-yellow-600"
                        : "bg-blue-600 text-white hover:bg-blue-700"
                    }`}
                  >
                    {shippingError.actionText || "Aceptar"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>}
      </div>
    </div>
  );
};
