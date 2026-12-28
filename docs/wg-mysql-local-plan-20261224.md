# Plan MySQL local WG V3 → V4 → V5 — pendiente de autorización

Plan **`wg-local-20261224-e265aa9b`**, auditado el 24/12/2026. Se ejecutaron lecturas y un respaldo lógico completo. **Cero migraciones, DDL, reservas, cobros o pagos ejecutados.** No se arrancó Nest, no se cambió `.env`, no se activaron flags ni `synchronize`, no se tocó producción ni se hizo deploy/commit/push.

## Destino físico y versión

| Control | Valor comprobado |
| --- | --- |
| Conexión TCP real | `127.0.0.1:3306`; mysql2 comprobó `remoteAddress` |
| Servidor | `hachelon` |
| UUID | `915c0e5e-6709-11f0-9792-bcfce7505c0e` |
| Versión | MySQL Community Server **8.0.43**; cliente mysqldump 8.0.43 |
| Directorio físico | `C:\ProgramData\MySQL\MySQL Server 8.0\Data\` |
| Motor | Todas las tablas base son InnoDB |
| ERP autorizado | `wetech-nac-v3`: 454 tablas + 1 vista |
| Back autorizado | `we_tech_back_v2`: 18 tablas |
| Replicación/federación | `SHOW REPLICA STATUS`, `SHOW REPLICAS` y `mysql.servers`: cero filas |
| Objetos activos | Cero triggers, eventos y rutinas en ambas bases. Event scheduler global ON, sin eventos en ellas. |
| Sesiones al auditar/resguardar | Ninguna sesión ajena salvo daemon MySQL |
| SQL | `STRICT_TRANS_TABLES`, `foreign_key_checks=1` |

Se acepta la confirmación del usuario de que ambas bases son laboratorios. No se infiere procedencia únicamente por sus nombres. El servidor está escuchando en 3306; no se cambió su configuración de red.

El ejecutor usa TCP numérico fijo, no DNS, sockets, proxy ni parámetros de destino. Rechaza cualquier otro nombre de base, puerto, UUID, hostname, versión o datadir. No permite `USE` ni SQL de otro esquema, y mysql2 no reconecta automáticamente. Verifica la misma identidad antes de operar y falla si el esquema/datos difieren del plan. No es un ejecutor SQL genérico. Estos controles previenen destinos accidentales; no son una prueba de aislamiento de toda la computadora o de otros programas ajenos al ejecutor.

## Migraciones existentes y estado real

No hay tabla de historial de migraciones en BACK_DB. Por ello se verificó **el efecto estructural equivalente**, no una fecha de ejecución que la base no registra.

| Migración original backend | Auditoría y decisión |
| --- | --- |
| `20261207_add_erp_camino_to_pedido.sql` | `pedido.erp_camino` enum NG/WG, default NG e índice `(erp_camino,estado)` presentes. No reaplicar. |
| `20261207_create_erp_outbox.sql` | Tabla, columnas, PK, UNIQUE de clave/pago e índices de despacho presentes. No recrear. |
| `20261209_outbox_revision_pagos.sql` | `pedido_id` y `erp_camino` de outbox ya admiten NULL. `accion` es VARCHAR(14), suficiente para V5. No reaplicar. |
| `20261214_pedido_consumidor.sql` | `pedido.consumidor_hash CHAR(64) ascii_bin NULL` presente. No reaplicar. |
| `20261212_create_checkout_wg_intento.sql` | Falta. DDL V4 reutilizado con sus columnas/restricciones. Sus guards originales exigen una base vacía distinta y versión 8.0.46: no ejecutarlos literalmente. |
| `20261218_checkout_wg_pedido_local.sql` | Faltan importe exacto, nulabilidad de total legado y enlace de pedido al intento. **Adaptación necesaria**: conservar DECIMAL(10,2), no convertir a INT. |
| Cupo de `scripts/wg-ensayo-local/01-aplicar.sql` | Falta `checkout_wg_reserva_lab`. Se reutiliza solo su tabla, sin el destino histórico 3309 ni sus otros ALTER. |
| `20261216_checkout_wg_pago.sql` | Falta. DDL V5 reutilizado con sus índices/FK/CHECK; reemplazar guards históricos mediante el ejecutor local. |
| `20261210_create_pedido_wg_proyeccion.sql` | Ausente, **fuera de este plan**: entidad dormida, no requerida por V4/V5 financiero. Agrega proyección y tres triggers; requeriría otra revisión al conectar la lectura durable de factura. No se instala de forma incidental. |
| `20261221_add_comprobante_eliminado_to_pedido.sql` | Estado ausente en el enum local de pedido. Es una diferencia del camino NG, no requerida para insertar WG PENDIENTE ni registrar evidencia V5; queda fuera de esta autorización. |

V3 ya dispone de sus tablas auxiliares locales de moneda/atributos en ERP y cupones/tarifas/reglas en back; sus entidades no introducen DDL de checkout. La preparación SQL no acredita SKU, catálogo remoto, configuración funcional de esas tablas ni una cotización real.

## Cambios propuestos: cuatro archivos, cinco sentencias DDL

Todo se aplica **únicamente a `we_tech_back_v2`**. ERP queda sin ALTER, INSERT, UPDATE ni DELETE.

| Archivo revisable | Objetos y alcance |
| --- | --- |
| [010-intento.sql](../scripts/wg-mysql-local/010-intento.sql) | Crea `checkout_wg_intento`: 14 columnas iniciales, PK id, UNIQUE clave_hash/external_id y tres CHECK (estado, importe positivo, test-). |
| [020-pedido.sql](../scripts/wg-mysql-local/020-pedido.sql) | ALTER pedido: conserva `total DECIMAL(10,2)`, lo hace nullable, agrega `total_wg_centavos DECIMAL(32,0) NULL` y CHECK por camino. Segundo ALTER: agrega `checkout_wg_intento.pedido_id INT NULL`, UNIQUE y FK a pedido con RESTRICT. |
| [030-cupo.sql](../scripts/wg-mysql-local/030-cupo.sql) | Crea `checkout_wg_reserva_lab`: autorización, intento_id, external_id y creado_ms; PK autorización, UNIQUE intento/external, FK a intento y dos CHECK. No carga ni habilita ninguna autorización. |
| [040-pago.sql](../scripts/wg-mysql-local/040-pago.sql) | Crea `checkout_wg_pago`: 16 columnas, PK id, tres UNIQUE, cinco índices secundarios, cuatro FK y tres CHECK. No registra dinero ni activa outbox/worker. |

Inventario completo de columnas nuevas:

- **Intento (15 con vínculo):** `id`, `ambito_hash`, `clave_hash`, `solicitud_hash`, `external_id`, `estado`, `solicitud JSON`, `cotizacion JSON`, `total_centavos DECIMAL(32,0)`, `reserva JSON NULL`, `pago JSON NULL`, `error JSON NULL`, `creado_ms`, `actualizado_ms`, `pedido_id NULL`. Hashes/identificadores ASCII binarios; tiempos BIGINT UNSIGNED. Identidad id CHAR(36).
- **Cupo (4):** `autorizacion VARCHAR(64) ascii_bin`, `intento_id CHAR(36) ascii_bin`, `external_id VARCHAR(64) ascii_bin`, `creado_ms BIGINT UNSIGNED`.
- **Pago (16):** `id CHAR(64)`, `clave_operacion CHAR(64) NULL`, `clave_referencia CHAR(64) NULL`, `conflicto_con CHAR(64) NULL`, `intento_id CHAR(36) NULL`, `pedido_id INT NULL`, `outbox_id INT NULL`, `external_id VARCHAR(64)`, `importe_centavos DECIMAL(32,0)`, `evidencia JSON`, `estado VARCHAR(24)`, `recibido_wg BOOLEAN DEFAULT FALSE`, `ultimo_http SMALLINT NULL`, `ultimo_motivo VARCHAR(100) NULL`, `creado_ms BIGINT UNSIGNED`, `actualizado_ms BIGINT UNSIGNED`. Hashes/identificadores/estado con ASCII binario según SQL.

Índices y restricciones agregados, además de los existentes:

- **PK (3):** intento `(id)`, cupo `(autorizacion)`, pago `(id)`.
- **UNIQUE (8):** `uq_checkout_wg_clave(clave_hash)`, `uq_checkout_wg_external(external_id)`, `uq_checkout_wg_pedido(pedido_id)`, `uq_reserva_lab_intento(intento_id)`, `uq_reserva_lab_external(external_id)`, `uq_checkout_pago_operacion(clave_operacion)`, `uq_checkout_pago_referencia(clave_referencia)`, `uq_checkout_pago_outbox(outbox_id)`.
- **Secundarios V5 (5):** `idx_checkout_pago_intento(intento_id)`, `idx_checkout_pago_pedido(pedido_id)`, `idx_checkout_pago_external(external_id)`, `idx_checkout_pago_estado(estado)`, `idx_checkout_pago_conflicto(conflicto_con)`.
- **FK (6):** `fk_checkout_wg_pedido` intento→pedido; `fk_reserva_lab_intento` cupo→intento; `fk_checkout_pago_intento` pago→intento; `fk_checkout_pago_pedido` pago→pedido; `fk_checkout_pago_outbox` pago→outbox; `fk_checkout_pago_conflicto` pago→pago. Todas rechazan eliminar evidencia referenciada; las reglas completas están en los archivos SQL.
- **CHECK (9):** `ck_checkout_wg_estado`, `ck_checkout_wg_importe`, `ck_checkout_wg_test`, `ck_pedido_importe_por_camino`, `ck_reserva_lab_autorizacion`, `ck_reserva_lab_test`, `ck_checkout_pago_importe`, `ck_checkout_pago_estado`, `ck_checkout_pago_conflicto`.

## Compatibilidad del código y riesgo de datos

La entidad `Pedido` todavía declara `total: number` con tipo SQL inferido INT/no nullable y no mapea `total_wg_centavos`. La base real ya era DECIMAL(10,2); pasarla a INT sería una regresión. V4 materializa pedido mediante SQL explícito con `total=NULL` y centavos string; V5 conserva los importes en su ledger como DECIMAL(32,0)/string. Por eso no se cambia la entidad compartida ni se usa schema sync. No debe interpretarse `Pedido.total` como fuente monetaria WG.

Hay otras diferencias heredadas (por ejemplo largos/nulabilidad de campos y enum de estado). No bloquean el INSERT WG explícito inspeccionado y no se incluyen correcciones generales NG. Las FK de intento/pago son contratos SQL aunque las entidades las representen con IDs simples. La preparación no conecta los módulos financieros ni resuelve los bloqueos del túnel/identidad/Nave identificados en la auditoría anterior.

Antes del cambio: **2.261 pedidos, 6.341 ítems, 0 eventos outbox; 0 pedidos WG y 0 totales nulos**. Suma de total `148768675.00`. No se detectaron fracciones en esos pedidos, pero se conserva la capacidad decimal igualmente. Los hashes SHA-256 de todas las columnas originales de pedido/items/outbox están en la evidencia, sin mostrar datos personales.

**No se prevé pérdida ni conversión de datos:** no hay DML de migración, reducción de precisión, DELETE ni reconstrucción de bases. El CHECK exige NG con total legado y WG con centavos exactos; el estado actual lo satisface. El ALTER puede bloquear/reconstruir físicamente `pedido`, según la estrategia que elija MySQL. DDL confirma implícitamente: las cinco sentencias no son una transacción global. Se detiene al primer error y conserva diario; nunca continúa/reintenta automáticamente una aplicación parcial. `lock_wait_timeout=5` limita la espera de metadata locks.

## Backup realizado y verificado

Archivo privado fuera de Git:

`C:\wetech\backups\wg-local-20261224-e265aa9b\ambas-bases.sql`

- Dump lógico de **ambas bases en una única transacción InnoDB**, datos y esquema completos: **298.174.208 bytes**.
- Inventario contrastado: 455 objetos ERP (454 tablas y una vista) y 18 tablas back. Incluye opciones de rutinas/eventos/triggers aunque actualmente no haya ninguno.
- SHA-256: `d6f7cf3821f88f006f76c6d43fb52cc030b9d1be7707b1679d1629152c81a50b`.
- `manifest.json` privado, marcador de finalización de mysqldump y hash verificados. Archivo temporal de credenciales eliminado; no hubo password en argv ni logs.
- ACL comprobada: solo `HACHELON\gabit` y `SYSTEM`, sin herencia. No está en el repositorio.
- Snapshot de esquema completo antes/después y hashes de los datos originales pedido/items/outbox coinciden. No se observó concurrencia ajena.
- **Restauración no ensayada**: integridad/inventario verificados no equivalen a haber restaurado en otro servidor. No se ejecutó una restauración sobre estas bases ni se crearon/recrearon bases completas. Es respaldo de bases, no de usuarios/configuración global del servidor.

La elección de `--single-transaction`, `--routines`, `--events`, `--triggers` y `--result-file` sigue el [manual oficial de mysqldump 8.0](https://dev.mysql.com/doc/refman/8.0/en/mysqldump.html). No se permite DDL concurrente durante el respaldo; `--result-file` evita la recodificación de PowerShell.

## Comandos exactos

Ejecutar desde `Web-WeTECH`. Los siguientes comandos de auditoría/respaldo **ya se ejecutaron**, no deben repetirse para sobrescribir evidencia:

```powershell
node scripts/wg-mysql-local.mjs audit
node scripts/wg-mysql-local.mjs backup
node scripts/wg-mysql-local.mjs check-backup
node --test tests/wgMysqlLocal.test.cjs
```

El ejecutor lee las credenciales del `.env` backend en memoria y fija host/puerto/bases. El backup interno invoca mysqldump mediante argumentos estructurados (sin shell), con este conjunto de opciones:

```text
mysqldump.exe --defaults-file=<archivo privado efímero>
  --protocol=TCP --host=127.0.0.1 --port=3306
  --single-transaction --skip-lock-tables --quick
  --routines --events --triggers --hex-blob --no-tablespaces
  --set-gtid-purged=OFF --column-statistics=0
  --default-character-set=utf8mb4 --no-create-db
  --result-file=C:\wetech\backups\wg-local-20261224-e265aa9b\ambas-bases.sql
  --databases wetech-nac-v3 we_tech_back_v2
```

**Pendientes de tu autorización, no ejecutados:**

```powershell
# Revalidar hash del respaldo.
node scripts/wg-mysql-local.mjs check-backup

# Ejecutar únicamente las cinco sentencias del plan fijado.
node scripts/wg-mysql-local.mjs apply --approve wg-local-20261224-e265aa9b

# Postcheck de esquema y conservación de datos; también lo llama apply.
node scripts/wg-mysql-local.mjs verify

# Integración SQL local: datos sintéticos en transacción, siempre ROLLBACK.
node scripts/wg-mysql-local.mjs integration --approve wg-local-20261224-e265aa9b

# Preflight general del recorrido, sin habilitarlo.
node scripts/wg-lab-preflight.mjs
```

Pruebas de dominio con mocks, desde el backend, después del postcheck:

```powershell
Push-Location ../Back/api-we-tech-v2
pnpm exec jest --runInBand --no-cache --runTestsByPath src/erp/checkout-wg/checkout-wg.spec.ts src/erp/checkout-wg/checkout-wg-reserva.spec.ts src/erp/checkout-wg/checkout-wg-http.spec.ts src/erp/checkout-wg/checkout-wg-pago.service.spec.ts src/erp/checkout-wg/checkout-wg-financiero.service.spec.ts
Pop-Location
```

No ejecutar los SQL directamente con `mysql`, no usar `--force`, ni modificar la identidad del plan para superar un fallo. El parámetro `--approve` es una barrera operativa: **no sustituye tu autorización en la conversación**. El acceso al dump privado puede requerir ejecutar con tu usuario Windows habitual, porque la ACL excluye al usuario del sandbox.

## Pruebas de aceptación después de autorizar

1. Confirmar los tipos y nullability de todas las columnas nuevas, ASCII binario donde corresponde y DECIMAL(32,0) para centavos. `pedido.total` debe seguir DECIMAL(10,2), ahora nullable.
2. Verificar tres PK, ocho UNIQUE, cinco índices V5, seis FK con sus columnas referenciadas y nueve CHECK ENFORCED. Comparar las tablas existentes fuera de pedido y todos los objetos ERP con las huellas iniciales.
3. Comparar los SHA-256 y cantidades de todos los datos originales de pedido, pedido_item y outbox. Las tablas nuevas deben empezar vacías.
4. Prueba SQL transaccional local: insertar un pedido WG sintético y sus vínculos intento/cupo/outbox/pago; conservar exactamente `900719925474099399` centavos sin Number; rechazar importe cero, estado inválido, FK huérfana, duplicado de operación/referencia/cupo y borrado de padre referenciado. Comprobar total NG `10.01` y rechazo de NG sin total.
5. ROLLBACK incluso ante fallo. IDs negativos explícitos para pedido/outbox, sin consumir sus secuencias AUTO_INCREMENT. Estado financiero de prueba REVISION, sin proveedor, sin credenciales WG/Nave, sin llamadas HTTP ni worker. Se trata de integración de persistencia/restricciones; no demuestra un pago ni el recorrido HTTP completo.
6. Repetir preflight y las pruebas de dominio V4/V5 existentes que usan mocks. Los scripts históricos de contenedores no se ejecutan contra estas bases y las suites que crean fixtures con `synchronize:true` no forman parte de este plan.

Validación ya ejecutada antes de pedir autorización: **4 pruebas del nuevo ejecutor aprobadas**, ESLint y `git diff --check` sin errores. Cubren rechazo de destino físico ajeno, DDL fuera del alcance, conservación exacta de las definiciones V4/V5 originales y bloqueo de apply/rollback/integration sin aprobación. Las pruebas SQL con escrituras quedan pendientes.

## Reversibilidad

Solo si todavía no existen filas en intento/cupo/pago, ni pedidos WG/totales nulos, ni cambios en los datos originales, se puede considerar la reversión del esquema. Requiere decisión y autorización separada; no se dispara automáticamente si falla DDL:

```powershell
node scripts/wg-mysql-local.mjs rollback --approve wg-local-20261224-e265aa9b
```

Orden: eliminar únicamente las tablas nuevas vacías (pago, cupo, intento); quitar CHECK y columna monetaria nueva de pedido; volver `total DECIMAL(10,2) NOT NULL`. Tolera una preparación parcial conocida, pero conserva todo ante cambios/datos/evidencia. No borra ni recrea las bases ni restaura dumps automáticamente. Si hay operaciones o evidencia, la respuesta es detenerse y conservarlas; no intentar una reversión destructiva.

La autorización solicitada abarca **cinco DDL exclusivamente en `we_tech_back_v2` y las pruebas SQL locales con ROLLBACK descritas**. No abarca reservas WG, registro de cobros, Nave, activación de flags, producción, despliegues ni cambios de credenciales.
