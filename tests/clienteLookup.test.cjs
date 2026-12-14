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

test("lookup ignores private fields even from an old server response", async () => {
  const lookupCode = apiSource.slice(apiSource.indexOf('function cleanAddressValue'), apiSource.indexOf('export async function apiFetch')) +
    apiSource.slice(apiSource.indexOf('export async function fetchClienteByCuit'), apiSource.indexOf('export async function verifyCoupon'));
  const { code } = transform(lookupCode, { transforms: ['typescript', 'imports'] });
  const ctx = { exports: {}, API_BASE_URL: 'https://api.example.invalid', fetch: async () => ({ ok: true,
    json: async () => ({ razonSocial: 'Test', emailHint: 't***', telefonoHint: '****1234', observaciones: 'private',
      direccionSeparada: { calle: 'private' }, direccionLink: { link: 'private', pin: { latitud: 1 } } }) }) };
  vm.runInNewContext(code, ctx);
  const customer = await ctx.exports.fetchClienteByCuit('20432802281');
  assert.deepEqual(Object.keys(customer).sort(), ['emailHint','nombre','telefonoHint']);
  assert.equal(customer.nombre, 'Test'); assert.equal(customer.emailHint, 't***');
});

test("lookup cannot overwrite manually entered delivery or billing addresses", () => {
  const lookup = checkoutSource.slice(checkoutSource.indexOf('const lookupClienteByCuit'), checkoutSource.indexOf('const lookupClienteByCuit') + 5500);
  assert.doesNotMatch(lookup, /clienteData\.(calle|numero|ciudad|codigoPostal|direccionLink|pin|observaciones)/);
  assert.match(lookup, /setPrefilledShippingAddress\(null\)/);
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

test('late lookup cannot change a new CUIT or overwrite manual edits', async () => {
  const start=checkoutSource.indexOf('const lookupClienteByCuit = useCallback(');
  const end=checkoutSource.indexOf('\n  useEffect(',start);
  const {code}=transform(checkoutSource.slice(start,end),{transforms:['typescript']});
  for(const changeCuit of [true,false]){
    let release; const pending=new Promise(r=>release=r); let updates=0;
    const initial={cuit:'20432802281',name:'',firstName:'',lastName:'',street:'manual street',billingStreet:'manual billing'};
    let form=initial; const ref={current:form};const noop=()=>{};
    const env={ useCallback:fn=>fn, clienteLookupInFlightRef:{current:null},clienteLookupRequestRef:{current:0},formDataRef:ref,
      fetchClienteByCuit:()=>pending,normalizeCuitCuil:x=>x, contactAfterLookup:noop,
      getDocumentType:()=> 'cuit', splitPersonalNameFromRazonSocial:()=>({}),
      setIsClienteLookupLoading:noop,setClienteLookupMessage:noop,setClienteRetryAt:noop,setClienteLookupCuit:noop,
      setContacts:noop,setIsPrefilledAddressLocked:noop,setPrefilledShippingAddress:noop,setPrefilledClienteNotice:noop,
      setFormData:fn=>{updates++;form=fn(ref.current);},ApiError:class extends Error{} };
    const lookup=vm.runInNewContext(code+'\nlookupClienteByCuit',env);
    const work=lookup(initial.cuit);
    ref.current={...initial,name:'edited',...(changeCuit?{cuit:'another'}:{})};
    release({nombre:'Fetched',emailHint:null,telefonoHint:null,calle:'private',observaciones:'private'});
    await work;
    if(changeCuit)assert.equal(updates,0);
    else {assert.equal(form.name,'edited');assert.equal(form.street,'manual street');assert.equal(form.billingStreet,'manual billing');}
  }
});
