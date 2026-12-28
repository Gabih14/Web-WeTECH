# Candidato de revisión WG — 28/12/2026

La publicación de código fue autorizada después de la auditoría. La rama `wg/auditoria-corte-20261228` de frontend y backend permite revisar los cambios locales sobre `mainDev` y `dev`; no es un despliegue ni un GO productivo.

Se incluyen las fuentes funcionales de laboratorio, correcciones de precios y clientes, simulación aislada y conciliación, pruebas, documentación de revisión y las cuatro evidencias sanitizadas de la auditoría. Los CUIT usados en los mocks afectados se sustituyeron por el identificador sintético `30000000007`, sin modificar fichas ni casos operativos reales.

Permanecen fuera de Git los perfiles/secretos privados, preparaciones y autorizaciones históricas, respuestas históricas no revisadas para publicación, archivos de recuperación ligados al cliente autorizado, copias archivadas y scripts de aplicación puntual. Se conservan localmente; no se eliminaron. El dump SQL de Federico no se copió ni se importó. El cache generado `tsconfig.app.tsbuildinfo` tampoco forma parte del commit.

El backend incluye certificados y una clave TLS de fixture, documentados en `src/erp/wg/__fixtures__/README.md` como material público de prueba: no son credenciales WG ni sirven en entornos reales. Ninguna clave de los perfiles privados coincide con el contenido seleccionado para publicación.

Los manifiestos de la auditoría conservan la fotografía original. La sustitución posterior de identificadores en mocks y este documento son preparación de publicación; no cambian la evidencia histórica del ensayo.

Consultar [la auditoría y sus criterios NO-GO](wg-corte-auditoria-2026-12-28.md). Las ventanas autorizadas del 29–30 y el máximo de cinco reservas prevalecen sobre los límites generales antiguos del sandbox. El planificador es offline; no se habilitó un ejecutor financiero productivo ni se ejecutaron compras o cobros para publicar esta rama.
