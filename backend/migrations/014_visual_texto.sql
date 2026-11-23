-- O visual "texto" (título, legenda ou informação escrita) passa a ser um tipo aceito nos painéis
ALTER TABLE painel_visuais DROP CONSTRAINT IF EXISTS painel_visuais_tipo_check;
ALTER TABLE painel_visuais ADD CONSTRAINT painel_visuais_tipo_check
  CHECK (tipo IN ('kpi', 'barra', 'linha', 'pizza', 'tabela', 'imagem', 'texto'));
