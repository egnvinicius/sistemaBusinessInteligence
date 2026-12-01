-- Une objetos repetidos da biblioteca: cópias iguais (mesmo tipo, título, fonte e configuração;
-- as de cubo, do mesmo dono) viram um objeto só, o mais antigo. As drills que apontavam
-- para as cópias passam a apontar para ele. Repete enquanto houver cópias, porque unir os
-- objetos de uma drill pode deixar iguais os objetos que a carregam.
DO $$
DECLARE
  passo INT := 0;
  par RECORD;
  achou BOOLEAN;
BEGIN
  LOOP
    passo := passo + 1;
    EXIT WHEN passo > 10;

    CREATE TEMP TABLE IF NOT EXISTS _objetos_iguais (antigo INT PRIMARY KEY, novo INT NOT NULL);
    TRUNCATE _objetos_iguais;

    INSERT INTO _objetos_iguais (antigo, novo)
    SELECT o.id, m.manter
      FROM objetos o
      JOIN LATERAL (
        SELECT MIN(x.id) AS manter
          FROM objetos x
         WHERE x.tipo = o.tipo AND x.titulo = o.titulo
           AND x.consulta_id IS NOT DISTINCT FROM o.consulta_id
           AND x.cubo_id IS NOT DISTINCT FROM o.cubo_id
           AND x.config = o.config
           AND (o.cubo_id IS NULL OR x.criado_por IS NOT DISTINCT FROM o.criado_por)
      ) m ON m.manter <> o.id;

    SELECT EXISTS (SELECT 1 FROM _objetos_iguais) INTO achou;
    EXIT WHEN NOT achou;

    FOR par IN SELECT antigo, novo FROM _objetos_iguais LOOP
      -- No texto do jsonb o número vem sempre como "objetoId": 123
      UPDATE painel_visuais
         SET config = regexp_replace(config::text, '"objetoId": ' || par.antigo || '(?![0-9])', '"objetoId": ' || par.novo, 'g')::jsonb
       WHERE config::text ~ ('"objetoId": ' || par.antigo || '(?![0-9])');
      UPDATE analises
         SET visuais = regexp_replace(visuais::text, '"objetoId": ' || par.antigo || '(?![0-9])', '"objetoId": ' || par.novo, 'g')::jsonb
       WHERE visuais::text ~ ('"objetoId": ' || par.antigo || '(?![0-9])');
      UPDATE objetos
         SET config = regexp_replace(config::text, '"objetoId": ' || par.antigo || '(?![0-9])', '"objetoId": ' || par.novo, 'g')::jsonb
       WHERE config::text ~ ('"objetoId": ' || par.antigo || '(?![0-9])');
    END LOOP;

    DELETE FROM objetos WHERE id IN (SELECT antigo FROM _objetos_iguais);
  END LOOP;

  DROP TABLE IF EXISTS _objetos_iguais;
END $$;
