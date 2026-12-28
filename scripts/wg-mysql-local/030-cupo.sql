-- Cupo durable de una reserva por autorización; no inserta autorizaciones.
CREATE TABLE checkout_wg_reserva_lab (
  autorizacion VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  intento_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  external_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  creado_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (autorizacion),
  UNIQUE KEY uq_reserva_lab_intento (intento_id),
  UNIQUE KEY uq_reserva_lab_external (external_id),
  CONSTRAINT fk_reserva_lab_intento FOREIGN KEY (intento_id) REFERENCES checkout_wg_intento(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_reserva_lab_autorizacion CHECK (autorizacion REGEXP '^lab-[a-z0-9][a-z0-9-]{3,58}$'),
  CONSTRAINT ck_reserva_lab_test CHECK (LEFT(external_id, 5) = 'test-')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
