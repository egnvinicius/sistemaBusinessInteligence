-- Biblioteca de objetos dos painéis: visuais guardados fora dos painéis.
-- As drills dos painéis apontam para eles (alterar o objeto muda todas as drills que o usam),
-- e os visuais tirados de um painel ficam aqui como "sem uso" em vez de serem apagados.
CREATE TABLE IF NOT EXISTS objetos (
  id             SERIAL PRIMARY KEY,
  tipo           VARCHAR(10)  NOT NULL CHECK (tipo IN ('kpi', 'barra', 'linha', 'pizza', 'tabela', 'imagem', 'texto')),
  titulo         VARCHAR(120) NOT NULL,
  consulta_id    INTEGER      NOT NULL REFERENCES consultas_painel(id) ON DELETE RESTRICT,
  config         JSONB        NOT NULL DEFAULT '{}'::jsonb,
  -- De onde veio (ex.: "Painel Frota"), só para informação
  origem         VARCHAR(200),
  criado_por     INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  atualizado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  atualizado_em  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_objetos_consulta ON objetos (consulta_id);
