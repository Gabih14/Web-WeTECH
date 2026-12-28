# V4: clientes existentes y nuevos, 25/12/2026

Resultado: validacion local corregida y preflight real aprobado hasta la frontera
del ALTA. No se envio un pedido nuevo ni se registro un intento SQL nuevo.

## Rechazo y correccion

`checkout-wg.presupuesto.ts` exigia nombre o razon social sin consultar si el
cliente existia. React repetia ese requisito en `buildWgIntentRequest` y en la
habilitacion del boton de confirmacion.

Ahora la normalizacion admite una ficha vacia. `ClienteCheckoutWg`, mediante un
puerto backend cerrado por defecto, verifica el CUIT (incluido digito verificador),
la identidad PRUEBA y `POST /clientes/buscar` antes de crear el primer intento.
Un replay COTIZADO anterior tambien debe pasar la verificacion antes del ALTA.
Un replay de una operacion enviada conserva el intento y no dispara otra consulta
de cliente ni otra ALTA. Se mantiene el hash protegido del documento en V3/V4.

- Existente: exige respuesta inequívoca `existe:true` y condicion IVA conocida.
  No admite reenviar nombre, email, telefono ni domicilio para sobrescribir la ficha.
  Una condicion IVA aportada debe coincidir con WG.
- Nuevo: solo `existe:false` inequivoco permite continuar; exige razon social o
  apellido y nombres, y condicion IVA explicita. Email, cuando se aporta, se valida.
  No se inventan contactos ni datos fiscales.
- Timeout, excepcion, identidad incorrecta, respuesta incompleta, `error`,
  `necesitaCuit` o `varios`: bloquea sin crear intento/ficha/pedido.
- DNI sin resolver: requiere continuar con CUIT antes de confirmar.
- `clienteExistente` del navegador se rechaza por whitelist.

Para clientes nuevos se adopta una barrera local mas estricta que el contrato:
no se depende de inferir la condicion IVA en el padron durante el ALTA. La regla
explicita implementada para la letra es rechazar A/CF; WG conserva la validacion
fiscal final para las demas combinaciones. No se afirma una matriz fiscal completa.

La consulta de cliente es POST de lectura funcional. Se agrego a WgApiClient y
al allowlist del laboratorio con cuerpo exclusivo `{cuit}`. Se conservan CA,
pin, SAN, identidad, destino PRUEBA y flags de escritura cerrados. No se abre
ninguna excepcion para cobros, altas arbitrarias o produccion.

## Fuente contractual

`../NG a WG/Tarea para Gabriel - tienda web y WeTECH Gestion.docx`, seccion API:
`POST /clientes/buscar` es una consulta sin escritura. En clientes existentes se
omite razonSocial, mail y telefono; el DNI debe resolverse a CUIT. Documento y
condicion IVA no pueden cambiarse al reenviar el mismo pedido. Los originales
fueron leidos sin consultar clientes reales ajenos ni copiar fichas a Git.

## Preflight real final

25/12/2026 23:21:56 Argentina. Evidencia:
`evidence/wg-transferencia-nueva-preparacion-20261225.json`.

- TLS verificado, tienda-prueba, permisos catalogo/pedidos.
- WG PRUEBA `192.168.10.50:8443`, socket `127.0.0.1:8443`.
- Cliente autorizado existente, CF, factura B. Sin datos personales copiados.
- INS-MATE-BLAN x1, MINORISTA/PES, IVA incluido, 699.00 = 69900 centavos.
- Disponible 119; GARAGE existencia119/comprometido0, PATIO 0/0.
- Esquema V4/V5 validado, MySQL local hachelon:3306/8.0.43, UUID fijado.
- Pedido34 cancelado, saldo0.00, sin cobros ni factura.
- Intento anterior RESERVA_INCIERTA y cupo1 intactos; cierre local pendiente de
  procedimiento auditado independiente. No se llamo al metodo conciliar.
- Nuevo caso sin filas en intento/cupo/pedido/pago/outbox. ExternalId remoto404.

ExternalId: `test-2c7050e8332c4a06bc986aa0455dc843`.

Huella de clave (SHA-256 de JSON.stringify de la clave):
`87e118ad10f0abde42fa94ff0291480c92c71b12f7197da3dae7b028fe1d2cd8`.

Huella de condiciones (incluye CUIT y letra; omite fecha variable):
`4d63b997f15c48330bc7f2559b92348125a1d5894aa3d669cbf82847dfe7e57f`.

La solicitud V4 lleva `cliente:{}`; el mapeo remoto lleva exclusivamente
`cliente:{cuit: CUIT_AUTORIZADO}`. CF proviene de WG; no se manda un indicador de
cliente existente. La clave y el CUIT exacto estan en el perfil privado existente.

## Verificaciones

- Backend: 9 suites, 209 pruebas aprobadas (cliente, V3, V4, HTTP, laboratorio,
  transporte TLS simulado y preparacion de pagos bloqueada).
- Frontend: 53 pruebas aprobadas (cliente, flujo, UI, precio incluido e
  idempotencia/guardas del operador).
- TypeScript backend, TypeScript app React y ESLint de archivos funcionales
  cambiados: aprobados.
- Sintaxis del ejecutor revisada; arranque sin autorizacion bloqueado antes de
  leer el perfil privado o iniciar red. Su rama ALTA real NO se ejecuto.

## Proximo ALTA, solo despues de autorizacion expresa

Actualizar lecturas del mismo caso, sin generar clave ni externalId:

```powershell
node scripts/wg-preparar-transferencia-cuit.cjs
```

Si las condiciones siguen identicas, el comando preparado (NO ejecutado) es:

```powershell
node scripts/wg-transferencia-cuit.cjs reservar --autorizar transferencia-cuit-d811af84 --huella 4d63b997f15c48330bc7f2559b92348125a1d5894aa3d669cbf82847dfe7e57f
```

El ejecutor verifica preparacion menor a60 minutos, esquema, instancia local,
TLS/identidad, cierre del pedido34, cliente existente CF, precio/stock/fiscalidad,
misma huella y ausencia del nuevo externalId. Persiste la marca de envio antes
de entrar a V4, utiliza un cupo nuevo independiente sin liberar el anterior y
limita el proceso a un ALTA. Revalida V3, y GET confirma el resultado posterior.
Timeout o cualquier envio anterior bloquean otro ALTA; consultar el mismo
externalId. El perfil de reserva solo se habilita en memoria para esa operacion.

No ejecutar el CLI original de la primera reserva para este nuevo caso. No hay
pagos, cobros ni conciliacion financiera en este ejecutor. No hubo cambios NG,
deploy, migraciones, commit ni push.
