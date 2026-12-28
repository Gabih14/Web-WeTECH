# MySQL local WG — aplicado y verificado

El 24/12/2026 se aplicó el plan **`wg-local-20261224-e265aa9b`**, después de la autorización expresa del usuario. Resultado: **cinco sentencias DDL correctas, sin advertencias ni errores inesperados**, exclusivamente en `we_tech_back_v2` de la instancia original. Los errores de restricciones que aparecen en la evidencia de integración son rechazos esperados de datos sintéticos, dentro de la transacción revertida.

## Identidad y respaldo antes de modificar

Se revalidaron TCP físico `127.0.0.1:3306`, servidor `hachelon`, MySQL Community 8.0.43, UUID `915c0e5e-6709-11f0-9792-bcfce7505c0e` y datadir `C:\ProgramData\MySQL\MySQL Server 8.0\Data\`. Esquema y huellas de los datos previstos coincidían con el plan. Las consultas de replicación/federación seguían vacías y no había sesiones de aplicación ajenas.

El dump privado de 298.174.208 bytes se comprobó por SHA-256 y **se restauró completamente antes de aplicar DDL** en otro mysqld nuevo, versión 8.0.43:

- TCP `127.0.0.1:13316`, UUID distinto `77bdd453-ffb5-11f1-bc08-bcfce7505c0e`.
- Datadir exclusivo `C:\wetech\backups\wg-local-20261224-e265aa9b\restore-check-20261224\data\`.
- Binlog, scheduler de eventos, arranque de réplica y MySQL X deshabilitados en esa instancia temporal.
- Dump importado sin `--force` ni reconexión. Restaurados los 455 objetos ERP y las 18 tablas back. Definiciones de todas las tablas/vista iguales al plan; cantidades de filas de todas las tablas base iguales al origen. La vista se verificó por definición, sin ejecutar su lógica.
- SHA-256 del contenido restaurado de pedido, pedido_item y outbox igual a la evidencia inicial.
- Instancia temporal apagada correctamente al finalizar; archivos conservados bajo la ACL privada del respaldo. No se borraron/recrearon bases de la instancia original.

El dump conserva SHA-256 `d6f7cf3821f88f006f76c6d43fb52cc030b9d1be7707b1679d1629152c81a50b`. La verificación histórica anterior que decía restauración no ensayada fue anterior a este trabajo; la nueva evidencia acredita el ensayo completo.

## Cinco sentencias aplicadas

Todas finalizaron entre **13:18:57 y 13:18:58 de Argentina** (16:18:57–16:18:58 UTC). Cada sentencia tiene hora de inicio/fin, hash, resultado, filas procesadas y advertencias en el diario.

| N.º | Sentencia | Resultado | Advertencias |
| --- | --- | --- | --- |
| 1 | `CREATE TABLE checkout_wg_intento (...)` — archivo 010 | OK | 0 |
| 2 | `ALTER TABLE pedido MODIFY total DECIMAL(10,2) NULL, ADD total_wg_centavos DECIMAL(32,0) NULL, ADD CONSTRAINT ck_pedido_importe_por_camino ...` — archivo 020, sentencia 1 | OK | 0 |
| 3 | `ALTER TABLE checkout_wg_intento ADD pedido_id INT NULL, ADD UNIQUE uq_checkout_wg_pedido, ADD FOREIGN KEY fk_checkout_wg_pedido ...` — archivo 020, sentencia 2 | OK | 0 |
| 4 | `CREATE TABLE checkout_wg_reserva_lab (...)` — archivo 030 | OK | 0 |
| 5 | `CREATE TABLE checkout_wg_pago (...)` — archivo 040 | OK | 0 |

Las **cinco sentencias completas y exactas** están en [la evidencia SQL](evidence/wg-mysql-ddl-aplicado-20261224.sql). Los hashes se contrastaron con el diario; los cuatro archivos de migración no cambiaron respecto del plan aprobado. MySQL informó 2.261 filas procesadas por el ALTER de pedido; las huellas posteriores comprueban que los valores originales quedaron intactos.

## Conservación de datos

Se tomaron SHA-256 de **todas las columnas originales de las 18 tablas back**, ordenadas por sus PK, antes del DDL. Todas las cantidades y hashes coinciden después del DDL y del ROLLBACK de integración. No se guardan datos personales en la evidencia.

| Objeto | Antes | Después |
| --- | --- | --- |
| Tablas back | 18 | 21: las 18 originales + tres nuevas |
| pedido | 2.261 registros | 2.261, mismos datos originales |
| pedido_item | 6.341 registros | 6.341, mismos datos |
| erp_outbox | 0 registros | 0 |
| checkout_wg_intento | No existía | 0 registros |
| checkout_wg_reserva_lab | No existía | 0 registros |
| checkout_wg_pago | No existía | 0 registros |
| Suma de pedido.total | 148768675.00 | 148768675.00 |
| AUTO_INCREMENT pedido | 2276 | 2276 |
| AUTO_INCREMENT outbox | 1 | 1 |

`pedido.total` conserva **DECIMAL(10,2)** y ahora admite NULL para WG. `total_wg_centavos` es **DECIMAL(32,0) NULL**. Ningún pedido existente recibió un total WG ni cambió de camino. Se conservaron los índices y restricciones previos de pedido. Los otros 17 esquemas back originales no cambiaron.

`wetech-nac-v3` no recibió escrituras: las conexiones originales a ERP fueron solo de lectura. Sus 454 tablas y una vista conservan las definiciones, columnas, índices y constraints iniciales. El ensayo de restauración utilizó copias en otro mysqld; el dump nunca se importó en 3306.

## Índices, FK y CHECK confirmados

Verificación real en `information_schema`, no inferencia a partir de los archivos SQL:

- **3 PK nuevas:** intento `(id)`, cupo `(autorizacion)` y pago `(id)`.
- **8 UNIQUE:** `uq_checkout_wg_clave`, `uq_checkout_wg_external`, `uq_checkout_wg_pedido`, `uq_reserva_lab_intento`, `uq_reserva_lab_external`, `uq_checkout_pago_operacion`, `uq_checkout_pago_referencia`, `uq_checkout_pago_outbox`.
- **5 índices secundarios V5:** `idx_checkout_pago_intento`, `idx_checkout_pago_pedido`, `idx_checkout_pago_external`, `idx_checkout_pago_estado`, `idx_checkout_pago_conflicto`.
- **6 FK con columnas referenciadas correctas:** `fk_checkout_wg_pedido`, `fk_reserva_lab_intento`, `fk_checkout_pago_intento`, `fk_checkout_pago_pedido`, `fk_checkout_pago_outbox`, `fk_checkout_pago_conflicto`. Todas `ON DELETE RESTRICT`; intento/cupo tienen `ON UPDATE RESTRICT`, las cuatro financieras muestran el default previsto `NO ACTION`.
- **9 CHECK, todos ENFORCED=YES:** `ck_checkout_wg_estado`, `ck_checkout_wg_importe`, `ck_checkout_wg_test`, `ck_pedido_importe_por_camino`, `ck_reserva_lab_autorizacion`, `ck_reserva_lab_test`, `ck_checkout_pago_importe`, `ck_checkout_pago_estado`, `ck_checkout_pago_conflicto`.

Se comprobaron además todos los tipos, nullability y collations de las columnas nuevas, InnoDB y representación string de los importes exactos. El inventario completo, con columnas e índices, está en [resultado estructurado](evidence/wg-mysql-resultado-20261224.json).

## Pruebas y preflight

- **Integración SQL: 11 comprobaciones aprobadas, ROLLBACK confirmado.** Incluye `900719925474099399` centavos exactos, decimal NG `10.01`, rechazo de importes/estados inválidos, FK huérfana, duplicado de operación/referencia/cupo, borrado de padre referenciado y NG sin total. IDs negativos explícitos, sin consumir AUTO_INCREMENT. No se insertó ninguna reserva o pago externo.
- **Dominio backend con mocks: 5 suites, 203 pruebas aprobadas** (`checkout-wg`, reservas, HTTP, preparación de pago y finanzas).
- **Ejecutor: 4 pruebas aprobadas.** Se verificaron destino físico, alcance del DDL, fidelidad a las migraciones V4/V5 y rechazo de operaciones sin aprobación.
- ESLint de los scripts y `git diff --check` sin errores.
- **Preflight posterior correcto:** detecta las tres tablas nuevas y `pedido.total_wg_centavos`; ambas conexiones locales funcionan y TLS del túnel está verificado. `reservaAutorizada=false` y `pagoAutorizado=false`.

Los flags de escrituras WG no fueron activados. El transporte `WG_SSH_TUNNEL=true` estaba presente en el perfil observado y no equivale a habilitar reservas. No se arrancó Nest ni se usaron sus schedulers, WG, Nave o sus credenciales para operaciones externas.

Persisten los bloqueos ajenos al esquema: falta llave WG en esta sesión, huella esperada de CA en el perfil, reconciliar las identidades/guards del túnel y V4, composición financiera y receptor Nave sandbox aislado. El éxito del esquema no autoriza ni demuestra una compra integral.

## Diferencias respecto del plan

**Ninguna diferencia en los cinco DDL, su destino ni los objetos autorizados.** Se agregaron controles de evidencia: restauración completa en una instancia temporal, SHA-256 de las 18 tablas back, verificación de secuencias y diario detallado por sentencia. La instancia temporal se apagó; su datadir se conservó como evidencia privada.

No se ejecutó reversión, eliminación de datos existentes, sincronización automática de esquema, deploy, commit o push. Se preservaron los cambios de frontend/backend que ya existían antes de esta ejecución.

## Evidencias

- [Revalidación previa de identidad y baseline](evidence/wg-mysql-recheck-autorizado-20261224.json).
- [Restauración completa del respaldo](evidence/wg-mysql-restauracion-20261224.json).
- [Huellas de las 18 tablas antes del cambio](evidence/wg-mysql-datos-back-antes-20261224.json).
- [Resultado, diario por sentencia, columnas, índices, FK y CHECK](evidence/wg-mysql-resultado-20261224.json).
- [DDL exactos aplicados](evidence/wg-mysql-ddl-aplicado-20261224.sql).
- [Integración sintética con ROLLBACK](evidence/wg-mysql-integracion-20261224.json).
- [Preflight posterior](evidence/wg-mysql-preflight-despues-20261224.json).
