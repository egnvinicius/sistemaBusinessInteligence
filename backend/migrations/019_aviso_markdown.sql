-- Avisos com texto longo em Markdown (atualizações do sistema)
ALTER TABLE notificacoes ALTER COLUMN mensagem TYPE TEXT;
ALTER TABLE notificacoes ADD COLUMN IF NOT EXISTS formato VARCHAR(10) NOT NULL DEFAULT 'texto';
ALTER TABLE notificacoes DROP CONSTRAINT IF EXISTS notificacoes_formato_check;
ALTER TABLE notificacoes ADD CONSTRAINT notificacoes_formato_check CHECK (formato IN ('texto', 'markdown'));
