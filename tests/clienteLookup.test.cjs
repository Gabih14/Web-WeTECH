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

async function lookupCustomer(payload) {
  const lookupCode = apiSource.slice(apiSource.indexOf('function cleanAddressValue'), apiSource.indexOf('export async function apiFetch')) +
    apiSource.slice(apiSource.indexOf('export async function fetchClienteByCuit'), apiSource.indexOf('export async function verifyCoupon'));
  const { code } = transform(lookupCode, { transforms: ['typescript', 'imports'] });
  const ctx = { exports: {}, API_BASE_URL: 'https://api.example.invalid', fetch: async () => ({ ok: true,
    json: async () => payload }) };
  vm.runInNewContext(code, ctx);
  return JSON.parse(JSON.stringify(await ctx.exports.fetchClienteByCuit('30000000007')));
}

const savedCustomer = {
  razonSocial: 'Comercio Ejemplo', emailHint: 'm***@g***.***', telefonoHint: '****1234',
  observaciones: 'Entregar por la entrada lateral.',
  direccionSeparada: { calle: 'Av. Independencia', numero: '123', ciudad: 'Buenos Aires', codigoPostal: '1099' },
  direccionLink: { link: 'https://maps.google.com/?q=Av+Independencia+123', pin: { latitud: -32.99, longitud: -68.79 } },
};

test('proyeccion publica protegida no autocompleta nombre, domicilio tapado, observaciones o mapa', async () => {
  const customer=await lookupCustomer({razonSocial:null,emailHint:'m***@g***.***',telefonoHint:'****1234',direccionHint:'***',observaciones:null,direccionSeparada:null,direccionLink:null});
  assert.equal(customer.nombre,'');assert.equal(customer.observaciones,'');assert.equal(customer.direccionSeparada,null);assert.equal(customer.direccionLink,null);
  assert.equal(customer.emailHint,'m***@g***.***');
});

test("lookup reads the nested address and location, excluding unrelated fields", async () => {
  const customer = await lookupCustomer({ ...savedCustomer, otroCampo: 'private' });
  assert.deepEqual(customer, {
    nombre: savedCustomer.razonSocial, emailHint: savedCustomer.emailHint, telefonoHint: savedCustomer.telefonoHint,
    observaciones: savedCustomer.observaciones,
    direccionSeparada: savedCustomer.direccionSeparada, direccionLink: savedCustomer.direccionLink,
  });
});

test("lookup tolerates missing addresses, cleans text and rejects invalid coordinates", async () => {
  const missing = await lookupCustomer({ razonSocial: 'Test' });
  assert.equal(missing.direccionSeparada, null);
  assert.equal(missing.direccionLink, null);
  assert.equal(missing.observaciones, '');
  assert.equal((await lookupCustomer({ observaciones: null })).observaciones, '');
  assert.equal((await lookupCustomer({ observaciones: '  Entrada lateral.\nTocar timbre.  ' })).observaciones, 'Entrada lateral.\nTocar timbre.');
  for (const pin of [null, { latitud: 1 }, { latitud: 91, longitud: 1 }, { latitud: 1, longitud: Infinity }, { latitud: '1', longitud: 2 }]) {
    const customer = await lookupCustomer({ direccionSeparada: { calle: '  Av.\n Independencia  ' }, direccionLink: { pin } });
    assert.deepEqual(customer.direccionSeparada, { calle: 'Av. Independencia', numero: '', ciudad: '', codigoPostal: '' });
    assert.equal(customer.direccionLink.pin, undefined);
  }
  const zero = await lookupCustomer({ direccionLink: { pin: { latitud: 0, longitud: 0 } } });
  assert.deepEqual(zero.direccionLink.pin, { latitud: 0, longitud: 0 });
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
      clienteLookupCuit: "30000000007", normalizedFormCuit: "30000000007",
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

test('lookup fills saved addresses and preserves manual edits and newer CUITs', async () => {
  const start = checkoutSource.indexOf('const lookupClienteByCuit = useCallback(');
  const end = checkoutSource.indexOf('\n  useEffect(', start);
  const { code } = transform(checkoutSource.slice(start, end), { transforms: ['typescript'] });
  const customer = await lookupCustomer(savedCustomer);
  for (const scenario of ['saved', 'manual', 'edited', 'new-cuit', 'missing', 'partial', 'no-number', 'invalid-link']) {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    let updates = 0;
    let prefilled;
    const initial = { cuit: '30000000007', name: '', firstName: '', lastName: '',
      observaciones: scenario === 'manual' ? 'Nota manual' : '',
      street: '', number: '', city: '', postalCode: '', addressWithoutNumber: false, googleMapsUrl: '',
      billingStreet: 'manual billing' };
    if (scenario === 'manual') initial.street = 'manual street';
    let form = initial;
    const ref = { current: form };
    const noop = () => {};
    const env = {
      useCallback: fn => fn, clienteLookupInFlightRef: { current: null }, clienteLookupRequestRef: { current: 0 }, formDataRef: ref,
      fetchClienteByCuit: () => pending, normalizeCuitCuil: x => x, contactAfterLookup: noop,
      normalizeMapsUrl: value => { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; } catch { return null; } },
      getDocumentType: () => 'cuit', splitPersonalNameFromRazonSocial: () => ({}),
      wgMode: false, setWgAskIva: noop, setIsClienteLookupLoading: noop, setClienteLookupMessage: noop, setClienteRetryAt: noop, setClienteLookupCuit: noop,
      setContacts: noop, setIsPrefilledAddressLocked: noop, setPrefilledShippingAddress: value => { prefilled = value; }, setPrefilledClienteNotice: noop,
      setFormData: fn => { updates++; form = fn(ref.current); }, ApiError: class extends Error {},
    };
    const lookup = vm.runInNewContext(code + '\nlookupClienteByCuit', env);
    const work = lookup(initial.cuit);
    ref.current = { ...initial, name: 'edited',
      ...(scenario === 'edited' ? { street: 'edited street', observaciones: 'Nota editada' } : {}),
      ...(scenario === 'new-cuit' ? { cuit: 'another' } : {}) };
    const response = structuredClone(customer);
    if (scenario === 'missing') response.direccionSeparada = null;
    if (scenario === 'partial') response.direccionSeparada = { calle: 'Only street', numero: '', ciudad: '', codigoPostal: '' };
    if (scenario === 'no-number') response.direccionSeparada.numero = 'S/N';
    if (scenario === 'invalid-link') response.direccionLink.link = 'javascript:alert(1)';
    release(response);
    await work;
    if (scenario === 'new-cuit') { assert.equal(updates, 0); continue; }
    assert.equal(form.name, 'edited');
    assert.equal(form.billingStreet, 'manual billing');
    assert.equal(form.observaciones, scenario === 'manual' ? 'Nota manual' : scenario === 'edited' ? 'Nota editada' : savedCustomer.observaciones);
    if (['saved', 'no-number', 'invalid-link'].includes(scenario)) {
      assert.equal(form.street, 'Av. Independencia');
      assert.equal(form.number, scenario === 'no-number' ? '' : '123');
      assert.equal(form.addressWithoutNumber, scenario === 'no-number');
      assert.equal(form.city, 'Buenos Aires');
      assert.equal(form.postalCode, '1099');
      assert.equal(form.googleMapsUrl, scenario === 'invalid-link' ? '' : savedCustomer.direccionLink.link);
      assert.equal(prefilled.pin.latitud, -32.99);
      assert.equal(prefilled.pin.longitud, -68.79);
    } else {
      assert.equal(form.street, scenario === 'partial' ? 'Only street' : ref.current.street);
      assert.equal(form.googleMapsUrl, scenario === 'partial' ? savedCustomer.direccionLink.link : '');
      assert.equal(prefilled, null);
    }
  }
});
