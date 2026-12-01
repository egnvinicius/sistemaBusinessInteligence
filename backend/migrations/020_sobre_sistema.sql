-- Dados do "Sobre" (menu do usuário). Não há tela nem API para alterar:
-- quem mantém o sistema atualiza por SQL (ou numa nova migração), por exemplo:
--   UPDATE sistema_sobre SET versao = '1.1.0', data_versao = DATE '2026-12-15' WHERE id = 1;
CREATE TABLE IF NOT EXISTS sistema_sobre (
  id            SMALLINT     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  nome          VARCHAR(120) NOT NULL,
  versao        VARCHAR(30)  NOT NULL,
  data_versao   DATE         NOT NULL,
  -- Texto opcional (Markdown), mostrado abaixo dos dados
  descricao     TEXT,
  atualizado_em TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO sistema_sobre (id, nome, versao, data_versao, descricao)
VALUES (1, 'BI GH Logística', '1.0.0', DATE '2026-12-01', NULL)
ON CONFLICT (id) DO NOTHING;

-- Registra quando a linha foi mudada
CREATE OR REPLACE FUNCTION sistema_sobre_atualizado() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.atualizado_em := NOW();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_sistema_sobre_atualizado ON sistema_sobre;
CREATE TRIGGER tg_sistema_sobre_atualizado BEFORE UPDATE ON sistema_sobre FOR EACH ROW EXECUTE FUNCTION sistema_sobre_atualizado();
