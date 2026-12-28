const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { osEnv } = require('../scripts/wg-local.cjs');

test('el iniciador no hereda flags, credenciales o opciones Node de PowerShell', () => {
  const safe = osEnv({ PATH:'bin',SystemRoot:'C:/Windows',TEMP:'temp',WG_API_TOKEN:'secret',
    CLIENT_SECRET:'secret',NODE_OPTIONS:'--inspect',NODE_TLS_REJECT_UNAUTHORIZED:'0',
    DB_HOST:'produccion.invalid',CHECKOUT_WG_HTTP_ACTIVO:'true',VITE_API_URL:'https://prod.invalid' });
  assert.deepEqual(safe,{PATH:'bin',SystemRoot:'C:/Windows',TEMP:'temp'});
});

test('Node --env-file conserva prioridad del proceso; fixture sin secretos', () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'wg-env-precedence-'));
  const file=path.join(directory,'fixture.env');
  fs.writeFileSync(file,'WG_PRECEDENCIA_SINTETICA=archivo\n');
  try {
    const output=execFileSync(process.execPath,['--env-file='+file,'-e','process.stdout.write(process.env.WG_PRECEDENCIA_SINTETICA)'],{
      windowsHide:true,encoding:'utf8',env:{...osEnv(),WG_PRECEDENCIA_SINTETICA:'proceso'} });
    assert.equal(output,'proceso');
  } finally { fs.unlinkSync(file);fs.rmdirSync(directory); }
});
