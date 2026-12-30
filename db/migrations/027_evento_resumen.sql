-- 027 · novedad_eventos.observacion pasa a llamarse «resumen»: guarda a quién afectó el evento (lista o conteo de aprobados)
-- y/o el motivo escrito por el usuario. Solo cambia el nombre; los datos y la regla que exige texto se conservan.
-- grupos.observacion no cambia: esa sí es la observación de quien registra.
ALTER TABLE novedad_eventos RENAME COLUMN observacion TO resumen;
