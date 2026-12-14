const test = require('node:test');
const assert = require('node:assert/strict');
require('sucrase/register/ts');
const { consumerFetch } = require('../src/utils/consumerRequest.ts');
const csrf = 'a'.repeat(64);
const bootstrap = () => ({ ok: true, json: async () => ({ csrfToken: csrf, expiresAt: new Date(Date.now()+60000).toISOString() }) });
test('concurrent requests share context and never send shared Authorization', async () => {
  const calls = [];
  const original = global.fetch;
  global.fetch = async (url, options) => { calls.push({ url, options }); return url.endsWith('/tienda/contexto') ? bootstrap() : { status: 200 }; };
  try {
    await Promise.all([consumerFetch('https://one.example.invalid', '/pedido', { method: 'POST', body: '{}', headers: { Authorization: 'Bearer exposed' } }),
      consumerFetch('https://one.example.invalid', '/pedido/id')]);
    assert.equal(calls.filter(x=>x.url.endsWith('/tienda/contexto')).length, 1);
    for (const call of calls) assert.equal(call.options.credentials, 'include');
    const post = calls.find(x=>x.url.endsWith('/pedido'));
    assert.equal(post.options.headers.get('Authorization'), null);
    assert.equal(post.options.headers.get('X-Tienda-CSRF'), csrf);
    assert.equal(calls.find(x=>x.url.endsWith('/pedido/id')).options.headers.get('X-Tienda-CSRF'), null);
  } finally { global.fetch = original; }
});
test('does not retry a purchase after ambiguous network failure', async () => {
  const original = global.fetch; let mutations = 0;
  global.fetch = async url => { if(url.endsWith('/tienda/contexto')) return bootstrap(); mutations++; throw new TypeError('network'); };
  try { await assert.rejects(consumerFetch('https://two.example.invalid','/pedido',{method:'POST'})); assert.equal(mutations,1); }
  finally { global.fetch = original; }
});
test('authorization failure invalidates context for next manual request without replay', async () => {
  const original = global.fetch; let starts=0, mutations=0;
  global.fetch = async url => { if(url.endsWith('/tienda/contexto')) {starts++; return bootstrap();} mutations++; return {status:403}; };
  try { await consumerFetch('https://three.example.invalid','/pedido',{method:'POST'}); assert.equal(mutations,1);
    await consumerFetch('https://three.example.invalid','/pedido',{method:'POST'}); assert.equal(starts,2); assert.equal(mutations,2); }
  finally { global.fetch = original; }
});
test('refuses an absolute endpoint before issuing credentials', async () => {
  await assert.rejects(consumerFetch('https://four.example.invalid','//attacker.invalid'));
});
