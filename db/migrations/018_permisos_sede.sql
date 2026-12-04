-- 018 · Permisos de acceso por sede: «sede_santa_marta» y «sede_uraba». Solo el administrador los asigna (Configuración).
ALTER TABLE usuario_permisos DROP CONSTRAINT IF EXISTS usuario_permisos_permiso_ck;
ALTER TABLE usuario_permisos ADD CONSTRAINT usuario_permisos_permiso_ck
  CHECK (permiso IN ('registrar_cambio', 'registrar_faltante', 'registrar_sobrante',
                     'registrar_cambio_valor', 'registrar_pagar_valor', 'registrar_servicios_pagar',
                     'aprobar_costos', 'aprobar_nomina',
                     'editar', 'eliminar', 'reabrir', 'exportar', 'gestionar_usuarios', 'gestionar_coordinadores',
                     'sede_santa_marta', 'sede_uraba'));

-- Hasta ahora todos veían todo: cada usuario existente conserva el acceso a las dos sedes (el administrador lo ajusta después).
INSERT INTO usuario_permisos (usuario_id, permiso)
SELECT u.id, p.permiso FROM usuarios u CROSS JOIN (VALUES ('sede_santa_marta'), ('sede_uraba')) AS p (permiso)
ON CONFLICT DO NOTHING;
