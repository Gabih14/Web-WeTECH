# Primera compra WG PRUEBA — auditoría del 24/12/2026

Resultado: se puede continuar la preparación local. La primera reserva y la compra integral siguen bloqueadas. Cero escrituras remotas, intenciones Nave o pagos ejecutados. No se modificaron checkout NG, webhook NG, backend, perfiles privados ni esquemas SQL.

## Estado comprobado

| Tramo | Estado real y pendiente |
| --- | --- |
| React V3 → V4 | Ya implementado en `/validacion-wg/checkout`, solo DEV, separado de carrito/Checkout/PaymentCallback NG. Cliente con clave persistida antes del envío, recuperación, consulta, conciliación y vencimientos. Los informes anteriores que dicen que falta React V4 están desactualizados. |
| Cotización V3 | Servicio y contrato existentes; total calculado por backend, moneda PES y TTL de 30 segundos. No se obtuvo cotización real en esta sesión. |
| Reserva V4 | Adaptador HTTP existente con doble flag, preconsulta del mismo externalId, prefijo `test-` y cupo durable de un ALTA por autorización. Desactivado en el perfil inspeccionado. Falta resolver identidad y perfil del túnel, preparar esquema local y comprobar producto/depósito. |
| Nave preparación | Coordinador `CheckoutWgPagoService` existente; `PagoWgPort` instalado deshabilitado. Falta proveedor real de alta/consulta, enlace validado y ruta con titularidad. |
| Nave verificación | Cliente auth/GET, lector y verificador existentes con pruebas. Transporte cerrado y `NaveSandboxPort` deshabilitado; módulo ausente de AppModule. No existe receptor WG público aislado. |
| V5 | Ledger, correlación, outbox y recuperación existentes y probados aisladamente. El módulo de reserva/finanzas no está importado por AppModule; sus puertos reales siguen deshabilitados. No hay recorrido HTTP financiero completo. |
| Cobro y factura WG | Adaptador de prueba existente y cerrado. La conciliación actual sí puede atribuir `cobros[]` por operación, importe, medio y pedido: el informe antiguo que afirmaba `aplicadoConfirmado` siempre falso quedó desactualizado. Falta comprobar contrato/respuesta real, conectar despacho autorizado y cierre durable, y completar lectura/verificación de la factura vigente. |

Fuentes de código backend: `src/erp/checkout-wg/{checkout-wg-http.module,reserva-wg-http.adapter,identidad-wg-prueba,reserva-lab.limite,checkout-wg-reserva.module,nave-sandbox.module,nave-consulta-cliente,conciliacion-cobro-wg}.ts`. Se conservaron los cambios preexistentes del usuario en el backend.

## Lecturas ejecutadas y configuración

- MySQL conectado realmente: `localhost:3306`, servidor `hachelon`, bases `wetech-nac-v3` y `we_tech_back_v2`. Se acepta la confirmación del usuario de que son laboratorios. Las consultas no verifican por sí mismas procedencia histórica ni privilegios mínimos de los usuarios.
- `we_tech_back_v2` contiene `pedido`, `erp_outbox` y `pedido.erp_camino`; faltan `checkout_wg_intento`, `checkout_wg_pago`, `checkout_wg_reserva_lab` y `pedido.total_wg_centavos`. El vínculo `checkout_wg_intento.pedido_id` tampoco puede existir sin su tabla. No se aplicaron migraciones.
- La conexión ERP no contiene esas tablas de checkout, lo cual no es un error: pertenecen a la conexión back.
- MySQL informa `@@read_only=0`; eso no acredita que el usuario ERP sea SELECT-only. El flag `ERP_SOLO_LECTURA` está ausente en el archivo examinado. No iniciar Nest con ese perfil para ensayar.
- Frontend `.env`: `VITE_API_URL=http://localhost:3000`. No había listener en 3000 al inspeccionarlo. El perfil del archivo no prueba el entorno de una sesión de PowerShell distinta ni de otro proceso.
- En backend `.env` están ausentes `APP_ENV`, `WG_SSH_TUNNEL`, `WG_LECTURAS_ACTIVAS`, flags HTTP/reserva y autorización de reserva única. Las rutas V4 se registran solo con `CHECKOUT_WG_HTTP_ACTIVO=true` en el proceso antes de importar el módulo; cambiar `.env` tras arrancar no alcanza.
- Token WG ausente tanto en `.env` como en esta sesión (`WG_API_TOKEN`/`WG_TOKEN`). No existe el perfil privado de ejemplo `C:\wetech\wg-tunel-prueba.env`. No se buscaron ni copiaron secretos de otras sesiones.
- Túnel TCP 8443 activo. Handshake TLS repetido con éxito, CA configurada y SAN `192.168.10.50` verificados. Falta huella esperada `WG_CA_SHA256` en este perfil: confianza TLS local y huella confirmada por otro canal son controles distintos.
- El HTTP 200 y la identidad `tienda-prueba` se conservan como avance confirmado por el usuario. No se repitió `/yo` en esta sesión sin llave, ni se leyó catálogo o un pedido remoto.

Dos incompatibilidades concretas de código impiden reservar con el túnel actual:

1. `wg-tunnel-preflight.ts` exige puerto 3309 y bases `wetech_nac_lab` / `we_tech_back_pruebas_191`; la autorización actual corresponde a los nombres de 3306. Actualizar el contrato del laboratorio con pruebas, sin renombrar configuraciones para eludir la protección.
2. El túnel exige flags de escrituras y recorrido HTTP en false y bloquea POST desde `WgApiClient`. Además, el adaptador de reserva exige exactamente `tienda-prueba-2`, mientras el túnel verifica `tienda-prueba`. Se requiere un modo de reserva de laboratorio explícito que conserve destino, CA, identidad mínima, prefijo, cupo durable e idempotencia. No basta activar flags. Mantener bloqueado cobro hasta autorización independiente.

Los SQL históricos fijan otro nombre de base/UUID/versión; no ejecutarlos literalmente sobre estas bases. Preparar primero una adaptación revisable al laboratorio confirmado, con inspección de columnas, índices, constraints y permisos. No se autoriza DDL por este informe.

## Implementación local realizada

- Backend real del ensayo React usa cliente de solo lectura: cotización y GET; confirmación y conciliación rechazan antes de enviar red. Exige destino loopback.
- Primera solicitud real limitada a un SKU, cantidad 1, retiro, sin cupón y medio online. Nave permanece bloqueado.
- Botones de confirmación/reintento/conciliación/descartar deshabilitados en auditoría real; se preserva la referencia de operaciones anteriores y sigue disponible consultar. Los mocks mantienen su recorrido completo.
- Se muestran presupuesto/reserva, pago pendiente, ausencia de confirmación autoritativa y condición de revisión manual. Nunca se muestra pago confirmado a partir de una reserva o retorno del navegador.
- `scripts/wg-lab-preflight.mjs` repite SELECT/metadatos y handshake TLS, valida ambos destinos antes de conectar y emite JSON sanitizado. No carga Nest, TypeORM, cron ni transportes HTTP de proveedores. Código cero significa que sus consultas/handshake funcionaron, **no habilita una reserva**.

## Nave: configuración observada y pedido exacto al proveedor

Hay client ID/secret, audience y POS presentes en el perfil; su presencia no demuestra credenciales válidas ni exclusivas de homologación. Auth apunta al dominio de homologación y alta a `api-sandbox.ranty.io`. `CALLBACK_URL` apunta a `https://shop.wetech.ar/checkout/callback`. No se imprimieron valores de secretos ni se llamó a autenticación o alta.

Ese callback es el retorno del navegador. **La URL de notificaciones registrada no se conoce**. El cuerpo NG no configura un webhook por intención. No hay evidencia de aislamiento; queda prohibido generar/pagar intenciones sandbox hasta comprobarlo.

Documentos locales revisados: `docs/nave-ng-reutilizacion-wg.md`, `docs/habilitacion-primer-ensayo-wg-nave-sandbox.md`, `docs/checkout-wg-v4-v5-nave-sandbox.md`, `docs/wg-contrato-oficial-20261221-implementacion.md`. Son auditorías internas, no sustituyen la especificación B2B. La [página oficial de integraciones](https://navenegocios.ar/home/integraciones), consultada nuevamente, no expuso una especificación verificable en su contenido accesible. No se encontró un contrato oficial completo de Nave en los documentos del repositorio revisados.

Solicitar a Nave, por canal privado autorizado (no se envió ningún mensaje):

1. Credenciales exclusivamente homologación, audience, comercio/POS y confirmación de su alcance; endpoints oficiales versionados de auth, alta y consulta, allowlists y medios de prueba.
2. **URL HTTPS receptora registrada hoy para ese comercio/POS sandbox**, y registro de un receptor WG aislado. Confirmar que sandbox no entrega eventos al backend productivo, tampoco como destino secundario/fallback; entregar evidencia de configuración. Registrar por separado el retorno del navegador del ensayo.
3. Especificación de autenticidad del aviso, campos/headers, claves de verificación si corresponden, duplicados/orden, reintentos, timeout y ACK. Acordar ACK después de persistencia durable V5.
4. Idempotencia de alta: clave, ámbito, retención, duplicado idéntico/conflictivo y consulta por identificador estable tras timeout sin crear otra intención. Cómo descubrir/persistir `payment_check_url` sin depender del webhook.
5. Ejemplos sanitizados de consulta autoritativa que vinculen preparación, externalId, pago/captura, comercio, POS, moneda e importe exacto; tipos y unidades monetarias. Semántica de APPROVED/capturado/acreditado, pagos parciales, capturas múltiples y reversos.
6. Unidad y duración de la intención/enlace, vencimiento, URLs sandbox permitidas y tarjetas/medios ficticios oficiales. No deducir vigencia del literal NG `duration_time=3000`.

Tras recibirlo aún hay implementación local: proveedor de preparación, transporte/mapper de consulta, rutas autenticadas de enlace/estado, receptor WG separado y composición durable V5. No reutilizar `PedidoService.procesarNotificacionDeNave` ni `/pedido/nave-webhook`.

## Acción inmediata y primera reserva

Desde este frontend, ejecutar solo el preflight:

```powershell
node scripts/wg-lab-preflight.mjs
```

Evidencia de esta ejecución: `docs/evidence/wg-lab-preflight-20261224.json`. No contiene secretos.

Para inspección visual del flujo simulado: `pnpm dev`, abrir `http://localhost:5173/validacion-wg/checkout`. `?backend=real` permanece en auditoría sin escrituras y necesita el backend aislado levantado correctamente para cotizar.

Hoy no hay un comando de reserva listo para ejecutar sin resolver los bloqueos anteriores. La operación existente que se habilitará después es **POST local `/checkout-wg/v1/intentos`**, usando el contexto de tienda del mismo navegador, Origin/CSRF y una única `Idempotency-Key` persistida. Body real del contrato:

```json
{
  "version": 2,
  "cotizacionId": "<cotización vigente del backend>",
  "solicitud": "<misma solicitud V3: un SKU, cantidad 1, online, pickup, sin cupón>",
  "cliente": "<datos ficticios autorizados>"
}
```

Es un esquema explicativo, no un cuerpo ejecutable: solicitud y cliente son objetos definidos en el contrato, no strings. No se manda precio/total del browser ni externalId arbitrario. El backend prepara y congela `test-` + 32 hex y calcula el importe.

Antes de ese POST hay que presentar al usuario la ficha real: SKU exacto autorizado, precio y total backend en centavos, cantidad 1, moneda, depósito/código y disponibilidad WG PRUEBA, `/yo` verificado, externalId previsto si está disponible y operación ALTA con `reservar=true`. **SKU, precio y depósito siguen pendientes: no se inventaron ni se tomaron de NG**. El ALTA no expone un selector de depósito en el contrato inspeccionado; confirmar con WG cuál se asigna para retiro y cómo verificarlo por lectura.

Pedir entonces autorización expresa de **una sola reserva**. No habilitar por una query string ni interpretar la autorización del preflight como permiso de escritura. El cupo durable debe impedir otra reserva en otra sesión. Tras autorización, cotizar/revalidar y aceptar dentro del TTL; si cambian precio o condiciones, volver a presentar los datos. Ante timeout/resultado ambiguo conservar clave y externalId, consultar primero la operación anterior. No descartar para iniciar otra compra.

No hace falta esperar a Nave para preparar la reserva aislada, pero sí resolver sus propios controles y autorizarla. La compra integral permanece detenida hasta contratos, callbacks y aislamiento comprobados. No cruzar el reinicio diario de WG PRUEBA a las **07:30**; un 404 después del reinicio no habilita recrear pedido/cobro. Conservar la ventana reservada **28/12, 14:00–14:30, Argentina** para el ensayo WG.

## Validación ejecutada

- Frontend: 58 pruebas WG aprobadas, incluidas restricciones de red, estados, recuperación y ausencia de ruta/cliente de ensayo en build productivo.
- TypeScript y ESLint de los archivos modificados sin errores.
- Backend sin cambios propios: 5 suites focalizadas, 104 pruebas aprobadas (HTTP V4, reserva HTTP, consulta Nave, verificación y conciliación). Son pruebas aisladas; no prueban contrato o pago real.
- Solo SELECT/metadatos contra las bases confirmadas y handshake TLS real. No se ejecutó una compra, reserva, migración, despliegue ni escritura remota.
