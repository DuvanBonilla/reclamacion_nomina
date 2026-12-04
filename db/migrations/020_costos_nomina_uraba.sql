-- 020 · «Costos Logistica» y «Nomina» pertenecen a la sede Urabá (indicado por el usuario el 2026-11-12). Se puede repetir sin efecto.
UPDATE coordinadores SET sede_id = (SELECT id FROM sedes WHERE nombre = 'Urabá')
 WHERE lower(nombre) IN ('costos logistica', 'nomina')
   AND sede_id <> (SELECT id FROM sedes WHERE nombre = 'Urabá')
   AND NOT EXISTS (SELECT 1 FROM coordinadores x WHERE x.id <> coordinadores.id AND lower(x.nombre) = lower(coordinadores.nombre)
                    AND x.sede_id = (SELECT id FROM sedes WHERE nombre = 'Urabá'));
