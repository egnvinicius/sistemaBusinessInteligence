import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, query } from '../db/pool.js';
import { autenticado, somenteAdmin } from '../lib/auth.js';
import { registrarAuditoria } from '../lib/auditoria.js';
import { lerId, validar } from '../lib/http.js';
import { executarConsulta } from '../paineis/consultas.js';
import { carregarFiltros, opcoesDoFiltro, valorPadrao, valoresParaParametros, type Filtro } from '../paineis/filtros.js';
import { calcularVisual, conferirColunas, visualSchema, type Visual, dadosSemConsulta, semConsulta, calculadaSchema } from '../paineis/visuais.js';
import { analisarFormula, escreverFormula, prepararCalculadas } from '../paineis/formulas.js';
import { parametrosUsados } from '../lib/sqlParametros.js';
import { parametrosDoFiltro } from '../paineis/filtros.js';
import { filtroResposta } from './catalogoPaineis.js';
import { aplicarExpressoes, avaliarExpressoes, ehExpressao, expressoesDoConfig, problemaNaExpressao } from '../paineis/expressoes.js';
import { filtrarPorConds, type Cond } from '../paineis/condicoes.js';
import { acharDrill, AVISO_SEM_LIGACAO, comFiltrosLevados, condicoesDaDrill, filtrosLevados, nomesDosLevados, type ColunaInfo, type FiltroVisualDrill, ligacoesNovas, pedidoDrillSchema, tituloDaDrill, type DestinoDrill, type PedidoDrill } from '../paineis/drills.js';
import type { Drill } from '../paineis/visuais.js';

/**
 * exec= é SQL: só o Desenvolvedor cria ou altera. O Gestor pode mexer no resto do painel
 * mantendo as expressões que já estavam salvas.
 */
export async function conferirExpressoes(perfil: string, painelId: number | null, configs: any[]): Promise<string | null> {
  const novas = new Set(configs.flatMap((c) => expressoesDoConfig(c)));
  for (const e of novas) {
    const p = problemaNaExpressao(`exec=${e}`);
    if (p) return p;
  }
  if (perfil === 'desenvolvedor' || !novas.size) return null;
  const { rows } = painelId ? await query('SELECT config FROM painel_visuais WHERE painel_id = $1', [painelId]) : { rows: [] as any[] };
  const salvas = new Set(rows.flatMap((r: any) => expressoesDoConfig(r.config)));
  let nova = [...novas].find((e) => !salvas.has(e));
  if (nova) {
    // Visual incluído de outro painel: a expressão já foi escrita por um Desenvolvedor e vem sem mudança
    for (const c of await configsSalvos('%exec=%')) for (const e of expressoesDoConfig(c)) salvas.add(e);
    nova = [...novas].find((e) => !salvas.has(e));
  }
  return nova ? 'Valores com exec= são expressões SQL: só um Desenvolvedor pode criá-los ou alterá-los.' : null;
}
import { SQL_VISIVEIS, usuarioAtivo } from './menu.js';
import { carregarAnalise, dadosDaAnaliseSalva, definicaoDaAnaliseSalva, drillDaAnalise } from './analises.js';

/* =========================================================
   Painéis: definição, dados (com filtros) e montagem
   ========================================================= */

const dadosSchema = z.object({ filtros: z.record(z.string(), z.unknown()).default({}) });

const corFundo = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Cor inválida.').nullable().default(null);

const montagemSchema = z.object({
  fundoClaro: corFundo,
  fundoEscuro: corFundo,
  filtros: z.array(z.number().int().positive()).max(12, 'Use no máximo 12 filtros por painel.').default([]),
  visuais: z.array(visualSchema).max(40, 'Use no máximo 40 visuais por painel.'),
  /** Ids dos visuais salvos que continuam no painel; os outros vão para a biblioteca como "sem uso" */
  mantidos: z.array(z.number().int().positive()).max(200).optional(),
  /** Ids salvos tirados com "Excluir permanentemente": não vão para a biblioteca */
  descartados: z.array(z.number().int().positive()).max(200).default([]),
  /** Visuais ainda não salvos tirados com "Somente visual": vão para a biblioteca */
  arquivar: z.array(visualSchema).max(40).default([]),
});

const previaSchema = z.object({
  visual: visualSchema,
  /** Filtros do painel: a prévia usa os valores iniciais deles. */
  filtrosIds: z.array(z.number().int().positive()).max(12).default([]),
  painelId: z.number().int().positive().nullable().default(null),
});

/** Painel visível para o usuário logado (mesma regra do menu). */
async function painelVisivel(usuarioId: number, painelId: number) {
  const u = await usuarioAtivo(usuarioId);
  if (!u) return null;
  const { rows } = await query(`${SQL_VISIVEIS} AND p.id = $3`, [usuarioId, u.veTudo, painelId]);
  return rows[0] ?? null;
}

export async function filtrosDoPainel(painelId: number): Promise<Filtro[]> {
  const { rows } = await query<Filtro>(
    `SELECT f.* FROM painel_filtros pf JOIN filtros f ON f.id = pf.filtro_id WHERE pf.painel_id = $1 ORDER BY pf.ordem, f.id`,
    [painelId],
  );
  return rows;
}

export async function visuaisDoPainel(painelId: number) {
  const { rows } = await query(
    `SELECT v.id, v.tipo, v.titulo, v.consulta_id, v.config, v.layout, c.sql, c.nome AS consulta_nome
       FROM painel_visuais v JOIN consultas_painel c ON c.id = v.consulta_id
      WHERE v.painel_id = $1
      ORDER BY (v.layout->>'y')::int, (v.layout->>'x')::int, v.id`,
    [painelId],
  );
  return rows;
}

/** Filtros com suas opções e valor inicial, prontos para a barra de filtros. */
export async function filtrosComOpcoes(filtros: Filtro[]) {
  return Promise.all(
    filtros.map(async (f) => {
      let opcoes = null;
      let erro = null;
      try {
        opcoes = await opcoesDoFiltro(f);
      } catch (e) {
        erro = `Não foi possível carregar as opções: ${(e as Error).message}`;
      }
      return {
        id: f.id,
        nome: f.nome,
        parametro: f.parametro,
        tipo: f.tipo,
        multiplo: f.multiplo,
        padrao: valorPadrao(f),
        opcoes,
        erro,
      };
    }),
  );
}

/**
 * Calcula os visuais com os filtros escolhidos. Cada consulta roda uma vez só,
 * mesmo que vários visuais a usem; o erro de um visual não derruba os outros.
 */
export async function calcular(
  visuais: { id: number | string; tipo: string; titulo: string; consulta_id: number; config: any; layout: any; sql: string; extras?: Cond[] }[],
  filtros: Filtro[],
  escolhidos: Record<string, unknown>,
) {
  const valores = valoresParaParametros(filtros, escolhidos);
  const porConsulta = new Map<number, ReturnType<typeof executarConsulta>>();
  return Promise.all(
    visuais.map(async (v) => {
      try {
        // Imagem: não roda a consulta
        if (semConsulta(v.tipo)) return { id: v.id, dados: dadosSemConsulta(v.tipo) };
        if (!porConsulta.has(v.consulta_id)) porConsulta.set(v.consulta_id, executarConsulta({ id: v.consulta_id, sql: v.sql }, valores));
        const r = await porConsulta.get(v.consulta_id)!;
        const exprs = expressoesDoConfig(v.config, false);
        const config = exprs.length ? aplicarExpressoes(v.config, await avaliarExpressoes(exprs)) : v.config;
        const visual = { tipo: v.tipo, titulo: v.titulo, consultaId: v.consulta_id, config, layout: v.layout } as Visual;
        const problema = conferirColunas(visual, r.colunas);
        if (problema) return { id: v.id, erro: problema };
        const linhas = v.extras?.length ? { ...r, linhas: filtrarPorConds(r.linhas, v.extras) } : r;
        return { id: v.id, dados: calcularVisual(visual, linhas), geradoEm: r.geradoEm };
      } catch (e) {
        return { id: v.id, erro: (e as Error).message };
      }
    }),
  );
}

/* ---------- Drills e objetos ---------- */

export interface ObjetoLinha {
  id: number;
  tipo: string;
  titulo: string;
  /** Objeto de painel (consulta) ou de análise (cubo) */
  consulta_id: number | null;
  cubo_id: number | null;
  criado_por: number | null;
  config: any;
}

export async function carregarObjetos(ids: number[]): Promise<Map<number, ObjetoLinha>> {
  if (!ids.length) return new Map();
  const { rows } = await query('SELECT id, tipo, titulo, consulta_id, cubo_id, criado_por, config FROM objetos WHERE id = ANY($1::int[])', [[...new Set(ids)]]);
  return new Map(rows.map((r) => [r.id, r as ObjetoLinha]));
}

/** O visual que uma drill de painel abre: o objeto da biblioteca ou a cópia antiga guardada na drill */
async function destinoNoPainel(d: Drill): Promise<DestinoDrill | null> {
  if (d.objetoId) {
    const o = (await carregarObjetos([d.objetoId])).get(d.objetoId);
    return o?.consulta_id ? { tipo: o.tipo, titulo: tituloDaDrill(d, o), fonte: o.consulta_id, config: o.config } : null;
  }
  if (d.visual?.consultaId) return { tipo: d.visual.tipo, titulo: tituloDaDrill(d), fonte: d.visual.consultaId, config: d.visual.config };
  return null;
}

/** Drills guardadas no próprio config (as dos objetos ficam no objeto), com a consulta de origem */
function drillsDoConfig(config: any, fonte: number, fn: (d: Drill, fonteOrigem: number) => void) {
  for (const d of (config?.drills ?? []) as Drill[]) {
    fn(d, fonte);
    if (d.visual?.consultaId) drillsDoConfig(d.visual.config, d.visual.consultaId, fn);
  }
}

/** Configs já salvos (visuais dos painéis e objetos), para conferir o que o Gestor só manteve ou copiou */
async function configsSalvos(filtroTexto: string) {
  const { rows } = await query(
    `SELECT config FROM painel_visuais WHERE config::text LIKE $1 UNION ALL SELECT config FROM objetos WHERE config::text LIKE $1`,
    [filtroTexto],
  );
  return rows.map((r) => r.config);
}

/**
 * Confere as drills: objeto existente (indicador, gráfico ou tabela), colunas e ligações.
 * Ligações manuais são só do Desenvolvedor; os outros perfis podem manter (ou copiar) as já salvas.
 * Completa o título das drills de objeto que vierem sem ele.
 */
export async function conferirDrills(perfil: string, visuais: { titulo: string; consultaId: number; config: any }[]): Promise<{ status: number; erro: string } | null> {
  const lista: { d: Drill; origem: number; de: string }[] = [];
  for (const v of visuais) drillsDoConfig(v.config, v.consultaId, (d, origem) => lista.push({ d, origem, de: v.titulo }));
  if (!lista.length) return null;
  const objetos = await carregarObjetos(lista.flatMap((x) => (x.d.objetoId ? [x.d.objetoId] : [])));
  const ids = [...new Set(lista.flatMap((x) => [x.origem, x.d.visual?.consultaId ?? 0, objetos.get(x.d.objetoId ?? 0)?.consulta_id ?? 0]).filter(Boolean))];
  const { rows } = await query('SELECT id, colunas FROM consultas_painel WHERE id = ANY($1::int[])', [ids]);
  const colunas = new Map<number, { nome: string; tipo: string }[]>(rows.map((r) => [r.id, r.colunas]));
  for (const { d, origem, de } of lista) {
    let cols: { nome: string; tipo: string }[] | undefined;
    if (d.objetoId) {
      const o = objetos.get(d.objetoId);
      if (!o) return { status: 400, erro: `"${de}": o objeto da drill "${tituloDaDrill(d)}" não existe mais. Escolha outro.` };
      if (!o.consulta_id) return { status: 400, erro: `"${de}": a drill "${o.titulo}" é um objeto de análise (cubo); nos painéis, use um objeto de consulta.` };
      if (semConsulta(o.tipo)) return { status: 400, erro: `"${de}": a drill precisa ser um indicador, gráfico ou tabela.` };
      if (!d.titulo) d.titulo = o.titulo;
      cols = colunas.get(o.consulta_id);
    } else {
      if (!d.visual?.consultaId) return { status: 400, erro: `"${de}": a drill "${tituloDaDrill(d)}" precisa de uma consulta.` };
      cols = colunas.get(d.visual.consultaId);
      if (!cols) return { status: 400, erro: `"${de}": a consulta da drill "${tituloDaDrill(d)}" não existe mais.` };
      const problema = conferirColunas({ ...d.visual, consultaId: d.visual.consultaId, layout: { x: 0, y: 0, w: 1, h: 1 } } as Visual, cols);
      if (problema) return { status: 400, erro: `Drill de "${de}": ${problema}` };
    }
    for (const l of d.ligacoes) {
      if (!colunas.get(origem)?.some((c) => c.nome === l.de)) return { status: 400, erro: `"${de}": a ligação da drill "${tituloDaDrill(d)}" usa a coluna "${l.de}", que não existe na origem.` };
      if (!cols?.some((c) => c.nome === l.para)) return { status: 400, erro: `"${de}": a ligação da drill "${tituloDaDrill(d)}" usa a coluna "${l.para}", que não existe na drill.` };
    }
  }
  if (perfil !== 'desenvolvedor' && lista.some((x) => x.d.ligacoes.length)) {
    if (ligacoesNovas(visuais.map((v) => v.config), await configsSalvos('%"ligacoes": [{%'))) {
      return { status: 403, erro: 'Ligações manuais de drill só podem ser criadas ou alteradas por um Desenvolvedor. Sem elas, a drill liga pelas colunas de mesmo nome e tipo.' };
    }
  }
  return null;
}

/**
 * Drills antigas (cópia do visual dentro da drill) viram objetos da biblioteca ao salvar,
 * e a drill passa a apontar para eles (de consulta nos painéis, de cubo nas análises).
 */
/**
 * Objeto da biblioteca igual a esta definição (mesmo tipo, título, fonte e configuração).
 * Os de cubo só valem se forem do mesmo dono. Serve para não criar cópias repetidas.
 */
export async function objetoIgual(
  client: { query: typeof query },
  v: { tipo: string; titulo: string; consultaId?: number | null; cuboId?: number | null; config: any },
  usuarioId: number,
): Promise<number | null> {
  const consulta = v.consultaId ?? null;
  const cubo = consulta ? null : (v.cuboId ?? null);
  const { rows } = await client.query(
    `SELECT id FROM objetos
      WHERE tipo = $1::varchar AND titulo = $2::varchar AND consulta_id IS NOT DISTINCT FROM $3::int AND cubo_id IS NOT DISTINCT FROM $4::int
        AND config = $5::jsonb AND ($4::int IS NULL OR criado_por = $6::int)
      ORDER BY id LIMIT 1`,
    [v.tipo, v.titulo, consulta, cubo, JSON.stringify(v.config ?? {}), usuarioId],
  );
  return rows[0]?.id ?? null;
}

export async function copiasParaObjetos(client: { query: typeof query }, config: any, usuarioId: number, origem: string) {
  for (const d of (config?.drills ?? []) as Drill[]) {
    const consulta = d.visual?.consultaId ?? null;
    const cubo = consulta ? null : (d.visual?.cuboId ?? null);
    if (!d.visual || (!consulta && !cubo)) continue;
    await copiasParaObjetos(client, d.visual.config, usuarioId, origem);
    // A mesma cópia em várias drills vira um objeto só
    const igual = await objetoIgual(client, { ...d.visual, consultaId: consulta, cuboId: cubo }, usuarioId);
    const id =
      igual ??
      (
        await client.query(
          `INSERT INTO objetos (tipo, titulo, consulta_id, cubo_id, config, origem, criado_por, atualizado_por) VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
          [d.visual.tipo, d.visual.titulo, consulta, cubo, JSON.stringify(d.visual.config), origem.slice(0, 200), usuarioId],
        )
      ).rows[0].id;
    d.objetoId = id;
    d.titulo = d.titulo || d.visual.titulo;
    delete d.visual;
  }
}

/**
 * Visuais tirados do painel (ou do painel excluído) ficam na biblioteca como "sem uso",
 * a não ser que um objeto igual já esteja lá.
 */
export async function arquivarVisuais(client: { query: typeof query }, painelId: number, mantidos: number[] | null, usuarioId: number, descartados: number[] = []) {
  await client.query(
    `INSERT INTO objetos (tipo, titulo, consulta_id, config, origem, criado_por, atualizado_por)
     SELECT v.tipo, v.titulo, v.consulta_id, v.config, left('Painel ' || p.nome, 200), $3, $3
       FROM painel_visuais v JOIN paineis p ON p.id = v.painel_id
      WHERE v.painel_id = $1 AND ($2::int[] IS NULL OR NOT (v.id = ANY($2::int[]))) AND NOT (v.id = ANY($4::int[]))
        AND NOT EXISTS (SELECT 1 FROM objetos o WHERE o.tipo = v.tipo AND o.titulo = v.titulo AND o.consulta_id = v.consulta_id AND o.config = v.config)
      ORDER BY v.id`,
    [painelId, mantidos, usuarioId, descartados],
  );
}

/**
 * Visual tirado da tela com "Somente visual" antes de ser salvo: entra direto na biblioteca
 * (de consulta ou de cubo), a não ser que um objeto igual já exista.
 */
export async function arquivarDefinicao(
  client: { query: typeof query },
  v: { tipo: string; titulo: string; consultaId?: number | null; cuboId?: number | null; config: any },
  usuarioId: number,
  origem: string,
) {
  await copiasParaObjetos(client, v.config, usuarioId, origem);
  await client.query(
    `INSERT INTO objetos (tipo, titulo, consulta_id, cubo_id, config, origem, criado_por, atualizado_por)
     SELECT $1::varchar, $2::varchar, $3::int, $4::int, $5::jsonb, $6::varchar, $7::int, $7::int
      WHERE NOT EXISTS (SELECT 1 FROM objetos o WHERE o.tipo = $1::varchar AND o.titulo = $2::varchar AND o.consulta_id IS NOT DISTINCT FROM $3::int
                          AND o.cubo_id IS NOT DISTINCT FROM $4::int AND o.config = $5::jsonb)`,
    [v.tipo, v.titulo, v.consultaId ?? null, v.consultaId ? null : (v.cuboId ?? null), JSON.stringify(v.config), origem.slice(0, 200), usuarioId],
  );
}

/** Item com as colunas de origem que ele pode usar (categoria do gráfico ou colunas da tabela) */
const categoriaDe = (config: any) => (typeof config?.categoria === 'string' ? config.categoria : null);

/**
 * Abre a drill de um visual de painel montado (consultas). `filtros` são os do painel;
 * sem filtros (a drill ou uma anterior tirou), os @parâmetros ficam em branco (= todos).
 */
async function abrirDrillDoPainel(topo: { consultaId: number; config: any }, filtros: Filtro[], pedido: PedidoDrill) {
  const achada = await acharDrill(topo.config, topo.consultaId, pedido.caminho, destinoNoPainel);
  if (!achada) return { status: 404, erro: 'Drill não encontrada. Recarregue a página: o painel pode ter mudado.' };
  const { drill, origem, destino: alvo, passos } = achada;
  const fontes = [...new Set([topo.consultaId, ...passos.map((p) => p.destino.fonte)])];
  const { rows } = await query('SELECT id, sql, colunas FROM consultas_painel WHERE id = ANY($1::int[])', [fontes]);
  const destino = rows.find((r) => r.id === alvo.fonte);
  const colunasDe = (fonte: number) => (rows.find((r) => r.id === fonte)?.colunas ?? []) as ColunaInfo[];
  if (!destino) return { status: 404, erro: 'A consulta desta drill não existe mais.' };
  const { conds, semLigacao, rotulos, aliases } = condicoesDaDrill(drill, pedido, colunasDe(origem.fonte), destino.colunas, categoriaDe(origem.config), origem.config);
  const semFiltros = pedido.semFiltros || !drill.manterFiltros;
  // Filtros dos visuais de origem (os do visual clicado e os que ele recebeu) valem na drill
  const levados = filtrosLevados(passos, colunasDe);
  nomesDosLevados(levados, origem.config, destino.colunas, { rotulos, aliases });
  const [r] = await calcular(
    [{ id: drill.id, tipo: alvo.tipo, titulo: alvo.titulo, consulta_id: destino.id, config: comFiltrosLevados(alvo.config, levados), layout: null, sql: destino.sql, extras: conds }],
    semFiltros ? [] : filtros,
    semFiltros ? {} : pedido.filtros,
  );
  return { resposta: respostaDrill({ id: drill.id, ...alvo }, r, conds, semFiltros, semLigacao, { rotulos, aliases, levados }) };
}

export function respostaDrill(
  alvo: { id: string; tipo: string; titulo: string; config: any },
  r: { dados?: any; erro?: string; geradoEm?: string },
  conds: Cond[],
  semFiltros: boolean,
  semLigacao: boolean,
  nomes: { rotulos: Record<string, string>; aliases: Record<string, string>; levados?: FiltroVisualDrill[] } = { rotulos: {}, aliases: {} },
) {
  const dados = r.dados && semLigacao ? { ...r.dados, aviso: r.dados.aviso ? `${r.dados.aviso} ${AVISO_SEM_LIGACAO}` : AVISO_SEM_LIGACAO } : r.dados;
  return {
    id: alvo.id,
    tipo: alvo.tipo,
    titulo: alvo.titulo,
    config: alvo.config,
    dados,
    erro: r.erro,
    geradoEm: r.geradoEm,
    /** Para as drills desta drill: condições a herdar e se os filtros do painel saíram */
    herdados: conds,
    /** Nome das colunas filtradas pelo item (Nome exibido na origem) e alias de cada coluna filtrada */
    rotulos: nomes.rotulos,
    aliases: nomes.aliases,
    /** Filtros dos visuais de origem que também valem nesta drill (só para mostrar; exec= aparece como expressão) */
    filtrosOrigem: (nomes.levados ?? []).map((f) => ({ ...f, valor: ehExpressao(f.valor) ? 'exec=' : f.valor })),
    semFiltros,
  };
}

export async function rotasPaineis(app: FastifyInstance) {
  /* ---------- Visualização (qualquer usuário com acesso ao painel) ---------- */

  app.get('/:id/definicao', { preHandler: autenticado }, async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const p = await painelVisivel(request.user.sub, id);
    if (!p) return reply.code(404).send({ erro: 'Painel não encontrado ou sem permissão de acesso.' });
    if (p.analise_id) {
      // Painel que mostra uma análise publicada: quem tem acesso ao painel vê, mesmo sem acesso aos cubos
      const a = await carregarAnalise(p.analise_id);
      if (!a) return reply.code(404).send({ erro: 'A análise deste painel não existe mais.' });
      try {
        return {
          id: p.id,
          nome: p.nome,
          descricao: p.descricao,
          fundoClaro: p.fundo_claro,
          fundoEscuro: p.fundo_escuro,
          analiseId: a.id,
          analiseDoUsuario: a.usuarioId === request.user.sub,
          ...(await definicaoDaAnaliseSalva(a)),
        };
      } catch (e) {
        return reply.code(409).send({ erro: (e as Error).message });
      }
    }
    const [filtros, visuais] = await Promise.all([filtrosDoPainel(id), visuaisDoPainel(id)]);
    return {
      id: p.id,
      analiseId: null,
      nome: p.nome,
      descricao: p.descricao,
      fundoClaro: p.fundo_claro,
      fundoEscuro: p.fundo_escuro,
      filtros: await filtrosComOpcoes(filtros),
      visuais: visuais.map((v) => ({ id: v.id, tipo: v.tipo, titulo: v.titulo, config: v.config, layout: v.layout })),
    };
  });

  app.post('/:id/dados', { preHandler: autenticado, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const d = validar(dadosSchema, request.body, reply);
    if (!d) return;
    const p = await painelVisivel(request.user.sub, id);
    if (!p) return reply.code(404).send({ erro: 'Painel não encontrado ou sem permissão de acesso.' });
    if (p.analise_id) {
      const a = await carregarAnalise(p.analise_id);
      if (!a) return reply.code(404).send({ erro: 'A análise deste painel não existe mais.' });
      try {
        return { visuais: await dadosDaAnaliseSalva(a, d.filtros) };
      } catch (e) {
        return reply.code(409).send({ erro: (e as Error).message });
      }
    }
    const [filtros, visuais] = await Promise.all([filtrosDoPainel(id), visuaisDoPainel(id)]);
    return { visuais: await calcular(visuais, filtros, d.filtros) };
  });

  /** Abre uma drill de um visual do painel, filtrada pelo item clicado. */
  app.post('/:id/drill', { preHandler: autenticado, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const d = validar(pedidoDrillSchema.extend({ visualId: z.number().int().min(0) }), request.body, reply);
    if (!d) return;
    const p = await painelVisivel(request.user.sub, id);
    if (!p) return reply.code(404).send({ erro: 'Painel não encontrado ou sem permissão de acesso.' });
    if (p.analise_id) {
      const a = await carregarAnalise(p.analise_id);
      if (!a) return reply.code(404).send({ erro: 'A análise deste painel não existe mais.' });
      const r = await drillDaAnalise(a, (a.visuais as any[])[d.visualId], d);
      return 'erro' in r ? reply.code(r.status!).send({ erro: r.erro }) : r.resposta;
    }
    const { rows } = await query('SELECT consulta_id, config FROM painel_visuais WHERE id = $1 AND painel_id = $2', [d.visualId, id]);
    if (!rows[0]) return reply.code(404).send({ erro: 'Visual não encontrado. Recarregue a página.' });
    const r = await abrirDrillDoPainel({ consultaId: rows[0].consulta_id, config: rows[0].config }, await filtrosDoPainel(id), d);
    return 'erro' in r ? reply.code(r.status!).send({ erro: r.erro }) : r.resposta;
  });

  /* ---------- Montagem (Gestor e Desenvolvedor) ---------- */

  app.get('/:id/montagem', { preHandler: somenteAdmin }, async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const { rows } = await query(
      `SELECT p.id, p.nome, p.descricao, p.ativo, p.fundo_claro AS "fundoClaro", p.fundo_escuro AS "fundoEscuro",
              p.analise_id AS "analiseId", a.nome AS "analiseNome", u.nome AS "analiseDono", (a.usuario_id = $2) AS "analiseDoUsuario"
         FROM paineis p LEFT JOIN analises a ON a.id = p.analise_id LEFT JOIN usuarios u ON u.id = a.usuario_id
        WHERE p.id = $1`,
      [id, request.user.sub],
    );
    if (!rows[0]) return reply.code(404).send({ erro: 'Painel não encontrado.' });
    const [filtros, visuais] = await Promise.all([filtrosDoPainel(id), visuaisDoPainel(id)]);
    return {
      ...rows[0],
      filtros: filtros.map((f) => filtroResposta(f)),
      visuais: visuais.map((v) => ({
        id: v.id,
        tipo: v.tipo,
        titulo: v.titulo,
        consultaId: v.consulta_id,
        consultaNome: v.consulta_nome,
        config: v.config,
        layout: v.layout,
      })),
    };
  });

  app.put('/:id/montagem', { preHandler: somenteAdmin }, async (request, reply) => {
    const id = lerId(request.params, reply);
    if (!id) return;
    const d = validar(montagemSchema, request.body, reply);
    if (!d) return;
    const { rows: existe } = await query('SELECT nome, analise_id FROM paineis WHERE id = $1', [id]);
    if (!existe[0]) return reply.code(404).send({ erro: 'Painel não encontrado.' });
    if (existe[0].analise_id) {
      return reply.code(409).send({ erro: 'Este painel mostra uma análise publicada: os gráficos são alterados na própria análise, pelo dono dela.' });
    }
    const semPermissao = await conferirExpressoes(request.user.perfil, id, [...d.visuais, ...d.arquivar].map((v) => v.config));
    if (semPermissao) return reply.code(403).send({ erro: semPermissao });
    const problemaDrill = await conferirDrills(request.user.perfil, d.visuais);
    if (problemaDrill) return reply.code(problemaDrill.status).send({ erro: problemaDrill.erro });

    // As colunas usadas em cada visual precisam existir na consulta escolhida
    const ids = [...new Set(d.visuais.map((v) => v.consultaId))];
    const { rows: consultas } = await query('SELECT id, colunas FROM consultas_painel WHERE id = ANY($1::int[])', [ids]);
    for (const v of d.visuais) {
      const c = consultas.find((x) => x.id === v.consultaId);
      if (!c) return reply.code(400).send({ erro: `"${v.titulo}": consulta não encontrada.` });
      const problema = conferirColunas(v, c.colunas);
      if (problema) return reply.code(400).send({ erro: problema });
    }
    const filtrosIds = [...new Set(d.filtros)];
    if ((await carregarFiltros(filtrosIds)).length !== filtrosIds.length) return reply.code(400).send({ erro: 'Filtro não encontrado.' });

    /** Ids novos (na ordem enviada) e configs com as drills já apontando para objetos */
    const salvos: { id: number; config: unknown }[] = [];
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM painel_filtros WHERE painel_id = $1', [id]);
      if (d.mantidos) await arquivarVisuais(client, id, d.mantidos, request.user.sub, d.descartados);
      for (const v of d.arquivar) await arquivarDefinicao(client, v, request.user.sub, `Painel ${existe[0].nome}`);
      await client.query('DELETE FROM painel_visuais WHERE painel_id = $1', [id]);
      for (const v of d.visuais) await copiasParaObjetos(client, v.config, request.user.sub, `Drill do painel ${existe[0].nome}`);
      if (filtrosIds.length) {
        await client.query(
          `INSERT INTO painel_filtros (painel_id, filtro_id, ordem)
           SELECT $1, f, o FROM unnest($2::int[]) WITH ORDINALITY AS t(f, o)`,
          [id, filtrosIds],
        );
      }
      for (const v of d.visuais) {
        const { rows: novo } = await client.query(
          'INSERT INTO painel_visuais (painel_id, tipo, titulo, consulta_id, config, layout) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
          [id, v.tipo, v.titulo, v.consultaId, JSON.stringify(v.config), JSON.stringify(v.layout)],
        );
        salvos.push({ id: novo[0].id, config: v.config });
      }
      await client.query('UPDATE paineis SET fundo_claro = $2, fundo_escuro = $3, atualizado_em = NOW() WHERE id = $1', [id, d.fundoClaro, d.fundoEscuro]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
    await registrarAuditoria({
      usuarioId: request.user.sub,
      acao: 'painel_montado',
      entidade: 'paineis',
      detalhes: { id, nome: existe[0].nome, visuais: d.visuais.length, filtros: filtrosIds.length },
      ip: request.ip,
    });
    return { ok: true, visuais: salvos };
  });

  /** Opções e valores iniciais de filtros escolhidos no montador (antes de salvar). */
  app.post('/montagem/filtros', { preHandler: somenteAdmin }, async (request, reply) => {
    const d = validar(z.object({ ids: z.array(z.number().int().positive()).max(12) }), request.body, reply);
    if (!d) return;
    const filtros = await carregarFiltros(d.ids);
    const ordem = new Map(d.ids.map((x, i) => [x, i]));
    filtros.sort((a, b) => ordem.get(a.id)! - ordem.get(b.id)!);
    return filtrosComOpcoes(filtros);
  });

  /**
   * Confere uma fórmula de coluna calculada (montador de painéis e análises).
   * Recebe só nomes, tipos e descrições das colunas; não consulta dados.
   */
  const formulaSchema = z.object({
    formula: z.string().max(1000),
    colunas: z.array(z.object({ nome: z.string().max(200), tipo: z.string().max(20), descricao: z.string().max(300).nullish() })).max(500),
    anteriores: z.array(calculadaSchema).max(20).default([]),
  });
  app.post('/formula', { preHandler: autenticado, config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (request, reply) => {
    const d = validar(formulaSchema, request.body, reply);
    if (!d) return;
    try {
      const prontas = prepararCalculadas(d.anteriores, d.colunas);
      const disponiveis = [...d.colunas, ...prontas.filter((x) => !x.agregada).map((x) => ({ nome: x.nome, tipo: x.tipo, descricao: x.rotulo }))];
      const a = analisarFormula(d.formula, disponiveis);
      return { agregada: a.agregada, tipo: a.tipo, colunas: a.colunas, formula: escreverFormula(a.arvore) };
    } catch (e) {
      return reply.code(400).send({ erro: (e as Error).message });
    }
  });

  /**
   * Visuais já montados em outros painéis, para incluir uma cópia ("Incluir existente").
   * Busca pelo título do visual, pelo nome do painel ou da consulta, sem diferenciar acentos.
   */
  const objetosSchema = z.object({
    busca: z.string().trim().max(120).default(''),
    tipo: z.enum(['kpi', 'barra', 'linha', 'pizza', 'tabela', 'imagem', 'texto']).optional(),
    painelId: z.coerce.number().int().positive().optional(),
    /** Origem: só os visuais desta consulta */
    consultaId: z.coerce.number().int().positive().optional(),
    /** Escolhendo o visual de uma drill: o visual igual a um objeto da biblioteca aparece só como objeto */
    drill: z.enum(['1', '0']).default('0'),
  });
  app.get('/montagem/objetos', { preHandler: somenteAdmin }, async (request, reply) => {
    const d = validar(objetosSchema, request.query, reply);
    if (!d) return;
    const semAcento = (x: string) => `translate(lower(${x}), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;
    const termo = `%${d.busca.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    const { rows } = await query(
      `SELECT v.id, v.tipo, v.titulo, v.consulta_id AS "consultaId", c.nome AS "consultaNome", c.sql, v.config, v.layout,
              p.id AS "painelId", p.nome AS "painelNome", g.nome AS "grupoNome", s.nome AS "subgrupoNome"
         FROM painel_visuais v
         JOIN paineis p ON p.id = v.painel_id
         JOIN consultas_painel c ON c.id = v.consulta_id
         LEFT JOIN menu_subgrupos s ON s.id = p.menu_subgrupo_id
         LEFT JOIN menu_grupos g ON g.id = COALESCE(s.menu_grupo_id, p.menu_grupo_id)
        WHERE ($1::text IS NULL OR v.tipo = $1) AND ($4::int IS NULL OR v.consulta_id = $4)
          AND (${semAcento('v.titulo')} LIKE $2 OR (v.tipo = 'texto' AND ${semAcento("v.config->>'texto'")} LIKE $2) OR ${semAcento('p.nome')} LIKE $2 OR ${semAcento('c.nome')} LIKE $2)
        ORDER BY (p.id = $3) DESC, LOWER(v.titulo), LOWER(p.nome), v.id
        LIMIT 60`,
      [d.tipo ?? null, termo, d.painelId ?? 0, d.consultaId ?? null],
    );
    // Objetos da biblioteca (drills e visuais tirados dos painéis)
    const { rows: biblioteca } = await query(
      `SELECT o.id AS "objetoId", o.tipo, o.titulo, o.consulta_id AS "consultaId", c.nome AS "consultaNome", c.sql, o.config, o.origem,
              EXISTS (SELECT 1 FROM painel_visuais v WHERE jsonb_path_exists(v.config, 'strict $.**.objetoId ? (@ == $id)', jsonb_build_object('id', o.id)))
           OR EXISTS (SELECT 1 FROM objetos x WHERE jsonb_path_exists(x.config, 'strict $.**.objetoId ? (@ == $id)', jsonb_build_object('id', o.id))) AS "emUso"
         FROM objetos o JOIN consultas_painel c ON c.id = o.consulta_id
        WHERE o.consulta_id IS NOT NULL AND ($1::text IS NULL OR o.tipo = $1) AND ($3::int IS NULL OR o.consulta_id = $3)
          AND (${semAcento('o.titulo')} LIKE $2 OR (o.tipo = 'texto' AND ${semAcento("o.config->>'texto'")} LIKE $2) OR ${semAcento('c.nome')} LIKE $2 OR 'biblioteca' LIKE $2)
        ORDER BY LOWER(o.titulo), o.id
        LIMIT 60`,
      [d.tipo ?? null, termo, d.consultaId ?? null],
    );
    // Filtros do painel de origem que a consulta do visual usa (para incluir junto, se faltarem)
    const paineisIds = [...new Set(rows.map((r) => r.painelId))];
    const { rows: pf } = paineisIds.length
      ? await query(`SELECT pf.painel_id, f.* FROM painel_filtros pf JOIN filtros f ON f.id = pf.filtro_id WHERE pf.painel_id = ANY($1::int[]) ORDER BY pf.ordem, f.id`, [paineisIds])
      : { rows: [] as any[] };
    const daBiblioteca = biblioteca.map(({ sql: _sql, origem, emUso, ...o }) => ({
      ...o,
      id: `o${o.objetoId}`,
      layout: null,
      painelId: null,
      painelNome: 'Biblioteca de objetos',
      local: emUso ? 'Usado em drill' : `Sem uso${origem ? ` (veio de: ${origem})` : ''}`,
      filtros: [],
      temExec: expressoesDoConfig(o.config).length > 0,
    }));
    const dosPaineis = rows.map(({ sql, ...r }) => {
      const usados = new Set(semConsulta(r.tipo) ? [] : parametrosUsados(sql, 'pg').map((x: string) => x.toLowerCase()));
      const filtros = pf
        .filter((x) => x.painel_id === r.painelId && parametrosDoFiltro(x as Filtro).some((pp) => usados.has(pp.nome.toLowerCase())))
        .map((x) => ({ id: x.id, nome: x.nome }));
      return {
        ...r,
        objetoId: null,
        local: [r.grupoNome, r.subgrupoNome].filter(Boolean).join(' › '),
        filtros,
        temExec: expressoesDoConfig(r.config).length > 0,
      };
    });
    // Na escolha da drill, o visual igual a um objeto da biblioteca aparece só uma vez (como objeto): escolher um ou outro dá no mesmo.
    // Em "Incluir visual existente" os dois continuam, porque o do painel traz os filtros dele junto.
    const assinatura = (v: { tipo: string; titulo: string; consultaId: number; config: any }) => JSON.stringify([v.tipo, v.titulo, v.consultaId, v.config ?? {}]);
    const naBiblioteca = new Set(daBiblioteca.map(assinatura));
    const unicos = d.drill === '1' ? dosPaineis.filter((r) => !naBiblioteca.has(assinatura(r))) : dosPaineis;
    // Primeiro os deste painel, depois a biblioteca, depois os outros painéis
    const deste = unicos.filter((r) => r.painelId === d.painelId);
    return [...deste, ...daBiblioteca, ...unicos.filter((r) => r.painelId !== d.painelId)];
  });

  /** Abre uma drill de um visual ainda não salvo (testar no montador). */
  app.post('/montagem/drill', { preHandler: somenteAdmin }, async (request, reply) => {
    const d = validar(
      pedidoDrillSchema.extend({ visual: visualSchema, filtrosIds: z.array(z.number().int().positive()).max(12).default([]), painelId: z.number().int().positive().nullable().default(null) }),
      request.body,
      reply,
    );
    if (!d) return;
    const semPermissao = await conferirExpressoes(request.user.perfil, d.painelId, [d.visual.config]);
    if (semPermissao) return reply.code(403).send({ erro: semPermissao });
    const problemaDrill = await conferirDrills(request.user.perfil, [d.visual]);
    if (problemaDrill) return reply.code(problemaDrill.status).send({ erro: problemaDrill.erro });
    const filtros = d.filtrosIds.length ? await carregarFiltros(d.filtrosIds) : [];
    const r = await abrirDrillDoPainel({ consultaId: d.visual.consultaId, config: d.visual.config }, filtros, d);
    return 'erro' in r ? reply.code(r.status!).send({ erro: r.erro }) : r.resposta;
  });

  /** Calcula um visual ainda não salvo (pré-visualização no montador). */
  app.post('/montagem/previa', { preHandler: somenteAdmin }, async (request, reply) => {
    const d = validar(previaSchema, request.body, reply);
    if (!d) return;
    const semPermissao = await conferirExpressoes(request.user.perfil, d.painelId, [d.visual.config]);
    if (semPermissao) return reply.code(403).send({ erro: semPermissao });
    const { rows } = await query('SELECT id, sql FROM consultas_painel WHERE id = $1', [d.visual.consultaId]);
    if (!rows[0]) return reply.code(400).send({ erro: 'Consulta não encontrada.' });
    const filtros = d.filtrosIds.length ? await carregarFiltros(d.filtrosIds) : [];
    const [r] = await calcular(
      [{ id: 'previa', tipo: d.visual.tipo, titulo: d.visual.titulo, consulta_id: rows[0].id, config: d.visual.config, layout: d.visual.layout, sql: rows[0].sql }],
      filtros,
      {},
    );
    return r;
  });
}
