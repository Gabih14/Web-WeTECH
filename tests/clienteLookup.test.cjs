const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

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

test("checkout keeps masked contact data as hints only", () => {
  assert.match(checkoutSource, /setClienteEmailHint\(clienteData\.emailHint\)/);
  assert.match(checkoutSource, /setClienteTelefonoHint\(clienteData\.telefonoHint\)/);
  assert.doesNotMatch(checkoutSource, /email:\s*clienteData\./);
  assert.doesNotMatch(checkoutSource, /phone:\s*clienteData\./);
  assert.match(checkoutSource, /email: formData\.email/);
  assert.match(checkoutSource, /telefono: formatArgentinaMobileForApi\(formData\.phone\)/);
  assert.doesNotMatch(checkoutSource, /referencia:/);
});

test("checkout preserves edits, ignores stale responses and allows manual fallback", () => {
  assert.match(checkoutSource, /prev\[field\] === formAtRequestStart\[field\]/);
  assert.match(checkoutSource, /normalizeCuitCuil\(formDataRef\.current\.cuit\) !== cuit/);
  assert.match(checkoutSource, /lookupError\.status === 404/);
  assert.match(checkoutSource, /lookupError\.status === 429/);
  assert.match(checkoutSource, /const areCheckoutFieldsDisabled = !isCuitValid/);
  assert.match(checkoutSource, /clienteLookupInFlightRef\.current === cuit/);
});
