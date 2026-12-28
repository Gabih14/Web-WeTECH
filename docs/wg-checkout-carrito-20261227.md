# Acceso a la cesta WG desde productos

El texto «Usar checkout WG» estaba dentro del botón deshabilitado del catálogo general. No tenía navegación ni incorporaba productos a la cesta. El carrito NG bloqueaba correctamente productos WG, pero la interfaz no ofrecía una acción útil. La ruta `/laboratorio/wg` tenía su propia cesta y un selector con «Agregar».

Se reemplazó la acción del catálogo WG por «Agregar al carrito» en desarrollo local. Transfiere únicamente SKU y cantidad mediante navegación a la cesta existente de `/laboratorio/wg`. Allí se valida contra el catálogo vigente antes de incorporarlo. No se transfieren precios, claves ni autorizaciones. Una selección ambigua lleva a «Elegir producto». NG conserva su carrito y sus reglas; el build productivo excluye la ruta del laboratorio.

En el laboratorio: seleccionar producto → Agregar al carrito → completar cliente → Cotizar compra → Aceptar presupuesto → Confirmar reserva. Si existe una operación previa, consultar su estado o utilizar Nueva compra / Editar antes de incorporar otra selección. La reserva real solo ocurre al confirmar explícitamente; la transferencia permanece pendiente.

El HTTP 503 es independiente del botón. En esta revisión, identidad WG `tienda-prueba`, TLS y lectura paginada funcionaron; el endpoint local devolvió HTTP 200 y 245 SKU seleccionables. `INS-MATE-BLAN`: «Inserto Mate | Blanco», disponible 119. No se pudo determinar retrospectivamente la causa exacta del 503 anterior. Se agregó «Reintentar catalogo» para recuperarse de fallos transitorios sin reiniciar NestJS. No se omiten validaciones ni se inventa un catálogo alternativo.

Pruebas: recorrido React con fetch simulado, selección directa y desde catálogo, cotización de 69900 centavos, aceptación, confirmación, doble clic y timeout con consulta sin segundo POST. Regresiones backend: 106 pruebas de sandbox y catálogo. Se verificó TypeScript y exclusión del laboratorio en el build productivo. La herramienta de navegador no estuvo disponible; no se afirma una comprobación visual en vivo. Ninguna confirmación de las pruebas llegó a NestJS o WG real.

Diagnóstico opcional de solo lectura: `node scripts/wg-catalog-read-check.cjs`. Lee el perfil privado en memoria, consulta identidad y páginas del catálogo y no ofrece operaciones de pedido o cobro.

No se modificó código backend, cálculos, stock o lógica de reservas en esta corrección. No hubo compras remotas, cobros, migraciones, deploy, commit ni push.
