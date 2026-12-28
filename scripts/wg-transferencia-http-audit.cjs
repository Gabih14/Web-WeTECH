'use strict';
// Auditoria sin headers/cuerpos. Un unico ALTA; las busquedas son consultas.
// No modifica TLS, transporte ni reintentos del cliente WG.
const https = require('node:https'), fs = require('node:fs'), path = require('node:path');
const output = path.resolve(__dirname, '../docs/evidence/wg-transferencia-http-20261225.json');
const report = { inicio: new Date().toISOString(), externalId: 'test-2c7050e8332c4a06bc986aa0455dc843', solicitudes: [], altasIntentadas: 0, consultasCliente: 0 };
fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
const original = https.request;
const save = () => fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
https.request = function (...args) {
  const first = args[0];
  const options = typeof first === 'string' || first instanceof URL
    ? { ...Object.fromEntries(['hostname', 'port', 'pathname'].map(k => [k, new URL(first)[k]])), ...(typeof args[1] === 'object' ? args[1] : {}) }
    : first;
  const method = String(options.method || 'GET').toUpperCase(), route = options.path || options.pathname;
  if (options.hostname !== '192.168.10.50' || String(options.port) !== '8443') throw new Error('Destino fuera de WG PRUEBA');
  if (!['GET', 'HEAD'].includes(method)) {
    if (method === 'POST' && route === '/api/servicio/clientes/buscar') report.consultasCliente++;
    else if (method === 'POST' && route === '/api/servicio/pedidos' && report.altasIntentadas === 0) report.altasIntentadas++;
    else throw new Error('Operacion fuera de la unica reserva autorizada');
  }
  const record = { fecha: new Date().toISOString(), method, ruta: route, http: null };
  report.solicitudes.push(record); save();
  const request = original.apply(this, args);
  request.once('response', response => { record.http = response.statusCode; save(); });
  request.once('error', error => { record.error = error.code || 'SIN_RESPUESTA'; save(); });
  return request;
};
process.once('exit', () => { report.fin = new Date().toISOString(); save(); });
