'use strict';
// Preload del operador: registra solo ruta, metodo y HTTP; nunca headers/cuerpos.
// Refuerza el limite de un POST. No cambia TLS, sockets ni reintenta solicitudes.
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const output = path.resolve(__dirname, '../docs/evidence/wg-reserva-http-20261225.json');
const report = { inicio: new Date().toISOString(), solicitudes: [], altasIntentadas: 0 };
const original = https.request;
const save = () => fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
https.request = function (...args) {
  const first = args[0];
  const options = typeof first === 'string' || first instanceof URL
    ? { ...Object.fromEntries(['hostname', 'port', 'pathname'].map(k => [k, new URL(first)[k]])), ...(typeof args[1] === 'object' ? args[1] : {}) }
    : first;
  const method = String(options.method || 'GET').toUpperCase();
  const route = options.path || options.pathname;
  if (!['GET', 'HEAD'].includes(method)) {
    if (method !== 'POST' || options.hostname !== '192.168.10.50' || String(options.port) !== '8443' || route !== '/api/servicio/pedidos' || report.altasIntentadas !== 0) {
      throw new Error('Auditoria: escritura fuera de la unica reserva autorizada');
    }
    report.altasIntentadas++;
  }
  const record = { fecha: new Date().toISOString(), method, ruta: route, http: null };
  report.solicitudes.push(record);
  save();
  const request = original.apply(this, args);
  request.once('response', response => { record.http = response.statusCode; save(); });
  request.once('error', error => { record.error = error.code || 'SIN_RESPUESTA'; save(); });
  return request;
};
process.once('exit', () => { report.fin = new Date().toISOString(); save(); });
