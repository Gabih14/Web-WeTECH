# Precio de venta WG en V3/V4 — corrección y evidencia

Resultado confirmado con lecturas reales: **INS-MATE-BLAN, MINORISTA, PES, cantidad 1, retiro, sin cupón: 699.00 / 69900 centavos**. Coinciden V3, congelamiento/verificación V4 y validación React. Ningún POST a WG, pedido, reserva, cobro o pago fue ejecutado. No se alteraron precios, esquemas ni datos de las bases, NG productivo o sus webhooks. No hubo deploy, commit o push.

## Campo contractual y límites de la investigación

El consumidor WG recibe **`precios[lista].precio`**, junto con **`moneda`**, **`ivainc`**, **`alicuota`** y vigencia. Se interpreta el precio según el indicador explícito de esa misma lista:

- `ivainc=true`: el importe de venta ya incluye IVA. El final es ese precio, convertido a PES si corresponde; **no se vuelve a multiplicar por IVA**.
- `ivainc=false`: es un precio de lista sin IVA; el final fiscal se obtiene con la alícuota informada. Nunca inferir inclusión por moneda, nombre de lista ni tipo de producto.
- `ivainc=NULL`, ausente o inválido: bloquear cotización; no asumir true/false.

La evidencia SQL aportada por el usuario para INS-MATE-BLAN es:

| Campo físico WG | Valor aportado |
| --- | --- |
| precio | 1.0000 |
| preciovta | 699.0000 |
| precio_venta | 699.0000 |
| alicuota, ivainc, ivavta | NULL |
| moneda | PES |

En cambio, el GET real devuelve `precios.MINORISTA.precio="699.00"`, `ivainc=true`, `alicuota="21.00"`. Son capas distintas: **el campo JSON `precio` no equivale automáticamente a la columna física `stk_precio.precio`**. Para este artículo coincide con los dos campos de venta aportados. Como ambos valen 699, esa fila no permite distinguir cuál prioriza el productor cuando divergen.

Se inspeccionó el código disponible: `WgApiClient` lee JSON y sanitiza secretos; `wg-catalogo.mapper.ts` conserva el precio textual y los estados/valores fiscales de cada lista; `wg-catalogo-publico.ts` conserva ese objeto comercial. **Ninguno convierte NULL en true ni fabrica la alícuota 21.** El true y el 21 ya llegan en la respuesta de WG.

**No está disponible en estos repositorios el SQL/código del productor de la API WG.** Por ello no se puede afirmar si usa herencia por lista/artículo, configuración o un fallback concreto. No se inventó un `COALESCE(ivainc,true)` ni una precedencia entre `preciovta` y `precio_venta`. Explicar exactamente esa normalización del servidor sigue requiriendo el mapper o confirmación contractual del proveedor. La corrección del consumidor respeta el indicador explícito que la API entrega, sin sustituirlo por los NULL de una tabla interna.

## Auditoría real de listas, alícuotas y monedas

Se recorrieron solo por GET las listas autorizadas MINORISTA y MAYORISTA: **1.452 artículos por consulta**. Algunos artículos no traen precio para la lista; por eso las cantidades de precios no suman todos los artículos. Incluye padres, discontinuados y registros sin stock; observarlos no los habilita para cotizar.

| Lista | Moneda | ivainc | Alícuota | Precios observados |
| --- | --- | --- | --- | --- |
| MINORISTA | PES | true | 21.00 | 982 |
| MINORISTA | PES | true | 10.50 | 89 |
| MINORISTA | DOL | true | 10.50 | 10 |
| MINORISTA | DOL | true | 21.00 | 330 |
| MINORISTA | PES | true | 0.00 | 1 |
| MAYORISTA | DOL | false | 21.00 | 723 |
| MAYORISTA | PES | true | 21.00 | 235 |
| MAYORISTA | PES | true | 10.50 | 76 |
| MAYORISTA | DOL | false | 10.50 | 8 |
| MAYORISTA | PES | true | 0.00 | 1 |

Ejemplos observados: INS-MATE-BLAN 699.00 PES / 21% / incluido; CR-ENDER3V3SE 409090.00 PES / 10.5% / incluido; Z-CR-CR10SE 925.8364 DOL aparece incluido en MINORISTA y no incluido en MAYORISTA. Esto confirma que no debe usarse una regla global «DOL sin IVA» o «todas las listas finales».

El ejemplo real con alícuota cero tiene precio cero y no es un artículo elegible para venta: se preserva el bloqueo de precio positivo. No se encontraron `ivainc=NULL` en las respuestas muestreadas; los NULL se cubrieron con regresiones sintéticas, sin simularlos como observaciones reales.

La lectura MAYORISTA fue diagnóstico autorizado, no habilitación de checkout mayorista: V3 sigue cotizando MINORISTA y no se modificaron Clerk, permisos de mayorista ni configuración comercial.

## Qué se corrigió

### Backend, exclusivamente WG

- **`precio-venta-wg.ts` nuevo:** lectura estricta de inclusión y alícuota, y cálculo de precio final compartido. Trabaja con strings/BigInt; conserva cuatro decimales y el redondeo half-up existente.
- **`checkout-wg-v3.service.ts`:** antes siempre aplicaba `precioConIvaPesos4(MINORISTA,alicuota)`. Ahora conserva el precio cuando la API dice incluido y agrega IVA solo cuando corresponde a precio neto. Para el caso real eliminó la multiplicación adicional `699 × 1.21 = 845.79`.
- **Contrato de línea:** agrega `ivaIncluidoOrigen` obligatorio; `precioUnitarioPesos` representa el precio de lista convertido, no necesariamente neto. `alicuota` puede ser NULL para conservar ausencia real, sin fingir exención.
- **V4, `checkout-wg.presupuesto.ts`:** usa la misma función fiscal para validar el ALTA. No reconstruye un neto aproximado dividiendo por 1.21, lo cual introduciría redondeos; si el origen ya es final, `precioSinIva` queda NULL en el resumen y se explicita el precio de lista/inclusión.
- **`checkout-wg-reserva.service.ts`:** antes de autorizar un primer envío vuelve a validar el presupuesto congelado. Un presupuesto antiguo sin inclusión explícita no habilita ALTA ni consumo de cupo.

Reglas de NULL: precio incluido con alícuota NULL conserva el final conocido y señala alícuota desconocida; precio neto sin alícuota se bloquea, incluso para X. Cero explícito sí es cero; no se equipara a NULL. Alícuotas mal formadas/fuera de rango se rechazan.

Se conserva una política WG preexistente para **factura X con precio neto y alícuota conocida**: alícuota efectiva cero. No se introdujo como supuesto fiscal nuevo y no afecta el caso B analizado. Su validez funcional general debe confirmarse con WG antes de ampliar el ensayo. Cuando el precio ya incluye IVA, X tampoco vuelve a sumarlo ni lo resta. No se cambiaron la conversión DOL existente ni las reglas de descuento/cupón; se probaron sus combinaciones con inclusión explícita.

### Frontend WG y preparación

- `wgQuote.ts` valida la inclusión explícita y recalcula el precio final según ella, además de los controles existentes de subtotal, descuento y total.
- `WgQuoteReview.tsx` distingue alícuota desconocida de cero; no muestra un porcentaje inventado.
- Los mocks antiguos que representaban netos ahora lo declaran explícitamente.
- `wgReservation.ts` conserva clave e intento de un presupuesto guardado anterior a la corrección; queda solo para consulta y revisión manual, sin reenvío, conciliación por POST o descarte automático. La pantalla identifica el importe como histórico. Los errores fiscales conservan la clave.
- La CLI compara la ficha WG fresca con el presupuesto; quitó el bloqueo indiscriminado de todo `ivainc=true` y lo reemplazó por controles de coincidencia. No usa un precio manual como excepción.

No se tocaron servicios de precio/facturación NG, checkout productivo ni su callback/webhook. La prueba de build productivo confirma que el recorrido de ensayo sigue excluido.

## Concordancia real V3 / V4 / React

Tres cotizaciones reales, cantidad 1 y retiro, sin escribir pedidos:

| SKU | Precio API incluido | Alícuota | Total V3 | Total V4 | React |
| --- | --- | --- | --- | --- | --- |
| INS-MATE-BLAN | 699.00 PES | 21.00 | **69900 centavos** | **699.00** | Válido |
| BL-A1 | 968181.00 PES | 10.50 | 96818100 centavos | 968181.00 | Válido |
| G3-PLA1-1KG-NEGR | 32940.00 PES | 21.00 | 3294000 centavos | 32940.00 | Válido |

Las muestras DOL son lecturas reales de catálogo; las regresiones de conversión usan una cotización sintética explícita. No se presentan como pagos o cotizaciones DOL reales ejecutadas.

## Identidad conservada sin reutilizar un intento monetario incompatible

Se consultó `checkout_wg_intento` por el externalId persistido **antes de regenerar la preparación**: no existe intento. La verificación posterior mantiene vacías intento/cupo/pago y conserva las huellas de las 18 tablas back originales.

Por tanto se mantuvieron:

- Caso `primera-reserva-3f367abe`.
- externalId `test-6e9e93ab6a224bf39749cb6aad529206`.
- Misma clave de idempotencia privada, SHA-256 `e8a0d070a1de36fcfff25bf6c197cd12ea9b7e00c152cfa59d003b5019c97c8a`.

El archivo era una **preparación nunca enviada**, no un intento SQL ni una reserva remota de 845.79. Se archivó la evidencia anterior y se registró privadamente el cambio 84579 → 69900. Si hubiese existido un intento, la CLI habría detenido la recotización sin sobrescribir total ni cambiar clave/externalId.

Nueva huella monetaria/logística/fiscal: `f10b45e790702f2a56ae278bf98e9e3724ef6beece743128667e24cc45439391`. Incluye lista, moneda, medio, factura, inclusión y alícuota, además del importe/renglones/envío. Las anteriores no sirven para autorizar el importe corregido. `aptaParaAutorizar=true` significa que esta ficha ya no tiene el bloqueo fiscal; **no es una autorización del POST**. El presupuesto tiene TTL de 30 segundos y debe recotizarse/verificarse al ejecutar cualquier acción autorizada futura.

## Pruebas y evidencias

- Backend: **8 suites, 277 pruebas aprobadas**. Incluye incluido/no incluido, 21%, 10.5%, 0%, NULL/ausencia/invalidez, precio final 699, factura X sin alícuota, descuentos, redondeo a cuatro decimales y centavos, DOL, V3/V4 iguales, presupuesto antiguo/manipulado, prueba de mapper que conserva NULL y regresión V4/V5.
- Frontend: **61 pruebas aprobadas**, incluidas inclusión, recuperación de presupuestos antiguos, flujo V3/V4 y exclusión del build productivo.
- TypeScript backend/frontend y ESLint de los archivos modificados pasaron. No se desactivó ninguna validación para pasar pruebas.
- MySQL: datos originales intactos, tres tablas de ensayo vacías, ERP sin escrituras. Credenciales WG usadas solo en memoria y exclusivamente para GET con TLS.

Comandos de lectura/revisión:

```powershell
node scripts/wg-auditar-precios.cjs
node scripts/wg-validar-precios-vivos.cjs
node scripts/wg-reserva-local.cjs preparar
node scripts/wg-mysql-local.mjs verify
```

No se ejecutó `reservar`, no se activaron flags de escritura ni proveedores financieros.

Evidencias: [muestras reales por lista](evidence/wg-precios-muestras-20261224.json), [concordancia viva V3/V4/React](evidence/wg-precios-validacion-viva-20261224.json), [preparación actual a 699.00](evidence/wg-reserva-v4-prevista.json), [evidencia anterior a 845.79](evidence/wg-reserva-v4-prevista-antes-correccion-iva.json).
