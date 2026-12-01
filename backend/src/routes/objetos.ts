import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { autenticado } from '../lib/auth.js';
import { registrarAuditoria } from '../lib/auditoria.js';
import { lerId, validar } from '../lib/http.js';
import { conferirColunas, visualSchema, type Visual } from '../paineis/visuais.js';
import { conferirDrills, conferirExpressoes, copiasParaObjetos, objetoIgual } from './paineis.js';
import { conferirObjetoCubo } from './analises.js';

/* =========================================================
   Biblioteca de objetos (Construção de painéis › Objetos)

   Lista todos os visuais: os dos painéis, os das análises e os
   objetos guardados fora deles (drills e visuais tirados de uma
   tela com "Somente visual"), com a situação de cada um.
   Objetos de painel leem de uma consulta; objetos de análise, de
   um cubo, e pertencem a quem criou (o dono, Gestor e
   Desenvolvedor veem e alteram).
   ========================================================= */

const TIPOS = ['kpi', 'barra', 'linha', 'pizza', 'tabela', 'imagem', 'texto'] as const;

const objetoSchema = z
  .object({
    tipo: z.enum(TIPOS),
    titulo: z.string().trim().min(1, 'Dê um título ao objeto.').max(120),
    /** Objeto de painel */
    consultaId: z.number().int().positive().nullable().default(null),
    /** Objeto de análise */
    cuboId: z.number().int().positive().nullable().default(null),
    config: z.record(z.string(), z.unknown()).default({}),
  })
  .refine((d) => !!d.consultaId !== !!d.cuboId, 'Escolha a consulta ou o cubo do objeto.');

const listaSchema = z.object({
  busca: z.string().trim().max(120).default(''),
  tipo: z.enum(TIPOS).optional(),
  consultaId: z.coerce.number().int().positive().optional(),
  cuboId: z.coerce.number().int().positive().optional(),
  situacao: z.enum(['painel', 'analise', 'drill', 'sem_uso']).optional(),
  /** biblioteca = só os objetos guardados (sem os visuais dos painéis e das análises) */
  fonte: z.enum(['biblioteca', 'painel', 'analise']).optional(),
});

const ehAdmin = (perfil: string) => perfil === 'gestor' || perfil === 'desenvolvedor';

type Uso = { de: 'painel' | 'objeto' | 'analise'; titulo: string; localId: number | null; localNome: string | null; objetoId: number | null };

/** Quem usa cada objeto como drill: visuais de painel, visuais de análise e outros objetos */
export async function usosDosObjetos(ids?: number[]) {
  const { rows } = await query(
    `SELECT (r #>> '{}')::int AS objeto_id, 'painel' AS de, v.titulo, p.id AS local_id, p.nome AS local_nome, NULL::int AS objeto_de
       FROM painel_visuais v JOIN paineis p ON p.id = v.painel_id, jsonb_path_query(v.config, 'strict $.**.objetoId') r
     UNION ALL
     SELECT (r #>> '{}')::int, 'analise', x.v->>'titulo', a.id, a.nome, NULL
       FROM analises a, jsonb_array_elements(a.visuais) AS x(v), jsonb_path_query(x.v->'config', 'strict $.**.objetoId') r
     UNION ALL
     SELECT (r #>> '{}')::int, 'objeto', o.titulo, NULL, NULL, o.id
       FROM objetos o, jsonb_path_query(o.config, 'strict $.**.objetoId') r`,
  );
  const usos = new Map<number, Uso[]>();
  for (const r of rows) {
    if (ids && !ids.includes(r.objeto_id)) continue;
    const lista = usos.get(r.objeto_id) ?? [];
    if (!lista.some((u) => u.de === r.de && u.titulo === r.titulo && u.localId === r.local_id && u.objetoId === r.objeto_de)) {
      lista.push({ de: r.de, titulo: r.titulo, localId: r.local_id, localNome: r.local_nome, objetoId: r.objeto_de });
    }
    usos.set(r.objeto_id, lista);
  }
  return usos;
}

/**
 * Onde o objeto é drill, um texto por local: os visuais do mesmo painel ou da mesma análise
 * ficam juntos ("Análise X: drill de "A", "B""), e cada objeto que o usa vem em separado.
 */
const textosDosUsos = (usos: Uso[], nomes: Map<number, string>) => {
  const locais = new Map<string, { rotulo: string; titulos: string[] }>();
  for (const u of usos) {
    const chave = u.de === 'objeto' ? `o${u.objetoId}` : `${u.de}${u.localId}`;
    const rotulo = u.de === 'painel' ? `Painel ${u.localNome}` : u.de === 'analise' ? `Análise ${u.localNome}` : `Objeto "${nomes.get(u.objetoId!) ?? u.titulo}"`;
    const l = locais.get(chave) ?? { rotulo, titulos: [] };
    if (u.de !== 'objeto' && !l.titulos.includes(u.titulo)) l.titulos.push(u.titulo);
    locais.set(chave, l);
  }
  return [...locais.values()].map((l) => (l.titulos.length ? `${l.rotulo}: drill de ${l.titulos.map((t) => `"${t}"`).join(', ')}` : `${l.rotulo}: drill`));
};

/** Confere um objeto de painel (consulta): tipo, colunas, exec= e drills */
async function conferirObjetoConsulta(perfil: string, d: z.infer<typeof objetoSchema>) {
  const v = visualSchema.safeParse({ ...d, layout: { x: 0, y: 0, w: 12, h: 8 } });
  if (!v.success) return { status: 400, erro: v.error.issues[0].message };
  const { rows } = await query('SELECT colunas FROM consultas_painel WHERE id = $1', [d.consultaId]);
  if (!rows[0]) return { status: 400, erro: 'Consulta não encontrada.' };
  const problema = conferirColunas(v.data as Visual, rows[0].colunas);
  if (problema) return { status: 400, erro: problema };
  // exec= só do Desenvolvedor: o Gestor mantém as que já existem (ou copia as de outro lugar)
  const semPermissao = await conferirExpressoes(perfil, null, [v.data.config]);
  if (semPermissao) return { status: 403, erro: semPermissao };
  const problemaDrill = await conferirDrills(perfil, [{ titulo: d.titulo, consultaId: d.consultaId!, config: v.data.config }]);
  if (problemaDrill) return problemaDrill;
  return { config: v.data.config };
}

/** Pode ver/alterar o objeto: Gestor e Desenvolvedor sempre; os outros só os próprios objetos de análise */
async function objetoPermitido(id: number, usuario: { sub: number; perfil: string }) {
  const { rows } = await query('SELECT id, cubo_id, criado_por, titulo FROM objetos WHERE id = $1', [id]);
  const o = rows[0];
  if (!o) return null;
  if (ehAdmin(usuario.perfil)) return o;
  return o.cubo_id && o.criado_por === usuario.sub ? o : null;
}

export async function rotasObjetos(app: FastifyInstance) {
  app.addHook('preHandler', autenticado);

  /** Todos os objetos, com a situação de cada um (Gestor e Desenvolvedor) */
  app.get('/', async (request, reply) => {
    if (!ehAdmin(request.user.perfil)) return reply.code(403).send({ erro: 'Sem permissão.' });
    const d = validar(listaSchema, request.query, reply);
    if (!d) return;
    const [{ rows: objetos }, { rows: visuais }, { rows: deAnalises }, usos] = await Promise.all([
      query(
        `SELECT o.id, o.tipo, o.titulo, o.consulta_id AS "consultaId", o.cubo_id AS "cuboId", COALESCE(c.nome, k.nome) AS "origemNome",
                o.config, o.origem, o.atualizado_em AS "atualizadoEm", u.nome AS "atualizadoPor", dono.nome AS "donoNome"
           FROM objetos o
           LEFT JOIN consultas_painel c ON c.id = o.consulta_id
           LEFT JOIN cubos k ON k.id = o.cubo_id
           LEFT JOIN usuarios u ON u.id = o.atualizado_por
           LEFT JOIN usuarios dono ON dono.id = o.criado_por`,
      ),
      query(
        `SELECT v.id, v.tipo, v.titulo, v.consulta_id AS "consultaId", c.nome AS "origemNome", v.config,
                p.id AS "painelId", p.nome AS "painelNome", p.atualizado_em AS "atualizadoEm", g.nome AS "grupoNome", s.nome AS "subgrupoNome"
           FROM painel_visuais v
           JOIN paineis p ON p.id = v.painel_id
           JOIN consultas_painel c ON c.id = v.consulta_id
           LEFT JOIN menu_subgrupos s ON s.id = p.menu_subgrupo_id
           LEFT JOIN menu_grupos g ON g.id = COALESCE(s.menu_grupo_id, p.menu_grupo_id)`,
      ),
      query(
        `SELECT a.id AS "analiseId", a.nome AS "analiseNome", a.usuario_id AS "donoId", a.atualizado_em AS "atualizadoEm", u.nome AS "donoNome", x.o AS ordem,
                x.v->>'tipo' AS tipo, x.v->>'titulo' AS titulo, (x.v->>'cuboId')::int AS "cuboId", k.nome AS "origemNome", x.v->'config' AS config
           FROM analises a
           JOIN usuarios u ON u.id = a.usuario_id,
                jsonb_array_elements(a.visuais) WITH ORDINALITY AS x(v, o)
           LEFT JOIN cubos k ON k.id = (x.v->>'cuboId')::int`,
      ),
      usosDosObjetos(),
    ]);
    const nomes = new Map(objetos.map((o) => [o.id, o.titulo]));
    const lista = [
      ...objetos.map((o) => {
        const u = usos.get(o.id) ?? [];
        return {
          chave: `o${o.id}`,
          fonte: 'biblioteca' as const,
          id: o.id,
          tipo: o.tipo,
          titulo: o.titulo,
          consultaId: o.consultaId,
          cuboId: o.cuboId,
          origemNome: o.origemNome,
          situacao: u.length ? ('drill' as const) : ('sem_uso' as const),
          usos: textosDosUsos(u, nomes),
          origem: o.origem,
          donoNome: o.cuboId ? o.donoNome : null,
          texto: o.tipo === 'texto' ? String(o.config?.texto ?? '') : '',
          drills: Array.isArray(o.config?.drills) ? o.config.drills.length : 0,
          atualizadoEm: o.atualizadoEm,
          atualizadoPor: o.atualizadoPor,
        };
      }),
      ...visuais.map((v) => ({
        chave: `v${v.id}`,
        fonte: 'painel' as const,
        id: v.id,
        tipo: v.tipo,
        titulo: v.titulo,
        consultaId: v.consultaId,
        cuboId: null,
        origemNome: v.origemNome,
        situacao: 'painel' as const,
        painelId: v.painelId,
        usos: [`Painel ${[v.grupoNome, v.subgrupoNome, v.painelNome].filter(Boolean).join(' › ')}`],
        origem: null,
        donoNome: null,
        texto: v.tipo === 'texto' ? String(v.config?.texto ?? '') : '',
        drills: Array.isArray(v.config?.drills) ? v.config.drills.length : 0,
        atualizadoEm: v.atualizadoEm,
        atualizadoPor: null,
      })),
      ...deAnalises.map((v) => ({
        chave: `a${v.analiseId}-${v.ordem}`,
        fonte: 'analise' as const,
        id: v.analiseId,
        tipo: v.tipo,
        titulo: v.titulo,
        consultaId: null,
        cuboId: v.cuboId,
        origemNome: v.tipo === 'imagem' || v.tipo === 'texto' ? null : v.origemNome,
        situacao: 'analise' as const,
        analiseId: v.analiseId,
        donoId: v.donoId,
        usos: [`Análise ${v.analiseNome} (de ${v.donoNome})`],
        origem: null,
        donoNome: v.donoNome,
        texto: v.tipo === 'texto' ? String(v.config?.texto ?? '') : '',
        drills: Array.isArray(v.config?.drills) ? v.config.drills.length : 0,
        atualizadoEm: v.atualizadoEm,
        atualizadoPor: null,
      })),
    ];
    const tira = (x: string) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const termo = tira(d.busca);
    return lista
      .filter((o) => !d.tipo || o.tipo === d.tipo)
      .filter((o) => !d.consultaId || o.consultaId === d.consultaId)
      .filter((o) => !d.cuboId || o.cuboId === d.cuboId)
      .filter((o) => !d.situacao || o.situacao === d.situacao)
      .filter((o) => !d.fonte || o.fonte === d.fonte)
      .filter((o) => !termo || [o.titulo, o.origemNome ?? '', o.texto, o.donoNome ?? '', ...o.usos].some((x) => tira(x ?? '').includes(termo)))
      .sort((a, b) => (a.titulo ?? '').localeCompare(b.titulo ?? '', 'pt-BR') || a.chave.localeCompare(b.chave))
      .map(({ texto: _t, ...o }) => o);
  });

  /** Resumo dos objetos (para nomes e origens das drills): Gestor/Dev veem todos; os outros, os próprios de análise */
  app.get('/resumo', async (request) => {
    const admin = ehAdmin(request.user.perfil);
    const { rows } = await query(
      `SELECT id, tipo, titulo, consulta_id AS "consultaId", cubo_id AS "cuboId" FROM objetos
        WHERE $1::boolean OR (cubo_id IS NOT NULL AND criado_por = $2) ORDER BY LOWER(titulo)`,
      [admin, request.user.sub],
    );
    return rows;
  });

  app.get('/:id', async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    if (!(await objetoPermitido(id, request.user))) return reply.code(404).send({ erro: 'Objeto não encontrado.' });
    const { rows } = await query(
      `SELECT o.id, o.tipo, o.titulo, o.consulta_id AS "consultaId", o.cubo_id AS "cuboId", o.config, o.origem, o.atualizado_em AS "atualizadoEm" FROM objetos o WHERE o.id = $1`,
      [id],
    );
    const usos = (await usosDosObjetos([id])).get(id) ?? [];
    return { ...rows[0], usos: usos.length };
  });

  const conferir = async (perfil: string, usuarioId: number, d: z.infer<typeof objetoSchema>) =>
    d.cuboId ? conferirObjetoCubo(perfil, usuarioId, d as typeof d & { cuboId: number }) : conferirObjetoConsulta(perfil, d);

  /** Criar: Gestor e Desenvolvedor criam qualquer objeto; os outros, objetos de análise (cubos liberados) */
  app.post('/', async (request, reply) => {
    const d = validar(
      objetoSchema.and(z.object({ origem: z.string().trim().max(200).nullable().default(null), reaproveitar: z.boolean().default(false) })),
      request.body,
      reply,
    );
    if (!d) return;
    if (!d.cuboId && !ehAdmin(request.user.perfil)) return reply.code(403).send({ erro: 'Só Gestores e Desenvolvedores criam objetos de painel.' });
    const r = await conferir(request.user.perfil, request.user.sub, d);
    if ('erro' in r) return reply.code(r.status!).send({ erro: r.erro });
    await copiasParaObjetos({ query }, r.config, request.user.sub, `Drill do objeto ${d.titulo}`);
    // Visual escolhido como drill: se um objeto igual já existe, usa o mesmo (sem criar cópia)
    if (d.reaproveitar) {
      const igual = await objetoIgual({ query }, { ...d, config: r.config }, request.user.sub);
      if (igual) return reply.code(200).send({ id: igual, reaproveitado: true });
    }
    const { rows } = await query(
      `INSERT INTO objetos (tipo, titulo, consulta_id, cubo_id, config, origem, criado_por, atualizado_por) VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
      [d.tipo, d.titulo, d.consultaId, d.cuboId, JSON.stringify(r.config), d.origem, request.user.sub],
    );
    await registrarAuditoria({ usuarioId: request.user.sub, acao: 'objeto_criado', entidade: 'objetos', detalhes: { id: rows[0].id, titulo: d.titulo }, ip: request.ip });
    return reply.code(201).send({ id: rows[0].id });
  });

  app.put('/:id', async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const d = validar(objetoSchema, request.body, reply);
    if (!d) return;
    const atual = await objetoPermitido(id, request.user);
    if (!atual) return reply.code(404).send({ erro: 'Objeto não encontrado.' });
    // Objeto de análise continua de análise (e de painel continua de painel)
    if (!!atual.cubo_id !== !!d.cuboId) return reply.code(400).send({ erro: 'O objeto não pode trocar de consulta para cubo (nem o contrário).' });
    const r = await conferir(request.user.perfil, request.user.sub, d);
    if ('erro' in r) return reply.code(r.status!).send({ erro: r.erro });
    await copiasParaObjetos({ query }, r.config, request.user.sub, `Drill do objeto ${d.titulo}`);
    await query(
      `UPDATE objetos SET tipo = $2, titulo = $3, consulta_id = $4, cubo_id = $5, config = $6, atualizado_por = $7, atualizado_em = NOW() WHERE id = $1`,
      [id, d.tipo, d.titulo, d.consultaId, d.cuboId, JSON.stringify(r.config), request.user.sub],
    );
    await registrarAuditoria({ usuarioId: request.user.sub, acao: 'objeto_alterado', entidade: 'objetos', detalhes: { id, titulo: d.titulo }, ip: request.ip });
    return { id };
  });

  /** Excluir de vez: só objetos sem uso (os usados em drills precisam sair das drills antes) */
  app.delete('/:id', async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    if (!(await objetoPermitido(id, request.user))) return reply.code(404).send({ erro: 'Objeto não encontrado.' });
    const usos = ((await usosDosObjetos([id])).get(id) ?? []).filter((u) => u.objetoId !== id);
    if (usos.length) {
      const onde = usos.slice(0, 5).map((u) => (u.de === 'objeto' ? `objeto "${u.titulo}"` : `"${u.titulo}" (${u.de === 'painel' ? 'painel' : 'análise'} ${u.localNome})`));
      return reply.code(409).send({ erro: `Este objeto é drill de ${onde.join(', ')}${usos.length > 5 ? ' e outros' : ''}. Tire-o dessas drills antes de excluir.` });
    }
    const { rows } = await query('DELETE FROM objetos WHERE id = $1 RETURNING titulo', [id]);
    await registrarAuditoria({ usuarioId: request.user.sub, acao: 'objeto_excluido', entidade: 'objetos', detalhes: { id, titulo: rows[0]?.titulo }, ip: request.ip });
    return reply.code(204).send();
  });
}
