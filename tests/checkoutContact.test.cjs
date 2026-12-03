const test = require("node:test");
const assert = require("node:assert/strict");
require("sucrase/register/ts");
const {
  buildOrderContact, contactAfterLookup, emptyCheckoutContacts,
  emptyCheckoutCustomer, isCompleteContact, rejectedExistingContacts,
} = require("../src/utils/checkoutContact.ts");

const saved = () => ({
  email: { hint: "ma***@ejemplo.com", mode: "existing" },
  telefono: { hint: "261***1234", mode: "existing" },
});
const email = "nuevo@ejemplo.com";
const phone = "2615551234";

test("conservar ambos contactos no requiere reescribirlos ni envía valor", () => {
  const loaded = {
    email: contactAfterLookup("ma***@ejemplo.com"),
    telefono: contactAfterLookup("261***1234"),
  };
  assert.deepEqual(buildOrderContact(loaded, "", ""), {
    email: { usarExistente: true }, telefono: { usarExistente: true },
  });
  assert.deepEqual(buildOrderContact(saved(), "", ""), {
    email: { usarExistente: true }, telefono: { usarExistente: true },
  });
  // Even a stale form value never leaks into a confirmed contact.
  assert.equal(JSON.stringify(buildOrderContact(saved(), "ma***@ejemplo.com", "261***1234")).includes("*"), false);
});

for (const field of ["email", "telefono"]) {
  test(`editar solo ${field} conserva el otro contacto`, () => {
    const contacts = saved();
    contacts[field].mode = "edit";
    const result = buildOrderContact(contacts, field === "email" ? email : "", field === "telefono" ? phone : "");
    const other = field === "email" ? "telefono" : "email";
    assert.deepEqual(result[field], { usarExistente: false, valor: field === "email" ? email : phone });
    assert.deepEqual(result[other], { usarExistente: true });
  });
}

test("editar ambos envía datos completos y valida cada campo", () => {
  const contacts = saved();
  contacts.email.mode = contacts.telefono.mode = "edit";
  assert.deepEqual(buildOrderContact(contacts, ` ${email} `, phone), {
    email: { usarExistente: false, valor: email },
    telefono: { usarExistente: false, valor: phone },
  });
  for (const value of ["", "incorrecto", "a@b", "ma***@ejemplo.com"]) {
    assert.equal(buildOrderContact(contacts, value, phone), null);
  }
  for (const value of ["", "123", "261***1234", "02615551234", "261555123x"]) {
    assert.equal(buildOrderContact(contacts, email, value), null);
  }
});

test("cliente nuevo requiere ambos datos completos", () => {
  const contacts = emptyCheckoutContacts();
  assert.equal(buildOrderContact(contacts, "", ""), null);
  assert.equal(buildOrderContact(contacts, email, ""), null);
  assert.equal(buildOrderContact(contacts, "", phone), null);
  assert.deepEqual(buildOrderContact(contacts, email, phone), {
    email: { usarExistente: false, valor: email }, telefono: { usarExistente: false, valor: phone },
  });
});

for (const field of ["email", "telefono"]) {
  test(`contacto faltante: ${field} debe completarse, el otro puede conservarse`, () => {
    const contacts = saved();
    contacts[field] = contactAfterLookup("  ");
    assert.equal(contacts[field].mode, "edit");
    assert.equal(buildOrderContact(contacts, "", ""), null);
    assert.ok(buildOrderContact(contacts, field === "email" ? email : "", field === "telefono" ? phone : ""));
    contacts[field].mode = "existing";
    assert.equal(buildOrderContact(contacts, email, phone), null);
  });
}

test("consulta tardía conserva datos completos escritos manualmente", () => {
  assert.deepEqual(contactAfterLookup("ma***@ejemplo.com", email), {
    hint: "ma***@ejemplo.com", mode: "edit",
  });
});

test("cambio de CUIT reinicia datos personales, contactos y direcciones", () => {
  const fields = emptyCheckoutCustomer();
  for (const [field, value] of Object.entries(fields)) {
    assert.equal(value, field === "addressWithoutNumber" ? false : "", field);
  }
  const contacts = emptyCheckoutContacts();
  assert.equal(contacts.email.hint, null);
  assert.equal(contacts.telefono.hint, null);
  assert.equal(buildOrderContact(contacts, fields.email, fields.phone), null);
});

test("400 identifica contactos conservados rechazados y permite completar sin repetir el otro", () => {
  const contacts = saved();
  const rejected = rejectedExistingContacts(400, "Completá telefono con un dato válido; no se puede usar el dato guardado o está incompleto.", contacts);
  assert.deepEqual(rejected, ["telefono"]);
  for (const field of rejected) contacts[field] = contactAfterLookup(null);
  assert.equal(buildOrderContact(contacts, "", ""), null);
  assert.deepEqual(buildOrderContact(contacts, "", phone), {
    email: { usarExistente: true }, telefono: { usarExistente: false, valor: phone },
  });
  assert.deepEqual(rejectedExistingContacts(400, ["Completá email y teléfono con datos válidos."], saved()), ["email", "telefono"]);
  assert.deepEqual(rejectedExistingContacts(400, "El contacto de checkout no es válido.", saved()), ["email", "telefono"]);
  assert.deepEqual(rejectedExistingContacts(400, "Importes inválidos", saved()), []);
  assert.deepEqual(rejectedExistingContacts(500, "email", saved()), []);
});

test("los contactos ocultos nunca se validan como datos completos", () => {
  assert.equal(isCompleteContact("email", "ma***@ejemplo.com"), false);
  assert.equal(isCompleteContact("telefono", "261***1234"), false);
});
// Render the real personal-data component to verify which inputs are required.
const fs = require("node:fs");
const { transform } = require("sucrase");
const previousTsxLoader = require.extensions[".tsx"];
require.extensions[".tsx"] = (module, filename) => {
  module._compile(transform(fs.readFileSync(filename, "utf8"), {
    transforms: ["typescript", "jsx", "imports"], jsxRuntime: "automatic", filePath: filename,
  }).code, filename);
};
const { CheckoutPersonal } = require("../src/components/checkout/CheckoutPersonal.tsx");
require.extensions[".tsx"] = previousTsxLoader;
const { renderToStaticMarkup } = require("react-dom/server");
const renderPersonal = (contacts, values = {}, canEditSavedContacts = false) => renderToStaticMarkup(CheckoutPersonal({
  formData: { ...emptyCheckoutCustomer(), cuit: "20432802281", ...values },
  contacts, canEditSavedContacts, documentType: "cuil", handleInputChange() {},
  arePersonalFieldsDisabled: false, isClienteLookupLoading: false,
  isPrefilledClienteLocked: false, onEditPrefilledCliente() {}, showCuitHelp: false,
  lookupMessage: "", showRetryLookup: false, canRetryLookup: true, onRetryLookup() {},
}));

test("UI: contactos confirmados muestran pistas y no exigen inputs completos", () => {
  const html = renderPersonal(saved());
  assert.match(html, /ma\*\*\*@ejemplo.com/);
  assert.match(html, /261\*\*\*1234/);
  assert.doesNotMatch(html, /-decision|Confirmar y usar|Modificar email/);
  assert.doesNotMatch(html, /id="email"|id="phone"/);
});

test("UI: Editar desde la revisión habilita contactos opcionales sin exigir reescribirlos", () => {
  const html = renderPersonal(saved(), {}, true);
  assert.match(html, /id="email"/);
  assert.match(html, /id="phone"/);
  assert.doesNotMatch(html, /id="(?:email|phone)"[^>]*required=""/);
  assert.match(html, /Dejalo vac/);
  assert.doesNotMatch(html, /value="[^\"]*\*/);
});

test("editar un contacto desde la revisión conserva el otro y vaciarlo recupera el guardado", () => {
  const contacts = saved();
  contacts.email = contactAfterLookup(contacts.email.hint, email);
  assert.deepEqual(buildOrderContact(contacts, email, ""), {
    email: { usarExistente: false, valor: email }, telefono: { usarExistente: true },
  });
  contacts.email = contactAfterLookup(contacts.email.hint, "");
  assert.deepEqual(buildOrderContact(contacts, "", ""), {
    email: { usarExistente: true }, telefono: { usarExistente: true },
  });
});

for (const fields of [["email"], ["telefono"], ["email", "telefono"]]) {
  test(`UI: editar ${fields.join(" y ")} solo exige los datos elegidos`, () => {
    const contacts = saved();
    for (const field of fields) contacts[field].mode = "edit";
    const html = renderPersonal(contacts);
    assert.equal(html.includes('id="email"'), fields.includes("email"));
    assert.equal(html.includes('id="phone"'), fields.includes("telefono"));
    assert.doesNotMatch(html, /Ingres\u00e1 tu email completo\.|Si ya ten\u00e9s una ficha/);
    assert.doesNotMatch(html, /value="[^\"]*\*/);
  });
}

test("UI: cliente nuevo y contactos faltantes exigen datos completos", () => {
  const html = renderPersonal(emptyCheckoutContacts());
  assert.match(html, /id="email"[^>]*required=""/);
  assert.match(html, /id="phone"[^>]*required=""/);
  assert.doesNotMatch(html, /-decision/);
  const contacts = saved();
  contacts.telefono = contactAfterLookup(null);
  const missingPhone = renderPersonal(contacts);
  assert.match(missingPhone, /id="phone"[^>]*required=""/);
  assert.doesNotMatch(missingPhone, /id="email"/);
});
