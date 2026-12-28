# WeTECH — Auditoría técnica del corte a WG

Fecha: 28/12/2026. Destinatarios: Gabriel y Federico. Alcance: repositorios locales, documentos recibidos, evidencias históricas y pruebas aisladas. **Dictamen actual: NO-GO para reabrir ventas por WG.** No es un rechazo de la reserva: la reserva funciona en laboratorio; todavía faltan la integración productiva, la acreditación financiera y la operación completa comprobada.

No se conectó a producción, no se hicieron escrituras WG, compras, cobros, devoluciones, importaciones, migraciones, deploy, commits o push. Las consultas SQL nuevas fueron SELECT sobre las dos bases físicamente verificadas de laboratorio, dentro de transacciones de solo lectura terminadas con ROLLBACK. No se cambió ningún pedido real del laboratorio.

## 1. Cómo interpretar la evidencia

- **PROBADO:** observado en una ejecución real, indicando el alcance. Una prueba unitaria ejecutada prueba ese escenario sintético, no una venta integral real.
- **VERIFICADO EN CÓDIGO:** existe implementación inspeccionada, sin demostración integral con los proveedores.
- **PENDIENTE / DESCONOCIDO:** falta prueba, contrato, configuración o acceso autorizado.

Fuentes recibidas, las tres disponibles en `NG a WG/Docs del local/`: el Word del 27/12, su Markdown y el SQL de cinco tablas. Se extrajo el XML del Word, incluidas las piezas A–G y las preguntas numeradas; no se modificó el documento ni se atribuyeron números de página sin renderizarlo. Sus prioridades coinciden con el Markdown. El SQL solo se leyó; **no se copió a Git ni se importó**. Sus huellas están en [la evidencia de auditoría](evidence/wg-corte-auditoria-20261228.json). El texto anterior del 22/12 citado por Federico no fue localizado con ese nombre entre los archivos disponibles; no se inventó su contenido. No se abrieron archivos denominados Token.

Se contrastaron los ensayos en `docs/` de ambos repositorios: V3/V4, persistencia V5, reutilización de Nave, cinco DDL locales, corrección de IVA, conciliación y sandbox persistente. Las recomendaciones antiguas de continuar con Nave sandbox quedan **superadas** por la instrucción del 27/12: no usarlo para estos ensayos. Se prioriza transferencia simulada explícita exclusivamente en WG PRUEBA. Nave real requiere otro ensayo autorizado desde el 2/1 y aviso de Federico; no está autorizado ejecutarlo en esta auditoría.

## 2. Git, versión ejecutada y reserva del 27/12

| Repositorio | Rama local | HEAD y referencia solicitada | Diferencias iniciales |
| --- | --- | --- | --- |
| Backend `Back/api-we-tech-v2` | `dev` | `8d663b14c0c2ca44ccd82f04ff3d6e28edf4ced9` | 21 archivos versionados modificados frente a HEAD, además de archivos sin seguimiento: túnel, cliente condicional, sandbox, simulación y conciliación |
| Frontend `Web-WeTECH` | `mainDev` | `49ad70be5cb4fd62b12e8b2ca0d7f2e6d40832a6` | 18 archivos versionados modificados, además del checkout sandbox, acciones del catálogo, scripts, pruebas y documentación sin seguimiento |

Los conteos son la fotografía **anterior** a las correcciones de esta auditoría, no un inventario de archivos nuevos incluidos por `git diff --stat`: ese comando omite los no versionados. La evidencia JSON conserva status, paths y SHA-256 de fuentes locales. No se consultó GitHub ni se afirma cuál es actualmente la versión desplegada. Las referencias productivas `19e41b4` y `07855d5` son información del documento de Federico, no una comprobación de producción de hoy.

**PROBADO mediante SQL local y archivos privados con firma verificada:**

- ExternalId `test-dc20a9aeee464652a807c419aa3d9038`.
- Pedido local **2277**, camino **WG**, transferencia; `total=NULL`, `total_wg_centavos=99900`.
- Intento **22635f65-3679-4159-9bc7-f9306d5be054**, vinculado a 2277.
- Preparación automática: SKU **INS-BOMB-NEGR**, «Bombilla para mate | Negro», cantidad 1, total **99900 centavos**.
- Dos observaciones firmadas del 27/12: **HTTP 200**, pedido WG **1**, `reservado`, saldo **999.00**, vencimiento informado `2026-12-27 01:34:02`.
- Existe una marca durable de inicio y una de POST. La evidencia pública incluye únicamente la huella de la clave; no su valor, ni la ficha del cliente.
- Cero registros financieros V5 y cero filas outbox para ese externalId.

Esto respalda la reserva informada por el usuario y Federico, no un pago. No se dispone de un build SHA archivado exactamente al hacer la compra: **no puede atribuirse a un commit limpio reproducible**. Fue el árbol de trabajo local avanzado sobre los commits del 22/12. El manifiesto actual no demuestra retrospectivamente que cada archivo fuera idéntico el 27/12.

**Estado local observado el 28/12:** intento `VENCIDO`, pedido 2277 todavía `PENDIENTE`. Es una divergencia de proyección que debe conciliarse mediante un procedimiento auditado. No se actualizó. No se consultó hoy WG para dar por cancelado ese pedido: PRUEBA se reinicia diariamente y un 404 posterior al reinicio no demuestra una cancelación anterior. Los dos GET conservados de esta compra solo prueban su reserva. Los ensayos históricos del pedido 48 sí documentaron vencimiento y liberación del comprometido; no deben confundirse con una medición del stock de la compra 2277.

## 3. Estado de las siete piezas A–G

Se evalúa la pieza **para vender por WG productivo**. Ninguna se declara TERMINADA por pasar solamente mocks. Estimaciones: días efectivos de una persona con conocimiento del código, sin espera de terceros ni garantía de fecha. Hay solapamientos; no deben sumarse como promesa.

| Pieza | Estado | Evidencia y pruebas | Pendiente, riesgo, dependencia y esfuerzo |
| --- | --- | --- | --- |
| **A. Checkout real → WG** | **PARCIAL** | `SandboxService.cotizar/confirmar`, `SandboxGate`, `SandboxStore`, `CheckoutWgReservaService`, `CheckoutWgIntentoService.materializarPedido`; `WgSandboxCheckout.tsx`. Reserva real anterior y pruebas V3/V4/sandbox, dobles clics, reinicio y timeout. | El checkout general usa `ErpResolver.caminoPedidoNuevo()` que devuelve NG; el nuevo recorrido es DEV/local y solo admite transferencia/retiro sin cupón. Falta la composición productiva, carrito y estados finales, persistencia adecuada para varias instancias y selección de camino sin fallback transaccional. Riesgo crítico de habilitar el router incorrecto. Depende de destino productivo y schema revisado. **1,5–3 días**. |
| **B. Enlace Nave solo tras reserva** | **PARCIAL** | `checkout-wg-pago.service.ts` tiene coordinación y comprobación de reserva/materialización. `PagoWgDeshabilitado` es el puerto real por defecto; pruebas de verificación Nave y V4. | No hay creación productiva de intención conectada al checkout WG. No hay contrato verificado de recuperación de una creación incierta. Adaptadores llamados sandbox están deshabilitados y no se instalarán por cambiar una bandera. Riesgo: enlace sin reserva o duplicado al reiniciar. Depende de contrato Nave, POS/comercio y vencimientos. **1,5–3 días**. |
| **C. Webhook Nave correlacionado** | **PARCIAL** | `PedidoService.procesarNotificacionDeNave` tiene rama WG → outbox anterior; compara la referencia cuando está presente y el mapper marca identidad. `nave-payment-wg.mapper.ts`, `ErpOutboxService.registrarPago`, nuevo verificador separado `nave-verificacion.service.ts`. Pruebas sintéticas y reproducción de riesgos NG. | La rama WG antigua **no ingresa por el ledger V5 nuevo**. Falta receptor productivo autenticado/correlacionado con preparación, comercio/POS, pago, moneda e importe, ACK durable y revisión operativa. NG sigue vulnerable; no se cambió su webhook. Riesgo P0 de aprobar otra compra o duplicar cobros. Depende de B/D y contrato de notificaciones. **2–4 días**, más autorización específica para corregir NG. |
| **D. Outbox y cobro WG** | **PARCIAL** | Worker anterior con leases, backoff y pausa. V5 conserva identidad operación/referencia, JSON de evidencia, bloqueo transaccional y atribución por `cobros[]`; `checkout-wg-financiero.service.ts` y `CobroFinancieroWgPrueba`. Pruebas de concurrencia, HTTP ambiguo, reinicio y recepción sin aplicación. | `ErpOutboxWorker` solo reclama `ENVIAR/CONCILIAR/VERIFICAR_PAGO`, no las acciones `V5_*`. V5 no tiene un ejecutor productivo conectado. No basta activar `WG_DESPACHO_ACTIVO`. Evitar despachar la misma evidencia por ambas outboxes. Riesgo P0 financiero. Depende de C, schema, scheduler y monitor. **1–2 días**. |
| **E. Transferencia → cobro → factura** | **PARCIAL** | Reserva real y vencimiento histórico; prototipo `TransferenciaLabService`, evidencia `SIMULACION_TRANSFERENCIA_LAB`, V5 y ejecutor `wg-compra-integral-lab.cjs`. | No se ejecutó el ciclo financiero remoto completo. El script integral previo está ligado a un caso antiguo de 69900, sus autorizaciones y su preparación; **no sirve tal cual para el pedido de 99900 ni para un caso nuevo**. Falta adaptar y revisar el caso de ensayo, comprobar cobro/factura B y conectar acreditación auténtica para producción. El selector transferencia nunca acredita dinero. Depende de D y procedimiento bancario/verificador. **1–2 días** para integración, más prueba externa. |
| **F. CUIT y datos permitidos** | **PARCIAL** | `ClienteCheckoutWg.validar` y `SandboxService.cliente` consultan WG en backend, verifican CUIT/IVA y no confían en `clienteExistente` del navegador. La reserva local 3306 usa cliente existente por documento, sin reenviar ficha. Pruebas de existente/nuevo/timeout/IVA e idempotencia. Se corrigió la proyección pública legacy. | `POST /vta-cliente/consulta` sigue siendo consulta a la copia NG, no el endpoint público WG de producción. Falta conectar una proyección mínima WG, autorización/rate limit y completar UX de cliente nuevo. Riesgo de privacidad y alta fiscal inválida. Depende del contrato de cliente. **0,5–1 día**. |
| **G. Pagos que requieren atención** | **NO IMPLEMENTADA** como circuito operativo financiero completo | Existe `GET /pedido` de dashboard con filtro de estado y vistas internas V5. Son infraestructura parcial, no una bandeja de ledger/outbox huérfanos, pagos contradictorios y revisión con trazabilidad. | No se encontró ruta/pantalla del nuevo ledger ni acciones de resolución financiera auditadas. El código de Central no está disponible en este workspace. Riesgo P0 operativo: fondos conservados pero invisibles para quien debe resolverlos. Depende de C/D y permisos de Central. **1–2 días**. |

## 4. Compatibilidad y bloqueos productivos

**VERIFICADO EN CÓDIGO:**

1. `validateErpConfig` rechaza `WG_API_ACTIVA=true`. Lecturas WG y HTTP de ensayo exigen `APP_ENV=test`; el catálogo exige `ERP_SOLO_LECTURA` y despacho apagado. El flag no es un selector productivo implementado.
2. `CheckoutWgHttpModule`, `SandboxModule` y el cliente de túnel son composiciones de ensayo. `ReservaWgHttp` y el adaptador de cobro exigen `test-`; el destino y CA están fijados a PRUEBA. Se necesita **otra composición productiva**, no eliminar estos guards ni convertir PRUEBA en producción cambiando una URL.
3. `PagoWgPort` y `CobroFinancieroWgPort` tienen puertos deshabilitados por defecto. No hay una ruta financiera completa registrada automáticamente en AppModule.
4. En el perfil local 3306, reserva y cliente usan `esIdentidadTunel`, que acepta **tienda-prueba**; el cobro de ensayo también exige **tienda-prueba**. La incompatibilidad señalada por Federico está resuelta **en esa composición local sin commit nuevo**, no en todos los perfiles. El perfil legado conserva `esIdentidadWgPrueba`/tienda-prueba-2 y un comentario antiguo en el adaptador. No afirmar que hay una identidad productiva validada: Federico la cargará el 1/1.
5. V3 lee catálogo, precio y disponibilidad WG; V4 local materializa exclusivamente en `back`. El perfil aislado mantiene guard SQL de la conexión ERP y bloquea HTTP NG/finanzas. Las pruebas reproducen esa separación. No se ha demostrado todavía que una futura composición productiva no escriba NG en todos los caminos secundarios.
6. `APP_ENV=test`, `WG_LAB_FASE=sandbox`, almacenamiento privado en Windows y límites del sandbox no son arquitectura productiva multiinstancia. Hay que trasladar las garantías durables, no los paths personales. Los presupuestos V3 viven en memoria: un reinicio obliga a recotizar lo no iniciado y a consultar lo incierto, no a generar otra compra.

El modo persistente actual permite hasta 20 altas/día y no impone las dos ventanas nuevas. **No usar ese límite como autorización para el 29/30:** debe existir un cupo durable compartido de cinco, aviso previo verificable y restricción temporal en el ejecutor que realmente hará HTTP. El plan offline nuevo verifica estas condiciones sintéticamente; todavía no reemplaza el ejecutor ni modifica sus permisos.

## 5. Nave: problemas confirmados y alcance de las pruebas

**PROBADO en fixtures locales**, con el método real `PedidoService.procesarNotificacionDeNave` y transportes/repositorios/ERP simulados:

- Un pedido NG de **79407** puede llegar a APROBADO, factura y cobro simulados con un pago de **21175** asociado a otro externalId.
- Un importe incorrecto, moneda USD o ausencia de identidad financiera suficiente tampoco impiden esa rama.
- Dos notificaciones concurrentes pueden emitir dos cobros simulados: no hay bloqueo de pedido que serialice ese tramo.
- Un HTTP 503 JSON puede terminar reconocido como PENDIENTE en NG porque `!resp.ok` se controla solamente en la rama WG; el fallback de estado normal NG es PENDING.
- Un pago aprobado de un pedido cancelado sin stock lanza el error, pero no conserva una revisión financiera durable de esa acreditación en ese camino.

Son **siete pruebas de caracterización de vulnerabilidades abiertas** en `src/pedido/pedido-nave-corte-audit.spec.ts`. Que pasen significa que se reprodujo el problema; **no significa que se haya corregido ni que NG sea seguro para un rollback**. No se modificó `pedido.service.ts` durante esta auditoría. La corrección del webhook NG requiere autorización expresa y revisión separada para no cambiar el comportamiento productivo fuera del alcance autorizado.

Para la corrección propuesta: verificar `resp.ok` y esquema estricto, correlacionar identificador de preparación/pago/pedido, importe exacto y moneda antes de cualquier acción ERP; registrar la evidencia aprobada aunque no pueda aplicarse; pasar discrepancias o cancelado sin stock a revisión con alerta; serializar por pedido y por identidad financiera y separar las operaciones externas de la transacción mediante outbox. Un lock en memoria no protege dos procesos. No inferir pago desde React, selección de transferencia, callback o cuerpo del webhook.

La rama WG antigua compara identidad/importe por mapper/outbox, pero no es el circuito V5 nuevo. El verificador nuevo tiene correlación estricta con intento, solicitud, pago, comercio y POS; su transporte instalado sigue deshabilitado. No se encontró evidencia real de que notificaciones, consulta autoritativa e ingreso V5 formen una sola integración productiva.

### Compatibilidad con cambios WG del 27/12

| Cambio | Resultado verificado |
| --- | --- |
| HTTP 422 + `detalle.pagoGuardado=true` | V5 conserva `recibido_wg` y deja revisión, sin repetir POST. Existe prueba específica en `checkout-wg-financiero.service.spec.ts`. No equivale a factura ni a cobro aplicado; la falta de CUIT necesita resolución operativa. |
| `/cobro` HTTP 200 antes de terminar el pedido | Un 200 sin atribución no cierra la operación: se pasa a verificar/conciliar y se exige evidencia estructurada. Los tests incluyen 200 ambiguo. El adaptador actual hace GET previo y requiere pedido; por ello **no permite ensayar directamente cobro anterior al ALTA**. Ese caso necesita un ejecutor contractual dedicado, sin rebajar los guards generales. |
| Cancelado sin `reservaVencida` | Corregido localmente `ReservaCanceladaWgService.conciliar`: `estado=cancelado` verificado basta para cerrar sin fondos. Fondos o evidencias ambiguas siguen en REVISION. La etiqueta terminal local VENCIDO significa que no se puede usar esa reserva, **no demuestra que la causa remota fuera vencimiento**. Test de ausencia del campo e idempotencia. |
| Decidir por campos estructurados | Los mappers D2 y V5 inspeccionan HTTP y `detalle`. No se interpreta un texto del mensaje remoto como acreditación o cancelación. |

### Enlaces anteriores al mantenimiento y hosts

El cartel no revoca enlaces emitidos. El código tiene `duration_time=3000`, pero no se certificó su unidad ni la caducidad efectiva de las intenciones antiguas. La cancelación de un pedido tampoco prueba que Nave haya revocado su enlace. Antes del corte: inventariar intenciones pendientes por sus IDs existentes, consultar el proveedor, confirmar mecanismo de expiración/cancelación y conservar un receptor/reconciliador de pagos tardíos que registre fondos sin escribir NG después de la barrera. No apagar esa evidencia junto con la pantalla. Nunca reenviar ALTA a otro ERP por un pago tardío.

Para la pregunta 24, el código usa por defecto `api.ranty.io` y `api-sandbox.ranty.io`. La [publicación del plugin Nave en WordPress](https://wordpress.org/plugins/nave-for-woocommerce/) identifica `api.ranty.io/api` como API productiva y también publica `punku.ranty.io/payments-ms/payments` para pagos. Esto **no prueba cuál es el host de `payment_check_url` del comercio WeTECH**. Confirmarlo con Nave/Federico o una intención productiva ya existente leída por el operador; fijar exclusivamente ese host para consulta, sin aceptar sandbox en producción. Autenticación y creación pueden tener hosts distintos y allowlists separadas. El validador normal actual solo comprueba HTTPS/hostname y su fetch no fija `redirect:error` ni timeout: revisar también puerto, credenciales en URL y redirecciones. No se cambiaron destinos ni se usaron credenciales productivas.

## 6. Privacidad de clientes: corrección local

Ruta: **POST `/vta-cliente/consulta`**, pública, sin caché y con límite de diez consultas por minuto/IP. Función `VtaClienteService.findCheckoutSummary`.

**Antes:** seleccionaba y devolvía razón social, domicilio desglosado, observaciones y link/coordenadas; solo ocultaba email/teléfono. Los propios tests exigían devolver esos datos. Confirmado en código y fixtures.

**Ahora, únicamente en fuentes locales:** SELECT limitado a id/email/teléfono. Respuesta con pistas de contacto tapadas y `direccionHint='***'`; razón social, notas, domicilio desglosado y link quedan nulos. No se consulta siquiera la tabla de geolocalización. Se mantiene 404 de inexistente, validación de formato, no-store, rate limit y autenticación de las consultas privadas completas. No se modificaron las fichas de clientes. Las pruebas HTTP de Nest comprueban la whitelist exacta, ausencia de notas/coordenadas y no consulta de esos campos.

La protección está en el backend; no depende de ocultar elementos React. El frontend existente acepta nulos sin convertir el hint en domicilio o nombre fiscal: nueva prueba en `clienteLookup.test.cjs`. El usuario debe ingresar los datos que falten. Esta reducción de autocompletado es intencional y corresponde a la corrección de privacidad pedida, no a una modificación del procesamiento financiero NG. No se desplegó ni se afirma que producción ya esté protegida. Falta incorporar y probar la versión publicada y la proyección pública WG mínima.

## 7. Datos, catálogo y dependencia NG

**PROBADO mediante metadatos y conteos locales:** MySQL **8.0.43**, hostname `hachelon`, UUID local esperado, TCP **127.0.0.1:3306**, DB `wetech-nac-v3` y BACK_DB `we_tech_back_v2`. No se usó el `.env` habitual ni conexiones productivas.

| Tabla | Filas SQL recibido | Filas locales | Estructura |
| --- | ---: | ---: | --- |
| bas_moneda | 2 | 2 | Mismos nombres de columnas y tipos |
| stk_atributo | 438 | 424 | Mismos nombres de columnas y tipos; el dump aporta una fotografía de datos más reciente |
| stk_atributo_nodo | 2242 | 2229 | Ídem; no confundir filas con atributos nuevos distintos sin comparar claves |
| stk_item | 1382 | 1455 | Mismos nombres de columnas y tipos; el dump es un subconjunto, no una actualización completa |
| stk_precio | 1377 | 4466 | Mismos nombres de columnas y tipos; el dump contiene solo MINORISTA |

La evidencia conserva definiciones/NULL/collations para revisión detallada. No hace falta crear estas cinco tablas: ya existen. No se hizo una comparación exhaustiva fila por fila ni se certificaron todos los defaults/índices del dump como equivalentes. Reemplazarlas perdería datos locales fuera del subconjunto. El SQL no trae existencias por depósito, clientes, imágenes, vistas, rutinas, triggers ni FK; no soluciona esas piezas. Costos, ciertas columnas fiscales y fotos van en NULL deliberadamente. No importar automáticamente ni deducir de NULL que un precio no incluye IVA.

La base local contiene **3333 filas de clientes**; solo se contó, no se leyeron fichas para el informe. Su aislamiento de laboratorio está confirmado; la procedencia original y política de anonimización de la copia requieren confirmación de Gabriel. No afirmar que es una base sin datos personales ni publicarla. El dump de cinco tablas no contiene esos clientes.

**Precio:** Federico confirma que `stk_precio.preciovta` es venta en este dump; `precio` no es equivalente. El checkout WG usa el campo contractual `precios.MINORISTA.precio` de la API con su fiscalidad. La corrección `precio-venta-wg.ts` respeta `ivainc` y conserva aritmética exacta/BigInt y redondeo; pruebas para 69900 final y doble IVA. Los 99900 de la compra 2277 no se sustituyen por el caso anterior de 69900.

**Stock:** WG es autoridad de existencia, comprometido y disponible por depósito. El dump no sirve para verificar una reserva. V4 revalida y confirma mediante GET; no debe modificar comprometido NG/WG por SQL. El ensayo del 29 debe guardar antes/después/+22 minutos del mismo SKU y depósito.

**Atributos y moneda:** `WgAtributosService` todavía lee Marca/Material de `stk_atributo_nodo` y `stk_atributo` locales. V3 puede leer cotización de `bas_moneda`, reglas de descuento, cupones y configuración de envío. El catálogo público WG actual deja campos no confirmados y colores/imágenes/peso sin fabricar. `proyectarCatalogoWg`, que mezcla metadatos NG, existe pero no tiene llamadas productivas fuera de tests; no se debe describir como el pipeline activo. Hace falta decidir snapshot local autorizado o proveedor WG para las lecturas auxiliares después del corte, sin volver a habilitar escrituras a NG.

**Fotos:** el listado WG informa `fotos` como indicador; la URL/data corresponde a ficha. El pipeline público actual no resuelve esas fichas y usa `fotoUrl=null`; React tiene fallback. El pipeline NG de `fetchProducts.ts` depende de `fotoUrl` y descarta algunas variantes sin imagen utilizable. No se implementó un resolvedor cacheado por SKU. WG no garantiza una copia de ImageKit. Los errores 429 y la fecha de recuperación de cuota son información de Federico, no una medición nueva ni una consulta al panel. Sin entrar a la cuenta no se sabe consumo, plan, titular o copia completa. No se cambió el plan, se migraron imágenes ni se gastó dinero. También siguen en el código `AuthContext`, `LoginModal` y `users.json`: pendiente retirar el acceso legado del bundle; no se publicaron sus contenidos.

## 8. Pruebas y preparación del 29–30/12

### Ejecuciones de esta auditoría

- **615 pruebas backend, 16 suites, todas pasaron**: PedidoService legado, caracterización Nave, privacidad HTTP, V3/precio, V4, V5, sandbox, verificación Nave, mapeo D2, HTTP WG, TLS/túnel y finanzas de laboratorio. [Resumen sanitizado](evidence/wg-corte-tests-backend-20261228.json). Incluye siete tests que documentan vulnerabilidades ABIERTAS, no una aprobación de seguridad.
- **42 pruebas frontend/políticas**: contactos/consulta, proyección pública protegida, recorrido React con HTTP simulado, recuperación por timeout, exactitud de importe y ventanas del plan. Cero POST a Nest/WG durante esas pruebas.
- TypeScript frontend y backend: comprobados sin emisión. La prueba de backend también comprueba que los archivos agregados compilan.
- SQL real: identidad, esquema, conteos y evidencia de 2277 en transacciones de solo lectura. Las pruebas financieras de esta ejecución fueron fixtures, no un cobro ni una transacción financiera SQL nueva. Los ROLLBACK sintéticos del 24/26 siguen siendo evidencia histórica separada.
- No se probó visualmente el navegador durante esta auditoría ni se emitió una nueva reserva. No se certificó factura remota, CAE de ensayo, acreditación bancaria ni integración Nave real.

Reproducción desde el frontend:

```powershell
node scripts/wg-corte-audit-read.cjs
node --test tests/wgCutoverPlan.test.cjs tests/clienteLookup.test.cjs tests/checkoutContact.test.cjs tests/wgSandboxJourney.test.cjs tests/wgSandbox.test.cjs tests/wgPriceInclusion.test.cjs
node scripts/wg-corte-plan.cjs 2026-12-29
node scripts/wg-corte-plan.cjs 2026-12-30
```

El primer comando solo lee las bases locales verificadas y evidencia privada, nunca importa el SQL. Los dos últimos generan **planes offline**, no son ejecutores ni autorizaciones de escritura. No ejecutar nuevamente los scripts de aplicación de correcciones/tests: son herramientas de preparación puntual y fallan si el origen ya cambió.

### Ventanas y reparto

Solo 29/12 **07:45–09:00** y 30/12 **07:45–08:45**, hora argentina. Aviso real previo a Federico; máximo **cinco reservas por día**, contando altas inciertas y cualquier otro ejecutor sobre la misma identidad. No usar PRUEBA 07:25–07:40; reinicia a las 07:30. Guardar evidencia el mismo día. Cancelar todos los ensayos antes del cierre y confirmar GET `cancelado`; si está facturado no entregado, Federico documenta nota de crédito en PRUEBA. Una cancelación incierta requiere GET, no otra cancelación a ciegas.

Preparar evidencia por caso: externalId, operación estable, huella de la clave, hora con zona, HTTP/campos estructurados de ALTA/GET/COBRO/cancelación, importes, depósito/stock, estado local y atribución `cobros[]`/factura/NC. Tokens, clave de idempotencia, autorizaciones y datos personales se quedan en almacenamiento privado; el informe se sanitiza. No publicar respuestas crudas que contengan fichas de clientes.

| Caso | Automatizado local | Procedimiento remoto preparado y condición pendiente |
| --- | --- | --- |
| 1. Reserva y vencimiento | V4, sandbox y conciliación | 29 a las 07:46: GET SKU/depósito, un ALTA, GET pedido y stock, GET de ambos a +22 min. Comprometido sube 1 y vuelve; no deducir cancelación por reloj. Viable con V4, pero aplicar cupo/ventana/aviso al ejecutor antes de operar. |
| 2. Transferencia dentro de plazo | Prototipo LAB y V5 | 29 desde 08:12, si resta margen: nueva cotización, reserva confirmada, autorización durable de simulación, evidencia explícitamente no bancaria, único cobro de prueba, GET/cobros/factura B/saldo/stock. **Condicionado a adaptar y revisar el ejecutor integral al caso nuevo**. Nunca usar `acreditado=true` del browser. |
| 3. Duplicado y corte de conexión | V5 duplicados/concurrencia/timeout/reinicio | Reusar el mismo externalId, operación e importe del caso 2, sin otra reserva. Consultar primero. Un reenvío controlado solo después de confirmar idempotencia contractual y estado, con el mismo cuerpo. El ejecutor previo prohíbe cualquier segundo POST; preparar este modo de prueba separado, no saltar su marca permanente. |
| 4. Pago tardío con/sin stock | Conservación de fondos/revisión, fixtures | 30: dos reservas a las 07:46/07:47 y observaciones a +22 min. Hace falta SKU con condición de stock preparada por WG y confirmar tratamiento contractual de pedido vencido. El ejecutor actual rechaza cobrar cancelados: **no ejecutable aún con ese puerto**. No modificar stock SQL para fabricar el caso. |
| 5. Cobro antes del pedido | Recepción/200 sin aplicación y conservación, fixtures V5 | Hasta una reserva prevista para el caso. **Bloqueado en el ejecutor actual** por GET/reserva previa. Diseñar el caso contractual dedicado con Federico; no autorizar desde React ni crear un ALTA sustituto por incertidumbre. |
| 6. Otro pedido/importe incorrecto | Siete caracterizaciones NG y pruebas de correlación WG/V5 | Sin dinero real ni nuevos pedidos necesarios. Confrontar identidad/importe en mocks. Debe quedar revisión con evidencia y ninguna aplicación financiera a otro pedido. NG no satisface hoy la condición. |
| 7. Conciliación WG/local | Fixtures de cancelación, fondos, outbox, reinicio | GET sobre los mismos casos y comparación de pedido/intento/pago/outbox, atribución por operación y factura, no solo saldo cero. El drift 2277 requiere conciliación auditada aparte; no se corrigió manualmente. |

Presupuesto: tres reservas previstas el 29 y dos el 30, margen hasta cinco si no hay incertidumbres; no usar el margen para reemplazar un caso ambiguo. No iniciar más altas después de 08:35 el martes ni 08:20 el miércoles; reservar los últimos 15 minutos a cierre/evidencia. La ausencia de soporte para los casos 3–5 se comunica como bloqueo, no como prueba remota ya lista o superada. No prometer completar los siete casos dentro de esas ventanas sin adaptar los ejecutores primero.

## 9. Respuestas a las preguntas prioritarias de Federico

**1. A–G:** tabla de §3; ninguna TERMINADA integralmente. Son estimaciones técnicas, no fechas comprometidas.

**2. Compra completa:** reserva respaldada, pero no cobro ni factura. Próxima oportunidad autorizada: transferencia simulada el 29 dentro de ventana, condicionada al ejecutor revisado y cierre. No se garantiza hoy que esté disponible.

**3. Necesidades:** confirmación de cliente fiscal de ensayo y condición IVA/factura; SKU para pago tardío sin stock; contrato de aplicación/consulta/cancelación de cobro anticipado y tardío, estructura de `cobros[]` y factura/NC; coordinación de cinco reservas/aviso/cierre; contrato Nave productivo (identidad intención/pago, comercio/POS, consulta por ID, vigencia/cancelación/reintentos/ACK/autenticación), ruta de callbacks acordada; schema productivo sanitizado y permisos de mínimo privilegio; acceso de operador a Central y catálogo/fotos. No pedir ni mandar claves por chat: la clave WG productiva la carga Federico el 1/1 a las 17:00.

**4. Versión para base real:** no existe todavía una composición habilitable sin cambiar código. No desactivar guardrails ni usar `APP_ENV=test` en producción como solución. Fecha depende de cerrar A–G y pruebas, no de una bandera.

**5. Identidad única:** tienda-prueba en el laboratorio 3306 actual para reserva/cliente/cobro. La rama heredada conserva otra validación. No hay commit nuevo que contenga las correcciones; están locales. Identidad productiva aún no validada ni usada.

**6. Rama/commit e instalación:** §2 y §10. No se subió una rama porque esta solicitud prohíbe commit/push sin autorización. El snapshot exacto del ensayo no quedó registrado como build. No dar a Federico el HEAD del 22/12 como si incluyera los cambios actuales. Instalación por acordar después de empaquetado y ensayo; no hay fecha ni duración real comprobada.

**7. Catálogo:** precios y stock WG; Marca/Material y ciertas configuraciones siguen leyendo tablas auxiliares locales. Imágenes todavía sin resolvedor WG/ficha; no asumir que importar las cinco tablas resuelve URLs o ImageKit. Elegir estrategia explícita de lectura de snapshot autorizado y actualización, sin escrituras NG tras el corte.

**8. Enlaces anteriores:** no se conoce caducidad efectiva de los emitidos ni revocación masiva documentada. Mantenimiento no los invalida. Pedir a Nave inventario/expiración/cancelación y mantener recepción durable de pagos tardíos durante el corte.

**19. Fallo grave NG:** confirmado por reproducción local. Corrección propuesta, pero **no aplicada** por la restricción de no alterar el checkout NG productivo sin autorización. Debe probarse y acordarse antes del 31 y también en cualquier rollback. No se puede decir que quedó resuelto por la rama WG.

**20. Arreglos A–D del apartado de pagos:** A, error JSON/HTTP: robusto en lector nuevo y corte, abierto en NG normal; B, cancelado sin stock: fondos/revisión en V5, abierto en NG; C, concurrencia: locks/identidad en V4/V5, abierto en NG; D, vaciar carrito/retorno: `PaymentCallback.tsx` ya usa bandera de sesión y `clearCart`, pero falta prueba E2E con intención WG productiva y no es la cesta sandbox. No declarar resuelto todo por existir una función.

**23. Dos transferencias trabadas:** no se consultaron ni modificaron registros productivos. `cancelarPedidoPendiente` admite REQUIERE_ATENCION, libera mediante el ERP y llama a notificación al cliente; **no ofrece un parámetro silencioso verificado**. Antes: confirmar ausencia de fondos/comprobante válido, camino ERP y trazabilidad del compromiso, y autorizar resolución operativa. No usar SQL manual, «Restaurar» ni `marcarComprobanteEliminado` para un caso que no cumpla su condición real. No garantizar cero emails sin una corrección específica revisada.

**24. Host Nave:** §5. `api.ranty.io` es el default productivo visible; la lista también acepta sandbox y debe cerrarse por entorno. Confirmar el endpoint de consulta del comercio antes de fijar configuración. No se cambió producción.

**37. Privacidad:** corregida localmente en `vta_cliente.service.ts:findCheckoutSummary`, ruta `/vta-cliente/consulta`; respuesta sin ficha/domicilio/observaciones/mapa. Pruebas HTTP y compatibilidad React ejecutadas. Pendiente integrar y publicar con autorización; no afirmar que el endpoint productivo ya cambió.

Preguntas relacionadas: el worker anterior sigue con 12 intentos, no con 30 minutos durante un día (25); Central requiere una ruta privada de detalle que hoy falta (26); «Restaurar» debe contrastarse con el panel ausente y no usarse en WG (27). TypeORM no fija timezone explícita y se requiere ensayar ISO con zona/UTC antes de cambiar presentación (28). Se detectaron literales de password en `docker-compose.yml`, líneas 8 y 11, sin mostrar valores; extracción y rotación requieren un cambio operativo coordinado (29). Titulares de cuentas, disponibilidad personal, política de reintentos Nave, pagos/devoluciones históricos, DNS y copias de secretos fuera de esta PC son **desconocidos**, no respuestas que pueda inventar desde el código.

## 10. Integración, instalación y rollback, sin desplegar

### Cambios pendientes de integrar

Además de los cambios ya locales antes de esta auditoría, se agregaron las pruebas de caracterización y se corrigieron `findCheckoutSummary` (`src/vta_cliente/vta_cliente.service.ts:332`) y `ReservaCanceladaWgService` (`src/erp/checkout-wg/reserva-cancelada-wg.service.ts:124`). Se actualizaron los tests de privacidad y de cancelación sin flag. El [manifiesto final](evidence/wg-corte-auditoria-final-20261228.json) identifica el árbol auditado después de las correcciones; requiere revisión de secretos, empaquetado, aprobación para commit y rama candidata. La fotografía inicial se conserva por separado. No se debe distribuir el SQL recibido, perfiles privados, claves de operación ni dumps de clientes con la rama.

### Migraciones y orden lógico propuesto

**No hay una migración productiva lista para ejecutar.** Las de V4/V5 existentes están deliberadamente limitadas a esquemas/UUID de ensayo y algunas versiones de MySQL, y contienen restricciones `test-`. No modificar sus guards ni reejecutar los cinco DDL locales como plan de producción.

1. Identificar schema productivo mediante metadatos sanitizados suministrados/autorizados por el operador, respaldo completo y restauración de ensayo; comprobar versión y datos heredados.
2. Camino ERP y tabla outbox (`20261207_add_erp_camino_to_pedido`, `20261207_create_erp_outbox`), después cambios de revisión (`20261209_outbox_revision_pagos`) y proyección WG (`20261210_create_pedido_wg_proyeccion`), **solo donde falten**.
3. Titularidad consumidor (`20261214_pedido_consumidor`) y tabla intención V4 (`20261212_create_checkout_wg_intento`); ajustar su restricción de destino/identidad para una migración productiva nueva revisada, no tocar la copia histórica aplicada.
4. Representación monetaria de `pedido` y vínculo `pedido_id`: compatibilizar `20261218_checkout_wg_pedido_local`. Mantener el total legado **DECIMAL(10,2)**, permitir NULL solo para WG con centavos exactos y CHECK por camino. No convertir a INTEGER ni perder los centavos NG.
5. Ledger V5 (`20261216_checkout_wg_pago`) tras asegurar pedido/intento/outbox; FK RESTRICT, UNIQUE por identidad financiera/outbox, índices de recuperación y constraints. Si el paquete antiguo exige otro orden, generar uno nuevo con dependencias explícitas y probarlo sobre la copia.
6. El cupo de ensayo no corresponde a una autorización financiera productiva. Revisar qué tabla de cupo conservar únicamente para historial; no copiar los límites lab como seguridad comercial.

Las cinco sentencias del 24/12 ya están aplicadas **solo en el laboratorio**; los metadatos nuevos confirman tablas/constraints. No hay registro de migraciones TypeORM que certifique el estado de producción. No se ejecutó DDL adicional.

### Variables necesarias, solo nombres

- Aplicación/corte: `APP_ENV`, `NODE_ENV`, `PORT`, `FRONTEND_URL`, `ALLOWED_ORIGINS`, `TIENDA_MANTENIMIENTO`, `ERP_SOLO_LECTURA`.
- SQL: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD`, `BACK_DB_HOST`, `BACK_DB_PORT`, `BACK_DB_NAME`, `BACK_DB_USERNAME`, `BACK_DB_PASSWORD`.
- WG: `WG_API_URL`, `WG_API_TOKEN`, `WG_CA_CERT`, `WG_CA_SHA256`, `WG_API_TIMEOUT_MS`, `WG_API_ACTIVA`, `WG_LECTURAS_ACTIVAS`, `WG_CATALOGO_MONEDA`, `WG_CATALOGO_MAYORISTA_AUTORIZADO`, `WG_DESPACHO_ACTIVO`, `WG_PAUSA`.
- Contexto/permisos: `TIENDA_CONTEXTO_SECRET`, `DASHBOARD_API_TOKEN`, `WRITE_API_TOKEN`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`.
- Nave: `NAVE_AUTH_URL`, `NAVE_PAYMENT_URL`, `CLIENT_ID`, `CLIENT_SECRET`, `NAVE_AUDIENCE`, `NAVE_POS_ID`, `CALLBACK_URL`, `NAVE_PAYMENT_CHECK_ALLOWED_HOSTS`, `NAVE_WEBHOOK_TOKEN`, `RATE_LIMIT_NAVE_WEBHOOK`, `RATE_LIMIT_TTL_MS`.
- Laboratorio exclusivamente: `WG_SSH_TUNNEL`, `WG_TUNNEL_LAB`, `WG_LOCAL_ENV_ISOLATED`, `WG_SANDBOX_LOCAL`, `WG_LAB_FASE`, `WG_LAB_DESTINO_CONFIRMADO`, `CHECKOUT_WG_HTTP_ACTIVO`, `CHECKOUT_WG_RESERVAS_PRUEBA_ACTIVAS`, `CHECKOUT_WG_RESERVA_UNICA_AUTORIZACION`, `WG_LAB_DESCARTABLE`, `WG_LAB_COBRO_OPERACION`, `WG_LAB_COBRO_EXTERNAL_ID`.

La presencia de una variable no implica que el camino esté implementado. En particular el guard del webhook actual no usa `NAVE_WEBHOOK_TOKEN` en la ruta pública y no se soluciona agregando el nombre al `.env`.

### Instalación y validación

Crear una rama candidata reproducible y artifacts inmutables con dependencias fijadas; ejecutar pruebas/build sin secretos productivos; ensayar restauración y migraciones en una copia; revisar diferencia entre versión instalada y candidata. Mantener mantenimiento y despachos pausados. Federico carga destino/certificado/identidad; validar TLS y `/yo` primero, luego contratos de lectura sin escritura. Verificar cuentas con mínimos permisos, schema, reloj, locks y almacenamiento durable compartido. Ejecutar smoke de consumidor/Central y revisar que ningún módulo use fallback NG. Habilitar transacciones únicamente tras autorización y compra integral comprobada en el ambiente correspondiente. No se ejecutó esta instalación. Tiempo y fecha se acuerdan tras ensayo, no se estiman como unos minutos sin medir compilación/restauración/cutover.

### Central y rollback

`GET /pedido` con autenticación dashboard sigue disponible como listado; `GET /pedido/:externalId` es ruta pública con `TiendaGuard`, exige dueño del navegador y devuelve proyección de consumidor. Un token de Central por sí solo no satisface esa titularidad. Falta una ruta privada de detalle completo/precios, roles y prueba de contrato con Central. No debilitar la ruta del consumidor para arreglar el 401. Los botones administrativos WG deben respetar que cancelación/cobro/stock se resuelven por WG; no reutilizar acciones NG de restauración.

Rollback seguro inicial: mantener mantenimiento y pausar nuevas altas/intenciones/dispatch; conservar recepción durable y consulta de pagos; inventariar intento/pedido/ledger/outbox y resultados inciertos por externalId/operación; exportar evidencia y resolver con el operador antes de decidir versión. Revertir binario solo con compatibilidad de schema comprobada. **No revertir datos ni borrar ledger/outbox/FK para volver a un código viejo.** Toda recepción financiera incierta se consulta por la misma operación; no reenviar a NG ni generar otra clave.

`WG_API_ACTIVA=false` hoy devuelve el comportamiento NG del código legado si se permiten escrituras, no una reversión comercial segura después del corte. La base del local ya migrada y los permisos pueden hacer que esa versión falle o escriba indebidamente. No se sabe que el binario del 22/12 sea compatible con el schema final ni con la barrera de no escribir Nacional. Ante un fallo de WG después del corte, la opción segura verificada es **tienda cerrada a nuevas compras**, no volver automáticamente a NG, y atender cobros pendientes sin perder trazabilidad. Acordar excepción/plan explícito con Federico antes de cualquier retorno.

## 11. Riesgos, plan priorizado y GO / NO-GO

| Prioridad | Problema | Resolución necesaria |
| --- | --- | --- |
| P0 | NG acepta identidad/importe incorrectos y concurrencia duplica aplicación | Autorizar corrección, revisión y regresiones antes de usar NG o plantearlo como rollback |
| P0 | No existe composición productiva WG ni Nave real conectado a V5 | Completar A–D, contrato/autenticación y prueba con proveedores; no cambiar flags para esquivar guards |
| P0 | No hay compra WG financiera real probada ni bandeja operativa completa | Ensayo transferencia/cobro/factura, atribución, pagos tardíos y operación de revisión |
| P1 | Consulta pública expone ficha/domicilio/mapa en versión anterior | Fuentes corregidas; integrar, aprobar y comprobar publicación |
| P1 | Desfase intento/pedido 2277 y ausencia de reconciliador operativo permanente | Procedimiento auditado, scheduler y revisión de fondos; no SQL manual |
| P1 | Ejecutores de ensayo no cumplen aún cupo/ventanas nuevas ni todos los casos | Aplicar restricción en el ejecutor HTTP y adaptar casos, evidencia y cierre antes de la ventana |
| P1 | Imágenes/atributos/cotizaciones auxiliares y schema productivo sin contrato final | Decisión de fuentes, resolvedor de fotos, copia autorizada y ensayo de migración |
| P1 | Secrets literales/ingreso legado y permisos Central incompatibles | Extraer secretos y coordinar rotación, retirar acceso público legado y añadir ruta privada de gestión |
| P2 | Tiempos, husos, tareas NG, retries y despliegue sin interrupción no uniformes | Acordar vigencias con WG/Nave y ensayar operación; no aplicar el TTL NG al stock WG |

**28/12:** responder bloqueantes a Federico; revisar/integrar privacidad y conciliación; acordar autorización del parche NG; preparar candidato de integración y ejecutor restringido. No prometer que el nuevo modo productivo ya existe.

**29/12:** si el ejecutor está revisado y hubo aviso, priorizar reserva/vencimiento y una transferencia integral dentro de la ventana. Si no, solo consultas y fixtures; documentar bloqueo sin consumir reservas innecesarias.

**30/12:** recuperar pendientes de la misma operación, completar casos tardíos/anticipados solo con soporte contractual y ejecutor listo; cierre de todos los ensayos antes de 08:45. Resultado financiero/factura no atribuido implica detener, no crear otra compra.

**31/12:** mantenimiento 14:00, barrera de escritura 14:15 y parada 15:00 según Federico. Son operaciones del equipo, no ejecutadas por esta auditoría. Inventario de enlaces/cobros en vuelo, respaldo y plan de recepción durante el corte. Si no hay candidato completo, mantener tienda sin cobrar.

**1/1:** migración del local por su operador y carga WG productiva a las 17:00 por Federico. No implica GO de ecommerce.

**2–3/1:** únicamente con aviso y autorización específica, ensayos mínimos de Nave real en el nuevo camino, correlación débito/crédito, factura y devolución operativa coordinada. No usar PRUEBA para pagos reales; no iniciar esos pagos con esta autorización de auditoría. Disponibilidad personal del equipo y tiempos de respuesta externos pendientes de confirmar.

**4/1 07:00:** GO solo si se verifican todos los puntos siguientes:

1. Versión candidata identificada por commits/builds reproducibles, revisada y aprobada; no depender del árbol sin commit de una PC.
2. Router WG productivo y guard de no escrituras NG comprobados en todas las rutas de compra, callbacks, administración y tareas; sin fallback a NG.
3. Schema y migraciones ensayados/restaurables, totales exactos, FK/UNIQUE/checks y durabilidad multiinstancia verificados.
4. Compra completa por transferencia y pruebas Nave autorizadas atribuidas a pedido/pago/importe/moneda/POS correctos; GET `cobros[]`, saldo, factura y stock finales coherentes.
5. Duplicados, concurrencia, timeout, pago anticipado/tardío, cancelación sin flag y reinicio no pierden fondos ni generan otra alta; casos rechazados quedan visibles y resolubles.
6. Consulta pública sin datos sensibles, secretos fuera de artifacts, callbacks autenticados/correlacionados, allowlists y TLS correctos.
7. Bandeja de revisión/alertas y Central comprobados, operador asignado, pendientes conciliados o retenidos explícitamente y cierre de ensayos documentado.
8. Catálogo comercial usable y actualizado, vigencias alineadas, fotos disponibles o decisión comercial explícita sobre la degradación; monitoreo y rollback que no reabran NG indebidamente.

**Hoy no se satisfacen estos criterios.** Si no se completan, el resultado es NO-GO: WG puede abrir el local mientras la tienda mantiene mantenimiento y no emite nuevas intenciones ni cobra. La reserva exitosa reduce el riesgo de V4; no justifica habilitar el resto sin evidencia.
