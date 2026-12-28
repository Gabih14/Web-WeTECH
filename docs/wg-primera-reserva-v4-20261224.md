# Primera reserva V4 en WG PRUEBA — preparada, detenida por contrato fiscal

**Actualización posterior:** el bloqueo fiscal descrito aquí fue corregido; la nueva cotización es 699.00 / 69900 centavos, sin POST. Ver [corrección y evidencia actual](wg-precio-venta-correccion-20261224.md). Este documento conserva el diagnóstico inicial de 845.79 como historial.

Caso **`primera-reserva-3f367abe`**. Ningún POST real a WG, pedido remoto, cobro o pago fue ejecutado. No se modificaron perfiles privados, checkout NG, webhooks NG, bases productivas ni esquemas SQL. No hubo deploy, commit o push.

## Lecturas reales comprobadas

Después de que el usuario restableciera el túnel y autorizara usar el perfil privado:

- Túnel local `127.0.0.1:8443` hacia `192.168.10.50:8443`.
- `GET /api/servicio/yo`: HTTP 200, TLS válido, SAN IP remoto y CA verificados; `tienda-prueba`, origen `tienda`, empresa `principal`, permisos exactamente `catalogo` y `pedidos`.
- Catálogo y ficha leídos con `WgApiClient` real. Ningún precio, stock o depósito se obtuvo de NG.
- MySQL local y esquema V4/V5 revalidados; las 18 tablas back originales conservan datos, las tres tablas nuevas siguen vacías y ERP conserva su esquema. No se insertó todavía un intento ni se consumió el cupo.

La llave se carga **solo en memoria** desde `C:\wetech\secrets\wg-prueba.env`, ruta suministrada por el usuario. Su contenido no se imprime, versiona, copia a otro perfil ni guarda en el caso. El preflight general muestra el `.env` normal, donde no está el token; la CLI usa una composición privada aparte y sí obtuvo `/yo` real.

## Ficha que debe resolverse y autorizarse

| Dato | Observación real |
| --- | --- |
| SKU | **INS-MATE-BLAN** |
| Descripción | Inserto Mate · Blanco |
| Cantidad | **1** |
| Lista / moneda | MINORISTA / PES |
| Precio devuelto por WG | **699.00** |
| Fiscal de WG | **ivainc=true**, alícuota **21.00**, vigencia **2026-12-17** |
| Disponible web | **119** |
| GARAGE | existencia **119**, comprometido **0** |
| PATIO | existencia **0**, comprometido **0** |
| Entrega | Retiro en local, costo 0.00 |
| Cupón | Ninguno |
| Medio previsto | TRANSFERENCIA, pendiente; no se acredita ni cobra |
| Factura solicitada | B, documento ficticio DNI 99999999 |
| Cliente ficticio | Ensayo WG PRUEBA, ensayo-wg@example.invalid |
| externalId persistido | **test-6e9e93ab6a224bf39749cb6aad529206** |

`porDeposito` es evidencia de existencia/comprometido, no sustituye `disponibleWeb`. El ALTA existente no tiene selector de depósito: **no se agregará un campo inventado para forzar GARAGE**. GARAGE es el único depósito con stock positivo observado; la asignación de la reserva corresponde a WG y debe contrastarse con su respuesta/consulta posterior.

### Bloqueo fiscal concreto

V3 actual interpreta MINORISTA como neto y calcula IVA por alícuota. Con la ficha real anterior produce **845.79 PES / 84579 centavos** y enviaría `items[0].precio="845.79"`. No contempla `ivainc=true` en esa decisión.

Por ello la ficha quedó **`aptaParaAutorizar=false`**, con bloqueo `IVA_ORIGEN_INCLUIDO_NO_TRATADO_POR_V3`. No se autoriza el importe 845.79 como correcto. Si `ivainc=true` significa IVA incluido, se está sumando IVA dos veces; antes del POST hay que resolver el contrato y adaptar de forma coherente el cálculo V3, el congelamiento/verificación V4 y la validación del frontend. No corresponde corregir el precio a mano en el body, omitir IVA, cambiar a factura X ni sustituir el dato WG por NG.

Se pidió al usuario confirmación contractual del campo. No se cambiaron las reglas monetarias para adivinar su significado. La cotización observada es evidencia diagnóstica y ya caduca a los 30 segundos; no es una solicitud lista para enviar ni se debe reutilizar su cotizacionId tras reiniciar el proceso.

## Modo local limitado implementado

Cambios de backend limitados a `wg-ssh-tunnel.ts`, `wg-api.client.ts`, `wg-tunnel-lab.ts` (nuevo), `reserva-wg-http.adapter.ts` y `checkout-wg-http.module.ts`, más pruebas nuevas. Se conservaron los cambios previos del usuario.

- Opt-in nuevo **`WG_TUNNEL_LAB=wg-prueba-local-3306`**. El perfil legado 3309 conserva sus cierres de solo lectura; el comportamiento normal sin opt-in mantiene su agente HTTPS.
- Exige desarrollo/test, ERP solo lectura, pausa del worker, nombres exactos de las dos bases locales en loopback:3306 y destino confirmado `WG_PRUEBA`.
- Destino único `https://192.168.10.50:8443`, CA con huella esperada, SAN IP, `rejectUnauthorized=true`, sin proxy ni redirects. El socket sigue siendo el túnel local; se conserva el Host remoto.
- Fase **lectura**: flags HTTP/reserva false y ningún POST permitido.
- Fase **reserva**, solamente después de autorización: única excepción `POST .../pedidos`. Se vincula a externalId, SKU, cantidad 1, precio unitario y centavos exactos de la ficha; retiro, sin cupón/ajustes y transferencia pendiente. Exige cupo durable `lab-...`, flags dobles, ventana temporal corta y verificaciones repetidas antes de enviar.
- Antes del POST se vuelve a consultar `/yo` con TLS; se exige `tienda-prueba` con permisos exactos. La fábrica permite esa identidad únicamente con el perfil local validado; el adaptador anterior conserva su validación `tienda-prueba-2` por defecto.
- **COBRO permanece prohibido**, incluso en fase reserva. Nave y sus credenciales no se cargan en esta composición. `WG_API_ACTIVA` y despacho permanecen false; no se inicia AppModule, scheduler ni checkout NG.

El modo no está activado en el `.env` normal ni en React. La CLI compone el perfil por proceso. El primer ensayo utiliza las clases backend V3/V4 directamente desde una CLI confiable del operador; no habilita un acceso HTTP anónimo ni cambia el contrato público de titularidad/CSRF. El propietario del caso se conserva privadamente para las operaciones internas posteriores. Antes de incorporar este caso a una sesión React habrá que mantener la misma titularidad mediante su contexto de tienda; no se debe enviar ese propietario como campo libre del body.

## Solicitud V4 prevista

El contrato público continúa siendo `SolicitudIntentoPresupuestoWg`, versión 2. No acepta precio, total o externalId arbitrarios desde el cliente:

```json
{
  "version": 2,
  "cotizacionId": "<nueva cotización V3 vigente y aceptada>",
  "solicitud": {
    "version": 1,
    "productos": [{ "sku": "INS-MATE-BLAN", "cantidad": 1 }],
    "medio": "transfer",
    "factura": "B",
    "documento": { "tipo": "DNI", "numero": "99999999" },
    "entrega": { "modo": "pickup" }
  },
  "cliente": {
    "nombres": "Ensayo",
    "apellido": "WG PRUEBA",
    "email": "ensayo-wg@example.invalid"
  }
}
```

Para preservar externalId entre la cotización diagnóstica y la nueva cotización, la CLI usa **`CheckoutWgReservaService.confirmarPreparado()`**, ya existente, con el mismo propietario, clave y externalId privados. No agrega campos al DTO HTTP ni llama directamente a `crearPedido()` omitiendo V4.

La solicitud remota sale exclusivamente de `congelarPresupuestoWg()` del backend. El ejemplo completo generado por el código actual está en [la evidencia](evidence/wg-reserva-v4-prevista.json), **marcado como bloqueado por IVA**. Conserva `origen=tienda`, `reservar=true`, `envio.modo=retira`, sin cupón, `pago.medio=TRANSFERENCIA`, estado pendiente y vendedor WEB. Su importe 845.79 es el resultado diagnóstico que debe corregirse/confirmarse, no una autorización de envío.

## Clave persistente y recuperación

Archivo privado: **`C:\wetech\reserva-v4-primera\caso.json`**, ACL solo usuario Windows y SYSTEM. Guarda:

- id del caso, una `Idempotency-Key` generada una vez, propietario privado y externalId fijo;
- identificador del cupo durable, SKU y solicitud, cliente ficticio y snapshot de cotización;
- huella de condiciones monetarias/logísticas y estado de preparación;
- después de una autorización futura, el body exacto y marca `ENVIO_INICIADO` **antes** de entrar al coordinador V4; después, resultado e intentoId.

No contiene credenciales WG/Nave ni copia del perfil privado. La clave no se muestra completa en evidencia pública; su SHA-256 inicial es `e8a0d070a1de36fcfff25bf6c197cd12ea9b7e00c152cfa59d003b5019c97c8a`.

Antes de cualquier envío se verifica que no haya intento para ese externalId ni cupo consumido. Si se pierde una respuesta, el archivo y MySQL conservan la identidad; `ENVIO_INICIADO` bloquea otro envío. V4 además reclama por lease y ocupa un único cupo en la misma transacción. La conciliación existente consulta el mismo externalId y nunca reenvía ALTA. No se rota clave/cupo ni se descarta el caso para resolver incertidumbre.

Después de autorizar una reserva, V4 guardará en back el intento (hashes de clave/titular/solicitud, presupuesto congelado, centavos, estado y resultado), el cupo al reclamar y el pedido local solo al confirmar la reserva (`total=NULL`, `total_wg_centavos` exacto). Este paso no genera ledger de pago ni outbox de cobro. Ahora esas tablas siguen vacías y el pedido local aún no existe.

## Procedimiento ejecutable

Desde `Web-WeTECH`, con el túnel del usuario activo y el perfil privado accesible:

```powershell
# Lecturas remotas y cálculo V3, sin POST ni INSERT SQL.
node scripts/wg-reserva-local.cjs leer
node scripts/wg-reserva-local.cjs inspeccionar
node scripts/wg-reserva-local.cjs preparar
```

`preparar` vuelve a cotizar **el mismo caso**, sin cambiar clave/externalId, siempre que no se haya iniciado un envío. No sustituye automáticamente un SKU que desapareció. Tras resolver IVA habrá que volver a presentar la nueva ficha, importe y huella para autorización expresa.

La acción de reserva implementada, **no ejecutada y actualmente bloqueada**, es:

```powershell
node scripts/wg-reserva-local.cjs reservar --autorizar primera-reserva-3f367abe --huella <huella-de-condiciones-aprobada>
```

No ejecutar este comando ahora. Rechaza incluso una autorización formal si la ficha sigue bloqueada. Cuando esté apta, exige autorización del caso **y su huella**, preparación reciente, identidad física MySQL revalidada, identidad WG/TLS, stock y presupuesto V3 frescos con las mismas condiciones. Un cambio de importe/condiciones corta antes de crear/enviar, para volver a mostrárselo al usuario. La fase reserva solo existe dentro de ese proceso y no modifica `.env`.

Ante timeout o duda, solo consultar:

```powershell
node scripts/wg-reserva-local.cjs estado
```

Ese comando usa GET; no reenvía ni cancela, y un 404 no autoriza recrear. Conservar la referencia, especialmente si se atravesó la copia diaria de WG PRUEBA de **07:30 Argentina**. Evitar esa ventana. Se conserva la ventana del **28/12 de 14:00 a 14:30** para el ensayo WG; no se programó ninguna ejecución automática.

## Pruebas y límites de la entrega

- **5 suites backend, 104 pruebas aprobadas**, incluyendo Axios/TLS reales contra fixture HTTPS local (puerto efímero, sin usar WG), perfiles inseguros, identidad, bloqueo de COBRO, alcance exacto del ALTA y caducidad aun con agente cacheado.
- **3 pruebas de autorización CLI aprobadas**: autorización explícita con huella, bloqueo fiscal y prohibición de otro envío tras incertidumbre/antigüedad.
- TypeScript y ESLint de los archivos backend modificados pasaron. Verificación SQL de conservación/tabla vacía y TLS/preflight se repitieron sin escrituras.
- No se modificó V3 para resolver la semántica fiscal por suposición. Falta cerrar ese contrato y presentar el importe correcto antes de solicitar autorización de la escritura.

Evidencias: [ficha y solicitud observadas](evidence/wg-reserva-v4-prevista.json), [preflight después de restablecer el túnel](evidence/wg-reserva-preflight-20261224.json). El perfil privado nunca se anexó.
