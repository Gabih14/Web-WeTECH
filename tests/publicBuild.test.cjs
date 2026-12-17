const test = require('node:test');
const assert = require('node:assert/strict');
test('production bundle omits privileged Vite variables even when supplied to the builder', async () => {
  const { build, loadEnv } = await import('vite');
  const keys = ['VITE_API_BEARER_TOKEN', 'VITE_READ_API_TOKEN'];
  const previous = keys.map(k=>process.env[k]);
  const canaries = ['test-only-general-credential-should-never-reach-browser-12345', 'test-only-read-credential-should-never-reach-browser-123456'];
  keys.forEach((k,i)=>process.env[k]=canaries[i]);
  try {
    const output = await build({build:{write:false,emptyOutDir:false},logLevel:'silent'});
    const bundles = (Array.isArray(output)?output:[output]).flatMap(x=>x.output??[]).filter(x=>x.type==='chunk').map(x=>x.code).join('\n');
    for (let i=0;i<keys.length;i++) { assert.equal(bundles.includes(keys[i]),false,'privileged variable name included'); assert.equal(bundles.includes(canaries[i]),false,'privileged credential included'); }
    assert.ok(bundles.length>10000);
  } finally { keys.forEach((k,i)=>{ if(previous[i]===undefined)delete process.env[k]; else process.env[k]=previous[i]; }); }
});
