const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { transform } = require("sucrase");

require("sucrase/register/ts");

const {
  buildShippingAddressFingerprint,
  buildShippingOrderPayloadFields,
  deliveryUnavailableMessage,
  isShippingQuoteCurrent,
  resolveShippingDepartment,
} = require("../src/utils/shippingQuote.ts");
const { buildOrderAddressPayload } = require("../src/utils/orderAddress.ts");

const address = {
  street: "Sarmiento",
  number: "123",
  addressWithoutNumber: false,
  city: "Godoy Cruz",
  postalCode: "5501",
};

test("la equivalencia de cotización tolera mayúsculas y espacios sin afectar otras localidades", () => {
  assert.equal(resolveShippingDepartment("  LA   Consulta- san   CARLOS  "), "San Carlos");
  assert.equal(resolveShippingDepartment("  Godoy Cruz  "), "Godoy Cruz");
  assert.equal(resolveShippingDepartment("Otra localidad - San Carlos"), "Otra localidad - San Carlos");
});

/** Ejecuta la cotizacion real del componente; quoteWgShipping solo existe en pedidos WG. */
async function quoteFromComponent(quoteWgShipping, mapsPin) {
  const source = fs.readFileSync(path.join(__dirname, "../src/components/checkout/CheckoutAdress.tsx"), "utf8");
  const costSource = source.slice(
    source.indexOf("const calculateShippingCost ="),
    source.indexOf("const [calculatingShipping")
  );
  const distanceSource = source.slice(
    source.indexOf("const fetchDistance ="),
    source.indexOf("// La cotización puede esperar")
  );
  const { code } = transform(`${costSource}\n${distanceSource}`.replace("import.meta.env.DEV", quoteWgShipping ? "true" : "false"), {
    transforms: ["typescript"],
  });
  const destination = {
    ...address,
    city: "La Consulta - San Carlos",
    pin: mapsPin ? undefined : { latitud: -33.74, longitud: -69.12 },
  };
  const noop = () => {};
  let mapsRequest;
  let costRequest;
  let shippingQuote;
  const fetchDistance = vm.runInNewContext(`${code}\nfetchDistance`, {
    API_URL: "https://api.example",
    BEARER_TOKEN: "test",
    quoteWgShipping,
    // En desarrollo NG simula la distancia; un pedido WG siempre consulta la real.
    ENABLE_DISTANCE_SIMULATION: Boolean(quoteWgShipping),
    ENABLE_SHIPPING_MAP_PREVIEW: true,
    URLSearchParams,
    console: { log: noop, error: noop },
    buildShippingAddressFingerprint,
    resolveShippingDepartment,
    resetConfirmedShipping: noop,
    canCalculateDistance: () => true,
    isMountedRef: { current: true },
    shippingRequestRef: { current: 0 },
    addressFingerprintRef: { current: buildShippingAddressFingerprint(destination) },
    setCalculatingShipping: noop,
    setIsManualMapEnabled: noop,
    setConfirmedAddress: noop,
    setShippingData: (value) => { shippingQuote = value; },
    setShippingError: (error) => assert.fail(error.message),
    consumerFetch: async (base, endpoint, { body }) => {
      const url = base + endpoint;
      mapsRequest = { url, body: JSON.parse(body) };
      return { ok: true, json: async () => ({ distance: "110 km", destinationResolved: "Sarmiento 123", pin: mapsPin }) };
    },
    apiFetch: async (url) => {
      costRequest = new URL(url, "https://api.example");
      return { itemId: "ENV-VU-UCO-EXPENVSER", costoTotal: 7999 };
    },
  });

  await fetchDistance(destination, true);
  return { mapsRequest, costRequest, shippingQuote, destination };
}

test("con WG el envio lo cotiza el servidor con el punto del mapa, sin costo NG ni distancia simulada", async () => {
  const mapsPin = { latitud: -33.7, longitud: -69.1 };
  const asked = [];
  const { mapsRequest, costRequest, shippingQuote } = await quoteFromComponent(async (to, pin) => {
    asked.push([to.city, pin]);
    return { quote: { costoTotal: 1500 } };
  }, mapsPin);
  assert.ok(mapsRequest);
  assert.equal(costRequest, undefined);
  assert.deepEqual(asked, [["La Consulta - San Carlos", mapsPin]]);
  assert.equal(shippingQuote.costoTotal, 1500);
});

test("la cotización con pin conserva la localidad en Maps y facturación y usa San Carlos para la tarifa", async () => {
  const { mapsRequest, costRequest, shippingQuote, destination } = await quoteFromComponent();
  assert.equal(mapsRequest.url, "https://api.example/maps/distance");
  assert.equal(mapsRequest.body.city, "La Consulta - San Carlos");
  assert.deepEqual(mapsRequest.body.pin, destination.pin);
  assert.equal(costRequest.pathname, "/stk-item/costo/110");
  assert.equal(costRequest.searchParams.get("departamento"), "San Carlos");
  assert.equal(shippingQuote.itemId, "ENV-VU-UCO-EXPENVSER");
  assert.equal(isShippingQuoteCurrent(shippingQuote, destination), true);
  assert.equal(isShippingQuoteCurrent({ ...shippingQuote, departamentoEnvio: destination.city }, destination), false);
  assert.equal(isShippingQuoteCurrent(shippingQuote, { ...destination, number: "125" }), false);
  assert.equal(isShippingQuoteCurrent(shippingQuote, { ...destination, city: "San Carlos" }), false);
  assert.deepEqual(buildShippingOrderPayloadFields("shipping", shippingQuote, shippingQuote.costoTotal), {
    costo_envio: 7999,
    distancia_envio: 110,
    provincia_envio: "Mendoza",
    departamento_envio: "San Carlos",
  });
  const orderAddress = buildOrderAddressPayload({ originalAddress: destination, googleFormattedAddress: "Sarmiento 123" });
  assert.equal(orderAddress.billing_address.city, "La Consulta - San Carlos");
});

test("el mensaje sin delivery incluye la localidad y el departamento", () => {
  assert.equal(
    deliveryUnavailableMessage("La Consulta - San Carlos"),
    "No hay un delivery disponible para La Consulta, San Carlos"
  );
  assert.equal(
    deliveryUnavailableMessage("Godoy Cruz"),
    "No hay un delivery disponible para Godoy Cruz"
  );
});

const quote = {
  distanciaEnvio: 18,
  provinciaEnvio: "Mendoza",
  departamentoEnvio: "Godoy Cruz",
  addressFingerprint: buildShippingAddressFingerprint(address),
  itemId: "ENV-ZE-ZECARGAS",
  costoTotal: 9999,
};

test("shipping envía la geografía usada para cotizar y el costo", () => {
  assert.deepEqual(buildShippingOrderPayloadFields("shipping", quote, 9999), {
    costo_envio: 9999,
    distancia_envio: 18,
    provincia_envio: "Mendoza",
    departamento_envio: "Godoy Cruz",
  });
});

test("un cambio de dirección invalida la cotización y exige recotizar", () => {
  assert.equal(isShippingQuoteCurrent(quote, address), true);
  assert.equal(isShippingQuoteCurrent(quote, { ...address, number: "125" }), false);
  assert.equal(isShippingQuoteCurrent(quote, { ...address, city: "Guaymallén" }), false);
});

test("pickup fuerza costo cero y no conserva geografía anterior", () => {
  assert.deepEqual(buildShippingOrderPayloadFields("pickup", quote, 9999), {
    costo_envio: 0,
  });
});
