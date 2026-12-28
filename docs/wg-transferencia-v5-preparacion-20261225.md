# Pedido48: preparacion financiera sin acreditacion ni cobro

Consulta final: 25/12/2026 23:43:17 Argentina (02:43:17Z del 26/12).
Pedido48 reservado, reservaVence 25/12 23:50:20, 422 segundos restantes al GET.
Saldo699.00, factura/cobro nulos, cobros vacio. GARAGE existencia119,
comprometido1; PATIO0/0; disponibleWeb118. Cliente asociado.

Evidencia: `evidence/wg-transferencia-cobro-preparacion-20261225.json`.
Las consultas SQL fueron READ ONLY y finalizaron con ROLLBACK. Intento
58af0d10-d9f8-4515-800f-4173c8dc2efd sigue RESERVADO, pedido2276 PENDIENTE;
pago del intento es null, checkout_wg_pago0, outbox0. No se uso un metodo de
consulta de dominio que pudiera actualizar o expirar el intento local.

## Contrato revisado

Fuentes originales de `../NG a WG/Docs del local/4/` y documento
`Tarea para Gabriel - tienda web y WeTECH Gestion.docx`:

- Ensayo PRUEBA admite transferencia pendiente seguida de cobro de prueba;
  existe un ejemplo `TRF-TEST-0002`. CAE de PRUEBA es homologacion.
- No se encontro un flag `simulado` ni una API bancaria sandbox que acredite
  transferencias. Un POST de cobro comunica fondos ya confirmados por la tienda;
  WG no verifica el banco por nosotros. El ensayo documentado no prueba acreditacion.
- POST `/api/servicio/pedidos/tienda/:externalId/cobro`: medio TRANSFERENCIA,
  importe decimal textual, operacion obligatoria de hasta64 caracteres; fecha y
  pagador en el contrato general. El DTO V5 actual no agrega pagador ni fecha.
- La operacion es la unica clave de idempotencia; no se regenera tras timeout.
  La respuesta documental del21/12 indica que no vence y recomienda timeout de
  cobro de30 segundos, porque la factura electronica puede tardar mas de5 segundos.
- Subir un comprobante (`/comprobante`) puede marcar pagoAVerificar y frenar el
  reloj, pero NO acredita el dinero. No se subio ni fabrico un comprobante.

## Bloqueos actuales de V5

`PagoVerificadoCheckoutWg` exige acreditado=true, identidadVerificada=true,
operacion, referencia, importe/moneda e identidades de intento/pedido.
`vincular` exige ademas una operacionPreparacion que coincida con intento.pago.
El intento actual aun no tiene esa preparacion. El puerto real de preparacion
esta deshabilitado; el transporte de cobro esta cerrado en el perfil SSH local.

No existe un verificador de transferencia de laboratorio explicitamente tipado
como simulacion y autorizado por un operador. No corresponde inyectar una
referencia ficticia y marcarla como evidencia bancaria verificada. Para ensayar
la integracion se necesita distinguir el evento de laboratorio del bancario,
correlacionarlo con la preparacion durable y mantenerlo confinado a PRUEBA.
El registro de V5 tiene efectos SQL/outbox: no fue invocado para preparar esto.

## Borrador persistente NO ejecutable

Operacion reservada para el eventual ensayo autorizado:
`lab-trf-48-30a23c4877fa4a27b4ae2067ed36ac21`.

```json
{
  "medio": "TRANSFERENCIA",
  "importe": "699.00",
  "operacion": "lab-trf-48-30a23c4877fa4a27b4ae2067ed36ac21"
}
```

El borrador privado `cobro-previsto.json`, junto al caso privado existente,
esta marcado BORRADOR_NO_ACREDITADO: acreditacionAfirmada=false,
autorizacionCobroRecibida=false, evidenciaV5=null, referenciaBancaria=null,
operacionPreparacion=null. No es un recibo ni una fila financiera.
El catalogo usa PES y V5 denomina ARS a sus importes; no se aplica conversion
de moneda ni se cambia el total69900. La fuente verificada debe confirmar pesos.

## Comprobacion posterior, solo cuando se autorice y sea viable

1. GET del pedido debe seguir reservado y vigente antes de cualquier envio.
2. Preparacion durable y verificacion exclusiva del laboratorio, con evidencia
   que no afirme una transferencia bancaria inexistente.
3. Autorizar separadamente un unico cobro y su perfil acotado. Lease de V5 debe
   cubrir /yo+GET+POST y margen, con timeout compatible con factura electronica.
4. Persistir operacion/cuerpo estables, despachar una vez y luego GET. Timeout
   consulta el mismo externalId antes de considerar un reenvio.
5. Exigir un unico elemento de cobros[] con operacion, numero, medio
   TRANSFERENCIA e importe699.00 coincidentes. Saldo cero, HTTP200 o cobro.numero
   singular no atribuyen por si solos el pago. Evaluador actual es puro y
   mantiene autorizaReenvio=false.
6. GET `/api/servicio/pedidos/tienda/:externalId/factura` consulta el documento
   grabado; 404 si aun no hay factura. WgApiClient aun no tiene ese lector
   cableado. Verificar B, total699.00, identidad del comprobante, CAE de
   homologacion y vigencia. No inferir emision fiscal por saldo0.
7. Si WG aplica y factura normalmente, se espera saldo0.00, una factura B y un
   solo cobro atribuible. Stock esperado sin otros movimientos: GARAGE
   existencia118/comprometido0, disponible118. WG realiza esos movimientos;
   la tienda nunca ajusta stock por SQL. Si hay aviso o fallo fiscal, revision.

## Vencimiento y pagos tardios

Si vence sin pago, no cobrar en este ensayo: consultar pedido y stock hasta
comprobar su cierre/liberacion. Sin otros movimientos, existencia119 permanece,
comprometido1 pasa a0, disponible118 pasa a119. La ausencia de un estado nuevo
o un 404 tras el reinicio diario no prueban liberacion ni autorizan otra ALTA.

V5 conserva evidencias autenticas aun vencida la reserva y dispone de
fueraDeTermino. Sus tests actuales permiten incluso despachar fondos tardios;
ese comportamiento NO se habilita en este ensayo. El futuro coordinador de
laboratorio necesita respetar la prohibicion explicita de cobrar una reserva
vencida. Fondos reales tardios requieren revision y evidencia autentica; nunca
crear otra reserva para encubrirlos. pagoGuardado/pagadoSinStock/pagoNoCubre
conservan la trazabilidad y requieren tratamiento humano, sin aprobar ni
devolver dinero automaticamente.

No se enviaron pagos/cobros, no se modificaron estados SQL ni stock, y no se
hicieron deploy, migraciones, commit ni push.
