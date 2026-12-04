-- «Cambiar valor» admite registros sin valor en pesos (p. ej. registros históricos del aplicativo anterior que no lo traían).
-- Los demás tipos siguen exigiendo un valor mayor que 0.
ALTER TABLE detalle_saldos ALTER COLUMN valor DROP NOT NULL;
ALTER TABLE detalle_saldos DROP CONSTRAINT detalle_saldos_g_valor_check;
ALTER TABLE detalle_saldos ADD CONSTRAINT detalle_saldos_valor_ck
  CHECK ((valor IS NULL AND tipo = 'cambio_valor') OR valor > 0);
