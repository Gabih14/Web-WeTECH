# Entorno local React y WG PRUEBA — 26/12/2026

> Documento histórico. El arranque habitual actual y el checkout de varias compras se describen en [WG PRUEBA local persistente](wg-sandbox-local.md). Ya no se requiere una fase manual de autorización por reserva.

El entorno funciona en fase `lectura`. No se crearon pedidos, reservas, pagos ni cobros remotos. No hubo migraciones, deploy, commit ni push.

## Causa del bloqueo

Se reprodujeron dos configuraciones:

- Inicio habitual sin cargar el perfil: `WG_SSH_TUNNEL=true` termina en el validador legado, que exige las bases de puerto **3309**; las bases actuales son las de **3306**. El perfil actual no se seleccionaba desde ese `.env`.
- Perfil privado original combinado con el habitual: faltaba **`WG_LAB_FASE`**. Este es el rechazo concreto del perfil `wg-prueba-local-3306`. Las variables Nave vacías del perfil sí reemplazan las habituales cuando se cargan como entorno; si se omiten o se heredan valores del shell, también bloquean el arranque.

Antes, el `catch` reemplazaba todas las causas por el mismo mensaje. Ahora conserva un diagnóstico de campo y una causa sanitizada, sin valores secretos ni rutas privadas en errores de CA.

Node conserva la prioridad `process.env > --env-file`. Nest conserva `process.env > .env`. Se verificó la primera con un proceso hijo y un archivo sintético, y la segunda en la implementación instalada de ConfigModule. Un `--env-file` no limpia variables previas de PowerShell.

## Inicio aislado

Desde `C:\Users\gabit\Desktop\Proyectos\WeTECH\Web-WeTECH`, en dos terminales:

```powershell
node scripts/wg-local.cjs verificar
node scripts/wg-local.cjs backend
```

```powershell
node scripts/wg-local.cjs frontend
```

El iniciador solo admite `lectura`; no tiene comando de compra ni de cobro. No requiere exportar variables en PowerShell ni utiliza el `.env` habitual como perfil completo.

- Backend: `http://127.0.0.1:3000`.
- Frontend: `http://127.0.0.1:5173`.
- Perfil corregido: `C:\wetech\wg-tunel-prueba.env`; copia anterior privada con sufijo `.before-local-20261226.bak`.
- Credenciales SQL y Clerk **TEST**: solo campos seleccionados del `.env` backend, cargados en memoria. No se importan credenciales Nave, SMTP, WhatsApp o Telegram.
- Llave WG: perfil privado, si la contiene; en su defecto, archivo privado previamente autorizado `C:\wetech\secrets\wg-prueba.env`, solo en memoria. No se copia al repositorio ni se imprime.
- Firma del contexto de tienda exclusiva y persistida en el perfil privado, para conservar sesiones tras reinicios.
- ConfigModule ignora `.env` exclusivamente con el perfil actual y el marcador del iniciador aislado.
- NestJS escucha en loopback y acepta CORS únicamente desde `http://127.0.0.1:5173`.
- En lectura, el cierre HTTP bloquea mutaciones salvo emisión local de contexto y cotización/revalidación V3. Las barreras TLS y WG permanecen activas.
- El adaptador de mapas de esta composición local rechaza envíos; no carga una clave Google. El servicio normal conserva su validación.
- Vite utiliza el modo separado `wg-local`, sin cargar archivos `.env`, con API fija local y una CSP que bloquea conexiones al backend productivo. El build y modo habitual conservan su configuración.

La comprobación física confirmó ambas bases en `127.0.0.1:3306`, `hachelon`, MySQL `8.0.43`, UUID esperado. TypeORM conserva `synchronize: false`. Se validaron columnas, tipos, índices únicos, seis FK y nueve CHECK V4/V5 mediante SELECT; no se modificó el guard de independencia de migraciones para permitir sesiones activas.

## Qué probar en el navegador

1. `/products`: catálogo WG real; se observaron 183 productos.
2. Ficha desde el catálogo: carga correctamente en modo de validación WG.
3. `/checkout`: checkout NG intacto. Los productos WG de vista previa no se agregan a ese carrito; no hay un recorrido WG de compra a través del carrito NG.
4. `/validacion-wg/checkout?backend=real`: ensayo separado. SKU inicial `INS-MATE-BLAN 1`, transferencia, factura B, retiro y sin cupón. Introducir el CUIT autorizado y dejar vacía la ficha del cliente existente. Solicitar y aceptar el presupuesto no crea una reserva.
5. `/validacion-wg/checkout`: ensayo con mocks para estados V4, sin alta real.

Chrome descartable verificó navegación, formulario, contexto con cookie/CSRF, precio `$ 699,00` y confirmación deshabilitada. V3 devolvió `69900`, `PES`, `MINORISTA`, IVA incluido. No hubo solicitudes al backend productivo.

## Preparación de la próxima reserva

Repetir solo las consultas y la preparación privada:

```powershell
node scripts/wg-local-readiness.cjs
```

Caso privado: `C:\wetech\react-reserva-local\caso.json`. Contiene una clave nueva persistida, solicitud y huella de condiciones. No se creó un intento SQL ni un pedido WG. La preparación anterior `test-b1ae6178e7a8443498693e53e52715aa` se conserva aparte y no se utiliza para esta preparación React.

- ExternalId: `test-4990565980014283bcc53daf774d1418`.
- Huella SHA-256 de la clave, usando JSON como en los ensayos existentes: `076b5e038380fd74b522285bc62907e2109f5b963a7eca4b8814254a5b67b5a6`.
- Huella de condiciones: `51cfe0cdde78bcee1896eac26b2a23a5b6029c8a70be78fd6564e10f5cd461f2`.
- Cliente existente verificado, CUIT autorizado, condición CF, factura B.
- Un SKU, cantidad uno, precio final 699.00 PES, 69900 centavos; GARAGE existencia 119, comprometido cero; PATIO cero.
- Estado `PREPARADO_NO_AUTORIZADO`; autorización sin emitir ni vencimiento activo. Ventana prevista: diez minutos; cupo máximo: un ALTA.

El plazo de autorización se debe emitir al autorizar, junto con una cotización vigente. La observación actual no autoriza una compra futura con datos vencidos.

Antes de pasar a `reserva`, faltan:

1. Autorización expresa del caso, importe, factura, CUIT y destino; renovar precio, stock, identidad y ausencia del externalId inmediatamente antes.
2. Vincular la preparación y clave persistida con el contexto firmado del navegador. El cliente React real permanece deliberadamente de solo lectura. El HTTP V4 normal deriva el externalId de la cotización; la variante interna `confirmarPreparado` acepta el externalId preparado. Ese enlace debe quedar resuelto y probado antes de habilitar el botón; cambiar únicamente flags no basta.
3. Componer un inicio de reserva explícitamente autorizado, manteniendo el iniciador de lectura como está. Usar el mecanismo existente de cupo durable `CHECKOUT_WG_RESERVA_UNICA_AUTORIZACION`, con un valor nuevo por autorización y sin liberar cupos históricos.
4. Configurar conjuntamente `WG_LAB_FASE=reserva`, los dos flags HTTP/reservas y el alcance `WG_LAB_RESERVA_EXTERNAL_ID`, `SKU`, `PRECIO`, `TOTAL_CENTAVOS`, `HASTA`. Validar ventana futura ≤60 minutos; se prevén diez minutos. No cruzar el reinicio diario y respetar el bloqueo existente de 07:00–07:39 AR. Evitar también el ensayo reservado del 28/12 de 14:00–14:30.

El arranque de lectura rechaza la fase reserva. No se ofrece un comando que active compras desde React antes de completar esos pasos.

## V5 y conciliación

La implementación anterior incluye conciliador transaccional de cancelaciones comprobadas por GET, simulación firmada y durable por operación, correlación exacta, evidencia marcada `SIMULACION_TRANSFERENCIA_LAB`, outbox, cobro limitado por destino/op/importe y recuperación por GET sin repetir el POST. No están registrados como ejecutores automáticos ni expuestos como controles de acreditación en React.

Se mantienen pendientes la autorización y la ejecución real del ensayo completo, y la comprobación real de `cobros[]`, saldo y factura B. Las pruebas con mocks no demuestran emisión fiscal real. La selección de transferencia pendiente no acredita fondos.

En esta consulta, los pedidos 34 y 48 devolvieron **404** por sus externalId; no se puede convertir ese resultado en una cancelación nueva. Su cancelación/liberación histórica ya documentada se conserva. El pedido local 2276 sigue `PENDIENTE`, intento `RESERVADO`, total 69900; no se lo concilió ni cerró. El ejecutor integral previo exige un GET cancelado del pedido 48 y por ello actualmente debe detenerse ante ese 404. Resolver el cambio de ciclo PRUEBA con evidencia y procedimiento auditado es previo a usar ese ejecutor.

Nave sigue desactivado, sin credenciales cargadas en esta composición. Antes de usar sandbox siguen siendo necesarios credenciales de homologación, comercio/POS correctos, consulta autoritativa e identificación del pago, y prueba de que sus callbacks se reciben exclusivamente en un backend aislado; el frontend local no resuelve ese aislamiento de callbacks.

## Evidencias y pruebas

- Diagnóstico reproducido: `docs/evidence/wg-local-diagnostico-20261226.json`.
- Navegador: `docs/evidence/wg-local-browser-20261226.json`.
- Esquema, stock, cliente y preparación: `docs/evidence/wg-local-readiness-20261226.json`.
- Backend: 94 pruebas en seis suites, más la nueva prueba del cierre HTTP; suite de arranque final con 13 pruebas aprobadas. TypeScript sin errores.
- Frontend/operador: 114 pruebas WG aprobadas, incluyendo aislamiento de variables y precedencia. TypeScript frontend sin errores. Las regresiones confirman que el build productivo excluye las rutas de ensayo.

Comandos de prueba utilizados: Jest con `wg-local-startup`, `wg-tunnel-lab`, `financiero-laboratorio`, `maps.service`, `origenes-permitidos`, `wg-ssh-tunnel`; `node --test tests/wg*.test.cjs`; TypeScript de ambos proyectos; `node scripts/wg-local-browser-check.cjs`.
