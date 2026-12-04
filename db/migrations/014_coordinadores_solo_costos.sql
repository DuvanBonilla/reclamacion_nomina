-- El permiso «gestionar_coordinadores» es de Costos (y Administrador), no de Nómina: se corrige por si ya se había dado.
DELETE FROM usuario_permisos up USING usuarios u WHERE up.usuario_id = u.id AND u.rol = 'nomina' AND up.permiso = 'gestionar_coordinadores';
INSERT INTO usuario_permisos (usuario_id, permiso)
SELECT u.id, 'gestionar_coordinadores' FROM usuarios u WHERE u.rol = 'costos'
ON CONFLICT DO NOTHING;
