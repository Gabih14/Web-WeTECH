/** Browser context only: no shared credential and no automatic mutation retries. */
type Context = { csrfToken: string; expiresAt: string };
const contexts = new Map<string, Promise<Context>>();
async function context(base: string): Promise<Context> {
  let pending = contexts.get(base);
  if (!pending) {
    pending = fetch(base + '/tienda/contexto', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' }, body: '{}',
    }).then(async (res) => {
      if (!res.ok) throw new Error('No se pudo iniciar el contexto de compra');
      const value = await res.json() as Context;
      if (!/^[a-f0-9]{64}$/.test(value.csrfToken) || !Number.isFinite(Date.parse(value.expiresAt))) {
        throw new Error('Contexto de compra invalido');
      }
      return value;
    });
    contexts.set(base, pending);
  }
  try {
    const value = await pending;
    if (Date.parse(value.expiresAt) <= Date.now()) {
      contexts.delete(base);
      throw new Error('El contexto de compra vencio; vuelva a intentar');
    }
    return value;
  } catch (err) { contexts.delete(base); throw err; }
}
export async function consumerFetch(base: string, endpoint: string, options: RequestInit = {}): Promise<Response> {
  if (!endpoint.startsWith('/') || endpoint.startsWith('//')) throw new Error('Ruta de tienda invalida');
  const ctx = await context(base);
  const headers = new Headers(options.headers);
  headers.delete('Authorization');
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (!['GET', 'HEAD', 'OPTIONS'].includes((options.method ?? 'GET').toUpperCase())) {
    headers.set('X-Tienda-CSRF', ctx.csrfToken);
  }
  const response = await fetch(base + endpoint, { ...options, credentials: 'include', headers });
  if (response.status === 401 || response.status === 403) contexts.delete(base);
  return response;
}
