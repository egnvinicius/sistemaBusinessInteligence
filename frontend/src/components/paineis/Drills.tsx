import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CAlert, CButton, CFormInput, CFormSelect, CFormSwitch, CModal, CModalBody, CModalFooter, CModalHeader, CModalTitle } from '@coreui/react-pro';
import CIcon from '@coreui/icons-react';
import { cilArrowLeft, cilCopy, cilLayers, cilLink, cilPencil, cilPlus, cilTrash } from '@coreui/icons';
import { mensagemDeErro } from '../../api/client';
import { rotuloColuna } from '../../lib/graficos';
import { descreverFiltros, NOME_CONDICAO, type FiltroVisual } from '../../lib/filtrosVisual';
import { Visual, type DadosVisual, type TipoVisual } from './Visual';

/* =========================================================
   Drills: visuais existentes (copiados) que abrem numa janela
   sobre o painel, filtrados pelo item clicado. A ligação é pelas
   colunas de mesmo nome e tipo; o Desenvolvedor pode escolher
   os pares de colunas (ligação manual).
   ========================================================= */

export type TipoDrill = Exclude<TipoVisual, 'imagem' | 'texto'>;

export interface DrillConfig {
  id: string;
  filtrarItem: boolean;
  manterFiltros: boolean;
  ligacoes: { de: string; para: string }[];
  /** Painéis: objeto da biblioteca que a drill abre (alterar o objeto muda todas as drills que o usam) */
  objetoId?: number;
  /** Nome da drill nas abas (padrão: título do objeto) */
  titulo?: string;
  /** Análises: cópia do visual dentro da drill */
  visual?: { tipo: TipoDrill; titulo: string; consultaId?: number | null; cuboId?: number | null; config: Record<string, any> };
}

/** Resumo de um objeto da biblioteca */
export interface ObjetoResumo {
  id: number;
  tipo: TipoVisual;
  titulo: string;
  /** Objeto de painel (consulta) ou de análise (cubo) */
  consultaId: number | null;
  cuboId?: number | null;
}

/** Nome da drill (abas, caminho e lista) */
export const rotuloDrill = (d: DrillConfig, objeto?: { titulo: string }) => d.titulo?.trim() || objeto?.titulo || d.visual?.titulo || 'Drill';

export type Cond =
  | { coluna: string; tipo: 'em'; valores: (string | number)[] }
  | { coluna: string; tipo: 'periodo'; de: string | null; ate: string | null }
  | { coluna: string; tipo: 'vazio' };

export interface PedidoDrill {
  caminho: string[];
  item: Record<string, unknown>;
  herdados: Cond[];
  semFiltros: boolean;
}

export interface RespostaDrill {
  id: string;
  tipo: TipoDrill;
  titulo: string;
  config: Record<string, any>;
  dados?: DadosVisual;
  erro?: string;
  herdados: Cond[];
  /** Nome das colunas filtradas pelo item clicado (Nome exibido na origem ou alias) */
  rotulos?: Record<string, string>;
  /** Alias de cada coluna filtrada */
  aliases?: Record<string, string>;
  /** Filtros dos visuais de origem que também valem nesta drill */
  filtrosOrigem?: FiltroVisual[];
  semFiltros: boolean;
}

interface ColunaInfo {
  nome: string;
  tipo: 'numero' | 'texto' | 'data';
}

export const TIPOS_DRILL: TipoDrill[] = ['kpi', 'barra', 'linha', 'pizza', 'tabela'];

let contador = 0;
export const novoIdDrill = () => `d${Date.now().toString(36)}${(contador++).toString(36)}`.slice(0, 24);

/** Item clicado, para limpar valores muito grandes antes de mandar */
const limparItem = (item: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(item)
      .slice(0, 80)
      .map(([k, v]) => [
        k,
        typeof v === 'string'
          ? v.slice(0, 500)
          : typeof v === 'number' || typeof v === 'boolean' || v === null
            ? v
            : v === undefined
              ? null
              : String(v).slice(0, 500),
      ]),
  );

const dataBr = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};

/** "Filial: Curitiba", "Emissão: 01/01/2024"… */
export function descreverConds(conds: Cond[], rotulos?: Record<string, string>) {
  return conds.map((c) => {
    const nome = rotulos?.[c.coluna]?.trim() || rotuloColuna(c.coluna);
    if (c.tipo === 'vazio') return { nome, valor: '(vazio)' };
    if (c.tipo === 'periodo') return { nome, valor: c.de === c.ate ? dataBr(c.de ?? '') : `${c.de ? dataBr(c.de) : '…'} a ${c.ate ? dataBr(c.ate) : '…'}` };
    return { nome, valor: c.valores.map((v) => (typeof v === 'number' ? v.toLocaleString('pt-BR') : v)).join(', ') };
  });
}

/* ---------- Janela da drill (quem lê o painel) ---------- */

interface Nivel {
  /** Título do visual de onde a drill saiu */
  origem: string;
  /** Ids das drills até o visual de origem */
  base: string[];
  drills: DrillConfig[];
  escolhida: number;
  item: Record<string, unknown>;
  herdados: Cond[];
  /** Nomes das colunas herdadas dos níveis anteriores */
  rotulos: Record<string, string>;
  semFiltros: boolean;
  resposta?: RespostaDrill;
  erro?: string;
}

interface PropsJanela {
  origem: { titulo: string; drills: DrillConfig[] };
  item: Record<string, unknown>;
  abrir: (pedido: PedidoDrill) => Promise<RespostaDrill>;
  onFechar: () => void;
}

/**
 * Janela sobre o painel com a drill do item clicado. Dentro dela, um visual que também
 * tem drills abre o próximo nível (encadeado), com o caminho no topo para voltar.
 */
export function JanelaDrill({ origem, item, abrir, onFechar }: PropsJanela) {
  const [niveis, setNiveis] = useState<Nivel[]>(() => [
    { origem: origem.titulo, base: [], drills: origem.drills, escolhida: 0, item: limparItem(item), herdados: [], rotulos: {}, semFiltros: false },
  ]);
  const atual = niveis[niveis.length - 1];
  const drill = atual.drills[atual.escolhida];

  useEffect(() => {
    if (!drill || atual.resposta || atual.erro) return;
    let ativo = true;
    const nivel = niveis.length - 1;
    abrir({ caminho: [...atual.base, drill.id], item: atual.item, herdados: atual.herdados, semFiltros: atual.semFiltros })
      .then((r) => ativo && setNiveis((ns) => ns.map((n, i) => (i === nivel ? { ...n, resposta: r } : n))))
      .catch((e) => ativo && setNiveis((ns) => ns.map((n, i) => (i === nivel ? { ...n, erro: mensagemDeErro(e) } : n))));
    return () => {
      ativo = false;
    };
  }, [niveis.length, atual.escolhida, atual.resposta, atual.erro]); // eslint-disable-line react-hooks/exhaustive-deps

  const escolher = (i: number) => setNiveis((ns) => ns.map((n, k) => (k === ns.length - 1 ? { ...n, escolhida: i, resposta: undefined, erro: undefined } : n)));
  const voltarPara = (k: number) => setNiveis((ns) => ns.slice(0, k + 1));
  const r = atual.resposta;
  // Nome exibido no visual da drill > nome do item clicado > nome dos níveis anteriores > alias da coluna
  const preenchidos = (o?: Record<string, unknown>) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => typeof v === 'string' && v.trim())) as Record<string, string>;
  const nomes: Record<string, string> = { ...preenchidos(r?.aliases), ...atual.rotulos, ...preenchidos(r?.rotulos), ...preenchidos(r?.config.rotulos) };
  const filtros = r ? descreverConds(r.herdados, nomes) : [];
  // Filtros do visual de origem: um por etiqueta; com "OU", uma etiqueta só com a regra inteira
  const filtrosOrigem = r?.filtrosOrigem ?? [];
  const nomeDe = (c: string) => nomes[c]?.trim() || rotuloColuna(c);
  const doVisual = filtrosOrigem.some((f) => f.ligacao === 'ou')
    ? [{ nome: 'Filtro do visual', valor: descreverFiltros(filtrosOrigem, Object.fromEntries(filtrosOrigem.map((f) => [f.coluna, nomeDe(f.coluna)]))) }]
    : filtrosOrigem.map((f) => ({
        nome: nomeDe(f.coluna),
        valor: `${NOME_CONDICAO[f.condicao] ?? f.condicao}${f.condicao === 'vazio' || f.condicao === 'nao_vazio' ? '' : /^\s*exec\s*=/i.test(f.valor) ? ' (expressão calculada)' : ` ${f.valor}`}`,
      }));
  const proximas: DrillConfig[] = r?.config.drills ?? [];

  const abrirProxima = (itemNovo: Record<string, unknown>) => {
    if (!r || !proximas.length) return;
    setNiveis((ns) => [
      ...ns,
      {
        origem: r.titulo,
        base: [...atual.base, drill.id],
        drills: proximas,
        escolhida: 0,
        item: limparItem(itemNovo),
        herdados: r.herdados,
        rotulos: nomes,
        semFiltros: r.semFiltros,
      },
    ]);
  };

  return (
    <CModal
      visible
      size="xl"
      alignment="center"
      onClose={onFechar}
      container={(document.fullscreenElement as HTMLElement | null) ?? undefined}
      className="janela-drill"
    >
      <CModalHeader>
        <CModalTitle>
          <nav aria-label="Caminho da drill">
            <ol className="drill-caminho">
              {niveis.map((n, k) => (
                <Fragment key={k}>
                  <li>
                    {k === 0 ? (
                      <span>{n.origem}</span>
                    ) : (
                      <button type="button" className="btn btn-link p-0" onClick={() => voltarPara(k - 1)}>
                        {n.origem}
                      </button>
                    )}
                  </li>
                  <li aria-current={k === niveis.length - 1 ? 'page' : undefined}>
                    <strong>{n.drills[n.escolhida] ? rotuloDrill(n.drills[n.escolhida]) : ''}</strong>
                  </li>
                </Fragment>
              ))}
            </ol>
          </nav>
        </CModalTitle>
      </CModalHeader>
      <CModalBody>
        <div className="drill-topo">
          {niveis.length > 1 && (
            <CButton size="sm" color="secondary" variant="outline" onClick={() => voltarPara(niveis.length - 2)}>
              <CIcon icon={cilArrowLeft} className="me-1" />
              Voltar
            </CButton>
          )}
          {atual.drills.length > 1 && (
            <div className="drill-abas" role="tablist" aria-label="Drills deste visual">
              {atual.drills.map((d, i) => (
                <button
                  key={d.id}
                  type="button"
                  role="tab"
                  aria-selected={i === atual.escolhida}
                  className={i === atual.escolhida ? 'ativo' : ''}
                  onClick={() => escolher(i)}
                >
                  {rotuloDrill(d)}
                </button>
              ))}
            </div>
          )}
          <ul className="drill-filtros" aria-label="Filtrado por">
            {filtros.map((f) => (
              <li key={f.nome}>
                <span>{f.nome}:</span> {f.valor}
              </li>
            ))}
            {doVisual.map((f, i) => (
              <li key={`v${i}`} className="do-visual" title="Filtro do visual de origem">
                <span>{f.nome}:</span> {f.valor}
              </li>
            ))}
            {r && !filtros.length && !doVisual.length && <li className="sem">Sem filtro do item</li>}
            {r?.semFiltros && <li className="sem">Sem os filtros do painel</li>}
          </ul>
        </div>
        <div className={`drill-area drill-area--${r?.tipo ?? drill?.visual?.tipo ?? 'tabela'}`}>
          {atual.erro ? (
            <CAlert color="danger" className="mb-0">
              {atual.erro}
            </CAlert>
          ) : (
            <Visual
              tipo={r?.tipo ?? drill?.visual?.tipo ?? 'tabela'}
              titulo={r?.titulo ?? (drill ? rotuloDrill(drill) : '')}
              config={r?.config ?? drill?.visual?.config ?? {}}
              dados={r?.dados}
              erro={r?.erro}
              carregando={!r}
              onItem={proximas.length ? abrirProxima : undefined}
            />
          )}
        </div>
        {proximas.length > 0 && r?.dados && <p className="form-text mb-0 mt-2">Este visual também tem drill: clique num item para abrir o próximo nível.</p>}
      </CModalBody>
      <CModalFooter>
        <CButton color="secondary" variant="ghost" onClick={onFechar}>
          Fechar
        </CButton>
      </CModalFooter>
    </CModal>
  );
}

/* ---------- Configurar as drills de um visual (quem monta) ---------- */

/** Visual existente escolhido para virar drill */
export interface EscolhaDrill {
  tipo: TipoDrill;
  titulo: string;
  fonteId: number;
  config: Record<string, any>;
  /** Objeto da biblioteca: a drill aponta para ele em vez de guardar uma cópia */
  objetoId?: number;
}

interface PropsEditor {
  /** Título do visual que recebe as drills */
  titulo: string;
  /** Tipo e configuração do visual de origem (para mostrar a ligação) */
  origem: { tipo: TipoVisual; fonteId: number; config: Record<string, any> };
  drills: DrillConfig[];
  /** "consultaId" nos painéis, "cuboId" nas análises */
  campoFonte: 'consultaId' | 'cuboId';
  colunasDe: (fonteId: number) => ColunaInfo[] | undefined;
  nomeFonte: (fonteId: number) => string | undefined;
  /** Desenvolvedor: pode criar ligação manual */
  podeLigar: boolean;
  /** Tela "Incluir existente" para escolher o visual da drill */
  incluir: (onEscolher: (e: EscolhaDrill) => void, onFechar: () => void) => ReactNode;
  /** Editor do visual da drill copiada (análises) */
  editar?: (v: NonNullable<DrillConfig['visual']>, onAplicar: (v: NonNullable<DrillConfig['visual']>) => void, onFechar: () => void) => ReactNode;
  /** Painéis: objetos da biblioteca usados nas drills */
  objeto?: (id: number) => ObjetoResumo | undefined;
  /** Painéis: altera o objeto da drill (o visual ou as drills dele), gravando na biblioteca */
  editarObjeto?: (id: number, aba: 'visual' | 'drills', onFechar: () => void) => ReactNode;
  nivel?: number;
  onFechar: () => void;
  onAplicar: (drills: DrillConfig[]) => void;
}

const MAX_DRILLS = 5;
const MAX_NIVEL = 4;
const pareceChave = (n: string) => /^(cd|id|cod|codigo|nr|num|numero|seq)(_|$)|_(id|cd|cod|codigo|nr|num)$/i.test(n);

/** Colunas que ligam sozinhas (mesmo nome e tipo), igual ao servidor */
function ligacaoAutomatica(origem: PropsEditor['origem'], cols: ColunaInfo[], destino: ColunaInfo[]) {
  const categoria: string | null = typeof origem.config.categoria === 'string' ? origem.config.categoria : null;
  const doItem =
    origem.tipo === 'tabela'
      ? cols.filter((c) => !(origem.config.colunas ?? []).length || origem.config.colunas.includes(c.nome))
      : origem.tipo === 'kpi'
        ? []
        : cols.filter((c) => c.nome === categoria);
  return doItem
    .map((c) => ({ de: c, para: destino.find((d) => d.nome.toLowerCase() === c.nome.toLowerCase() && d.tipo === c.tipo) }))
    .filter((p): p is { de: ColunaInfo; para: ColunaInfo } => !!p.para)
    .filter((p) => p.de.nome === categoria || p.de.tipo !== 'numero' || pareceChave(p.de.nome));
}

export function EditorDrills(props: PropsEditor) {
  const { titulo, origem, campoFonte, colunasDe, nomeFonte, podeLigar, incluir, editar, objeto, editarObjeto, nivel = 1, onFechar, onAplicar } = props;
  const [drills, setDrills] = useState<DrillConfig[]>(() => structuredClone(props.drills ?? []));
  const [incluindo, setIncluindo] = useState(false);
  const [editando, setEditando] = useState<number | null>(null);
  const [internas, setInternas] = useState<number | null>(null);
  const [noObjeto, setNoObjeto] = useState<{ id: number; aba: 'visual' | 'drills' } | null>(null);
  const colsOrigem = useMemo(() => colunasDe(origem.fonteId) ?? [], [origem.fonteId]); // eslint-disable-line react-hooks/exhaustive-deps

  const mudar = (i: number, fn: (d: DrillConfig) => DrillConfig) => setDrills((ds) => ds.map((d, k) => (k === i ? fn(d) : d)));
  const fonteDe = (d: DrillConfig) => (d.objetoId ? (objeto?.(d.objetoId)?.[campoFonte] ?? 0) : Number(d.visual?.[campoFonte]));

  return (
    <>
      <CModal visible size="lg" alignment="center" backdrop="static" onClose={onFechar} scrollable>
        <CModalHeader>
          <CModalTitle>Drills de "{titulo}"</CModalTitle>
        </CModalHeader>
        <CModalBody>
          <p className="text-body-secondary">
            {origem.tipo === 'kpi'
              ? 'Ao clicar no número, a drill abre numa janela sobre o painel.'
              : origem.tipo === 'tabela'
                ? 'Ao clicar numa linha, a drill abre numa janela sobre o painel, filtrada pelos valores dessa linha.'
                : 'Ao clicar numa barra, ponto ou fatia, a drill abre numa janela sobre o painel, filtrada por esse item.'}{' '}
            A ligação é feita pelas colunas de mesmo nome e tipo.
          </p>
          {drills.length === 0 && <p className="lista-vazia">Nenhuma drill ainda. Escolha um visual que já existe para abrir a partir deste.</p>}
          <ol className="lista-drills">
            {drills.map((d, i) => {
              const destino = colunasDe(fonteDe(d)) ?? [];
              const auto = ligacaoAutomatica(origem, colsOrigem, destino);
              const manual = d.ligacoes.length > 0;
              const obj = d.objetoId ? objeto?.(d.objetoId) : undefined;
              const nome = rotuloDrill(d, obj);
              const qtdInternas = d.visual?.config.drills?.length ?? 0;
              const podeEditar = d.objetoId ? !!editarObjeto && !!obj : !!editar;
              return (
                <li key={d.id} className="drill-item">
                  <div className="drill-item-cabeca">
                    <CFormInput
                      size="sm"
                      aria-label="Título da drill"
                      value={d.objetoId ? (d.titulo ?? '') : (d.visual?.titulo ?? '')}
                      placeholder={obj?.titulo}
                      maxLength={120}
                      onChange={(e) =>
                        mudar(i, (x) => (x.objetoId ? { ...x, titulo: e.target.value } : { ...x, visual: { ...x.visual!, titulo: e.target.value } }))
                      }
                    />
                    <span
                      className="drill-item-fonte"
                      title={d.objetoId ? 'Objeto da biblioteca: alterar o objeto muda todas as drills que o usam' : undefined}
                    >
                      {d.objetoId
                        ? obj
                          ? `Objeto: ${obj.titulo} · ${nomeFonte(Number(obj[campoFonte])) ?? ''}`
                          : 'Objeto não encontrado'
                        : `${nomeFonte(fonteDe(d)) ?? 'Origem não encontrada'}${!editar ? ' · vira objeto ao salvar' : ''}`}
                    </span>
                    <div className="drill-item-acoes">
                      {podeEditar && (
                        <CButton
                          size="sm"
                          color="secondary"
                          variant="ghost"
                          title={d.objetoId ? 'Configurar o objeto (muda em todos os lugares que o usam)' : 'Configurar o visual da drill'}
                          onClick={() => (d.objetoId ? setNoObjeto({ id: d.objetoId, aba: 'visual' }) : setEditando(i))}
                        >
                          <CIcon icon={cilPencil} />
                          <span className="visually-hidden">Configurar {nome}</span>
                        </CButton>
                      )}
                      {podeEditar && (d.objetoId || nivel < MAX_NIVEL) && (
                        <CButton
                          size="sm"
                          color="secondary"
                          variant="ghost"
                          title="Drills desta drill (próximo nível)"
                          onClick={() => (d.objetoId ? setNoObjeto({ id: d.objetoId, aba: 'drills' }) : setInternas(i))}
                        >
                          <CIcon icon={cilLayers} />
                          {qtdInternas > 0 && <span className="ms-1">{qtdInternas}</span>}
                          <span className="visually-hidden">Drills de {nome}</span>
                        </CButton>
                      )}
                      <CButton size="sm" color="danger" variant="ghost" title="Remover a drill" onClick={() => setDrills((ds) => ds.filter((_, k) => k !== i))}>
                        <CIcon icon={cilTrash} />
                        <span className="visually-hidden">Remover {nome}</span>
                      </CButton>
                    </div>
                  </div>
                  <div className="drill-item-opcoes">
                    <CFormSwitch
                      id={`dr-item-${d.id}`}
                      label="Filtrar pelo item clicado"
                      checked={d.filtrarItem}
                      onChange={(e) => mudar(i, (x) => ({ ...x, filtrarItem: e.target.checked }))}
                    />
                    <CFormSwitch
                      id={`dr-filtros-${d.id}`}
                      label={`Manter os filtros do ${campoFonte === 'cuboId' ? 'topo da análise' : 'painel'}`}
                      checked={d.manterFiltros}
                      onChange={(e) => mudar(i, (x) => ({ ...x, manterFiltros: e.target.checked }))}
                    />
                  </div>
                  {d.filtrarItem && origem.tipo !== 'kpi' && (
                    <div className="drill-item-ligacao">
                      <CIcon icon={cilLink} size="sm" className="me-1" />
                      {manual ? (
                        <span>Ligação manual: {d.ligacoes.map((l) => `${l.de} → ${l.para}`).join(', ')}</span>
                      ) : auto.length ? (
                        <span>Liga por {auto.map((p) => p.de.nome).join(', ')} (mesmo nome e tipo)</span>
                      ) : (
                        <span className="text-warning-emphasis">Sem coluna de mesmo nome e tipo: a drill abre sem o filtro do item.</span>
                      )}
                    </div>
                  )}
                  {podeLigar && d.filtrarItem && origem.tipo !== 'kpi' && (
                    <details className="drill-ligacao-manual" open={manual}>
                      <summary>Ligação manual (Desenvolvedor)</summary>
                      {d.ligacoes.map((l, k) => (
                        <div key={k} className="drill-par">
                          <CFormSelect
                            size="sm"
                            aria-label="Coluna da origem"
                            value={l.de}
                            onChange={(e) => mudar(i, (x) => ({ ...x, ligacoes: x.ligacoes.map((y, j) => (j === k ? { ...y, de: e.target.value } : y)) }))}
                          >
                            {colsOrigem.map((c) => (
                              <option key={c.nome} value={c.nome}>
                                {c.nome}
                              </option>
                            ))}
                          </CFormSelect>
                          <span aria-hidden="true">→</span>
                          <CFormSelect
                            size="sm"
                            aria-label="Coluna da drill"
                            value={l.para}
                            onChange={(e) => mudar(i, (x) => ({ ...x, ligacoes: x.ligacoes.map((y, j) => (j === k ? { ...y, para: e.target.value } : y)) }))}
                          >
                            {destino.map((c) => (
                              <option key={c.nome} value={c.nome}>
                                {c.nome}
                              </option>
                            ))}
                          </CFormSelect>
                          <CButton
                            size="sm"
                            color="danger"
                            variant="ghost"
                            title="Tirar este par"
                            onClick={() => mudar(i, (x) => ({ ...x, ligacoes: x.ligacoes.filter((_, j) => j !== k) }))}
                          >
                            <CIcon icon={cilTrash} />
                            <span className="visually-hidden">Tirar o par</span>
                          </CButton>
                        </div>
                      ))}
                      <CButton
                        size="sm"
                        color="primary"
                        variant="ghost"
                        disabled={!colsOrigem.length || !destino.length || d.ligacoes.length >= 20}
                        onClick={() =>
                          mudar(i, (x) => ({
                            ...x,
                            ligacoes: [...x.ligacoes, { de: auto[0]?.de.nome ?? colsOrigem[0].nome, para: auto[0]?.para.nome ?? destino[0].nome }],
                          }))
                        }
                      >
                        <CIcon icon={cilPlus} className="me-1" />
                        Par de colunas
                      </CButton>
                      <div className="form-text">Com pares escolhidos, a ligação automática deixa de valer para esta drill.</div>
                    </details>
                  )}
                </li>
              );
            })}
          </ol>
          <CButton color="primary" variant="outline" disabled={drills.length >= MAX_DRILLS} onClick={() => setIncluindo(true)}>
            <CIcon icon={cilCopy} className="me-1" />
            Adicionar drill (visual existente)
          </CButton>
          {drills.length >= MAX_DRILLS && <div className="form-text">Cada visual pode ter até {MAX_DRILLS} drills.</div>}
        </CModalBody>
        <CModalFooter>
          <CButton color="secondary" variant="ghost" onClick={onFechar}>
            Cancelar
          </CButton>
          <CButton
            color="primary"
            disabled={drills.some((d) => !d.objetoId && !d.visual?.titulo.trim())}
            onClick={() =>
              onAplicar(
                drills.map((d) =>
                  d.objetoId
                    ? { ...d, titulo: d.titulo?.trim() || objeto?.(d.objetoId)?.titulo || undefined }
                    : { ...d, visual: { ...d.visual!, titulo: d.visual!.titulo.trim() } },
                ),
              )
            }
          >
            Aplicar
          </CButton>
        </CModalFooter>
      </CModal>

      {incluindo &&
        incluir(
          (e) => {
            setDrills((ds) => [
              ...ds,
              {
                id: novoIdDrill(),
                filtrarItem: true,
                manterFiltros: true,
                ligacoes: [],
                ...(e.objetoId
                  ? { objetoId: e.objetoId, titulo: e.titulo }
                  : { visual: { tipo: e.tipo, titulo: e.titulo, [campoFonte]: e.fonteId, config: structuredClone(e.config) } }),
              },
            ]);
            setIncluindo(false);
          },
          () => setIncluindo(false),
        )}

      {noObjeto && editarObjeto?.(noObjeto.id, noObjeto.aba, () => setNoObjeto(null))}

      {editando !== null &&
        drills[editando]?.visual &&
        editar?.(
          drills[editando].visual!,
          (v) => {
            mudar(editando, (x) => ({ ...x, visual: { ...v, config: { ...v.config, drills: x.visual?.config.drills ?? [] } } }));
            setEditando(null);
          },
          () => setEditando(null),
        )}

      {internas !== null && drills[internas]?.visual && (
        <EditorDrills
          {...props}
          titulo={drills[internas].visual!.titulo}
          origem={{ tipo: drills[internas].visual!.tipo, fonteId: fonteDe(drills[internas]), config: drills[internas].visual!.config }}
          drills={drills[internas].visual!.config.drills ?? []}
          nivel={nivel + 1}
          onFechar={() => setInternas(null)}
          onAplicar={(lista) => {
            mudar(internas, (x) => ({ ...x, visual: { ...x.visual!, config: { ...x.visual!.config, drills: lista } } }));
            setInternas(null);
          }}
        />
      )}
    </>
  );
}
