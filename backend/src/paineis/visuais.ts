import { z } from 'zod';
import type { ResultadoConsulta } from './cache.js';
import { aplicarDestaques, destaqueSchema, filtrarLinhas, filtroVisualSchema } from './destaques.js';
import { avaliarAgregada, avaliarLinha, prepararCalculadas, type CalculadaPronta } from './formulas.js';

/* =========================================================
   Definição dos visuais e cálculo dos dados de cada um
   ========================================================= */

const agregacao = z.enum(['soma', 'media', 'minimo', 'maximo', 'contagem']).default('soma');
const formato = z.enum(['numero', 'inteiro', 'moeda', 'percentual']).default('numero');
const coluna = z.string().min(1).max(63);
const cor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Cor inválida.');
const corOpcional = cor.nullable().default(null);
const tamanho = (min: number, max: number) => z.number().int().min(min).max(max).nullable().default(null);

/** Aparência do título e filtros próprios do visual, comuns a todos os tipos. */
/** Coluna calculada do visual: nome interno (calc_…), nome exibido e fórmula */
export const calculadaSchema = z.object({
  nome: z.string().regex(/^calc_[a-z0-9_]{1,30}$/, 'Coluna calculada inválida.'),
  rotulo: z.string().trim().min(1, 'Dê um nome à coluna calculada.').max(60),
  formula: z.string().trim().min(1, 'Escreva a fórmula da coluna calculada.').max(1000),
});

/* ---------- Drills ---------- */

export const MAX_DRILLS = 5;
/** Drills dentro de drills: até 4 níveis a partir do visual do painel */
export const MAX_NIVEL_DRILL = 4;

/**
 * Drill: um visual já existente, copiado para dentro deste, que abre numa janela
 * filtrado pelo item clicado (barra, fatia, ponto ou linha da tabela).
 * A ligação é pelas colunas de mesmo nome e tipo; `ligacoes` (só Desenvolvedor) troca
 * a ligação automática por pares de colunas escolhidos.
 */
export const drillSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,24}$/, 'Drill inválida.'),
    /** Filtra pelo item clicado (desligado: abre sem o filtro do item) */
    filtrarItem: z.boolean().default(true),
    /** Mantém os filtros do painel/análise e os das drills anteriores */
    manterFiltros: z.boolean().default(true),
    ligacoes: z.array(z.object({ de: coluna, para: coluna })).max(20).default([]),
    /** Painéis: a drill aponta para um objeto da biblioteca (alterar o objeto muda todas as drills que o usam) */
    objetoId: z.number().int().positive().optional(),
    /** Nome da drill nas abas da janela (padrão: o título do objeto) */
    titulo: z.string().trim().max(120).optional(),
    /** Análises (e drills antigas dos painéis): cópia do visual dentro da drill */
    visual: z
      .object({
        tipo: z.enum(['kpi', 'barra', 'linha', 'pizza', 'tabela'], { message: 'A drill precisa ser um indicador, gráfico ou tabela.' }),
        titulo: z.string().trim().min(1, 'Dê um título à drill.').max(120),
        consultaId: z.number().int().positive().nullable().default(null),
        cuboId: z.number().int().positive().nullable().default(null),
        config: z.record(z.string(), z.unknown()).default({}),
      })
      .optional(),
  })
  .refine((d) => !!d.objetoId !== !!d.visual, 'escolha o objeto da drill');
export type Drill = z.infer<typeof drillSchema>;

/** Confere e completa as drills de um visual (e as drills delas), com os valores padrão de cada tipo. */
export function normalizarDrills(brutos: unknown[], nivel = 1): { drills: Drill[] } | { erro: string } {
  if (!brutos.length) return { drills: [] };
  if (nivel > MAX_NIVEL_DRILL) return { erro: `as drills podem ter até ${MAX_NIVEL_DRILL} níveis` };
  const drills: Drill[] = [];
  for (const b of brutos) {
    const r = drillSchema.safeParse(b);
    if (!r.success) return { erro: `drill: ${r.error.issues[0].message}` };
    const nome = r.data.titulo || r.data.visual?.titulo || 'sem título';
    if (drills.some((d) => d.id === r.data.id)) return { erro: `a drill "${nome}" está repetida` };
    if (!r.data.visual) {
      // Objeto da biblioteca: conferido ao salvar o objeto
      drills.push(r.data);
      continue;
    }
    const cfg = configPorTipo[r.data.visual.tipo].safeParse(r.data.visual.config);
    if (!cfg.success) {
      const campo = String(cfg.error.issues[0].path[0] ?? '');
      return { erro: `drill "${nome}": ${campo === 'drills' ? cfg.error.issues[0].message : `configure ${NOMES_CAMPOS[campo] ?? campo}`}` };
    }
    const internas = normalizarDrills((cfg.data as any).drills ?? [], nivel + 1);
    if ('erro' in internas) return internas;
    drills.push({ ...r.data, visual: { ...r.data.visual, config: { ...(cfg.data as Record<string, unknown>), drills: internas.drills } } });
  }
  return { drills };
}

/** Todas as drills do visual, em qualquer nível. */
export function todasAsDrills(config: any): Drill[] {
  const lista: Drill[] = [];
  const visitar = (c: any) => {
    for (const d of (c?.drills ?? []) as Drill[]) {
      lista.push(d);
      visitar(d?.visual?.config);
    }
  };
  visitar(config);
  return lista;
}

const titulo = {
  tituloCor: corOpcional,
  tituloTamanho: tamanho(10, 48),
  filtrosVisual: z.array(filtroVisualSchema).max(20).default([]),
  /** Colunas calculadas por fórmula (por linha ou agregadas), só deste visual */
  calculadas: z.array(calculadaSchema).max(20).default([]),
  /** Formato próprio de cada coluna: id de um formato pronto ou "fmt:<padrão>" (aplicado só na tela) */
  formatos: z.record(coluna, z.string().trim().min(1).max(110)).default({}),
  /**
   * Cores do gráfico em HEX separadas por "|" (#24248a|#248a38|#838a24). Usadas em sequência e
   * repetidas do começo quando acabam: por barra (uma série), por série (várias) ou por fatia.
   */
  paletaCores: z
    .string()
    .max(600)
    .nullish()
    .transform((s, ctx) => {
      const lista = (s ?? '')
        .split(/[|;,\s]+/)
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => (x.startsWith('#') ? x : `#${x}`));
      if (!lista.length) return null;
      const ruim = lista.find((x) => !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(x));
      if (ruim) {
        ctx.addIssue({ code: 'custom', message: `A cor "${ruim}" não é um HEX válido (ex.: #24248a).` });
        return z.NEVER;
      }
      return lista.map((x) => x.toLowerCase()).join('|');
    }),
  /** Drills: outros visuais abertos a partir deste (conferidas em normalizarDrills) */
  drills: z.array(z.unknown()).max(MAX_DRILLS, `Use no máximo ${MAX_DRILLS} drills por visual.`).default([]),
  /** Observação para quem lê o painel: como o valor é obtido, o que significa etc. */
  observacao: z.string().trim().max(2000, 'A observação pode ter até 2.000 caracteres.').nullish().transform((x) => x || null),
};
/** Nome exibido e cor de cada série (barras e linhas): { coluna: valor } */
const series = {
  rotulos: z.record(coluna, z.string().trim().max(80)).default({}),
  cores: z.record(coluna, cor).default({}),
};

export const configPorTipo = {
  kpi: z.object({
    medida: coluna,
    agregacao,
    formato,
    meta: coluna.nullable().default(null),
    rotulo: z.string().max(80).nullable().default(null),
    ...titulo,
    valorCor: corOpcional,
    valorTamanho: tamanho(14, 160),
    rotuloCor: corOpcional,
    rotuloTamanho: tamanho(9, 48),
    /** Nome de um ícone CoreUI (cil…) ou "circulo" (bola colorida de situação) */
    icone: z.string().regex(/^(cil[A-Za-z0-9]+|circulo)$/, 'Ícone inválido.').nullable().default(null),
    /** Cor do ícone no tema claro e no escuro; com só uma informada, ela vale para os dois. */
    iconeCor: corOpcional,
    iconeCorEscuro: corOpcional,
    iconeTamanho: z.number().int().min(12).max(240).default(48),
  }),
  barra: z.object({
    categoria: coluna,
    medidas: z.array(coluna).min(1).max(8),
    agregacao,
    formato,
    horizontal: z.boolean().default(false),
    empilhado: z.boolean().default(false),
    ordenar: z.enum(['categoria', 'valor_desc', 'valor_asc']).default('categoria'),
    limite: z.number().int().min(1).max(100).nullable().default(null),
    ...titulo,
    ...series,
  }),
  linha: z.object({
    categoria: coluna,
    medidas: z.array(coluna).min(1).max(8),
    agregacao,
    formato,
    ...titulo,
    ...series,
  }),
  pizza: z.object({
    categoria: coluna,
    medida: coluna,
    agregacao,
    formato,
    rosca: z.boolean().default(true),
    limite: z.number().int().min(2).max(12).default(6),
    ...titulo,
  }),
  tabela: z.object({
    colunas: z.array(coluna).max(50).default([]),
    /** Nome exibido no cabeçalho de cada coluna: { coluna_no_banco: "Nome para o usuário" } */
    rotulos: z.record(coluna, z.string().trim().max(80)).default({}),
    destaques: z.array(destaqueSchema).max(30).default([]),
    /** Linha de total no fim da tabela: { coluna: soma | media | minimo | maximo | contagem } */
    totais: z.record(coluna, z.enum(['soma', 'media', 'minimo', 'maximo', 'contagem'])).default({}),
    /** Agrupar linhas iguais: as colunas sem resumo agrupam, as com resumo são calculadas em cada grupo */
    agrupar: z.boolean().default(false),
    /** Resumo de cada coluna quando agrupa: { coluna: soma | media | minimo | maximo | contagem | distintos } */
    resumos: z.record(coluna, z.enum(['soma', 'media', 'minimo', 'maximo', 'contagem', 'distintos'])).default({}),
    formato,
    ...titulo,
  }),
  /** Imagem da biblioteca (logo, ícone, foto): não usa dados da consulta */
  imagem: z.object({
    /** Chave da imagem na biblioteca */
    imagem: z.string().uuid('Escolha a imagem.'),
    /** Outra imagem para o tema escuro (ex.: logo em branco); sem ela, vale a mesma */
    imagemEscuro: z.string().uuid().nullable().default(null),
    ajuste: z.enum(['conter', 'preencher', 'original']).default('conter'),
    alinhamento: z.enum(['centro', 'esquerda', 'direita']).default('centro'),
    mostrarTitulo: z.boolean().default(false),
    /** Texto alternativo, para leitores de tela */
    descricao: z.string().trim().max(200).nullable().default(null),
    ...titulo,
  }),
  texto: z.object({
    /** O texto exibido; quebras de linha valem e **assim** fica em negrito */
    texto: z.string().trim().min(1, 'Escreva o texto.').max(5000, 'O texto pode ter até 5.000 caracteres.'),
    estilo: z.enum(['titulo', 'subtitulo', 'paragrafo', 'legenda']).default('paragrafo'),
    alinhamento: z.enum(['esquerda', 'centro', 'direita']).default('esquerda'),
    vertical: z.enum(['topo', 'centro', 'base']).default('centro'),
    /** Tamanho da letra em px; sem ele, vale o do estilo */
    tamanho: tamanho(10, 96),
    cor: corOpcional,
    /** Cor no tema escuro; sem ela, a cor do tema */
    corEscuro: corOpcional,
    fundo: z.enum(['transparente', 'cartao', 'destaque']).default('transparente'),
    ...titulo,
  }),
} as const;

export type TipoVisual = keyof typeof configPorTipo;

/** Posição na grade de 24 colunas (linhas de 24 px na largura de referência; a altura acompanha a tela) */
export const layoutSchema = z.object({
  x: z.number().int().min(0).max(23),
  y: z.number().int().min(0).max(1000),
  w: z.number().int().min(1).max(24),
  h: z.number().int().min(1).max(80),
});

export const visualSchema = z
  .object({
    tipo: z.enum(['kpi', 'barra', 'linha', 'pizza', 'tabela', 'imagem', 'texto']),
    titulo: z.string().trim().min(1, 'Dê um título ao visual.').max(120),
    consultaId: z.number({ message: 'Escolha a consulta do visual.' }).int().positive(),
    config: z.record(z.string(), z.unknown()).default({}),
    layout: layoutSchema,
  })
  .transform((v, ctx) => {
    const r = configPorTipo[v.tipo].safeParse(v.config);
    if (!r.success) {
      const campo = String(r.error.issues[0].path[0] ?? '');
      const motivo = campo === 'observacao' || campo === 'texto' || campo === 'paletaCores' || campo === 'drills' ? r.error.issues[0].message : `configure ${NOMES_CAMPOS[campo] ?? campo}.`;
      ctx.addIssue({ code: 'custom', message: `"${v.titulo}": ${motivo}` });
      return z.NEVER;
    }
    const drills = normalizarDrills((r.data as any).drills ?? []);
    if ('erro' in drills) {
      ctx.addIssue({ code: 'custom', message: `"${v.titulo}": ${drills.erro}.` });
      return z.NEVER;
    }
    return { ...v, config: { ...(r.data as Record<string, unknown>), drills: drills.drills } as Record<string, unknown> };
  });

const NOMES_CAMPOS: Record<string, string> = {
  medida: 'o valor',
  medidas: 'pelo menos um valor',
  categoria: 'a categoria',
  colunas: 'as colunas',
  imagem: 'a imagem',
};

export type Visual = z.infer<typeof visualSchema>;

/** Confere se as colunas do visual existem na consulta e se os valores são numéricos. */
export function conferirColunas(v: Visual, colunas: { nome: string; tipo: string }[]): string | null {
  if (semConsulta(v.tipo)) return null;
  const c = v.config as any;
  let calc: CalculadaPronta[];
  try {
    calc = prepararCalculadas(c.calculadas, colunas);
  } catch (e) {
    return `"${v.titulo}": ${(e as Error).message}`;
  }
  const nomesCalc = new Set(calc.map((x) => x.nome));
  if (nomesCalc.size !== calc.length) return `"${v.titulo}": há colunas calculadas repetidas.`;
  const agregadas = new Set(calc.filter((x) => x.agregada).map((x) => x.nome));
  // Colunas por linha valem como colunas comuns; as agregadas só como valor (medida)
  const todas = [...colunas, ...calc.filter((x) => !x.agregada).map((x) => ({ nome: x.nome, tipo: x.tipo }))];
  const existe = (n: string) => (agregadas.has(n) ? undefined : todas.find((x) => x.nome === n));
  const rotuloDe = (n: string) => calc.find((x) => x.nome === n)?.rotulo ?? n;
  const precisaNumero = (n: string, contagemOk: boolean) => {
    if (agregadas.has(n)) return null;
    const col = existe(n);
    if (!col) return `a coluna "${rotuloDe(n)}" não existe na consulta`;
    if (col.tipo !== 'numero' && !(contagemOk && c.agregacao === 'contagem')) return `a coluna "${rotuloDe(n)}" não é numérica`;
    return null;
  };
  const semAgregada = (n: string, onde: string) => (agregadas.has(n) ? `a coluna calculada "${rotuloDe(n)}" é uma medida (tem SOMA, CONTAR…) e não pode ser usada ${onde}` : null);
  const problemas: (string | null)[] = [];
  if (v.tipo === 'kpi') {
    problemas.push(precisaNumero(c.medida, true));
    if (c.meta) problemas.push(precisaNumero(c.meta, false));
  } else if (v.tipo === 'barra' || v.tipo === 'linha') {
    problemas.push(semAgregada(c.categoria, 'como categoria'));
    if (!existe(c.categoria)) problemas.push(`a coluna "${c.categoria}" não existe na consulta`);
    for (const m of c.medidas) problemas.push(precisaNumero(m, true));
  } else if (v.tipo === 'pizza') {
    problemas.push(semAgregada(c.categoria, 'como categoria'));
    if (!existe(c.categoria)) problemas.push(`a coluna "${c.categoria}" não existe na consulta`);
    problemas.push(precisaNumero(c.medida, true));
  } else {
    for (const n of c.colunas) problemas.push(semAgregada(n, 'na tabela, que mostra linha a linha') ?? (!existe(n) ? `a coluna "${n}" não existe na consulta` : null));
    (c.destaques ?? []).forEach((d: any, i: number) => {
      if (!existe(d.coluna)) problemas.push(`o destaque ${i + 1} usa a coluna "${d.coluna}", que não existe na consulta`);
      if (d.alvo === 'celula') {
        const alvo = d.colunaAlvo ?? d.coluna;
        if (!existe(alvo)) problemas.push(`o destaque ${i + 1} pinta a coluna "${alvo}", que não existe na consulta`);
        else if (c.colunas.length && !c.colunas.includes(alvo)) problemas.push(`o destaque ${i + 1} pinta a coluna "${alvo}", que não está marcada para aparecer na tabela`);
      }
      if (!d.corFundo && !d.corFonte) problemas.push(`escolha uma cor para o destaque ${i + 1}`);
      if (!['vazio', 'nao_vazio'].includes(d.condicao) && !String(d.valor ?? '').trim()) problemas.push(`informe o valor do destaque ${i + 1}`);
    });
    for (const [n, t] of Object.entries(c.totais ?? {})) {
      if (!existe(n)) problemas.push(`o total usa a coluna "${n}", que não existe na consulta`);
      else if (c.colunas.length && !c.colunas.includes(n)) problemas.push(`o total usa a coluna "${n}", que não está marcada para aparecer na tabela`);
      else if (t !== 'contagem') problemas.push(precisaNumero(n, false));
    }
    if (c.agrupar)
      for (const [n, t] of Object.entries(c.resumos ?? {})) {
        if (!existe(n)) problemas.push(`o agrupamento resume a coluna "${n}", que não existe na consulta`);
        else if (c.colunas.length && !c.colunas.includes(n)) problemas.push(`o agrupamento resume a coluna "${n}", que não está marcada para aparecer na tabela`);
        else if (t !== 'contagem' && t !== 'distintos') problemas.push(precisaNumero(n, false));
      }
  }
  (c.filtrosVisual ?? []).forEach((f: any, i: number) => {
    if (agregadas.has(f.coluna)) problemas.push(semAgregada(f.coluna, 'em filtro'));
    else if (!existe(f.coluna)) problemas.push(`o filtro ${i + 1} usa a coluna "${f.coluna}", que não existe na consulta`);
    else if (!['vazio', 'nao_vazio'].includes(f.condicao) && !String(f.valor ?? '').trim()) problemas.push(`informe o valor do filtro ${i + 1}`);
  });
  const p = problemas.find(Boolean);
  return p ? `"${v.titulo}": ${p}.` : null;
}

/* ---------- Cálculo ---------- */

/** Linha de total da tabela: calculada sobre todas as linhas filtradas (não só as 1.000 mostradas) */
function totaisDaTabela(totais: Record<string, string> | undefined, nomes: string[], L: Record<string, unknown>[]) {
  const pares = Object.entries(totais ?? {}).filter(([n]) => nomes.includes(n));
  return pares.length ? Object.fromEntries(pares.map(([n, t]) => [n, agregar(L.map((l) => l[n]), t)])) : undefined;
}

function agregar(valores: unknown[], tipo: string): number | null {
  if (tipo === 'contagem') return valores.filter((v) => v !== null && v !== undefined).length;
  const nums = valores.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (!nums.length) return null;
  switch (tipo) {
    case 'media':
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    case 'minimo':
      return Math.min(...nums);
    case 'maximo':
      return Math.max(...nums);
    default:
      return nums.reduce((a, b) => a + b, 0);
  }
}

/* ---------- Tabela agrupada ---------- */

export type ResumoColuna = 'soma' | 'media' | 'minimo' | 'maximo' | 'contagem' | 'distintos' | 'formula';

/** Resumo válido para a coluna: só números somam, fazem média, mínimo e máximo; nas outras vira contagem */
export function resumoDaColuna(resumo: string | undefined, tipo: string): ResumoColuna | null {
  if (!resumo) return null;
  if (resumo === 'contagem' || resumo === 'distintos') return resumo;
  return tipo === 'numero' ? (resumo as ResumoColuna) : 'contagem';
}

const chaveDoValor = (v: unknown) => (v instanceof Date ? `d${v.getTime()}` : v === null || v === undefined ? 'n' : `${typeof v}:${String(v)}`);

function compararValores(a: unknown, b: unknown) {
  const vazioA = a === null || a === undefined || a === '';
  const vazioB = b === null || b === undefined || b === '';
  if (vazioA || vazioB) return vazioA === vazioB ? 0 : vazioA ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  return colecao.compare(String(a), String(b));
}

/** Uma linha por combinação das colunas sem resumo, em ordem crescente delas */
function agruparLinhas(
  L: Record<string, unknown>[],
  nomes: string[],
  resumo: (n: string) => ResumoColuna | null,
  formula: (n: string, linhas: Record<string, unknown>[]) => number | null,
) {
  const chaves = nomes.filter((n) => !resumo(n));
  const grupos = new Map<string, Record<string, unknown>[]>();
  for (const l of L) {
    const k = chaves.map((n) => chaveDoValor(l[n])).join('|');
    const g = grupos.get(k);
    if (g) g.push(l);
    else grupos.set(k, [l]);
  }
  const linhas = [...grupos.values()].map((ls) =>
    Object.fromEntries(
      nomes.map((n) => {
        const t = resumo(n);
        if (!t) return [n, ls[0][n]];
        if (t === 'formula') return [n, formula(n, ls)];
        if (t === 'distintos') return [n, new Set(ls.map((l) => l[n]).filter((v) => v !== null && v !== undefined).map(chaveDoValor)).size];
        return [n, agregar(ls.map((l) => l[n]), t)];
      }),
    ),
  );
  return linhas.sort((a, b) => {
    for (const n of chaves) {
      const d = compararValores(a[n], b[n]);
      if (d) return d;
    }
    return 0;
  });
}

const colecao = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const textoCategoria = (v: unknown) => (v === null || v === undefined || v === '' ? '(vazio)' : String(v));

/** Agrupa as linhas pela categoria, mantendo a ordem natural (números, datas e texto). */
function agrupar(linhas: Record<string, unknown>[], categoria: string) {
  const grupos = new Map<string, Record<string, unknown>[]>();
  for (const l of linhas) {
    const k = textoCategoria(l[categoria]);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k)!.push(l);
  }
  return [...grupos.entries()].sort((a, b) => colecao.compare(a[0], b[0]));
}

/** A imagem não depende de dados: devolve só a marca do tipo. */
export const DADOS_IMAGEM = { imagem: true } as const;
export const DADOS_TEXTO = { texto: true } as const;

/** Imagem e texto não consultam dados */
export const semConsulta = (tipo: string) => tipo === 'imagem' || tipo === 'texto';
export const dadosSemConsulta = (tipo: string) => (tipo === 'texto' ? DADOS_TEXTO : DADOS_IMAGEM);

/**
 * Aplica as colunas calculadas: as por linha viram campos de cada linha (e colunas
 * do resultado); as agregadas ficam para o cálculo por grupo.
 */
function comCalculadas(c: any, r: ResultadoConsulta) {
  const calc = prepararCalculadas(c.calculadas, r.colunas);
  if (!calc.length) return { r, agregadas: new Map<string, CalculadaPronta>() };
  const porLinha = calc.filter((x) => !x.agregada);
  const linhas = porLinha.length
    ? r.linhas.map((l) => {
        const nova: Record<string, unknown> = { ...l };
        for (const x of porLinha) nova[x.nome] = avaliarLinha(x.arvore, nova) ?? null;
        return nova;
      })
    : r.linhas;
  return {
    r: { ...r, linhas, colunas: [...r.colunas, ...porLinha.map((x) => ({ nome: x.nome, tipo: x.tipo }))] } as ResultadoConsulta,
    agregadas: new Map(calc.filter((x) => x.agregada).map((x) => [x.nome, x])),
  };
}

export function calcularVisual(v: Visual, rOriginal: ResultadoConsulta) {
  if (semConsulta(v.tipo)) return dadosSemConsulta(v.tipo);
  const c = v.config as any;
  const { r, agregadas } = comCalculadas(c, rOriginal);
  /** Valor de uma medida num grupo: a fórmula agregada, ou a coluna com a agregação escolhida */
  const valorDe = (m: string, linhas: Record<string, unknown>[], tipo: string = c.agregacao) => {
    const calc = agregadas.get(m);
    return calc ? avaliarAgregada(calc.arvore, linhas) : agregar(linhas.map((l) => l[m]), tipo);
  };
  const L = filtrarLinhas(r.linhas, c.filtrosVisual ?? []);
  const aviso = r.truncado ? 'A consulta trouxe mais linhas do que o limite; o visual usa só uma parte delas.' : null;

  switch (v.tipo) {
    case 'kpi': {
      const valor = valorDe(c.medida, L);
      const meta = c.meta ? valorDe(c.meta, L, c.agregacao === 'contagem' ? 'soma' : c.agregacao) : null;
      return { valor, meta, percentualMeta: meta ? (valor ?? 0) / meta * 100 : null, linhas: L.length, aviso };
    }
    case 'barra':
    case 'linha': {
      let grupos = agrupar(L, c.categoria).map(([cat, ls]) => ({
        cat,
        valores: (c.medidas as string[]).map((m) => valorDe(m, ls)),
      }));
      if (v.tipo === 'barra' && c.ordenar !== 'categoria') {
        const total = (g: (typeof grupos)[number]) => g.valores.reduce<number>((a, b) => a + (b ?? 0), 0);
        grupos.sort((a, b) => (c.ordenar === 'valor_desc' ? total(b) - total(a) : total(a) - total(b)));
      }
      const omitidas = v.tipo === 'barra' && c.limite && grupos.length > c.limite ? grupos.length - c.limite : 0;
      if (omitidas) grupos = grupos.slice(0, c.limite);
      return {
        categorias: grupos.map((g) => g.cat),
        series: (c.medidas as string[]).map((m, i) => ({ nome: m, valores: grupos.map((g) => g.valores[i]) })),
        omitidas,
        aviso,
      };
    }
    case 'pizza': {
      const grupos = agrupar(L, c.categoria)
        .map(([cat, ls]) => ({ cat, ls, valor: valorDe(c.medida, ls) ?? 0 }))
        .filter((g) => g.valor > 0)
        .sort((a, b) => b.valor - a.valor);
      const principais = grupos.slice(0, c.limite - 1);
      const resto = grupos.slice(c.limite - 1);
      // "Outros": a medida calculada sobre as linhas que sobraram (vale também para médias e percentuais)
      const outros = () => (agregadas.has(c.medida) ? valorDe(c.medida, resto.flatMap((g) => g.ls)) ?? 0 : resto.reduce((a, b) => a + b.valor, 0));
      const fatias = resto.length > 1 ? [...principais, { cat: 'Outros', valor: outros() }] : grupos.slice(0, c.limite);
      return { fatias: fatias.map((f) => ({ nome: f.cat, valor: f.valor })), aviso };
    }
    case 'tabela': {
      const nomes: string[] = c.colunas.length ? c.colunas : r.colunas.map((x) => x.nome);
      const tipoBase = (n: string) => r.colunas.find((x) => x.nome === n)?.tipo ?? ('texto' as const);
      // Agrupando: uma linha por combinação das colunas sem resumo; as com resumo são calculadas no grupo
      const resumo = c.agrupar ? (n: string) => (agregadas.has(n) ? 'formula' : resumoDaColuna(c.resumos?.[n], tipoBase(n))) : () => null;
      const colunas = nomes.map((n) => {
        const x = r.colunas.find((k) => k.nome === n) ?? { nome: n, tipo: 'texto' as const };
        return resumo(n) ? { ...x, tipo: 'numero' as const } : x;
      });
      const base = c.agrupar ? agruparLinhas(L, nomes, resumo, (n, ls) => valorDe(n, ls)) : L;
      const visiveis = base.slice(0, 1000);
      const estilos = aplicarDestaques(visiveis, nomes, c.destaques ?? []);
      return {
        colunas,
        linhas: visiveis.map((l) => nomes.map((n) => l[n] ?? null)),
        estilos: estilos.some(Boolean) ? estilos : undefined,
        marcador: (c.destaques ?? []).some((d: any) => d.alvo === 'marcador'),
        // O total é o das linhas da tabela (agrupadas, quando agrupa), sobre todas e não só as 1.000 mostradas
        totais: totaisDaTabela(c.totais, nomes, base),
        total: base.length,
        agrupada: c.agrupar ? nomes.filter((n) => resumo(n)) : undefined,
        aviso: base.length > 1000 ? 'Mostrando as primeiras 1.000 linhas.' : aviso,
      };
    }
  }
}
