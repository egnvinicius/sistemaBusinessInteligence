-- Biblioteca de objetos também para as análises: objetos de cubo (dono = quem criou)
ALTER TABLE objetos ALTER COLUMN consulta_id DROP NOT NULL;
ALTER TABLE objetos ADD COLUMN IF NOT EXISTS cubo_id INTEGER REFERENCES cubos(id) ON DELETE CASCADE;
ALTER TABLE objetos DROP CONSTRAINT IF EXISTS objetos_fonte_check;
-- Cada objeto lê de uma consulta (painéis) ou de um cubo (análises)
ALTER TABLE objetos ADD CONSTRAINT objetos_fonte_check CHECK ((consulta_id IS NULL) <> (cubo_id IS NULL));
CREATE INDEX IF NOT EXISTS ix_objetos_cubo ON objetos (cubo_id);
CREATE INDEX IF NOT EXISTS ix_objetos_dono ON objetos (criado_por);
