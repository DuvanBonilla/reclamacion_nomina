-- 016 · Sedes (Santa Marta y Urabá). Cada zona y cada coordinador de la lista pertenecen a una sede. Los usuarios no tienen sede
-- fija: cada quien trabaja en la sede activa de su sesión (el administrador la elige al iniciar sesión; todos pueden cambiarla).
-- Las novedades no cambian: ya guardan su zona, de la que se deduce la sede.

CREATE TABLE sedes (
  id     smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre text NOT NULL UNIQUE
);
INSERT INTO sedes (nombre) VALUES ('Santa Marta'), ('Urabá');

-- Santa Marta es la zona de la sede Santa Marta; las demás zonas (Uniban Zungo, Colonia…) son de Urabá.
ALTER TABLE zonas ADD COLUMN sede_id smallint REFERENCES sedes (id);
UPDATE zonas SET sede_id = (SELECT id FROM sedes WHERE nombre = CASE WHEN zonas.nombre = 'Santa Marta' THEN 'Santa Marta' ELSE 'Urabá' END);
ALTER TABLE zonas ALTER COLUMN sede_id SET NOT NULL;
CREATE INDEX zonas_sede_ix ON zonas (sede_id);

-- Coordinadores de la lista: la sede donde más novedades tienen; los que no tienen novedades quedan en Santa Marta.
ALTER TABLE coordinadores ADD COLUMN sede_id smallint REFERENCES sedes (id);
UPDATE coordinadores c SET sede_id = COALESCE(
  (SELECT z.sede_id FROM novedades n JOIN zonas z ON z.id = n.zona_id WHERE n.coordinador_id = c.id
    GROUP BY z.sede_id ORDER BY count(*) DESC, z.sede_id LIMIT 1),
  (SELECT id FROM sedes WHERE nombre = 'Santa Marta'));
ALTER TABLE coordinadores ALTER COLUMN sede_id SET NOT NULL;
-- El mismo nombre puede existir en las dos sedes.
DROP INDEX coordinadores_nombre_uk;
CREATE UNIQUE INDEX coordinadores_sede_nombre_uk ON coordinadores (sede_id, lower(nombre));
