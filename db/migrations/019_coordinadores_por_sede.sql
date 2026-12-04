-- 019 · Sede real de cada coordinador (lista entregada por el usuario el 2026-11-12).
-- Los coordinadores que ya existían conservan su nombre y solo cambian de sede; los demás se crean en su sede. Se puede repetir sin efecto.

-- Urabá: estos cuatro ya estaban en la lista (con el nombre corto o el completo).
UPDATE coordinadores SET sede_id = (SELECT id FROM sedes WHERE nombre = 'Urabá')
 WHERE lower(nombre) IN ('hector marino mosquera', 'hector marino mosquera martinez', 'rosalino rodriguez', 'rosalino rodriguez panesso',
                         'andres sierra', 'jhon andres sierra zamarra', 'jader naranjo')
   AND sede_id <> (SELECT id FROM sedes WHERE nombre = 'Urabá')
   AND NOT EXISTS (SELECT 1 FROM coordinadores x WHERE x.id <> coordinadores.id AND lower(x.nombre) = lower(coordinadores.nombre)
                    AND x.sede_id = (SELECT id FROM sedes WHERE nombre = 'Urabá'));

-- Nuevos (si no existe ya uno con ese nombre en la misma sede).
INSERT INTO coordinadores (nombre, sede_id)
SELECT v.nombre, s.id
  FROM (VALUES
    ('Cristian Camilo Mazo Penagos', 'Urabá'),
    ('Jainer Moreno Salgado', 'Urabá'),
    ('Jose Francisco Caro Anaya', 'Santa Marta'),
    ('Peñate Padilla Caroline Vanessa', 'Santa Marta'),
    ('Luis Carlos Pasos Fernandez', 'Santa Marta'),
    ('Carlos Enrrique Gutierrez Almanza', 'Santa Marta'),
    ('Luis Eduardo Ocho Mendoza', 'Santa Marta'),
    ('Yamilet Rocio Torres Romero', 'Santa Marta'),
    ('Jorge Iban Santodomingo', 'Santa Marta'),
    ('Carlos Mario Lazaro Caballero', 'Santa Marta'),
    ('Javier Andres Jimenez Días', 'Santa Marta'),
    ('Daniel Alfredo Carrillo Bravo', 'Santa Marta'),
    ('Lauren Carolina Gonzales Ramirez', 'Santa Marta'),
    ('Mileini Cecilia Torres Urdaneta', 'Santa Marta')
  ) AS v (nombre, sede)
  JOIN sedes s ON s.nombre = v.sede
 WHERE NOT EXISTS (SELECT 1 FROM coordinadores c WHERE lower(c.nombre) = lower(v.nombre) AND c.sede_id = s.id);
