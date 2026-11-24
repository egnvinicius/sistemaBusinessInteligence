-- Execução manual de uma ação só da tarefa (sem rodar as demais)
ALTER TABLE execucoes ADD COLUMN IF NOT EXISTS tarefa_acao_id INTEGER REFERENCES tarefa_acoes(id) ON DELETE SET NULL;
-- Nome da ação executada sozinha, guardado para o histórico (a ação pode sair da tarefa depois)
ALTER TABLE execucoes ADD COLUMN IF NOT EXISTS acao_unica VARCHAR(200);
