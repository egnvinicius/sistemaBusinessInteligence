-- 1) Painéis na raiz de um grupo do menu (sem subgrupo)
ALTER TABLE paineis ADD COLUMN IF NOT EXISTS menu_grupo_id INTEGER REFERENCES menu_grupos(id) ON DELETE CASCADE;
ALTER TABLE paineis ALTER COLUMN menu_subgrupo_id DROP NOT NULL;
ALTER TABLE paineis DROP CONSTRAINT IF EXISTS paineis_local_check;
-- Ou fica num subgrupo, ou na raiz de um grupo
ALTER TABLE paineis ADD CONSTRAINT paineis_local_check CHECK ((menu_subgrupo_id IS NULL) <> (menu_grupo_id IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS ux_paineis_nome_raiz ON paineis (menu_grupo_id, LOWER(nome)) WHERE menu_subgrupo_id IS NULL;
CREATE INDEX IF NOT EXISTS ix_paineis_grupo ON paineis (menu_grupo_id);

-- Acesso a um grupo do menu: permissão no grupo ou em algum subgrupo dele
CREATE OR REPLACE FUNCTION usuario_acessa_grupo(p_usuario INTEGER, p_grupo INTEGER) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM menu_grupo_permissao mgp JOIN usuario_grupo ug ON ug.grupo_usuario_id = mgp.grupo_usuario_id
     WHERE mgp.menu_grupo_id = p_grupo AND ug.usuario_id = p_usuario
  ) OR EXISTS (
    SELECT 1 FROM menu_subgrupos s
      JOIN menu_subgrupo_permissao msp ON msp.menu_subgrupo_id = s.id
      JOIN usuario_grupo ug ON ug.grupo_usuario_id = msp.grupo_usuario_id
     WHERE s.menu_grupo_id = p_grupo AND ug.usuario_id = p_usuario
  )
$$;

-- 2) Aprovação dos painéis publicados por usuários: até aprovar, só quem publicou vê
ALTER TABLE paineis ADD COLUMN IF NOT EXISTS aprovacao VARCHAR(10) NOT NULL DEFAULT 'aprovado';
ALTER TABLE paineis DROP CONSTRAINT IF EXISTS paineis_aprovacao_check;
ALTER TABLE paineis ADD CONSTRAINT paineis_aprovacao_check CHECK (aprovacao IN ('pendente', 'aprovado', 'reprovado'));
ALTER TABLE paineis ADD COLUMN IF NOT EXISTS aprovacao_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE paineis ADD COLUMN IF NOT EXISTS aprovacao_em TIMESTAMPTZ;
ALTER TABLE paineis ADD COLUMN IF NOT EXISTS aprovacao_motivo VARCHAR(500);
ALTER TABLE paineis ADD COLUMN IF NOT EXISTS publicado_em TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS ix_paineis_pendentes ON paineis (aprovacao) WHERE aprovacao = 'pendente';

-- 3) Notificações de cada usuário (aprovações, avisos)
CREATE TABLE IF NOT EXISTS notificacoes (
  id          SERIAL PRIMARY KEY,
  usuario_id  INTEGER      NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo        VARCHAR(20)  NOT NULL,
  titulo      VARCHAR(160) NOT NULL,
  mensagem    VARCHAR(2000),
  link        VARCHAR(300),
  lida_em     TIMESTAMPTZ,
  criado_por  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_notificacoes_usuario ON notificacoes (usuario_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS ix_notificacoes_nao_lidas ON notificacoes (usuario_id) WHERE lida_em IS NULL;
