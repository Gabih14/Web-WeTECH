-- Adaptación de 20261218: conserva el DECIMAL(10,2) existente, nunca lo pasa a INT.
ALTER TABLE pedido
  MODIFY COLUMN total DECIMAL(10,2) NULL,
  ADD COLUMN total_wg_centavos DECIMAL(32,0) NULL,
  ADD CONSTRAINT ck_pedido_importe_por_camino CHECK (
    (erp_camino = 'NG' AND total IS NOT NULL AND total_wg_centavos IS NULL) OR
    (erp_camino = 'WG' AND total IS NULL AND total_wg_centavos IS NOT NULL AND total_wg_centavos > 0));

ALTER TABLE checkout_wg_intento
  ADD COLUMN pedido_id INT NULL,
  ADD UNIQUE KEY uq_checkout_wg_pedido (pedido_id),
  ADD CONSTRAINT fk_checkout_wg_pedido FOREIGN KEY (pedido_id) REFERENCES pedido(id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;
