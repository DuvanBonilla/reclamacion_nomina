-- 024 · Cambio de personal con valores ligados (opcional por trabajador).
-- Un trabajador que sale puede ligarse con uno que entra: ambos comparten el mismo valor (par). Al que sale se le resta y al que entra se le suma.
--   valor: monto en pesos, siempre positivo. NULL = trabajador sin valor (comportamiento anterior).
--   par:   número de la pareja dentro del grupo (1, 2, ...). Un par tiene exactamente un «sale» y un «entra» con el mismo valor. NULL = sin ligar.
-- Los registros existentes no cambian (quedan con NULL).
ALTER TABLE detalle_cambios ADD COLUMN valor numeric(14, 2) CHECK (valor IS NULL OR valor > 0);
ALTER TABLE detalle_cambios ADD COLUMN par smallint CHECK (par IS NULL OR par > 0);
ALTER TABLE detalle_cambios ADD CONSTRAINT detalle_cambios_par_valor CHECK ((par IS NULL) = (valor IS NULL));

-- v_excel_rdt: idéntica a la de la migración 012, salvo el valor de «cambio»: ahora es -valor para «Sale» y +valor para «Entra» (NULL si no está ligado).
DROP VIEW v_excel_rdt;
CREATE VIEW v_excel_rdt AS
SELECT m.id_novedad, m.grupo, m.grupo_id, m.tipo, m.movimiento, m.servicio_codigo, m.trabajador_codigo, m.trabajador_cedula,
       m.trabajador_nombre, m.unidad, m.cantidad, m.valor, m.comentario, gs.servicio_nombre
  FROM (
    SELECT g.novedad_id AS id_novedad, g.numero AS grupo, g.id AS grupo_id, 'cambio'::text AS tipo,
           CASE d.sentido WHEN 'sale' THEN 'Sale' ELSE 'Entra' END AS movimiento,
           d.servicio_codigo, d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
           NULL::text AS unidad, NULL::numeric AS cantidad,
           CASE d.sentido WHEN 'sale' THEN -d.valor ELSE d.valor END AS valor, d.comentario
      FROM detalle_cambios d JOIN grupos g ON g.id = d.grupo_id
    UNION ALL
    SELECT g.novedad_id, g.numero, g.id, d.tipo,
           CASE d.tipo WHEN 'faltante' THEN 'Pago' WHEN 'sobrante' THEN 'Descuento' WHEN 'cambio_valor' THEN 'Nuevo valor'
                       WHEN 'pagar_valor' THEN 'Pago pendiente' ELSE 'Servicio a pagar' END,
           d.servicio_codigo, d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
           d.unidad, d.cantidad, d.valor, d.comentario
      FROM detalle_saldos d JOIN grupos g ON g.id = d.grupo_id
  ) m
  JOIN grupo_servicios gs ON gs.grupo_id = m.grupo_id AND gs.servicio_codigo = m.servicio_codigo;
