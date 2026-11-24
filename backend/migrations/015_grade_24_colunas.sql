-- Grade mais fina: de 12 colunas e linhas de 64 px para 24 colunas e linhas de 24 px (espaço de 16 px).
-- Com o dobro de colunas e de linhas, cada visual continua exatamente do mesmo tamanho e na mesma posição.
UPDATE painel_visuais
   SET layout = jsonb_build_object(
         'x', COALESCE((layout->>'x')::int, 0) * 2,
         'y', COALESCE((layout->>'y')::int, 0) * 2,
         'w', COALESCE((layout->>'w')::int, 6) * 2,
         'h', COALESCE((layout->>'h')::int, 4) * 2);

UPDATE analises a
   SET visuais = (
         SELECT COALESCE(jsonb_agg(
                  CASE WHEN jsonb_typeof(v->'layout') = 'object' THEN
                    jsonb_set(v, '{layout}', jsonb_build_object(
                      'x', COALESCE((v->'layout'->>'x')::int, 0) * 2,
                      'y', COALESCE((v->'layout'->>'y')::int, 0) * 2,
                      'w', COALESCE((v->'layout'->>'w')::int, 6) * 2,
                      'h', COALESCE((v->'layout'->>'h')::int, 4) * 2))
                  ELSE v END
                  ORDER BY o), '[]'::jsonb)
           FROM jsonb_array_elements(a.visuais) WITH ORDINALITY AS x(v, o))
 WHERE jsonb_typeof(a.visuais) = 'array' AND jsonb_array_length(a.visuais) > 0;

ALTER TABLE painel_visuais ALTER COLUMN layout SET DEFAULT '{"x":0,"y":0,"w":12,"h":8}'::jsonb;
