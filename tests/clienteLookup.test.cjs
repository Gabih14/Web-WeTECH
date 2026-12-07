const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { transform } = require("sucrase");

const apiSource = fs.readFileSync(
  path.join(__dirname, "../src/services/api.ts"),
  "utf8"
);
const checkoutSource = fs.readFileSync(
  path.join(__dirname, "../src/components/checkout/Checkout.tsx"),
  "utf8"
);

test("customer lookup uses the public POST endpoint without authorization", () => {
  const lookup = apiSource.slice(
    apiSource.indexOf("export async function fetchClienteByCuit"),
    apiSource.indexOf("export async function verifyCoupon")
  );

  assert.match(lookup, /\/vta-cliente\/consulta/);
  assert.match(lookup, /method: "POST"/);
  assert.match(lookup, /JSON\.stringify\(\{ cuit \}\)/);
  assert.doesNotMatch(lookup, /Authorization|BEARER_TOKEN|READ_API_TOKEN|apiFetch\(/);
  assert.doesNotMatch(apiSource, /\/vta-cliente\/\$\{cuit\}/);
});

test("customer lookup reads the saved Maps link and pin when present", async () => {
  const lookupCode = apiSource.slice(
    apiSource.indexOf("function cleanAddressValue"),
    apiSource.indexOf("export async function apiFetch")
  ) + apiSource.slice(
    apiSource.indexOf("export async function fetchClienteByCuit"),
    apiSource.indexOf("export async function verifyCoupon")
  );
  const link = "https://maps.app.goo.gl/ubicacion";
  const pin = { latitud: -32.99, longitud: -68.79 };
  for (const [response, expectedLink, expectedPin] of [
    [{ direccionLink: { link, pin } }, link, pin],
    [{ direccionLink: { link } }, link],
    [{ direccionLink: null }, null],
    [{}, null],
  ]) {
    const { code } = transform(lookupCode.replace("import.meta.env.DEV", "false"), {
      transforms: ["typescript", "imports"],
    });
    const context = {
      exports: {},
      API_BASE_URL: "https://api.example",
      fetch: async () => ({
        ok: true,
        json: async () => ({
          ...response,
          direccionSeparada: { calle: "Dorrego", numero: "229", ciudad: "Mendoza" },
        }),
      }),
    };
    vm.runInNewContext(code, context);
    const customer = await context.exports.fetchClienteByCuit("20432802281");
    assert.equal(customer.direccionLink, expectedLink);
    assert.deepEqual(customer.pin, expectedPin);
    assert.equal(customer.numero, "229");
  }
});

test("a saved street without a number preselects Sin número and is ready to quote", async () => {
  const start = checkoutSource.indexOf("const lookupClienteByCuit = useCallback(");
  const end = checkoutSource.indexOf("\n  useEffect(", start);
  const { code } = transform(checkoutSource.slice(start, end), { transforms: ["typescript"] });
  const cuit = "20432802281";
  const form = { cuit, street: "", number: "", city: "", postalCode: "", addressWithoutNumber: false };
  const pin = { latitud: -32.99, longitud: -68.79 };
  let updatedForm;
  let shippingAddress;
  const noop = () => {};
  const lookup = vm.runInNewContext(`${code}\nlookupClienteByCuit`, {
    useCallback: (fn) => fn,
    clienteLookupInFlightRef: { current: null },
    clienteLookupRequestRef: { current: 0 },
    formDataRef: { current: form },
    fetchClienteByCuit: async () => ({
      calle: "Dorrego", numero: "", ciudad: "Mendoza", codigoPostal: "5500", nombre: "Cliente", pin,
    }),
    normalizeCuitCuil: (value) => value,
    contactAfterLookup: noop,
    getDocumentType: () => "cuit",
    splitPersonalNameFromRazonSocial: () => ({}),
    setIsClienteLookupLoading: noop,
    setClienteLookupMessage: noop,
    setClienteRetryAt: noop,
    setClienteLookupCuit: noop,
    setContacts: noop,
    setIsPrefilledAddressLocked: noop,
    setPrefilledClienteNotice: noop,
    setFormData: (update) => { updatedForm = update(form); },
    setPrefilledShippingAddress: (address) => { shippingAddress = address; },
  });

  await lookup(cuit);
  assert.equal(updatedForm.addressWithoutNumber, true);
  assert.equal(updatedForm.number, "");
  assert.equal(shippingAddress.addressWithoutNumber, true);
  assert.equal(shippingAddress.street, updatedForm.street);
  assert.equal(shippingAddress.pin, pin);
});

test("checkout keeps masked contact data as hints only", () => {
  assert.match(checkoutSource, /email: contactAfterLookup\(clienteData\.emailHint/);
  assert.match(checkoutSource, /telefono: contactAfterLookup\(clienteData\.telefonoHint/);
  assert.doesNotMatch(checkoutSource, /email:\s*clienteData\./);
  assert.doesNotMatch(checkoutSource, /phone:\s*clienteData\./);
  assert.match(checkoutSource, /contacto: orderContact/);
  assert.doesNotMatch(checkoutSource, /email: formData\.email|telefono: formatArgentinaMobileForApi|mobile: isMobile/);
  assert.doesNotMatch(checkoutSource + apiSource, /referencia|clienteReferenciaRef/);
});

test("checkout preserves edits, ignores stale responses and allows manual fallback", () => {
  assert.match(checkoutSource, /prev\[field\] === formAtRequestStart\[field\]/);
  assert.match(checkoutSource, /normalizeCuitCuil\(formDataRef\.current\.cuit\) !== cuit/);
  assert.match(checkoutSource, /lookupError\.status === 404/);
  assert.match(checkoutSource, /lookupError\.status === 429/);
  assert.match(checkoutSource, /const areCheckoutFieldsDisabled = !isCuitValid/);
  assert.match(checkoutSource, /clienteLookupInFlightRef\.current === cuit/);
});


test("changing CUIT clears customer fields and decisions before a new lookup", () => {
  const change = checkoutSource.slice(
    checkoutSource.indexOf('if (name === "cuit")'),
    checkoutSource.indexOf("const lookupClienteByCuit")
  );
  assert.match(change, /clienteLookupRequestRef\.current \+= 1/);
  assert.match(change, /clienteLookupInFlightRef\.current = null/);
  assert.match(change, /setContacts\(emptyCheckoutContacts\(\)\)/);
  assert.match(change, /\.\.\.emptyCheckoutCustomer\(\), cuit: nextValue/);
  assert.match(change, /setConfirmedAddress\(null\)/);
  assert.match(change, /setShippingData\(null\)/);
  assert.match(checkoutSource, /if \(normalizeCuitCuil\(prev\.cuit\) !== cuit\) return prev/);
});

test("contact reuse failures return to personal data without clearing cart or other fields", () => {
  const recovery = checkoutSource.slice(
    checkoutSource.indexOf("const rejectedContacts ="),
    checkoutSource.indexOf("if (isCouponValidationFailure(data))")
  );
  assert.match(recovery, /rejectedExistingContacts\(res.status, data\?\.message, contacts\)/);
  assert.match(recovery, /setCurrentStep\(1\)/);
  assert.match(recovery, /\.\.\.prev/);
  assert.doesNotMatch(recovery, /clearCart|emptyCheckoutCustomer|setShippingData/);
});

test("found customers advance once; incomplete, stale and editing forms stay open", () => {
  const marker = checkoutSource.indexOf("// Only advance after lookup");
  const start = checkoutSource.lastIndexOf("  useEffect(", marker);
  const end = checkoutSource.indexOf("  }, [", marker);
  const effect = checkoutSource.slice(start + "  useEffect(".length, end + "  }".length);
  const run = (overrides = {}) => {
    const steps = [];
    const state = {
      isClienteLookupLoading: false, prefilledClienteNotice: "Cliente encontrado",
      clienteLookupCuit: "20432802281", normalizedFormCuit: "20432802281",
      clienteAutoAdvanceCuitRef: { current: null }, currentStep: 1,
      canEditSavedContacts: false, isPersonalDataComplete: true,
      hasOutOfStockItems: false, items: [{}],
      setCurrentStep: (step) => steps.push(step), window: { scrollTo() {} },
      ...overrides,
    };
    vm.runInNewContext(`(${effect})()`, state);
    return { steps, state };
  };
  const found = run();
  assert.deepEqual(found.steps, [2]);
  assert.deepEqual(run({ clienteAutoAdvanceCuitRef: found.state.clienteAutoAdvanceCuitRef }).steps, []);
  for (const overrides of [
    { isClienteLookupLoading: true }, { prefilledClienteNotice: "" },
    { normalizedFormCuit: "otro-cuit" }, { isPersonalDataComplete: false },
    { canEditSavedContacts: true }, { currentStep: 3 },
    { hasOutOfStockItems: true }, { items: [] },
  ]) assert.deepEqual(run(overrides).steps, []);
});
