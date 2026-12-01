-- "Sobre": linha de informações abaixo do nome e linha de créditos no fim
ALTER TABLE sistema_sobre ADD COLUMN IF NOT EXISTS informacoes VARCHAR(300);
ALTER TABLE sistema_sobre ADD COLUMN IF NOT EXISTS creditos VARCHAR(300);
