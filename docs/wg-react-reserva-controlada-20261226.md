# Reserva única WG PRUEBA desde React

> Documento histórico. El procedimiento habitual fue sustituido por [el sandbox persistente](wg-sandbox-local.md). El código de vinculación y autorización manual se archivó como texto; estas instrucciones ya no describen el arranque actual.

Estado: implementado y probado localmente. **No hay autorización real emitida, inicio registrado, ALTA remoto ni cobro.** El entorno queda en `lectura`.

## Alcance fijo

- ExternalId conservado: `test-4990565980014283bcc53daf774d1418`.
- SKU `INS-MATE-BLAN`, cantidad 1, MINORISTA/PES, final con IVA 699.00, **69900 centavos**.
- Cliente existente autorizado, CUIT conservado solo en backend, condición CF, factura B.
- Retiro, sin cupón, transferencia pendiente; ninguna acreditación de fondos.
- Lectura real: GARAGE existencia 119, comprometido 0; PATIO 0/0.
- Preparación y clave existentes: `C:\wetech\react-reserva-local\caso.json`. No se cambió la clave.
- Huella de condiciones: `51cfe0cdde78bcee1896eac26b2a23a5b6029c8a70be78fd6564e10f5cd461f2`.
- Huella de clave del ensayo previo: `076b5e038380fd74b522285bc62907e2109f5b963a7eca4b8814254a5b67b5a6` (SHA-256 del JSON de la clave).

## Implementación

Nuevo módulo backend `src/erp/checkout-wg/react-lab`, con copias revisables en `scripts/wg-react-backend`. Solo se registra con el perfil actual de laboratorio y el iniciador aislado. No importa V5, Nave ni outbox financiero.

React utiliza el panel `WgPreparedReservationTrial` en `/validacion-wg/checkout?backend=real`. No recibe la preparación privada, CUIT, clave, firma ni identificador interno de autorización. El resumen comercial y los identificadores de resultado sí son visibles. El recorrido con mocks sigue disponible sin `backend=real`. El carrito NG conserva sus restricciones y no se conecta a este puente.

Rutas nuevas bajo `/checkout-wg/laboratorio/reserva`:

| Método/ruta | Entrada del navegador | Efecto |
|---|---|---|
| GET | Ninguna | Estado propio y última observación WG guardada |
| POST `/vincular` | `{}` | Vínculo firmado, privado y durable con el titular de la cookie |
| POST `/cotizar` | `{}` | Cotiza exclusivamente la solicitud privada; consulta cliente, stock, identidad y bases |
| POST `/confirmar` | `{ "cotizacionId": "…" }` | Solo con permiso de operador y fase reserva; ejecuta V4 con clave/externalId privados |
| POST `/recuperar` | `{}` | Consulta el mismo externalId y concilia V4; jamás envía ALTA |

Todas exigen cookie de tienda firmada; los POST además exigen origen local y CSRF. Campos extra y `Idempotency-Key` enviados por el navegador se rechazan. El cotizacionId debe corresponder al mismo titular, caso y precio, y estar vigente en V3. Si el proceso perdió el cache V3, se rechaza antes de consumir el inicio y se debe cotizar de nuevo.

Las rutas V4 genéricas quedan sin registrar en esta composición. El cierre HTTP del laboratorio continúa bloqueando checkout NG, webhook y otras mutaciones incluso durante la fase reserva. El modo y build productivos mantienen su selección habitual; las rutas React de ensayo no entran al build productivo.

## Autorización y persistencia

El vínculo del navegador no concede permiso de reserva. El operador debe seleccionar **el UUID que el usuario ve en su propio navegador**, sin elegir automáticamente el primer vínculo de una lista. Existe un vínculo de Chrome descartable creado por las pruebas: no debe autorizarse como si fuera el navegador del usuario.

La autorización se firma en backend/operador con separación de dominio HMAC. Liga titular, vínculo, preparación, clave, externalId, cupo, importe, destino, CA e identidad física MySQL. Permite un ALTA durante **hasta diez minutos**; no se renueva al consultar o reiniciar. Se conserva como archivo privado firmado y no se puede emitir otra autorización para el mismo caso mediante este comando.

Archivos privados append-only, con creación exclusiva y flush:

- `vinculo-<titular>.json`: vínculo sin permiso financiero ni de alta.
- `quote-<uuid>.json`: cotización y titular, solo backend.
- `autorizacion-react.json`: autorización del operador, cuando se emita.
- `inicio-react.json`: reclamo durable anterior a V4; sobrevive a refresh, reinicio y pérdida de respuesta.
- `post-react.json`: reclamo exclusivo inmediatamente anterior al único POST WG.
- `fin-react.json`, `revision-react.json`, `get-react-*.json`: evidencias y GET independientes.

El cupo SQL existente `checkout_wg_reserva_lab` se consume dentro de la transacción V4 al reclamar la reserva. Las claves únicas y el lease V4 siguen activos. No se modifican tablas ni se agregan migraciones.

Ante cualquier inicio existente, un replay del POST solo devuelve estado; no vuelve a llamar `confirmarPreparado`. Antes del POST real se revalidan perfil, destino y CA fijados, ambas conexiones físicas locales, UUID/hostname/versión, identidad `tienda-prueba` y permisos, cliente CF, precio, IVA y stock. Se vuelve a comprobar el plazo después de las consultas. Si falla algo después del inicio, el caso se conserva para revisión y no se intenta otra alta.

## Procedimiento del operador

Desde `C:\Users\gabit\Desktop\Proyectos\WeTECH\Web-WeTECH`.

1. Mantener/iniciar el backend de lectura y React en terminales separadas:

```powershell
node scripts/wg-local.cjs backend
```

```powershell
node scripts/wg-local.cjs frontend
```

2. Abrir `http://127.0.0.1:5173/validacion-wg/checkout?backend=real`, pulsar **Vincular este navegador** y copiar el UUID visible. **Cotizar preparación** es seguro en lectura.

3. Inspeccionar exclusivamente mediante consultas:

```powershell
node scripts/wg-react-reserva.cjs inspeccionar
```

El comando verifica perfil, TLS, identidad, precio, stock, esquema V4/V5, conexiones físicas y ausencia del nuevo externalId y cupo consumido. No autoriza ni envía un ALTA.

4. **Detenerse aquí hasta recibir autorización definitiva para esta reserva.** El código y las pruebas no equivalen a esa autorización.

5. Solo después de esa autorización, detener únicamente el NestJS local de lectura, conservar React y el túnel, y emitir el permiso para el vínculo del navegador del usuario:

```powershell
$vinculoReact = 'PEGAR_UUID_VISIBLE_EN_TU_NAVEGADOR'
node scripts/wg-react-reserva.cjs autorizar --vinculo $vinculoReact --external-id test-4990565980014283bcc53daf774d1418 --huella 51cfe0cdde78bcee1896eac26b2a23a5b6029c8a70be78fd6564e10f5cd461f2 --minutos 10
node scripts/wg-local.cjs backend-reserva
```

`autorizar` solo persiste el permiso local después de un preflight de lectura. `backend-reserva` vuelve a hacer preflight antes del arranque y carga el alcance desde ese permiso; no crea pedidos al iniciar. Si falta permiso, venció, el caso ya se inició o algo difiere, el arranque se bloquea. No editar a mano el perfil habitual para activar flags.

La composición aplica conjuntamente:

```text
WG_LAB_FASE=reserva
WG_LAB_REACT_ACTIVO=true
CHECKOUT_WG_HTTP_ACTIVO=true
CHECKOUT_WG_RESERVAS_PRUEBA_ACTIVAS=true
CHECKOUT_WG_RESERVA_UNICA_AUTORIZACION=<del permiso privado>
WG_LAB_RESERVA_EXTERNAL_ID=test-4990565980014283bcc53daf774d1418
WG_LAB_RESERVA_SKU=INS-MATE-BLAN
WG_LAB_RESERVA_PRECIO=699.00
WG_LAB_RESERVA_TOTAL_CENTAVOS=69900
WG_LAB_AUTORIZACION_HASTA=<vencimiento firmado>
```

El campo de vencimiento que consume el validador existente es **`WG_LAB_AUTORIZACION_HASTA`**. `WG_LAB_RESERVA_HASTA` no lo sustituye. `WG_API_ACTIVA`, `WG_DESPACHO_ACTIVO`, aprobaciones/reconciliación NG y reservas financieras siguen desactivados; Nave no carga credenciales.

6. En el mismo navegador, **Consultar estado**, luego **Cotizar preparación** de nuevo tras el reinicio, **Aceptar presupuesto** y **Confirmar única reserva V4**. La cotización V3 dura 30 segundos; la autorización no la extiende. Si venció la cotización antes de iniciar, cotizar otra vez, siempre dentro de la autorización.

7. Observar intento, pedido local, reserva, vencimiento y verificación GET independiente de WG. El saldo debería continuar pendiente; no se inicia ninguna acción financiera.

Se bloquean ventanas que cruzan el reinicio diario, 07:00–07:39 AR, cambio de día y el ensayo del 28/12 14:00–14:30 AR. El stock y precio observados no garantizan una reserva futura sin nueva validación.

## Timeout o resultado incierto

- No cambiar navegador/perfil, borrar cookies, archivos privados o registros SQL, generar otra clave, liberar cupo ni crear otro externalId.
- Pulsar **Consultar estado**. Un refresh ya hace esta consulta y nunca envía un ALTA.
- Pulsar **Recuperar por consulta**. Usa GET del mismo externalId, el conciliador V4 existente y materialización local si corresponde. Incluye otro GET independiente aun si V4 ya estaba `RESERVADO`.
- Si venció la autorización, detener el backend de reserva y arrancar `node scripts/wg-local.cjs backend` en lectura. La firma permite consultar/recuperar el caso iniciado sin renovar autorización ni habilitar otro POST WG.
- Si no existe intento local, se consulta igualmente el externalId y se exige revisión manual. Un 404 no borra el inicio ni habilita un nuevo ALTA. Si cayó después de reclamar el POST pero antes de enviarlo, se conserva igualmente esa incertidumbre: se prioriza no duplicar sobre reintentar automáticamente.
- Si el GET indica cancelación/vencimiento o no confirma la reserva, no continuar con finanzas. No se libera stock manualmente ni se cierran los pedidos históricos 34/48/2276.

## Pruebas y límites

Pruebas nuevas con V3/V4 reales y persistencia serializada en memoria: doble clic, concurrencia, replay, reinicio, timeout después de alta, red incierta antes del POST, caída sin intento SQL, permiso vencido y vencimiento durante la última lectura, firma/archivo manipulado, otro navegador, cuerpo/headers arbitrarios, stock cambiado, pérdida del cache V3, cupo y marca durable del POST.

Pruebas HTTP con cookie y CSRF reales y WG/SQL simulados: sin cookie, sin CSRF, origen productivo rechazado, titular derivado de cookie y refresh con la misma identidad. El cliente React prueba destino local exacto, ausencia de claves/importes/permisos y ausencia de reintentos automáticos.

Chrome real, sin autorización: vinculó el contexto, cotizó 69900 y obtuvo cuatro rechazos HTTP 400 ante valores arbitrarios. Confirmación deshabilitada y cero llamadas al backend productivo. Se realizaron también lecturas reales de esquema y WG, sin modificar pedidos SQL.

Las pruebas de éxito usan WG simulado: la primera reserva real desde React todavía no se ejecutó. Evidencia de navegador: `docs/evidence/wg-react-browser-20261226.json`. El resultado final, conteos y manifiesto de código se registran en `docs/evidence/wg-react-reserva-resultados-20261226.json`.
