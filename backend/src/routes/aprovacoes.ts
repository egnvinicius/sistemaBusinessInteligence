import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, query } from '../db/pool.js';
import { autenticado, somenteAdmin } from '../lib/auth.js';
import { registrarAuditoria } from '../lib/auditoria.js';
import { lerId, listaIds, validar } from '../lib/http.js';
import { notificar } from '../lib/notificacoes.js';

/* =========================================================
   Aprovações (Administração › Aprovações)

   Painéis que usuários publicaram a partir das análises ficam
   pendentes: só quem publicou vê até um Gestor ou Desenvolvedor
   aprovar (com o acesso do local do menu ou só de alguns grupos)
   ou reprovar (com o motivo).
   ========================================================= */

/** Local do menu por extenso: Grupo › Subgrupo › … (ou só o grupo, na raiz) */
const SQL_LOCAL = `
  WITH RECURSIVE acima AS (
    SELECT s.id AS origem, s.id, s.subgrupo_pai_id, s.menu_grupo_id, s.nome::text AS caminho FROM menu_subgrupos s
    UNION ALL
    SELECT a.origem, s.id, s.subgrupo_pai_id, s.menu_grupo_id, s.nome || ' › ' || a.caminho
      FROM menu_subgrupos s JOIN acima a ON s.id = a.subgrupo_pai_id
  )
  SELECT origem, menu_grupo_id, caminho FROM acima WHERE subgrupo_pai_id IS NULL`;

export async function rotasAprovacoes(app: FastifyInstance) {
  app.addHook('preHandler', autenticado);
  app.addHook('preHandler', somenteAdmin);

  /** Painéis pendentes (ou os decididos recentemente, com ?situacao=decididos) */
  app.get('/', async (request, reply) => {
    const d = validar(z.object({ situacao: z.enum(['pendentes', 'decididos']).default('pendentes') }), request.query, reply);
    if (!d) return;
    const { rows } = await query(
      `WITH locais AS (${SQL_LOCAL})
       SELECT p.id, p.nome, p.descricao, p.visibilidade, p.aprovacao, p.aprovacao_motivo AS motivo,
              p.publicado_em AS "publicadoEm", p.aprovacao_em AS "decididoEm", ap.nome AS "decididoPor",
              p.analise_id AS "analiseId", a.nome AS "analiseNome", u.id AS "donoId", u.nome AS "donoNome",
              g.nome AS "grupoNome", l.caminho AS "subgrupoCaminho", p.menu_subgrupo_id IS NULL AS raiz,
              COALESCE(array_agg(pp.grupo_usuario_id ORDER BY pp.grupo_usuario_id) FILTER (WHERE pp.grupo_usuario_id IS NOT NULL), '{}') AS grupos
         FROM paineis p
         LEFT JOIN analises a ON a.id = p.analise_id
         LEFT JOIN usuarios u ON u.id = p.dono_id
         LEFT JOIN usuarios ap ON ap.id = p.aprovacao_por
         LEFT JOIN locais l ON l.origem = p.menu_subgrupo_id
         LEFT JOIN menu_grupos g ON g.id = COALESCE(l.menu_grupo_id, p.menu_grupo_id)
         LEFT JOIN painel_permissao pp ON pp.painel_id = p.id
        WHERE ${d.situacao === 'pendentes' ? "p.aprovacao = 'pendente'" : "p.aprovacao <> 'pendente' AND p.aprovacao_em IS NOT NULL AND p.aprovacao_em > NOW() - INTERVAL '60 days'"}
        GROUP BY p.id, a.nome, u.id, u.nome, ap.nome, g.nome, l.caminho
        ORDER BY ${d.situacao === 'pendentes' ? 'p.publicado_em NULLS LAST, p.id' : 'p.aprovacao_em DESC'}
        LIMIT 200`,
    );
    return rows.map((r) => ({ ...r, local: r.raiz ? `${r.grupoNome} (raiz)` : [r.grupoNome, r.subgrupoCaminho].filter(Boolean).join(' › ') }));
  });

  /** Quantos painéis esperam aprovação (para o menu) */
  app.get('/contagem', async () => {
    const { rows } = await query(`SELECT COUNT(*)::int AS n FROM paineis WHERE aprovacao = 'pendente'`);
    return { pendentes: rows[0].n };
  });

  /**
   * Aprovar: o painel passa a aparecer para os outros usuários.
   * acesso "local" = todos que acessam o local do menu; "grupos" = só os grupos escolhidos.
   */
  app.post('/:id/aprovar', async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const d = validar(
      z
        .object({ acesso: z.enum(['local', 'grupos']), grupos: listaIds })
        .refine((x) => x.acesso === 'local' || x.grupos.length > 0, 'Escolha pelo menos um grupo de acesso.'),
      request.body,
      reply,
    );
    if (!d) return;
    const client = await pool.connect();
    let painel: { nome: string; dono_id: number | null } | undefined;
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `UPDATE paineis SET aprovacao = 'aprovado', aprovacao_por = $2, aprovacao_em = NOW(), aprovacao_motivo = NULL,
                visibilidade = $3, atualizado_em = NOW()
          WHERE id = $1 AND aprovacao = 'pendente' RETURNING nome, dono_id`,
        [id, request.user.sub, d.acesso === 'local' ? 'subgrupo' : 'grupos'],
      );
      painel = rows[0];
      if (!painel) {
        await client.query('ROLLBACK');
        return reply.code(404).send({ erro: 'Este painel não está mais pendente. Atualize a lista.' });
      }
      await client.query('DELETE FROM painel_permissao WHERE painel_id = $1', [id]);
      if (d.acesso === 'grupos') {
        await client.query(
          'INSERT INTO painel_permissao (painel_id, grupo_usuario_id) SELECT $1, g.id FROM grupos_usuarios g WHERE g.id = ANY($2::int[])',
          [id, d.grupos],
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    if (painel.dono_id && painel.dono_id !== request.user.sub) {
      await notificar([painel.dono_id], {
        tipo: 'aprovado',
        titulo: `Painel aprovado: ${painel.nome}`,
        mensagem: d.acesso === 'local' ? 'Quem tem acesso ao local do menu já vê o painel.' : 'Os grupos de acesso escolhidos na aprovação já veem o painel.',
        link: `/painel/${id}`,
        criadoPor: request.user.sub,
      });
    }
    await registrarAuditoria({ usuarioId: request.user.sub, acao: 'painel_aprovado', entidade: 'paineis', detalhes: { id, acesso: d.acesso, grupos: d.grupos }, ip: request.ip });
    return { ok: true };
  });

  /** Reprovar: o painel continua só para quem publicou, com o motivo */
  app.post('/:id/reprovar', async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const d = validar(z.object({ motivo: z.string().trim().min(1, 'Explique o motivo para quem publicou.').max(500) }), request.body, reply);
    if (!d) return;
    const { rows } = await query(
      `UPDATE paineis SET aprovacao = 'reprovado', aprovacao_por = $2, aprovacao_em = NOW(), aprovacao_motivo = $3, atualizado_em = NOW()
        WHERE id = $1 AND aprovacao = 'pendente' RETURNING nome, dono_id, analise_id`,
      [id, request.user.sub, d.motivo],
    );
    if (!rows[0]) return reply.code(404).send({ erro: 'Este painel não está mais pendente. Atualize a lista.' });
    if (rows[0].dono_id && rows[0].dono_id !== request.user.sub) {
      await notificar([rows[0].dono_id], {
        tipo: 'reprovado',
        titulo: `Painel não aprovado: ${rows[0].nome}`,
        mensagem: `Motivo: ${d.motivo} O painel continua visível só para você; ajuste a análise e publique de novo para pedir outra aprovação.`,
        link: rows[0].analise_id ? `/analises/${rows[0].analise_id}` : `/painel/${id}`,
        criadoPor: request.user.sub,
      });
    }
    await registrarAuditoria({ usuarioId: request.user.sub, acao: 'painel_reprovado', entidade: 'paineis', detalhes: { id, motivo: d.motivo }, ip: request.ip });
    return { ok: true };
  });
}

/* =========================================================
   Notificações do usuário (sino no topo)
   ========================================================= */

const avisoSchema = z.object({
  titulo: z.string().trim().min(1, 'Dê um título ao aviso.').max(160),
  /** Markdown (títulos, listas, negrito, links…) para textos longos */
  mensagem: z.string().trim().max(20000, 'A mensagem pode ter até 20.000 caracteres.').nullable().default(null).transform((v) => v || null),
  /** Caminho dentro da ferramenta, começando por / */
  link: z
    .string()
    .trim()
    .max(300)
    .regex(/^\/(?!\/)[^\s]*$/, 'O link precisa ser um caminho da ferramenta, começando por "/".')
    .nullable()
    .default(null)
    .or(z.literal('').transform(() => null)),
  para: z.enum(['todos', 'perfil', 'grupo']),
  perfil: z.enum(['usuario', 'gestor', 'desenvolvedor']).optional(),
  grupoId: z.number().int().positive().optional(),
});

export async function rotasNotificacoes(app: FastifyInstance) {
  app.addHook('preHandler', autenticado);

  app.get('/', async (request) => {
    const [{ rows: itens }, { rows: n }] = await Promise.all([
      query(
        `SELECT n.id, n.tipo, n.titulo, n.mensagem, n.formato, n.link, n.lida_em IS NOT NULL AS lida, n.criado_em AS "criadoEm", u.nome AS "criadoPor"
           FROM notificacoes n LEFT JOIN usuarios u ON u.id = n.criado_por
          WHERE n.usuario_id = $1 ORDER BY n.criado_em DESC, n.id DESC LIMIT 40`,
        [request.user.sub],
      ),
      query('SELECT COUNT(*)::int AS n FROM notificacoes WHERE usuario_id = $1 AND lida_em IS NULL', [request.user.sub]),
    ]);
    return { itens, naoLidas: n[0].n };
  });

  app.get('/contagem', async (request) => {
    const { rows } = await query('SELECT COUNT(*)::int AS n FROM notificacoes WHERE usuario_id = $1 AND lida_em IS NULL', [request.user.sub]);
    return { naoLidas: rows[0].n };
  });

  app.post('/:id/lida', async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    await query('UPDATE notificacoes SET lida_em = COALESCE(lida_em, NOW()) WHERE id = $1 AND usuario_id = $2', [id, request.user.sub]);
    return { ok: true };
  });

  app.post('/lidas', async (request) => {
    await query('UPDATE notificacoes SET lida_em = NOW() WHERE usuario_id = $1 AND lida_em IS NULL', [request.user.sub]);
    return { ok: true };
  });

  app.delete('/:id', async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    await query('DELETE FROM notificacoes WHERE id = $1 AND usuario_id = $2', [id, request.user.sub]);
    return reply.code(204).send();
  });

  /** Aviso para todos, um perfil ou um grupo de acesso (Gestor e Desenvolvedor) */
  app.post('/avisos', { preHandler: somenteAdmin }, async (request, reply) => {
    const d = validar(avisoSchema, request.body, reply);
    if (!d) return;
    if (d.para === 'perfil' && !d.perfil) return reply.code(400).send({ erro: 'Escolha o perfil.' });
    if (d.para === 'grupo' && !d.grupoId) return reply.code(400).send({ erro: 'Escolha o grupo de acesso.' });
    const { rows } = await query(
      d.para === 'todos'
        ? 'SELECT id FROM usuarios WHERE ativo'
        : d.para === 'perfil'
          ? 'SELECT id FROM usuarios WHERE ativo AND perfil = $1'
          : 'SELECT u.id FROM usuarios u JOIN usuario_grupo ug ON ug.usuario_id = u.id WHERE u.ativo AND ug.grupo_usuario_id = $1',
      d.para === 'todos' ? [] : [d.para === 'perfil' ? d.perfil : d.grupoId],
    );
    const enviados = await notificar(
      rows.map((r) => r.id),
      { tipo: 'aviso', titulo: d.titulo, mensagem: d.mensagem, link: d.link, criadoPor: request.user.sub, formato: 'markdown' },
    );
    await registrarAuditoria({ usuarioId: request.user.sub, acao: 'aviso_enviado', entidade: 'notificacoes', detalhes: { titulo: d.titulo, para: d.para, enviados }, ip: request.ip });
    return { enviados };
  });
}
