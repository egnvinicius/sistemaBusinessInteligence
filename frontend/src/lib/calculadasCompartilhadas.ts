import type { Calculada } from '../components/paineis/ColunasCalculadas';
import { semReferencias } from '../components/paineis/ColunasCalculadas';

/**
 * Colunas calculadas compartilhadas: num painel (ou análise), todos os visuais da mesma
 * consulta (ou cubo) usam a mesma lista. Cada visual guarda uma cópia da lista no próprio
 * config, então o servidor continua calculando visual a visual, sem mudança de banco.
 */

interface VisualComOrigem {
  chave: string;
  tipo: string;
  titulo: string;
  consultaId: number;
  config: Record<string, any>;
}

const usaDados = (v: VisualComOrigem) => v.tipo !== 'imagem' && v.tipo !== 'texto';
const lista = (v: VisualComOrigem): Calculada[] => (Array.isArray(v.config.calculadas) ? v.config.calculadas : []);
const igual = (a: Calculada, b: Calculada) => a.formula === b.formula && a.rotulo === b.rotulo;

/** Lista em uso para uma origem (a união das listas dos visuais dela, na ordem em que aparecem) */
export function calculadasDaOrigem(visuais: VisualComOrigem[], origem: number): Calculada[] {
  const saida: Calculada[] = [];
  for (const v of visuais) {
    if (v.consultaId !== origem || !usaDados(v)) continue;
    for (const c of lista(v)) if (!saida.some((x) => x.nome === c.nome)) saida.push(c);
  }
  return saida;
}

/** Troca o nome técnico de uma coluna calculada em tudo o que o visual usa */
function renomear(config: Record<string, any>, de: string, para: string): Record<string, any> {
  const troca = (x: unknown) => (x === de ? para : x);
  const c: Record<string, any> = { ...config };
  for (const k of ['medida', 'meta', 'categoria']) c[k] = troca(c[k]);
  if (Array.isArray(c.medidas)) c.medidas = c.medidas.map(troca);
  if (Array.isArray(c.colunas)) c.colunas = c.colunas.map(troca);
  if (Array.isArray(c.filtrosVisual)) c.filtrosVisual = c.filtrosVisual.map((f: any) => ({ ...f, coluna: troca(f.coluna) }));
  if (Array.isArray(c.destaques)) c.destaques = c.destaques.map((d: any) => ({ ...d, coluna: troca(d.coluna) }));
  for (const k of ['rotulos', 'cores', 'formatos', 'totais']) {
    if (c[k] && de in c[k]) {
      const { [de]: valor, ...resto } = c[k];
      c[k] = { ...resto, [para]: valor };
    }
  }
  const ref = new RegExp(`\\[${de}\\]`, 'g');
  c.calculadas = lista({ config: c } as VisualComOrigem).map((x) => ({ ...x, nome: troca(x.nome) as string, formula: x.formula.replace(ref, `[${para}]`) }));
  return c;
}

/**
 * Deixa todos os visuais de cada origem com a mesma lista. Quando dois visuais têm colunas
 * com o mesmo nome técnico e fórmulas diferentes (de antes do compartilhamento, ou de um
 * visual incluído de outro painel), a do visual que vem depois ganha outro nome.
 */
export function unificarCalculadas<T extends VisualComOrigem>(visuais: T[]): T[] {
  const porOrigem = new Map<number, Calculada[]>();
  const ajustados = visuais.map((v) => {
    if (!usaDados(v)) return v;
    const comum = porOrigem.get(v.consultaId) ?? [];
    let config = v.config;
    for (const c of lista(v)) {
      const mesmoNome = comum.find((x) => x.nome === c.nome);
      if (mesmoNome && igual(mesmoNome, c)) continue;
      // Mesma fórmula com outro nome técnico: aproveita a que já existe
      const mesmaFormula = comum.find((x) => igual(x, c));
      if (mesmaFormula) {
        config = renomear(config, c.nome, mesmaFormula.nome);
        continue;
      }
      if (mesmoNome) {
        const usados = new Set([...comum, ...lista({ ...v, config })].map((x) => x.nome));
        let n = 2;
        while (usados.has(`${c.nome.slice(0, 32)}_${n}`)) n++;
        const novo = `${c.nome.slice(0, 32)}_${n}`;
        config = renomear(config, c.nome, novo);
        comum.push({ ...c, nome: novo, formula: lista({ ...v, config }).find((x) => x.nome === novo)!.formula });
      } else {
        comum.push(c);
      }
    }
    porOrigem.set(v.consultaId, comum);
    return config === v.config ? v : { ...v, config };
  });
  return ajustados.map((v) => {
    if (!usaDados(v)) return v;
    const comum = porOrigem.get(v.consultaId) ?? [];
    const atual = lista(v);
    const mesma = atual.length === comum.length && atual.every((c, i) => c.nome === comum[i].nome && igual(c, comum[i]));
    return mesma ? v : { ...v, config: { ...v.config, calculadas: comum } };
  });
}

/**
 * Grava um visual editado e leva a lista de colunas calculadas dele para os outros visuais
 * da mesma origem (as excluídas saem de onde estavam sendo usadas).
 */
export function aplicarComCalculadas<T extends VisualComOrigem>(visuais: T[], editado: T): T[] {
  const novas = usaDados(editado) ? lista(editado) : null;
  const nomes = new Set((novas ?? []).map((c) => c.nome));
  const atualizados = visuais.map((v) => {
    if (v.chave === editado.chave) return editado;
    if (!novas || v.consultaId !== editado.consultaId || !usaDados(v)) return v;
    const config = lista(v)
      .filter((c) => !nomes.has(c.nome))
      .reduce((cfg, c) => semReferencias(cfg, c.nome), v.config);
    return { ...v, config: { ...config, calculadas: novas } };
  });
  const lista2 = atualizados.some((v) => v.chave === editado.chave) ? atualizados : [...atualizados, editado];
  return unificarCalculadas(lista2);
}

/** Títulos dos outros visuais da mesma origem que usam uma coluna calculada */
export function usosDaCalculada(visuais: VisualComOrigem[], origem: number, nome: string, exceto: string): string[] {
  return visuais
    .filter((v) => v.chave !== exceto && v.consultaId === origem && usaDados(v))
    .filter((v) => {
      const c = v.config;
      return (
        c.medida === nome ||
        c.meta === nome ||
        c.categoria === nome ||
        (c.medidas ?? []).includes(nome) ||
        (c.colunas ?? []).includes(nome) ||
        (c.filtrosVisual ?? []).some((f: any) => f.coluna === nome) ||
        (c.destaques ?? []).some((d: any) => d.coluna === nome)
      );
    })
    .map((v) => v.titulo || 'Sem título');
}
