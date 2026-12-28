'use strict';
// Observacion GET + SELECT, sin servicios de dominio que actualicen estados.
const fs = require('node:fs'), path = require('node:path');
const { createRequire } = require('node:module');
const { profile, services, identity } = require('./wg-reserva-local.cjs');
const req = createRequire(path.resolve(__dirname, '../../Back/api-we-tech-v2/package.json'));
async function main() {
  const env = profile(), { client } = services(env);
  const yo = await identity(client), externalId = 'test-2c7050e8332c4a06bc986aa0455dc843';
  const raw = await client.consultarPedido(externalId), now = new Date();
  const expires = typeof raw.reservaVence === 'string' ? Date.parse(raw.reservaVence.replace(' ', 'T') + '-03:00') : NaN;
  const r = await client.leerItem('INS-MATE-BLAN'), item = r.item || r;
  const db = await req('mysql2/promise').createConnection({ host: '127.0.0.1', port: 3306, database: 'we_tech_back_v2', user: env.BACK_DB_USERNAME, password: env.BACK_DB_PASSWORD });
  let local;
  try {
    const [ids] = await db.query('SELECT @@server_uuid uuid,DATABASE() db');
    if (ids[0].uuid !== '915c0e5e-6709-11f0-9792-bcfce7505c0e' || ids[0].db !== 'we_tech_back_v2') throw Error('IDENTIDAD');
    await db.query('SET SESSION TRANSACTION READ ONLY'); await db.beginTransaction();
    const [attempt] = await db.execute('SELECT id,estado,total_centavos,pedido_id,pago FROM checkout_wg_intento WHERE external_id=?', [externalId]);
    const [order] = await db.execute('SELECT id,estado,total_wg_centavos,metodo_pago FROM pedido WHERE external_id=?', [externalId]);
    const [payment] = await db.execute('SELECT COUNT(*) n FROM checkout_wg_pago WHERE external_id=?', [externalId]);
    const [outbox] = await db.execute('SELECT COUNT(*) n FROM erp_outbox WHERE external_id=?', [externalId]);
    await db.rollback(); local = { intento: attempt, pedido: order, registrosFinancieros: payment[0].n, outbox: outbox[0].n, soloLectura: true, rollback: true };
  } finally { await db.end(); }
  const fields = ['estado','pedido','presupuesto','factura','cobro','saldo','notaCredito','aviso','error','plataARevisar','cobros','reservaVence','reservaMinutos','reservaVencida','pagoAVerificar'];
  const garage = item.porDeposito?.find(d => d.deposito === 'GARAGE');
  const result = { fecha: now.toISOString(), identidad: yo, http: 200, externalId,
    pedido: Object.fromEntries(fields.filter(k => Object.hasOwn(raw,k)).map(k => [k,raw[k]])),
    vencimiento: { venceUTC: Number.isFinite(expires) ? new Date(expires).toISOString() : null,
      vencidoPorFecha: Number.isFinite(expires) ? now.getTime() >= expires : null,
      vencidoConfirmadoWG: raw.reservaVencida === true,
      segundosDesdeVencimiento: Number.isFinite(expires) ? Math.floor((now.getTime()-expires)/1000) : null },
    stock: { sku: item.id, disponibleWeb: item.disponibleWeb, porDeposito: item.porDeposito },
    liberacionCompatibleConLineaBase: Number(garage?.existencia) === 119 && Number(garage?.comprometido) === 0 && Number(item.disponibleWeb) === 119,
    local, postRemotosEjecutados: 0, cambiosSQL: false, cobroAutorizado: false };
  const filename = 'wg48-vencimiento-' + now.toISOString().replace(/[:.]/g,'-') + '.json';
  fs.writeFileSync(path.resolve(__dirname,'../docs/evidence',filename), JSON.stringify(result,null,2)+'\n', {flag:'wx'});
  console.log(JSON.stringify({...result,evidencia:'docs/evidence/'+filename},null,2));
}
main().catch(error => { console.error(JSON.stringify({ error:error.code||error.clase||'LECTURA_BLOQUEADA',http:error.status??null,sinEscriturasRemotas:true })); process.exitCode=1; });
