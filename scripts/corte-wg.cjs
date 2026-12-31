'use strict';
// 192.168.10.50:8443 es WG PRUEBA hasta el corte y WG REAL desde el 1/1/2027. Ningun
// script de prueba puede usar esa direccion despues. No hay opcion para saltearlo:
// si WG vuelve a tener un entorno de prueba, sera en otra direccion.
const FIN_ESCRITURAS = Date.parse('2026-12-31T14:00:00-03:00');
const FIN_LECTURAS = Date.parse('2027-01-01T00:00:00-03:00');

function exigirWgPrueba(modo = 'escritura', ahora = Date.now()) {
  const limite = modo === 'lectura' ? FIN_LECTURAS : FIN_ESCRITURAS;
  if (!(ahora < limite))
    throw new Error(
      'Script retirado por el corte: 192.168.10.50:8443 ya no admite pruebas (WG real desde el 1/1/2027)',
    );
}
module.exports = { exigirWgPrueba, FIN_ESCRITURAS, FIN_LECTURAS };
