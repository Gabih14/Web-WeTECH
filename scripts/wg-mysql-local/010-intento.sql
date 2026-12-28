-- V4: DDL de 20261212, sin los guards de otro laboratorio.
-- Ejecutar solo mediante ../wg-mysql-local.mjs y plan aprobado.
CREATE TABLE checkout_wg_intento (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ambito_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  clave_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  solicitud_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  external_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  estado VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  solicitud JSON NOT NULL,
  cotizacion JSON NOT NULL,
  total_centavos DECIMAL(32,0) NOT NULL,
  reserva JSON NULL,
  pago JSON NULL,
  error JSON NULL,
  creado_ms BIGINT UNSIGNED NOT NULL,
  actualizado_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_checkout_wg_clave (clave_hash),
  UNIQUE KEY uq_checkout_wg_external (external_id),
  CONSTRAINT ck_checkout_wg_estado CHECK (estado IN ('COTIZADO','RESERVANDO','RESERVA_INCIERTA',
    'RESERVADO','RESERVA_RECHAZADA','VENCIDO','INICIANDO_PAGO','PAGO_INCIERTO','PAGO_PREPARADO','REVISION')),
  CONSTRAINT ck_checkout_wg_importe CHECK (total_centavos > 0),
  CONSTRAINT ck_checkout_wg_test CHECK (LEFT(external_id, 5) = 'test-')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
