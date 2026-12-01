import { z } from 'zod';
import type { Cond } from './condicoes.js';
import { MAX_NIVEL_DRILL, todasAsDrills, type Drill } from './visuais.js';

/* =========================================================
   Drills: abrir outro visual filtrado pelo item clicado.

   A ligação entre o visual de origem e o da drill é pelas
   colunas de mesmo nome e tipo (como nas análises). Ligações
   manuais (só o Desenvolvedor cria) trocam a automática.
   O item clicado vira condições "em"/"período"/"vazio" — as
   mesmas dos filtros do topo das análises —, que valem tanto
   nas consultas (linha a linha) quanto nos cubos de ação (SQL).
   ========================================================= */

export interface ColunaInfo {
  nome: string;
  tipo: string;
}

const valorItem = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);

/** Condições herdadas dos níveis anteriores (devolvidas pela própria ferramenta) */
export const condSchema = z.union([
  z.object({ coluna: z.string().min(1).max(63), tipo: z.literal('em'), valores: z.array(z.union([z.string().max(500), z.number()])).min(1).max(50) }),
  z.object({ coluna: z.string().min(1).max(63), tipo: z.literal('periodo'), de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }),
  z.object({ coluna: z.string().min(1).max(63), tipo: z.literal('vazio') }),
]);

/** O que a tela manda para abrir uma drill */
export const pedidoDrillSchema = z.object({
  /** Ids das drills do visual do painel até a que vai abrir (drill de drill: vários) */
  caminho: z.array(z.string().min(1).max(24)).min(1).max(MAX_NIVEL_DRILL),
  /** Item clicado: { coluna: valor } (categoria do gráfico ou linha da tabela); vazio no indicador */
  item: z.record(z.string().max(63), valorItem).default({}).refine((x) => Object.keys(x).length <= 80, 'Item grande demais.'),
  herdados: z.array(condSchema).max(40).default([]),
  /** Valores dos filtros do painel/análise */
  filtros: z.record(z.string(), z.unknown()).default({}),
  /** Alguma drill anterior já tirou os filtros do painel */
  semFiltros: z.boolean().default(false),
});
export type PedidoDrill = z.infer<typeof pedidoDrillSchema>;

/** Nome com cara de chave (cd_, id_, codigo, nr_…): números só ligam sozinhos por colunas assim. */
const pareceChave = (n: string) => /^(cd|id|cod|codigo|nr|num|numero|seq)(_|$)|_(id|cd|cod|codigo|nr|num)$/i.test(n);

const DATA = /^\d{4}-\d{2}-\d{2}/;
const vazio = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && (v.trim() === '' || v === '(vazio)'));

/** O visual que a drill abre (objeto da biblioteca ou cópia guardada na drill) */
export interface DestinoDrill {
  tipo: string;
  titulo: string;
  /** consulta (painéis) ou cubo (análises) */
  fonte: number;
  config: any;
}

/** Nome da drill (abas e caminho da janela) */
export const tituloDaDrill = (d: Drill, destino?: { titulo: string } | null) => d.titulo?.trim() || destino?.titulo || d.visual?.titulo || 'Drill';

/** Segue o caminho de ids a partir das drills do visual do painel. */
export async function acharDrill(configTopo: any, fonteTopo: number, caminho: string[], resolver: (d: Drill) => Promise<DestinoDrill | null>) {
  let config = configTopo;
  let fonte = fonteTopo;
  let origem: { config: any; fonte: number } | null = null;
  let drill: Drill | null = null;
  let destino: DestinoDrill | null = null;
  for (const id of caminho) {
    const d = ((config?.drills ?? []) as Drill[]).find((x) => x.id === id);
    if (!d) return null;
    const alvo = await resolver(d);
    if (!alvo) return null;
    origem = { config, fonte };
    drill = d;
    destino = alvo;
    config = alvo.config;
    fonte = alvo.fonte;
  }
  return drill && origem && destino ? { drill, origem, destino } : null;
}

/** Pares de colunas que ligam a origem ao destino da drill. */
export function paresDaDrill(drill: Drill, origem: ColunaInfo[], destino: ColunaInfo[], doItemUnico: string | null) {
  if (drill.ligacoes.length) {
    return drill.ligacoes
      .map((l) => ({ de: origem.find((c) => c.nome === l.de), para: destino.find((c) => c.nome === l.para) }))
      .filter((p): p is { de: ColunaInfo; para: ColunaInfo } => !!p.de && !!p.para);
  }
  return origem
    .map((c) => ({ de: c, para: destino.find((d) => d.nome.toLowerCase() === c.nome.toLowerCase() && d.tipo === c.tipo) }))
    .filter((p): p is { de: ColunaInfo; para: ColunaInfo } => !!p.para)
    .filter((p) => p.de.nome === doItemUnico || p.de.tipo !== 'numero' || pareceChave(p.de.nome));
}

/** Valor do item → condição na coluna da drill */
function condDoValor(para: ColunaInfo, v: unknown): Cond | null {
  if (vazio(v)) return { coluna: para.nome, tipo: 'vazio' };
  if (para.tipo === 'data') {
    const s = String(v);
    return DATA.test(s) ? { coluna: para.nome, tipo: 'periodo', de: s.slice(0, 10), ate: s.slice(0, 10) } : null;
  }
  if (para.tipo === 'numero') {
    const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
    return Number.isFinite(n) ? { coluna: para.nome, tipo: 'em', valores: [n] } : null;
  }
  return { coluna: para.nome, tipo: 'em', valores: [String(v).slice(0, 500)] };
}

/** A condição herdada ainda cabe no destino? (coluna de mesmo nome e tipo compatível) */
function cabe(c: Cond, destino: ColunaInfo[]): Cond | null {
  const col = destino.find((d) => d.nome.toLowerCase() === c.coluna.toLowerCase());
  if (!col) return null;
  if (c.tipo === 'periodo' && col.tipo !== 'data') return null;
  if (c.tipo === 'em' && col.tipo === 'data') return null;
  return { ...c, coluna: col.nome } as Cond;
}

/**
 * Condições da drill: as herdadas (se ela mantém os filtros) e as do item clicado.
 * `semLigacao` avisa quando o item não tem coluna em comum com a drill.
 */
export function condicoesDaDrill(drill: Drill, pedido: PedidoDrill, origem: ColunaInfo[], destino: ColunaInfo[], categoria: string | null) {
  const conds: Cond[] = [];
  if (drill.manterFiltros) {
    for (const h of pedido.herdados) {
      const c = cabe(h as Cond, destino);
      if (c && !conds.some((x) => x.coluna === c.coluna)) conds.push(c);
    }
  }
  let semLigacao = false;
  const chaves = Object.keys(pedido.item);
  if (drill.filtrarItem && chaves.length) {
    const doItem = origem.filter((c) => chaves.includes(c.nome));
    const pares = paresDaDrill(drill, doItem, destino, categoria);
    for (const p of pares) {
      const c = condDoValor(p.para, pedido.item[p.de.nome]);
      if (!c) continue;
      // O item clicado vale mais que o herdado na mesma coluna
      const i = conds.findIndex((x) => x.coluna === c.coluna);
      if (i >= 0) conds[i] = c;
      else conds.push(c);
    }
    semLigacao = !pares.length;
  }
  return { conds, semLigacao };
}

/** Confere as ligações manuais: só o Desenvolvedor cria; os outros perfis mantêm as que já estavam salvas. */
export function ligacoesNovas(configs: any[], salvas: any[]): boolean {
  const chave = (d: Drill) => JSON.stringify([d.objetoId ?? null, d.visual?.tipo, d.visual?.consultaId, d.visual?.cuboId, d.ligacoes]);
  const antes = new Set(salvas.flatMap((c) => todasAsDrills(c).filter((d) => d.ligacoes?.length).map(chave)));
  return configs.some((c) => todasAsDrills(c).some((d) => d.ligacoes?.length && !antes.has(chave(d))));
}

/** Texto do aviso quando o item não liga com a drill */
export const AVISO_SEM_LIGACAO = 'O item clicado não tem coluna de mesmo nome e tipo nesta drill: ela mostra os dados sem o filtro do item.';
