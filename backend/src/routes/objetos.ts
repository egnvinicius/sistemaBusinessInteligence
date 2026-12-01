import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { somenteAdmin } from '../lib/auth.js';
import { registrarAuditoria } from '../lib/auditoria.js';
import { lerId, validar } from '../lib/http.js';
import { conferirColunas, visualSchema, type Visual } from '../paineis/visuais.js';
import { conferirDrills, conferirExpressoes, copiasParaObjetos } from './paineis.js';

/* =========================================================
   Biblioteca de objetos dos painéis (Construção de painéis › Objetos)

   Lista os visuais dos painéis e os objetos guardados fora deles
   (drills e visuais tirados dos painéis), com a situação de cada um.
   Os objetos da biblioteca são criados, alterados e excluídos aqui;
   os visuais dos painéis continuam sendo alterados no montador.
   ========================================================= */

const objetoSchema = z.object({
  tipo: z.enum(['kpi', 'barra', 'linha', 'pizza', 'tabela', 'imagem', 'texto']),
  titulo: z.string().trim().min(1, 'Dê um título ao objeto.').max(120),
  consultaId: z.number().int().positive(),
  config: z.record(z.string(), z.unknown()).default({}),
});

const listaSchema = z.object({
  busca: z.string().trim().max(120).default(''),
  tipo: z.enum(['kpi', 'barra', 'linha', 'pizza', 'tabela', 'imagem', 'texto']).optional(),
  consultaId: z.coerce.number().int().positive().optional(),
  situacao: z.enum(['painel', 'drill', 'sem_uso']).optional(),
  /** Só os da biblioteca (sem os visuais dos painéis) */
  fonte: z.enum(['biblioteca', 'painel']).optional(),
});

/** Quem usa cada objeto: visuais de painel (drill direta) e outros objetos (drill de drill) */
async function usosDosObjetos(ids?: number[]) {
  const { rows } = await query(
    `SELECT (r #>> '{}')::int AS objeto_id, 'painel' AS de, v.titulo, p.id AS painel_id, p.nome AS painel_nome, NULL::int AS objeto_de
       FROM painel_visuais v JOIN paineis p ON p.id = v.painel_id, jsonb_path_query(v.config, 'strict $.**.objetoId') r
     UNION ALL
     SELECT (r #>> '{}')::int, 'objeto', o.titulo, NULL, NULL, o.id
       FROM objetos o, jsonb_path_query(o.config, 'strict $.**.objetoId') r`,
  );
  const usos = new Map<number, { de: 'painel' | 'objeto'; titulo: string; painelId: number | null; painelNome: string | null; objetoId: number | null }[]>();
  for (const r of rows) {
    if (ids && !ids.includes(r.objeto_id)) continue;
    const lista = usos.get(r.objeto_id) ?? [];
    if (!lista.some((u) => u.de === r.de && u.titulo === r.titulo && u.painelId === r.painel_id && u.objetoId === r.objeto_de)) {
      lista.push({ de: r.de, titulo: r.titulo, painelId: r.painel_id, painelNome: r.painel_nome, objetoId: r.objeto_de });
    }
    usos.set(r.objeto_id, lista);
  }
  return usos;
}

/** Confere tipo, colunas, exec= e drills de um objeto antes de gravar */
async function conferirObjeto(perfil: string, d: z.infer<typeof objetoSchema>) {
  const v = visualSchema.safeParse({ ...d, layout: { x: 0, y: 0, w: 12, h: 8 } });
  if (!v.success) return { status: 400, erro: v.error.issues[0].message };
  const { rows } = await query('SELECT colunas FROM consultas_painel WHERE id = $1', [d.consultaId]);
  if (!rows[0]) return { status: 400, erro: 'Consulta não encontrada.' };
  const problema = conferirColunas(v.data as Visual, rows[0].colunas);
  if (problema) return { status: 400, erro: problema };
  // exec= só do Desenvolvedor: o Gestor mantém as que o objeto já tinha (ou copia as de outro lugar)
  const semPermissao = await conferirExpressoes(perfil, null, [v.data.config]);
  if (semPermissao) return { status: 403, erro: semPermissao };
  const problemaDrill = await conferirDrills(perfil, [{ titulo: d.titulo, consultaId: d.consultaId, config: v.data.config }]);
  if (problemaDrill) return problemaDrill;
  return { config: v.data.config };
}

export async function rotasObjetos(app: FastifyInstance) {
  app.addHook('preHandler', somenteAdmin);

  /** Todos os objetos: da biblioteca e dos painéis, com a situação de cada um */
  app.get('/', async (request, reply) => {
    const d = validar(listaSchema, request.query, reply);
    if (!d) return;
    const [{ rows: objetos }, { rows: visuais }, usos] = await Promise.all([
      query(
        `SELECT o.id, o.tipo, o.titulo, o.consulta_id AS "consultaId", c.nome AS "consultaNome", o.config, o.origem,
                o.atualizado_em AS "atualizadoEm", u.nome AS "atualizadoPor"
           FROM objetos o JOIN consultas_painel c ON c.id = o.consulta_id LEFT JOIN usuarios u ON u.id = o.atualizado_por`,
      ),
      query(
        `SELECT v.id, v.tipo, v.titulo, v.consulta_id AS "consultaId", c.nome AS "consultaNome", v.config,
                p.id AS "painelId", p.nome AS "painelNome", p.atualizado_em AS "atualizadoEm", g.nome AS "grupoNome", s.nome AS "subgrupoNome"
           FROM painel_visuais v
           JOIN paineis p ON p.id = v.painel_id
           JOIN consultas_painel c ON c.id = v.consulta_id
           LEFT JOIN menu_subgrupos s ON s.id = p.menu_subgrupo_id
           LEFT JOIN menu_grupos g ON g.id = COALESCE(s.menu_grupo_id, p.menu_grupo_id)`,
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
          consultaNome: o.consultaNome,
          situacao: u.length ? ('drill' as const) : ('sem_uso' as const),
          usos: u.map((x) => (x.de === 'painel' ? `Drill de "${x.titulo}" no painel ${x.painelNome}` : `Drill do objeto "${nomes.get(x.objetoId!) ?? x.titulo}"`)),
          origem: o.origem,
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
        consultaNome: v.consultaNome,
        situacao: 'painel' as const,
        painelId: v.painelId,
        usos: [`Painel ${[v.grupoNome, v.subgrupoNome, v.painelNome].filter(Boolean).join(' › ')}`],
        origem: null,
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
      .filter((o) => !d.situacao || o.situacao === d.situacao)
      .filter((o) => !d.fonte || o.fonte === d.fonte)
      .filter((o) => !termo || [o.titulo, o.consultaNome, o.texto, ...o.usos].some((x) => tira(x ?? '').includes(termo)))
      .sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR') || a.chave.localeCompare(b.chave))
      .map(({ texto: _t, ...o }) => o);
  });

  app.get('/:id', async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const { rows } = await query(
      `SELECT o.id, o.tipo, o.titulo, o.consulta_id AS "consultaId", o.config, o.origem, o.atualizado_em AS "atualizadoEm" FROM objetos o WHERE o.id = $1`,
      [id],
    );
    if (!rows[0]) return reply.code(404).send({ erro: 'Objeto não encontrado.' });
    const usos = (await usosDosObjetos([id])).get(id) ?? [];
    return { ...rows[0], usos: usos.length };
  });

  app.post('/', async (request, reply) => {
    const d = validar(objetoSchema.extend({ origem: z.string().trim().max(200).nullable().default(null) }), request.body, reply);
    if (!d) return;
    const r = await conferirObjeto(request.user.perfil, d);
    if ('erro' in r) return reply.code(r.status!).send({ erro: r.erro });
    await copiasParaObjetos({ query }, r.config, request.user.sub, `Drill do objeto ${d.titulo}`);
    const { rows } = await query(
      `INSERT INTO objetos (tipo, titulo, consulta_id, config, origem, criado_por, atualizado_por) VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
      [d.tipo, d.titulo, d.consultaId, JSON.stringify(r.config), d.origem, request.user.sub],
    );
    await registrarAuditoria({ usuarioId: request.user.sub, acao: 'objeto_criado', entidade: 'objetos', detalhes: { id: rows[0].id, titulo: d.titulo }, ip: request.ip });
    return reply.code(201).send({ id: rows[0].id });
  });

  app.put('/:id', async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const d = validar(objetoSchema, request.body, reply);
    if (!d) return;
    const r = await conferirObjeto(request.user.perfil, d);
    if ('erro' in r) return reply.code(r.status!).send({ erro: r.erro });
    await copiasParaObjetos({ query }, r.config, request.user.sub, `Drill do objeto ${d.titulo}`);
    const { rowCount } = await query(
      `UPDATE objetos SET tipo = $2, titulo = $3, consulta_id = $4, config = $5, atualizado_por = $6, atualizado_em = NOW() WHERE id = $1`,
      [id, d.tipo, d.titulo, d.consultaId, JSON.stringify(r.config), request.user.sub],
    );
    if (!rowCount) return reply.code(404).send({ erro: 'Objeto não encontrado.' });
    await registrarAuditoria({ usuarioId: request.user.sub, acao: 'objeto_alterado', entidade: 'objetos', detalhes: { id, titulo: d.titulo }, ip: request.ip });
    return { id };
  });

  /** Excluir: só objetos sem uso (os usados em drills precisam sair das drills antes) */
  app.delete('/:id', async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const usos = ((await usosDosObjetos([id])).get(id) ?? []).filter((u) => u.objetoId !== id);
    if (usos.length) {
      const onde = usos.slice(0, 5).map((u) => (u.de === 'painel' ? `"${u.titulo}" (painel ${u.painelNome})` : `objeto "${u.titulo}"`));
      return reply.code(409).send({ erro: `Este objeto é drill de ${onde.join(', ')}${usos.length > 5 ? ' e outros' : ''}. Tire-o dessas drills antes de excluir.` });
    }
    const { rows } = await query('DELETE FROM objetos WHERE id = $1 RETURNING titulo', [id]);
    if (!rows[0]) return reply.code(404).send({ erro: 'Objeto não encontrado.' });
    await registrarAuditoria({ usuarioId: request.user.sub, acao: 'objeto_excluido', entidade: 'objetos', detalhes: { id, titulo: rows[0].titulo }, ip: request.ip });
    return reply.code(204).send();
  });
}
