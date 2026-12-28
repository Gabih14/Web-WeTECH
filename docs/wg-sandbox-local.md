# WeTECH — WG PRUEBA local persistente

Este procedimiento describe el modo persistente de desarrollo. Sustituye el ensayo de reserva única con UUID, autorización por consola, huellas y cambios de fase por pedido.

**Para el corte, prevalecen las ventanas del 29–30/12 y el máximo de cinco reservas del [informe del 28/12](wg-corte-auditoria-2026-12-28.md). El límite general de veinte de este modo no constituye autorización para esos ensayos. El ejecutor debe incorporar esas restricciones antes de operar.**

## Uso

Desde `C:\Users\gabit\Desktop\Proyectos\WeTECH\Web-WeTECH`, abrir dos terminales:

```powershell
node scripts/wg-local.cjs backend
```

```powershell
node scripts/wg-local.cjs frontend
```

Equivalentes con los scripts del proyecto: `npm run dev:wg:backend` y `npm run dev:wg`. El túnel SSH existente debe estar disponible; no se necesitan otras acciones de operador por compra.

Abrir **http://127.0.0.1:5173/laboratorio/wg**. La tienda local también muestra un enlace al laboratorio. La dirección anterior `/validacion-wg/checkout?backend=real` abre el mismo panel nuevo.

1. Seleccionar productos y pulsar **Agregar**. Elegir cantidades.
2. Introducir CUIT del cliente. Si existe en WG, el backend utiliza solo su documento y conserva la ficha existente. Si es nuevo, requiere nombre y apellido o razón social y condición IVA; no inventa ni completa datos inciertos.
3. Seleccionar factura compatible. Entrega: retiro. Medio: transferencia pendiente. Sin cupón.
4. Pulsar **Cotizar compra**. Revisar y aceptar el importe calculado por V3.
5. Pulsar **Confirmar reserva**. El backend genera y conserva externalId y clave, ejecuta V4 y consulta WG independientemente del POST.
6. Usar **Consultar WG / recuperar** para ver el pedido remoto y reconciliar una respuesta incierta.
7. Cuando la compra anterior esté confirmada, pulsar **Nueva compra** y repetir con otros productos. No se reinicia NestJS.

**Confirmar reserva sí realiza un ALTA real contra WG PRUEBA. Durante la implementación no se pulsó ni se invocó esa acción contra WG.**

## Controles eliminados del uso habitual

- Vincular el navegador mediante UUID y copiar ese identificador.
- Autorizar cada reserva por CLI y copiar huellas.
- Permisos de reserva con vencimiento de 10–60 minutos.
- Una sola compra por autorización y preparación privada manual por caso.
- Cambiar entre lectura/reserva o reiniciar el backend por pedido.

La cookie firmada y CSRF se gestionan automáticamente como sesión normal de tienda. No conceden permisos financieros. Las cotizaciones V3 mantienen su vigencia de 30 segundos y su revalidación: esa vigencia protege el precio aceptado, no es una autorización del operador. Una cotización vencida o perdida por reinicio se vuelve a pedir desde la pantalla.

## Aislamiento técnico

Perfil privado único: **`C:\wetech\wg-desarrollo-local.env`**, fuera del repositorio, con ACL de usuario/SYSTEM. Se creó una vez seleccionando solo los campos de laboratorio y Clerk TEST ya disponibles y verificando físicamente las conexiones. No se copiaron credenciales Nave, correo, WhatsApp o Telegram. El arranque habitual nuevo y Vite **no leen los `.env` habituales**.

El perfil conserva credenciales; los destinos y flags de laboratorio se construyen en el iniciador y se validan en backend. Un booleano aislado no autoriza una conexión:

- WG exige origen HTTPS exacto `https://192.168.10.50:8443`, sin credenciales, query ni fragmento en URL; no hay redirecciones.
- Socket SSH únicamente `127.0.0.1:8443`; validación TLS y SAN de la IP WG original.
- CA fijada por huella SHA-256 en código y contrastada con el certificado real.
- Identidad exacta `tienda-prueba`, empresa/origen y permisos esperados.
- MySQL exacto `127.0.0.1:3306`, bases `wetech-nac-v3` y `we_tech_back_v2`.
- Socket físico, UUID, `hachelon` y MySQL 8.0.43 comprobados al arrancar y antes de escribir en WG.
- TypeORM conserva `synchronize:false`; no se ejecutan migraciones. El preflight verifica el esquema V4/V5 existente mediante SELECT.
- NestJS escucha solo en loopback y CORS admite solo `http://127.0.0.1:5173`.
- Vite usa el modo aislado `wg-local`, con API fijada a `http://127.0.0.1:3000` y CSP que impide conectar con el backend productivo.
- Solo se permiten mutaciones del recorrido sandbox. Checkout NG, webhook NG y rutas genéricas de altas/cobros quedan bloqueados en esa composición. El comportamiento productivo NG no cambia.
- Cada ALTA requiere además una capacidad en memoria de un solo uso, creada por el puerto después de verificar el contenido, las conexiones y los límites. No se puede serializar o aportar desde React.

La instancia permanece en modo `sandbox`; el iniciador incluye un comando opcional `backend-lectura` para diagnóstico, pero no forma parte del recorrido de compra.

Comprobación opcional, exclusivamente de lectura:

```powershell
node scripts/wg-local.cjs verificar
```

## Integridad, límites e idempotencia

Valores deliberadamente limitados para pruebas:

| Límite | Valor |
|---|---:|
| SKU distintos por compra | 3 |
| Unidades por SKU | 5 |
| Unidades totales por compra | 10 |
| Total por pedido | 20.000.000 centavos = 200.000,00 PES |
| ALTA por minuto, global | 5 |
| ALTA por día argentino, global | 20 |
| POST WG simultáneos | 1 |

Solo se publica el catálogo minorista PES disponible. V3 calcula precios, IVA, descuentos automáticos y redondeos. Antes del ALTA se vuelven a comprobar precio final y stock por SKU; los renglones reproducen el presupuesto y su total exacto. WG conserva la autoridad sobre la reserva final del stock.

El backend genera el externalId `test-…`, la clave y la operación de pantalla. Las guarda automáticamente en **`C:\wetech\wg-sandbox-local`**, con firma y creación exclusiva. Esta persistencia automática reemplaza la preparación manual; no se expone la clave ni se acepta un importe elegido por el navegador.

La identidad de operación, el snapshot V3, UNIQUE y locks/lease de V4 no cambian. El límite antiguo de un pedido por autorización no se usa en esta composición; se conserva en los ensayos financieros antiguos que todavía lo requieren.

Un mutex de sesión MySQL por titular serializa confirmaciones de sus pestañas. Otro mutex global serializa el control de límite y el POST real. Sus locks se liberan al cerrar/perder la conexión, incluso si cae el proceso. El diario firmado de intentos de POST es durable: reiniciar no reinicia el cupo, y una respuesta incierta consume su intento sin duplicarlo. No se liberan cupos borrando estados.

La protección temporal que permanece evita iniciar en las ventanas de reinicio WG (07:00–07:39 AR) y del ensayo reservado del 28/12 (14:00–14:30 AR). No exige intervención por pedido.

## Reintentos y recuperación

- Un doble clic o replay devuelve la misma operación. Un refresh consulta la compra activa y no envía otro ALTA.
- **Consultar WG / recuperar** usa siempre el externalId persistido, consulta WG y concilia V4. No vuelve a ejecutar el POST.
- Si hubo un POST ambiguo, un 404 posterior no prueba que el pedido nunca existió. Se conserva la operación y se bloquea **Nueva compra** hasta resolverla.
- Solo se permite abandonar automáticamente una operación no enviada si el diario acredita que nunca se reclamó el POST, no hay reserva SQL y la consulta no encuentra pedido. Esto no se deduce únicamente de un 404.
- Para compras ya reservadas se permite empezar otra después de confirmar por GET el estado y saldo esperados.
- Una cancelación remota de una operación nueva puede conciliarse mediante el servicio existente: conserva historia, detecta evidencia financiera auténtica y exige revisión si hay fondos. No modifica stock WG manualmente.
- Las operaciones históricas 34/48, el pedido 2276 y sus evidencias no se adoptan ni se cierran desde este modo.

No borrar cookies, diarios o registros SQL para resolver incertidumbre. No hay rutas sandbox para eliminar historial.

## Pagos y V5

Seleccionar transferencia o reservar un pedido significa **transferencia pendiente**. No produce evidencia bancaria, no aprueba el pedido y no envía `/cobro`.

V5, sus claves de operación/referencia, conciliación `cobros[]`, outbox y separación de evidencia auténtica/simulada se conservan. Se registran entidades financieras únicamente para que el conciliador pueda detectar fondos y proteger cancelaciones; no se habilita un ejecutor financiero.

Las acreditaciones simuladas siguen requiriendo el circuito explícito `SIMULACION_TRANSFERENCIA_LAB`, separado de pruebas bancarias reales. No existe `acreditado=true` ni un control financiero en React. Nave y el despacho financiero permanecen deshabilitados; el perfil no contiene credenciales productivas.

## Revisión contractual y limpieza

Se revisaron los contratos TypeScript WG, mappers, DTO, V3/V4 y la documentación contractual disponible en `Back/api-we-tech-v2/docs`: `wg-contrato-oficial-20261221-implementacion.md`, `checkout-wg-v4-reserva.md`, `erp-e1-2d2-1-contratos.md`, `checkout-wg-v4-v5-nave-sandbox.md`. También se contrastaron las evidencias reales de reservas y precios de este laboratorio.

Los documentos originales completos nombrados por la revisión del 21/12 no están en el repositorio; esa revisión documenta esa ausencia. No se inventaron nuevos campos o endpoints WG. El modo nuevo conserva el contrato de ALTA y GET existente. Las múltiples compras se probaron con WG simulado; aún falta ejecutarlas contra WG PRUEBA fuera de esta tarea.

Clasificación:

| Grupo | Tratamiento |
|---|---|
| Contrato WG: servicio autenticado, ALTA con externalId/contenido, consulta del mismo pedido | Conservado |
| V3/V4/V5: importes exactos, snapshot, titularidad, idempotencia, locks, consulta tras timeout y evidencia financiera | Conservado |
| Entorno: destino, CA, TLS, identidad, bases físicas, loopback, límites de uso | Conservado o reforzado |
| Ensayo previo: UUID manual, CLI por compra, huella copiada, permiso corto y caso fijo | Retirado del recorrido habitual |

El puente React anterior, su panel, cliente, pruebas exclusivas y scripts se retiraron del código activo y se archivaron **como texto** en `docs/archivo/wg-react-unico-20261226`. No se borraron las evidencias JSON ni las preparaciones privadas anteriores. Los scripts de precios, respaldo y ensayos financieros compartidos permanecen porque se usan en otros flujos.

Archivos principales actuales:

- Backend: `src/erp/checkout-wg/sandbox/{sandbox.store,sandbox.gate,sandbox.service,sandbox.module,sandbox.spec}.ts` y `src/erp/wg/wg-sandbox-policy.ts`.
- Conexión/arranque: `wg-tunnel-lab.ts`, `wg-api.client.ts`, `app.module.ts`, `main.ts`, `common/wg-local-http.ts` y selección de `checkout-wg-http.module.ts`.
- Frontend: `src/pages/WgSandboxCheckout.tsx`, `src/services/wgSandbox.ts`, `App.tsx`, selector real de `WgCheckoutTrial.tsx` y mensaje condicional de `WgQuoteReview.tsx`.
- Operación: `scripts/wg-local.cjs`, `scripts/wg-local-browser-check.cjs`, scripts npm, `tests/wgSandbox.test.cjs` y exclusión del build productivo.

## Validación

- 310 pruebas backend verificadas (309 en 11 suites y una regresion adicional final del snapshot de cliente): sandbox, V3, precios/IVA, V4, V5, conciliación, cliente y TLS.
- 117 pruebas WG frontend/operador; TypeScript de ambos proyectos aprobado.
- Chrome real: selección de `INS-MATE-BLAN`, CUIT, cotización y aceptación de 69900; confirmación habilitada sin UUID/CLI; refresh conservó la operación. **No se pulsó Confirmar reserva**.
- Se rechazaron valores arbitrarios de importe/externalId/autorización con HTTP 400. No hubo llamadas al backend productivo.
- Verificación del mutex con dos conexiones MySQL reales: la segunda no pudo adquirirlo mientras la primera lo conservaba; luego se liberó correctamente. Solo SELECT y locks de sesión, sin datos modificados.

Evidencia: `docs/evidence/wg-sandbox-browser-20261226.json` y `docs/evidence/wg-sandbox-resultados-20261226.json`. Las pruebas de éxito remoto se simularon; no se ejecutaron compras, cobros, migraciones, deploy, commit ni push.
