-- 017 · Zona específica «Lavado de contenedores» de Santa Marta (las demás de esa zona ya existían desde la migración 001).
INSERT INTO subzonas (zona_id, nombre)
SELECT z.id, 'Lavado de contenedores' FROM zonas z WHERE z.nombre = 'Santa Marta'
ON CONFLICT (zona_id, nombre) DO NOTHING;
