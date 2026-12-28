const test = require("node:test");
const assert = require("node:assert/strict");

test("el build de produccion no incluye la ruta del ensayo WG y si el checkout conectado", async () => {
  const { build } = await import("vite");
  const output = await build({ build: { write: false, emptyOutDir: false }, logLevel: "silent" });
  const chunks = (Array.isArray(output) ? output : [output]).flatMap((x) => x.output ?? []).filter((x) => x.type === "chunk");
  const code = chunks.map((x) => x.code).join("\n");
  assert.ok(code.length > 10000);
  for (const marker of ["/laboratorio/wg", "WG_SANDBOX_LOCAL_V1", "/validacion-wg/checkout", "WgCheckoutTrial"]) {
    assert.equal(code.includes(marker), false, `produccion incluye ${marker}`);
  }
  assert.equal(chunks.some((x) => /WgCheckoutTrial|WgSandbox/i.test(x.fileName)), false);
  // La tienda publicada incluye la compra WG; la activa la API, no el modo de compilacion.
  assert.ok(code.includes("/checkout-wg/v1/intentos"));
  assert.ok(code.includes("Agregar al carrito"));
});
