import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMenuContexto, visualDoAlvo, type ItemMenu } from '../../components/MenuContexto';
import GridLayout, { type Layout } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import {
  CAlert,
  CButton,
  CCard,
  CCardBody,
  CFormCheck,
  CFormTextarea,
  CFormInput,
  CFormLabel,
  CFormSelect,
  CFormSwitch,
  CLoadingButton,
  CModal,
  CModalBody,
  CModalFooter,
  CModalHeader,
  CModalTitle,
  CSpinner,
} from '@coreui/react-pro';
import CIcon from '@coreui/icons-react';
import {
  cilBarChart,
  cilChartLine,
  cilChartPie,
  cilCopy,
  cilFilter,
  cilImage,
  cilLayers,
  cilMove,
  cilPencil,
  cilPlus,
  cilResizeHeight,
  cilSave,
  cilSpeedometer,
  cilText,
  cilTrash,
  cilViewColumn,
} from '@coreui/icons';
import { SeletorImagem } from '../../components/paineis/SeletorImagem';
import { api, mensagemDeErro } from '../../api/client';
import { SeletorMultiplo } from '../../components/SeletorMultiplo';
import { Visual, semConsulta, type DadosVisual, type TipoVisual } from '../../components/paineis/Visual';
import { COLUNAS, espacoDaGrade, alturaDaLinha, useLargura } from '../../components/paineis/GradeVisuais';
import { EditorDestaques, SeletorCor } from '../../components/paineis/EditorDestaques';
import { useTema } from '../../contexts/TemaContext';
import { useAuth } from '../../contexts/AuthContext';
import { ehDesenvolvedor } from '../../types';
import { EditorFiltrosVisual } from '../../components/paineis/EditorFiltrosVisual';
import { EditorCalculadas, semReferencias, useCalculadas } from '../../components/paineis/ColunasCalculadas';
import { IncluirExistente, type ObjetoExistente } from '../../components/paineis/IncluirExistente';
import { JanelaDrill, type RespostaDrill } from '../../components/paineis/Drills';
import { DrillsDoPainel } from '../../components/paineis/ObjetosPainel';
import { ModalRemover, type ModoRemover } from '../../components/paineis/ModalRemover';
import { SeletorFormato } from '../../components/paineis/SeletorFormato';
import { alturaParaImagem } from '../../lib/ajusteImagem';
import { aplicarComCalculadas, calculadasDaOrigem, unificarCalculadas, usosDaCalculada } from '../../lib/calculadasCompartilhadas';
import { ICONES_INDICADOR } from '../../lib/iconesPainel';
import { useAvisos } from '../../contexts/AvisosContext';
import { useTituloPagina } from '../../contexts/AparenciaContext';
import { NOMES_AGREGACAO, NOMES_FORMATO, lerPaletaCores, paletaDoTema } from '../../lib/graficos';

interface ColunaConsulta {
  nome: string;
  tipo: 'numero' | 'texto' | 'data';
}
export interface ConsultaResumo {
  id: number;
  nome: string;
  descricao: string | null;
  colunas: ColunaConsulta[];
  parametros: string[];
}
interface FiltroResumo {
  id: number;
  nome: string;
  parametro: string;
  tipo: string;
  parametrosSql: string[];
}
/** Visual de outro painel, achado pela busca do "Incluir existente" */
interface ObjetoPainel extends ObjetoExistente {
  consultaId: number;
  painelId: number | null;
  objetoId: number | null;
  filtros: { id: number; nome: string }[];
}

export interface VisualMontagem {
  chave: string;
  tipo: TipoVisual;
  titulo: string;
  consultaId: number;
  config: Record<string, any>;
  layout: { x: number; y: number; w: number; h: number };
}

export const TIPOS: { tipo: TipoVisual; nome: string; icone: string[]; uso: string; tamanho: { w: number; h: number } }[] = [
  { tipo: 'kpi', nome: 'Indicador', icone: cilSpeedometer, uso: 'Um número de destaque, com meta opcional', tamanho: { w: 6, h: 4 } },
  { tipo: 'barra', nome: 'Barras', icone: cilBarChart, uso: 'Comparar valores entre categorias', tamanho: { w: 12, h: 10 } },
  { tipo: 'linha', nome: 'Linhas', icone: cilChartLine, uso: 'Evolução ao longo do tempo', tamanho: { w: 12, h: 10 } },
  { tipo: 'pizza', nome: 'Pizza', icone: cilChartPie, uso: 'Participação de cada parte no total', tamanho: { w: 8, h: 10 } },
  { tipo: 'tabela', nome: 'Tabela', icone: cilViewColumn, uso: 'Os dados linha a linha', tamanho: { w: 12, h: 10 } },
  { tipo: 'imagem', nome: 'Imagem/logo', icone: cilImage, uso: 'Um logo ou uma figura da biblioteca', tamanho: { w: 4, h: 4 } },
  { tipo: 'texto', nome: 'Texto', icone: cilText, uso: 'Título, legenda ou uma informação escrita', tamanho: { w: 12, h: 2 } },
];

/** Nome interno de um texto (para a lista e a busca): a primeira linha, sem marcações */
export const tituloDoTexto = (texto: string) =>
  (
    String(texto ?? '')
      .split('\n')
      .map((l) => l.replace(/\*\*/g, '').trim())
      .find(Boolean) ?? ''
  ).slice(0, 120);

let contador = 0;
export const novaChave = () => `n${Date.now()}${contador++}`;

export function MontarPainelPage() {
  const [refGrade, larguraGrade] = useLargura<HTMLDivElement>();
  const { id } = useParams();
  const avisar = useAvisos();
  const navigate = useNavigate();
  const [painel, setPainel] = useState<{
    id: number;
    nome: string;
    analiseId?: number | null;
    analiseNome?: string | null;
    analiseDono?: string | null;
    analiseDoUsuario?: boolean;
  } | null>(null);
  const [fundos, setFundos] = useState<{ fundoClaro: string | null; fundoEscuro: string | null }>({ fundoClaro: null, fundoEscuro: null });
  const { tema } = useTema();
  const [consultas, setConsultas] = useState<ConsultaResumo[]>([]);
  const [filtros, setFiltros] = useState<FiltroResumo[]>([]);
  const [filtrosIds, setFiltrosIds] = useState<number[]>([]);
  const [visuais, setVisuais] = useState<VisualMontagem[]>([]);
  const [alterado, setAlterado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [editando, setEditando] = useState<VisualMontagem | null>(null);
  const [filtrando, setFiltrando] = useState<VisualMontagem | null>(null);
  const [incluindo, setIncluindo] = useState(false);
  const [removendo, setRemovendo] = useState<VisualMontagem | null>(null);
  /** Saídas do painel ainda não salvas: ids para excluir de vez e visuais novos que vão para a biblioteca */
  const [descartados, setDescartados] = useState<number[]>([]);
  const [arquivar, setArquivar] = useState<VisualMontagem[]>([]);
  /** Visual que ainda não chegou a ser montado (sem título nem configuração) não vai para a biblioteca */
  const semConteudo = (v: VisualMontagem) => !v.titulo.trim() && !semConsulta(v.tipo) && !Object.keys(v.config ?? {}).length;
  /** Visual cujas drills estão sendo configuradas / testadas */
  const [drillsDe, setDrillsDe] = useState<VisualMontagem | null>(null);
  const [testando, setTestando] = useState<{ v: VisualMontagem; item: Record<string, unknown> } | null>(null);
  useTituloPagina(painel ? `Montar: ${painel.nome}` : null);
  const [levarFiltros, setLevarFiltros] = useState(true);
  const { usuario } = useAuth();
  const [previas, setPrevias] = useState<Record<string, { dados?: DadosVisual; erro?: string }>>({});
  const chavesPrevia = useRef<Record<string, string>>({});

  useEffect(() => {
    Promise.all([api.get(`/paineis/${id}/montagem`), api.get<ConsultaResumo[]>('/catalogo/consultas'), api.get<FiltroResumo[]>('/catalogo/filtros')])
      .then(([m, c, f]) => {
        setPainel({
          id: m.data.id,
          nome: m.data.nome,
          analiseId: m.data.analiseId,
          analiseNome: m.data.analiseNome,
          analiseDono: m.data.analiseDono,
          analiseDoUsuario: m.data.analiseDoUsuario,
        });
        setFundos({ fundoClaro: m.data.fundoClaro ?? null, fundoEscuro: m.data.fundoEscuro ?? null });
        setFiltrosIds(m.data.filtros.map((x: FiltroResumo) => x.id));
        setVisuais(
          unificarCalculadas(
            m.data.visuais.map((v: any) => ({
              chave: String(v.id),
              tipo: v.tipo,
              titulo: v.titulo,
              consultaId: v.consultaId,
              config: v.config,
              layout: v.layout,
            })),
          ),
        );
        setConsultas(c.data);
        setFiltros(f.data);
      })
      .catch((e) => setErro(mensagemDeErro(e)));
  }, [id]);

  // Aviso ao fechar a aba com alterações não salvas
  useEffect(() => {
    if (!alterado) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [alterado]);

  // Prévias: recalcula só os visuais cuja definição ou filtros mudaram
  useEffect(() => {
    for (const v of visuais) {
      const chave = JSON.stringify([v.tipo, v.consultaId, v.config, filtrosIds]);
      if (chavesPrevia.current[v.chave] === chave) continue;
      chavesPrevia.current[v.chave] = chave;
      setPrevias((p) => ({ ...p, [v.chave]: {} }));
      api
        .post('/paineis/montagem/previa', { visual: { ...v, titulo: v.titulo || 'Visual' }, filtrosIds, painelId: Number(id) })
        .then((r) => chavesPrevia.current[v.chave] === chave && setPrevias((p) => ({ ...p, [v.chave]: { dados: r.data.dados, erro: r.data.erro } })))
        .catch((e) => chavesPrevia.current[v.chave] === chave && setPrevias((p) => ({ ...p, [v.chave]: { erro: mensagemDeErro(e) } })));
    }
  }, [visuais, filtrosIds]);

  const alterar = (fn: (v: VisualMontagem[]) => VisualMontagem[]) => {
    setVisuais((a) => unificarCalculadas(fn(a)));
    setAlterado(true);
  }; /** Deixa o quadro da imagem com a proporção dela, mantendo a largura */
  const ajustarImagem = async (v: VisualMontagem) => {
    try {
      const h = await alturaParaImagem(v, larguraGrade);
      if (!h) return avisar('A imagem não tem o tamanho original registrado; ajuste arrastando a borda.', 'erro');
      alterar((a) => a.map((x) => (x.chave === v.chave ? { ...x, layout: { ...x.layout, h } } : x)));
    } catch (e) {
      avisar(mensagemDeErro(e), 'erro');
    }
  };
  /** Ações de um visual (usadas pela barra do visual e pelo menu do botão direito) */
  const duplicar = (v: VisualMontagem) =>
    alterar((a) => [
      ...a,
      { ...v, chave: novaChave(), titulo: `${v.titulo} (cópia)`, layout: { ...v.layout, y: a.reduce((m, x) => Math.max(m, x.layout.y + x.layout.h), 0) } },
    ]);
  /** Remove o visual, com "Reverter" no aviso para o caso de engano */
  const remover = (v: VisualMontagem) => setRemovendo(v);
  /**
   * "Somente visual": sai do painel e vai para a biblioteca de objetos ao salvar;
   * "Excluir permanentemente": some de todo o sistema. Os dois têm "Reverter" no aviso.
   */
  const confirmarRemocao = (v: VisualMontagem, modo: ModoRemover) => {
    setRemovendo(null);
    const pos = visuais.findIndex((x) => x.chave === v.chave);
    const salvo = /^\d+$/.test(v.chave);
    alterar((a) => a.filter((x) => x.chave !== v.chave));
    if (salvo && modo === 'permanente') setDescartados((l) => [...l, Number(v.chave)]);
    if (!salvo && modo === 'visual' && !semConteudo(v)) setArquivar((l) => [...l, v]);
    avisar(modo === 'visual' ? `"${v.titulo || 'Visual'}" tirado do painel (continua em Objetos ao salvar).` : `"${v.titulo || 'Visual'}" excluído.`, 'info', {
      rotulo: 'Reverter',
      executar: () => {
        setDescartados((l) => l.filter((x) => String(x) !== v.chave));
        setArquivar((l) => l.filter((x) => x.chave !== v.chave));
        alterar((a) => (a.some((x) => x.chave === v.chave) ? a : [...a.slice(0, pos), v, ...a.slice(pos)]));
      },
    });
  };

  // Menu do botão direito: atalhos do painel e, sobre um visual, os dele
  useMenuContexto((alvo) => {
    if (!painel || alvo.closest('.modal')) return [];
    const v = visuais.find((x) => x.chave === visualDoAlvo(alvo));
    const fim = visuais.reduce((m, x) => Math.max(m, x.layout.y + x.layout.h), 0);
    const doVisual: ItemMenu[] = v
      ? [
          { rotulo: `Editar "${v.titulo}"`, icone: cilPencil, acao: () => setEditando(v) },
          ...(!semConsulta(v.tipo) ? [{ rotulo: 'Filtros do visual', icone: cilFilter, acao: () => setFiltrando(v) }] : []),
          ...(!semConsulta(v.tipo)
            ? [{ rotulo: `Drills${v.config.drills?.length ? ` (${v.config.drills.length})` : ''}…`, icone: cilLayers, acao: () => setDrillsDe(v) }]
            : []),
          ...(v.tipo === 'imagem' && v.config.imagem ? [{ rotulo: 'Ajustar a altura à imagem', icone: cilResizeHeight, acao: () => ajustarImagem(v) }] : []),
          { rotulo: 'Duplicar', icone: cilCopy, acao: () => duplicar(v) },
          { rotulo: 'Remover', icone: cilTrash, perigo: true, acao: () => remover(v) },
        ]
      : [];
    const doPainel: ItemMenu[] = [
      { rotulo: 'Adicionar visual', icone: cilPlus, acao: () => setEditando(novoVisual('barra', consultas[0], fim)), desativado: !consultas.length },
      { rotulo: 'Incluir existente', icone: cilCopy, acao: () => setIncluindo(true) },
      { rotulo: 'Salvar painel', icone: cilSave, acao: () => salvar(), desativado: !alterado || salvando },
      { rotulo: 'Ver painel', acao: () => navigate(`/painel/${painel.id}`) },
    ];
    return [...doVisual, ...doPainel.map((x, i) => (i === 0 && doVisual.length ? { ...x, separar: true } : x))];
  });

  const aoMoverGrade = useCallback((layout: Layout[]) => {
    setVisuais((atual) => {
      let mudou = false;
      const novo = atual.map((v) => {
        const l = layout.find((x) => x.i === v.chave);
        if (!l || (l.x === v.layout.x && l.y === v.layout.y && l.w === v.layout.w && l.h === v.layout.h)) return v;
        mudou = true;
        return { ...v, layout: { x: l.x, y: l.y, w: l.w, h: l.h } };
      });
      if (mudou) setAlterado(true);
      return mudou ? novo : atual;
    });
  }, []);

  const salvar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      const r = await api.put<{ visuais?: { id: number; config: Record<string, any> }[] }>(`/paineis/${id}/montagem`, {
        ...fundos,
        filtros: filtrosIds,
        visuais: visuais.map(({ tipo, titulo, consultaId, config, layout }) => ({ tipo, titulo, consultaId, config, layout })),
        // Visuais salvos que continuam: os que saíram vão para a biblioteca de objetos como "sem uso"
        mantidos: visuais.filter((v) => /^\d+$/.test(v.chave)).map((v) => Number(v.chave)),
        descartados,
        arquivar: arquivar.map(({ tipo, titulo, consultaId, config, layout }) => ({ tipo, titulo: titulo || 'Visual', consultaId, config, layout })),
      });
      setDescartados([]);
      setArquivar([]);
      // O servidor grava os visuais com ids novos (e as drills apontando para objetos): a tela passa a usá-los
      const salvos = r.data.visuais;
      if (salvos?.length === visuais.length) {
        const chaves = new Map(visuais.map((v, i) => [v.chave, String(salvos[i].id)]));
        setVisuais((vs) =>
          vs.map((v) => (chaves.has(v.chave) ? { ...v, chave: chaves.get(v.chave)!, config: salvos[visuais.indexOf(v)]?.config ?? v.config } : v)),
        );
        setPrevias((ps) => Object.fromEntries(Object.entries(ps).map(([k, val]) => [chaves.get(k) ?? k, val])));
      }
      setAlterado(false);
      avisar('Painel salvo. Quem tem acesso já vê a nova versão.');
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  };

  const layout: Layout[] = useMemo(
    () =>
      visuais.map((v) => ({
        i: v.chave,
        ...v.layout,
        minW: semConsulta(v.tipo) ? 1 : v.tipo === 'kpi' ? 2 : 6,
        minH: semConsulta(v.tipo) ? 1 : v.tipo === 'kpi' ? 2 : 6,
      })),
    [visuais],
  );

  // Parâmetros usados pelas consultas do painel que nenhum filtro escolhido atende
  const parametrosSemFiltro = useMemo(() => {
    const atendidos = new Set(filtros.filter((f) => filtrosIds.includes(f.id)).flatMap((f) => f.parametrosSql.map((p) => p.toLowerCase())));
    const usados = new Set(visuais.flatMap((v) => consultas.find((c) => c.id === v.consultaId)?.parametros ?? []));
    return [...usados].filter((p) => !atendidos.has(p.toLowerCase()));
  }, [filtros, filtrosIds, visuais, consultas]);

  if (erro && !painel) return <CAlert color="danger">{erro}</CAlert>;
  if (!painel) {
    return (
      <div className="py-5 text-center">
        <CSpinner color="primary" />
      </div>
    );
  }

  const fundo = visuais.reduce((m, v) => Math.max(m, v.layout.y + v.layout.h), 0);

  /** Busca e prévia dos visuais de outros painéis (Incluir existente e drills) */
  const buscarObjetos = async (busca: string, tipo: TipoVisual | '', origem: number | ''): Promise<ObjetoPainel[]> => {
    const r = await api.get('/paineis/montagem/objetos', { params: { busca, tipo: tipo || undefined, painelId: painel.id, consultaId: origem || undefined } });
    return r.data.map((o: any) => ({
      ...o,
      origem: o.objetoId ? 'Biblioteca de objetos' : o.painelId === painel.id ? `${o.painelNome} (este painel)` : o.painelNome,
      detalhe: semConsulta(o.tipo) ? o.local : [o.local, o.consultaNome].filter(Boolean).join(' · '),
    }));
  };
  const previaObjeto = async (o: ObjetoPainel, comFiltrosDele: boolean) => {
    const ids = [...new Set([...filtrosIds, ...(comFiltrosDele ? o.filtros.map((x) => x.id) : [])])];
    const r = await api.post('/paineis/montagem/previa', {
      visual: { tipo: o.tipo, titulo: o.titulo, consultaId: o.consultaId, config: o.config, layout: { x: 0, y: 0, w: 6, h: 4 } },
      filtrosIds: ids,
      painelId: o.painelId,
    });
    return { dados: r.data.dados as DadosVisual | undefined, erro: r.data.erro as string | undefined };
  };

  if (painel.analiseId) {
    return (
      <CCard className="estado-vazio">
        <CCardBody>
          <h2>{painel.nome} mostra uma análise publicada</h2>
          <p>
            Os gráficos e filtros vêm da análise <strong>{painel.analiseNome}</strong>
            {painel.analiseDono ? <>, de {painel.analiseDono}</> : null}. Para mudar o que aparece, edite a análise; o painel acompanha na hora. Nome, local no
            menu e grupos com acesso continuam em Administração › Menu.
          </p>
          <div className="d-flex justify-content-center gap-2 mt-3">
            <Link to={`/painel/${painel.id}`} className="btn btn-outline-secondary">
              Ver painel
            </Link>
            {painel.analiseDoUsuario && (
              <Link to={`/analises/${painel.analiseId}`} className="btn btn-primary">
                Editar a análise
              </Link>
            )}
          </div>
        </CCardBody>
      </CCard>
    );
  }

  return (
    <>
      <div className="pagina-cabecalho">
        <div>
          <h1 className="pagina-titulo">Montar: {painel.nome}</h1>
          <p className="pagina-descricao">
            Arraste pelos cantos para mover e pela borda inferior direita para redimensionar. A prévia usa os valores iniciais dos filtros.
          </p>
        </div>
        <div className="d-flex gap-2 align-items-center">
          {alterado && <span className="barra-acoes-aviso">Alterações não salvas</span>}
          <Link to={`/painel/${painel.id}`} className="btn btn-outline-secondary">
            Ver painel
          </Link>
          <CLoadingButton color="primary" loading={salvando} disabled={!alterado} onClick={salvar}>
            Salvar painel
          </CLoadingButton>
        </div>
      </div>

      {erro && <CAlert color="danger">{erro}</CAlert>}

      <CCard className="mb-3">
        <CCardBody className="montador-filtros">
          <div className="montador-filtros-campo">
            <SeletorMultiplo
              id="m-filtros"
              rotulo="Filtros do painel"
              placeholder={filtros.length ? 'Escolha os filtros que aparecem no topo do painel' : 'Nenhum filtro cadastrado'}
              opcoes={filtros.map((f) => ({ value: f.id, label: `${f.nome} (@${f.parametro})` }))}
              valor={filtrosIds}
              onChange={(ids) => {
                setFiltrosIds(ids);
                setAlterado(true);
              }}
            />
          </div>
          {parametrosSemFiltro.length > 0 && (
            <p className="montador-nota">
              As consultas usam {parametrosSemFiltro.map((p) => `@${p}`).join(', ')}, mas o painel não tem esse filtro: nesses casos a consulta traz todos os
              dados.
            </p>
          )}
          <div className="fundo-painel w-100">
            <span className="form-label mb-0">Fundo do painel</span>
            <SeletorCor
              id="fundo-claro"
              rotulo="Tema claro"
              opcional
              textoAutomatico="Padrão do sistema"
              valor={fundos.fundoClaro}
              onChange={(v) => {
                setFundos((f) => ({ ...f, fundoClaro: v }));
                setAlterado(true);
              }}
            />
            <SeletorCor
              id="fundo-escuro"
              rotulo="Tema escuro"
              opcional
              textoAutomatico="Padrão do sistema"
              valor={fundos.fundoEscuro}
              onChange={(v) => {
                setFundos((f) => ({ ...f, fundoEscuro: v }));
                setAlterado(true);
              }}
            />
          </div>
        </CCardBody>
      </CCard>

      {visuais.length === 0 ? (
        <CCard className="estado-vazio">
          <CCardBody>
            <CIcon icon={cilBarChart} size="3xl" className="estado-vazio-icone" />
            <h2>Painel vazio</h2>
            <p>
              {consultas.length
                ? 'Adicione indicadores, gráficos e tabelas. Cada visual lê uma consulta já cadastrada.'
                : 'Ainda não há consultas cadastradas. Um Desenvolvedor precisa criar as consultas em "Consultas de painel" antes.'}
            </p>
            {consultas.length > 0 && (
              <div className="d-flex flex-wrap justify-content-center gap-2 mt-3">
                <CButton color="primary" onClick={() => setEditando(novoVisual('barra', consultas[0], fundo))}>
                  Adicionar primeiro visual
                </CButton>
                <CButton color="primary" variant="outline" onClick={() => setIncluindo(true)}>
                  <CIcon icon={cilCopy} className="me-1" />
                  Incluir existente
                </CButton>
              </div>
            )}
          </CCardBody>
        </CCard>
      ) : (
        <>
          <div
            ref={refGrade}
            className="montador-grade"
            style={
              (tema === 'escuro' ? fundos.fundoEscuro : fundos.fundoClaro)
                ? { backgroundColor: (tema === 'escuro' ? fundos.fundoEscuro : fundos.fundoClaro)! }
                : undefined
            }
          >
            {larguraGrade > 0 && (
              <GridLayout
                width={larguraGrade}
                layout={layout}
                cols={COLUNAS}
                rowHeight={alturaDaLinha(larguraGrade)}
                margin={[espacoDaGrade(larguraGrade), espacoDaGrade(larguraGrade)]}
                containerPadding={[0, 0]}
                draggableHandle=".montador-arrastar"
                onLayoutChange={aoMoverGrade}
                compactType="vertical"
                resizeHandles={['se']}
              >
                {visuais.map((v) => (
                  <div key={v.chave} className="montador-item" data-visual={v.chave}>
                    <div className="montador-ferramentas">
                      <button type="button" className="montador-arrastar" title="Arrastar para mover" aria-label={`Mover ${v.titulo}`}>
                        <CIcon icon={cilMove} />
                      </button>
                      <button type="button" title="Configurar" aria-label={`Configurar ${v.titulo}`} onClick={() => setEditando(v)}>
                        <CIcon icon={cilPencil} />
                      </button>
                      {!semConsulta(v.tipo) && (
                        <button
                          type="button"
                          title="Filtros do visual"
                          aria-label={`Filtros de ${v.titulo}`}
                          className={v.config.filtrosVisual?.length ? 'com-filtro' : undefined}
                          onClick={() => setFiltrando(v)}
                        >
                          <CIcon icon={cilFilter} />
                          {v.config.filtrosVisual?.length > 0 && <span className="montador-contagem">{v.config.filtrosVisual.length}</span>}
                        </button>
                      )}
                      {!semConsulta(v.tipo) && (
                        <button
                          type="button"
                          title="Drills: visuais que abrem a partir deste"
                          aria-label={`Drills de ${v.titulo}`}
                          className={v.config.drills?.length ? 'com-filtro' : undefined}
                          onClick={() => setDrillsDe(v)}
                        >
                          <CIcon icon={cilLayers} />
                          {v.config.drills?.length > 0 && <span className="montador-contagem">{v.config.drills.length}</span>}
                        </button>
                      )}
                      {v.tipo === 'imagem' && v.config.imagem && (
                        <button
                          type="button"
                          title="Ajustar a altura à imagem"
                          aria-label={`Ajustar ${v.titulo} à proporção da imagem`}
                          onClick={() => ajustarImagem(v)}
                        >
                          <CIcon icon={cilResizeHeight} />
                        </button>
                      )}
                      <button type="button" title="Duplicar" aria-label={`Duplicar ${v.titulo}`} onClick={() => duplicar(v)}>
                        <CIcon icon={cilCopy} />
                      </button>
                      <button type="button" title="Remover" aria-label={`Remover ${v.titulo}`} onClick={() => remover(v)}>
                        <CIcon icon={cilTrash} />
                      </button>
                    </div>
                    <Visual
                      tipo={v.tipo}
                      titulo={v.titulo}
                      config={v.config}
                      dados={previas[v.chave]?.dados}
                      erro={previas[v.chave]?.erro}
                      onItem={v.config.drills?.length ? (item) => setTestando({ v, item }) : undefined}
                    />
                  </div>
                ))}
              </GridLayout>
            )}
          </div>
          <div className="mt-3">
            <CButton color="primary" variant="outline" onClick={() => setEditando(novoVisual('barra', consultas[0], fundo))} disabled={!consultas.length}>
              <CIcon icon={cilPlus} className="me-1" />
              Adicionar visual
            </CButton>
            <CButton color="primary" variant="outline" className="ms-2" onClick={() => setIncluindo(true)}>
              <CIcon icon={cilCopy} className="me-1" />
              Incluir existente
            </CButton>
          </div>
        </>
      )}

      {removendo && (
        <ModalRemover
          titulo={`Remover "${removendo.titulo || 'Visual'}"`}
          onEscolher={(m) => confirmarRemocao(removendo, m)}
          onFechar={() => setRemovendo(null)}
        />
      )}

      {drillsDe && (
        <DrillsDoPainel
          titulo={drillsDe.titulo}
          origem={{ tipo: drillsDe.tipo, consultaId: drillsDe.consultaId, config: drillsDe.config }}
          drills={drillsDe.config.drills ?? []}
          consultas={consultas}
          painelId={painel.id}
          onFechar={() => setDrillsDe(null)}
          onAplicar={(lista) => {
            alterar((a) => a.map((x) => (x.chave === drillsDe.chave ? { ...x, config: { ...x.config, drills: lista } } : x)));
            setDrillsDe(null);
            if (lista.length) avisar('Drills aplicadas. Clique num item do visual para testar; salve o painel para gravar.');
          }}
        />
      )}

      {testando && (
        <JanelaDrill
          origem={{ titulo: testando.v.titulo, drills: testando.v.config.drills }}
          item={testando.item}
          abrir={async (p) =>
            (
              await api.post<RespostaDrill>('/paineis/montagem/drill', {
                ...p,
                visual: {
                  tipo: testando.v.tipo,
                  titulo: testando.v.titulo || 'Visual',
                  consultaId: testando.v.consultaId,
                  config: testando.v.config,
                  layout: testando.v.layout,
                },
                filtrosIds,
                painelId: painel.id,
              })
            ).data
          }
          onFechar={() => setTestando(null)}
        />
      )}

      {incluindo && (
        <IncluirExistente<ObjetoPainel>
          destino={{ no: 'no painel', neste: 'neste painel' }}
          tipos={TIPOS}
          buscar={buscarObjetos}
          origens={consultas.map((c) => ({ id: c.id, nome: c.nome }))}
          previa={(o) => previaObjeto(o, levarFiltros)}
          extra={(o) => {
            const faltam = o.filtros.filter((x) => !filtrosIds.includes(x.id));
            if (!faltam.length) return null;
            return (
              <CFormCheck
                className="mt-2"
                id="ie-filtros"
                checked={levarFiltros}
                onChange={(e) => setLevarFiltros(e.target.checked)}
                label={`Incluir também ${faltam.length === 1 ? 'o filtro' : 'os filtros'} ${faltam.map((x) => `"${x.nome}"`).join(', ')}, que a consulta usa e este painel ainda não tem`}
              />
            );
          }}
          onFechar={() => setIncluindo(false)}
          onIncluir={(o, titulo) => {
            const t = TIPOS.find((x) => x.tipo === o.tipo)!;
            const tamanho = o.layout ? { w: Math.min(COLUNAS, o.layout.w), h: o.layout.h } : t.tamanho;
            const novo: VisualMontagem = {
              chave: novaChave(),
              tipo: o.tipo,
              titulo,
              consultaId: o.consultaId,
              config: structuredClone(o.config),
              layout: { x: 0, y: fundo, ...tamanho },
            };
            alterar((a) => [...a, novo]);
            const faltam = o.filtros.filter((x) => !filtrosIds.includes(x.id)).map((x) => x.id);
            if (levarFiltros && faltam.length) setFiltrosIds((ids) => [...ids, ...faltam]);
            setIncluindo(false);
            avisar(`"${titulo}" incluído no painel. Salve para gravar.`);
          }}
        />
      )}

      {filtrando && (
        <EditorFiltrosVisual
          visual={filtrando}
          colunas={consultas.find((x) => x.id === filtrando.consultaId)?.colunas ?? []}
          filtrosIds={filtrosIds}
          painelId={painel.id}
          podeExec={ehDesenvolvedor(usuario)}
          onFechar={() => setFiltrando(null)}
          onAplicar={(f) => {
            alterar((a) => a.map((x) => (x.chave === filtrando.chave ? { ...x, config: { ...x.config, filtrosVisual: f } } : x)));
            setFiltrando(null);
          }}
        />
      )}

      {editando && (
        <EditorVisual
          painelId={painel.id}
          inicial={editando}
          consultas={consultas}
          filtrosIds={filtrosIds}
          novo={!visuais.some((v) => v.chave === editando.chave)}
          outros={visuais}
          onFechar={() => setEditando(null)}
          onAplicar={(v) => {
            alterar((a) => aplicarComCalculadas(a, v));
            setEditando(null);
          }}
        />
      )}
    </>
  );
}

export function configPadrao(tipo: TipoVisual, c?: ConsultaResumo): Record<string, any> {
  const num = c?.colunas.filter((x) => x.tipo === 'numero') ?? [];
  const cat = c?.colunas.find((x) => x.tipo !== 'numero') ?? c?.colunas[0];
  const base = { agregacao: 'soma', formato: 'numero' };
  switch (tipo) {
    case 'kpi':
      return { ...base, medida: num[0]?.nome ?? '', meta: null, rotulo: null };
    case 'barra':
      return {
        ...base,
        categoria: cat?.nome ?? '',
        medidas: num[0] ? [num[0].nome] : [],
        horizontal: false,
        empilhado: false,
        ordenar: 'categoria',
        limite: null,
      };
    case 'linha':
      return { ...base, categoria: cat?.nome ?? '', medidas: num[0] ? [num[0].nome] : [] };
    case 'pizza':
      return { ...base, categoria: cat?.nome ?? '', medida: num[0]?.nome ?? '', rosca: true, limite: 6 };
    case 'imagem':
      return { imagem: null, imagemEscuro: null, ajuste: 'conter', alinhamento: 'centro', mostrarTitulo: false, descricao: null };
    case 'texto':
      return { texto: '', estilo: 'titulo', alinhamento: 'esquerda', vertical: 'centro', tamanho: null, cor: null, corEscuro: null, fundo: 'transparente' };
    default:
      return { colunas: [], rotulos: {}, destaques: [], formato: 'numero' };
  }
}

function novoVisual(tipo: TipoVisual, c: ConsultaResumo, y: number): VisualMontagem {
  const t = TIPOS.find((x) => x.tipo === tipo)!;
  return { chave: novaChave(), tipo, titulo: '', consultaId: c.id, config: configPadrao(tipo, c), layout: { x: 0, y, ...t.tamanho } };
}

/* ---------- Configuração de um visual ---------- */

export type PreviaVisual = (v: VisualMontagem) => Promise<{ dados?: DadosVisual; erro?: string }>;

export function EditorVisual({
  painelId,
  inicial,
  consultas,
  filtrosIds,
  novo,
  onFechar,
  onAplicar,
  buscarPrevia,
  rotuloOrigem = 'Consulta',
  outros = [],
  alcance = 'painel',
  textoAplicar,
}: {
  /** Os demais visuais do painel/análise: as colunas calculadas valem para todos os da mesma origem */
  outros?: VisualMontagem[];
  /** "painel" ou "análise", para os textos */
  alcance?: 'painel' | 'análise';
  painelId?: number;
  /** Nome do campo de origem dos dados ("Consulta" nos painéis, "Cubo" nas análises) */
  rotuloOrigem?: string;
  inicial: VisualMontagem;
  consultas: ConsultaResumo[];
  filtrosIds?: number[];
  novo: boolean;
  onFechar: () => void;
  onAplicar: (v: VisualMontagem) => void;
  /** Prévia do visual; sem ela, usa a prévia do montador de painéis */
  buscarPrevia?: PreviaVisual;
  /** Texto do botão de confirmar (padrão: "Adicionar ao painel" / "Aplicar") */
  textoAplicar?: string;
}) {
  // Começa com as colunas calculadas já usadas pelos outros visuais da mesma origem
  const [v, setV] = useState(() => unificarCalculadas([...outros.filter((o) => o.chave !== inicial.chave), inicial]).find((x) => x.chave === inicial.chave)!);
  const { tema: temaEditor } = useTema();
  const [previa, setPrevia] = useState<{ dados?: DadosVisual; erro?: string }>({});
  const [erro, setErro] = useState<string | null>(null);
  const consulta = consultas.find((c) => c.id === v.consultaId);
  const colunasOrigem = consulta?.colunas ?? [];
  const c = v.config;
  const setC = (k: string, val: unknown) => setV((x) => ({ ...x, config: { ...x.config, [k]: val } }));
  // Colunas calculadas: as por linha entram como colunas comuns; as agregadas só como valor
  const calc = useCalculadas(c.calculadas, colunasOrigem);
  const colunas: ColunaConsulta[] = [...colunasOrigem, ...calc.porLinha];
  const numericas = colunas.filter((x) => x.tipo === 'numero');
  const valores: ColunaConsulta[] = [...numericas, ...calc.agregadas];
  const valoresContagem: ColunaConsulta[] = [...colunas, ...calc.agregadas];
  /** Nome que aparece nos seletores: o "Nome exibido" do visual (alias) ou o nome da coluna mais legível */
  /** Alias da coluna: a descrição dela ou o nome mais legível (sem o "Nome exibido" do visual) */
  const aliasColuna = (n: string) => (colunas.find((x) => x.nome === n) as { descricao?: string | null } | undefined)?.descricao?.trim() || calc.nomeDe(n);
  const nomeColuna = (n: string) => (c.rotulos?.[n] as string | undefined)?.trim() || aliasColuna(n);
  const tipoDe = (n: string) => [...colunas, ...calc.agregadas].find((x) => x.nome === n)?.tipo;
  /** Formato próprio de uma coluna (vazio = o do visual) */
  const setFormatoColuna = (coluna: string, valor: string | null) =>
    setV((x) => {
      const fm = { ...(x.config.formatos ?? {}) };
      if (valor) fm[coluna] = valor;
      else delete fm[coluna];
      return { ...x, config: { ...x.config, formatos: fm } };
    });
  /** Cores do gráfico em HEX separadas por "|", com amostras e aviso de código inválido */
  const campoCores = () => {
    const texto: string = c.paletaCores ?? '';
    const partes = texto
      .split(/[|;,\s]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const validas = lerPaletaCores(texto);
    const invalidas = partes.filter((x) => !/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(x));
    const explica =
      v.tipo === 'pizza'
        ? 'uma cor por fatia'
        : v.tipo === 'linha'
          ? 'uma cor por linha (série)'
          : (c.medidas ?? []).length > 1
            ? 'uma cor por série'
            : 'uma cor por barra';
    return (
      <div className="mb-3">
        <CFormLabel htmlFor="m-paleta">Cores do gráfico (opcional)</CFormLabel>
        <CFormInput
          id="m-paleta"
          className="font-monospace"
          placeholder="#24248a|#248a38|#838a24"
          maxLength={600}
          spellCheck={false}
          value={texto}
          invalid={invalidas.length > 0}
          aria-describedby="m-paleta-ajuda"
          onChange={(e) => setC('paletaCores', e.target.value || null)}
        />
        {validas.length > 0 && (
          <div className="amostras-paleta" aria-hidden="true">
            {validas.map((cor, i) => (
              <span key={i} style={{ background: cor }} title={cor} />
            ))}
          </div>
        )}
        <div id="m-paleta-ajuda" className={invalidas.length ? 'invalid-feedback d-block' : 'form-text'}>
          {invalidas.length
            ? `Código inválido: ${invalidas.join(', ')}. Use o formato #24248a.`
            : `Códigos HEX separados por "|": ${explica}, na ordem. Quando as cores acabam, elas se repetem do começo. Em branco, vale a paleta do tema.`}
        </div>
      </div>
    );
  };

  /** Seletor de formato com rótulo, para um campo só (categoria, valor do indicador…) */
  const formatoDoCampo = (id: string, rotulo: string, coluna: string | null | undefined) =>
    coluna ? (
      <div className="mb-3">
        <CFormLabel htmlFor={id}>{rotulo}</CFormLabel>
        <SeletorFormato rotuloAria={rotulo} tipo={tipoDe(coluna)} valor={c.formatos?.[coluna]} onChange={(f) => setFormatoColuna(coluna, f)} />
      </div>
    ) : null;

  useEffect(() => {
    // Texto não consulta dados: a prévia é local, sem ir ao servidor a cada letra
    if (v.tipo === 'texto') {
      setPrevia({ dados: { texto: true } as unknown as DadosVisual });
      return;
    }
    let ativo = true;
    setPrevia({});
    const t = window.setTimeout(() => {
      const pedido: Promise<{ dados?: DadosVisual; erro?: string }> = buscarPrevia
        ? buscarPrevia({ ...v, titulo: v.titulo || 'Visual' })
        : api
            .post('/paineis/montagem/previa', { visual: { ...v, titulo: v.titulo || 'Visual' }, filtrosIds: filtrosIds ?? [], painelId })
            .then((r) => ({ dados: r.data.dados, erro: r.data.erro }));
      pedido.then((r) => ativo && setPrevia(r)).catch((e) => ativo && setPrevia({ erro: mensagemDeErro(e) }));
    }, 300);
    return () => {
      ativo = false;
      window.clearTimeout(t);
    };
  }, [v.tipo, v.consultaId, JSON.stringify(v.config), filtrosIds]); // eslint-disable-line react-hooks/exhaustive-deps

  const trocarTipo = (tipo: TipoVisual) => {
    if (tipo === v.tipo) return;
    const t = TIPOS.find((x) => x.tipo === tipo)!;
    setPrevia({});
    setV((x) => ({
      ...x,
      tipo,
      config: {
        ...configPadrao(tipo, consulta),
        filtrosVisual: x.config.filtrosVisual ?? [],
        calculadas: x.config.calculadas ?? [],
        observacao: x.config.observacao ?? null,
        drills: x.config.drills ?? [],
        tituloCor: x.config.tituloCor ?? null,
        tituloTamanho: x.config.tituloTamanho ?? null,
      },
      layout: novo ? { ...x.layout, ...t.tamanho } : x.layout,
    }));
  };

  const aplicar = () => {
    if (v.tipo === 'texto') {
      if (!String(c.texto ?? '').trim()) return setErro('Escreva o texto.');
      return onAplicar({ ...v, titulo: tituloDoTexto(c.texto) || 'Texto' });
    }
    if (!v.titulo.trim())
      return setErro(v.tipo === 'imagem' ? 'Dê um nome à imagem (é o texto lido por leitores de tela e o título, se mostrado).' : 'Dê um título ao visual.');
    if (v.tipo === 'imagem' && !c.imagem) return setErro('Escolha a imagem.');
    if (!semConsulta(v.tipo) && previa.erro && !previa.dados) return setErro(previa.erro);
    onAplicar({ ...v, titulo: v.titulo.trim() });
  };

  const selColuna = (id: string, rotulo: string, chave: string, lista: ColunaConsulta[], opcional = false) => (
    <div className="mb-3">
      <CFormLabel htmlFor={id}>{rotulo}</CFormLabel>
      <CFormSelect id={id} value={c[chave] ?? ''} onChange={(e) => setC(chave, e.target.value || null)}>
        {opcional ? <option value="">Nenhuma</option> : !c[chave] && <option value="">Escolha</option>}
        {lista.map((x) => (
          <option key={x.nome} value={x.nome}>
            {nomeColuna(x.nome)}
          </option>
        ))}
      </CFormSelect>
    </div>
  );

  const medidasSel: string[] = c.medidas ?? [];
  const paleta = paletaDoTema(temaEditor);
  const medidasMultiplas = (
    <fieldset className="mb-3">
      <legend className="form-label fs-6">Valores (até 8 séries)</legend>
      {valores.length === 0 && <p className="text-body-secondary small">A consulta não tem colunas numéricas.</p>}
      {valores.length > 0 && (
        <div className="colunas-series com-formato">
          <span className="colunas-tabela-cab">Coluna no banco</span>
          <span className="colunas-tabela-cab">Nome exibido</span>
          <span className="colunas-tabela-cab">Formato</span>
          <span className="colunas-tabela-cab">Cor</span>
          {valores.map((x) => {
            const marcada = medidasSel.includes(x.nome);
            const informadas = lerPaletaCores(c.paletaCores);
            const pos = Math.max(0, medidasSel.indexOf(x.nome));
            const corPadrao = informadas.length ? informadas[pos % informadas.length] : paleta.series[pos % paleta.series.length];
            return (
              <div key={x.nome} className="colunas-tabela-linha">
                <CFormCheck
                  id={`m-med-${x.nome}`}
                  label={<span title={`Coluna no banco: ${x.nome}`}>{nomeColuna(x.nome)}</span>}
                  checked={marcada}
                  disabled={!marcada && medidasSel.length >= 8}
                  onChange={(e) => setC('medidas', e.target.checked ? [...medidasSel, x.nome] : medidasSel.filter((m) => m !== x.nome))}
                />
                <CFormInput
                  size="sm"
                  aria-label={`Nome exibido para ${x.nome}`}
                  placeholder={nomeColuna(x.nome)}
                  maxLength={80}
                  disabled={!marcada}
                  value={c.rotulos?.[x.nome] ?? ''}
                  onChange={(e) => {
                    const r = { ...(c.rotulos ?? {}) };
                    if (e.target.value) r[x.nome] = e.target.value;
                    else delete r[x.nome];
                    setC('rotulos', r);
                  }}
                />
                <SeletorFormato
                  rotuloAria={`Formato de ${x.nome}`}
                  tipo={x.tipo}
                  disabled={!marcada}
                  valor={c.formatos?.[x.nome]}
                  onChange={(fm) => setFormatoColuna(x.nome, fm)}
                />
                <div className="cor-serie">
                  <input
                    type="color"
                    className="destaque-outra"
                    aria-label={`Cor de ${x.nome}`}
                    disabled={!marcada}
                    value={c.cores?.[x.nome] ?? corPadrao}
                    onChange={(e) => setC('cores', { ...(c.cores ?? {}), [x.nome]: e.target.value })}
                  />
                  {c.cores?.[x.nome] && (
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0"
                      onClick={() => {
                        const k = { ...(c.cores ?? {}) };
                        delete k[x.nome];
                        setC('cores', k);
                      }}
                    >
                      Padrão
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="form-text">Sem cor escolhida, a série usa a paleta do sistema, que já é legível para daltonismo nos dois temas.</div>
    </fieldset>
  );

  /** Cor e tamanho (px) de um texto do visual. */
  const estiloTexto = (id: string, rotulo: string, chaveCor: string, chaveTam: string, min: number, max: number, dica: string) => (
    <div className="estilo-texto">
      <SeletorCor id={`${id}-cor`} rotulo={rotulo} opcional textoAutomatico="Cor padrão" valor={c[chaveCor] ?? null} onChange={(val) => setC(chaveCor, val)} />
      <label className="estilo-tamanho">
        <span className="destaque-rotulo">Tamanho</span>
        <CFormInput
          size="sm"
          type="number"
          min={min}
          max={max}
          placeholder={dica}
          value={c[chaveTam] ?? ''}
          onChange={(e) => setC(chaveTam, e.target.value ? Math.max(min, Math.min(max, Number(e.target.value))) : null)}
        />
        <span className="text-body-secondary small">px</span>
      </label>
    </div>
  );

  const aparencia = (
    <fieldset className="mb-3 aparencia-visual">
      <legend className="form-label fs-6">Aparência</legend>
      {estiloTexto('m-tit', 'Título', 'tituloCor', 'tituloTamanho', 10, 48, '14')}
      {v.tipo === 'kpi' && (
        <>
          {estiloTexto('m-val', 'Valor', 'valorCor', 'valorTamanho', 14, 160, '35')}
          {estiloTexto('m-txt', 'Texto abaixo', 'rotuloCor', 'rotuloTamanho', 9, 48, '13')}
          <div className="mt-2">
            <span className="destaque-rotulo">Ícone ao lado do valor</span>
            <div className="icones-indicador" role="radiogroup" aria-label="Ícone ao lado do valor">
              <button
                type="button"
                role="radio"
                aria-checked={!c.icone}
                className={!c.icone ? 'ativo' : ''}
                onClick={() => setC('icone', null)}
                title="Sem ícone"
              >
                <span className="small">Nenhum</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={c.icone === 'circulo'}
                className={c.icone === 'circulo' ? 'ativo' : ''}
                onClick={() => setC('icone', 'circulo')}
                title="Círculo de situação"
              >
                <span
                  className="icone-circulo-amostra"
                  style={{
                    backgroundColor: (temaEditor === 'escuro' ? (c.iconeCorEscuro ?? c.iconeCor) : (c.iconeCor ?? c.iconeCorEscuro)) ?? 'var(--bi-primary)',
                  }}
                />
              </button>
              {ICONES_INDICADOR.map((i) => (
                <button
                  key={i.nome}
                  type="button"
                  role="radio"
                  aria-checked={c.icone === i.nome}
                  className={c.icone === i.nome ? 'ativo' : ''}
                  onClick={() => setC('icone', i.nome)}
                  title={i.rotulo}
                  aria-label={i.rotulo}
                >
                  <CIcon icon={i.icone} />
                </button>
              ))}
            </div>
          </div>
          {c.icone && (
            <div className="estilo-texto">
              <SeletorCor
                id="m-ico-cor"
                rotulo="Ícone, tema claro"
                opcional
                textoAutomatico="Igual ao tema escuro, ou cor principal"
                valor={c.iconeCor ?? null}
                onChange={(val) => setC('iconeCor', val)}
              />
              <SeletorCor
                id="m-ico-cor-escuro"
                rotulo="Ícone, tema escuro"
                opcional
                textoAutomatico="Igual ao tema claro, ou cor principal"
                valor={c.iconeCorEscuro ?? null}
                onChange={(val) => setC('iconeCorEscuro', val)}
              />
              <label className="estilo-tamanho">
                <span className="destaque-rotulo">Tamanho</span>
                <CFormInput
                  size="sm"
                  type="number"
                  min={12}
                  max={240}
                  value={c.iconeTamanho ?? 48}
                  onChange={(e) => setC('iconeTamanho', Math.max(12, Math.min(240, Number(e.target.value) || 48)))}
                />
                <span className="text-body-secondary small">px</span>
              </label>
            </div>
          )}
        </>
      )}
    </fieldset>
  );

  const agregacaoFormato = (
    <div className="row g-2 mb-3">
      <div className="col-6">
        <CFormLabel htmlFor="m-agreg">Agregação</CFormLabel>
        <CFormSelect id="m-agreg" value={c.agregacao ?? 'soma'} onChange={(e) => setC('agregacao', e.target.value)}>
          {Object.entries(NOMES_AGREGACAO).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </CFormSelect>
      </div>
      <div className="col-6">
        <CFormLabel htmlFor="m-formato">Formato dos valores</CFormLabel>
        <CFormSelect id="m-formato" value={c.formato ?? 'numero'} onChange={(e) => setC('formato', e.target.value)}>
          {Object.entries(NOMES_FORMATO).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </CFormSelect>
      </div>
      {[c.medida, c.meta, ...(c.medidas ?? [])].some((m) => m && calc.agregadas.some((a) => a.nome === m)) && (
        <div className="form-text col-12 mt-0">
          Colunas calculadas com SOMA, CONTAR e afins já trazem o próprio cálculo: a agregação escolhida não muda o valor delas.
        </div>
      )}
    </div>
  );

  return (
    <CModal visible size="xl" onClose={onFechar} alignment="center" backdrop="static">
      <CModalHeader>
        <CModalTitle>{novo ? 'Novo visual' : 'Configurar visual'}</CModalTitle>
      </CModalHeader>
      <CModalBody>
        <div className="tipos-visual" role="radiogroup" aria-label="Tipo de visual">
          {TIPOS.map((t) => (
            <button
              key={t.tipo}
              type="button"
              role="radio"
              aria-checked={v.tipo === t.tipo}
              className={v.tipo === t.tipo ? 'ativo' : ''}
              onClick={() => trocarTipo(t.tipo)}
            >
              <CIcon icon={t.icone} size="lg" />
              <strong>{t.nome}</strong>
              <span>{t.uso}</span>
            </button>
          ))}
        </div>
        <div className="editor-visual">
          <div className="editor-visual-campos">
            {v.tipo === 'texto' && (
              <>
                <div className="mb-3">
                  <CFormLabel htmlFor="m-texto">Texto</CFormLabel>
                  <CFormTextarea
                    id="m-texto"
                    rows={4}
                    maxLength={5000}
                    autoFocus
                    value={c.texto ?? ''}
                    placeholder="Ex.: Operação Itajaí — indicadores do mês"
                    aria-describedby="m-texto-ajuda"
                    onChange={(e) => setC('texto', e.target.value)}
                  />
                  <div id="m-texto-ajuda" className="form-text">
                    As quebras de linha valem. Escreva entre <code>**</code> para negrito: <code>**Atenção:**</code> dados até ontem.
                  </div>
                </div>
                <div className="row g-2 mb-3">
                  <div className="col-sm-6">
                    <CFormLabel htmlFor="m-estilo">Estilo</CFormLabel>
                    <CFormSelect id="m-estilo" value={c.estilo ?? 'paragrafo'} onChange={(e) => setC('estilo', e.target.value)}>
                      <option value="titulo">Título</option>
                      <option value="subtitulo">Subtítulo</option>
                      <option value="paragrafo">Parágrafo</option>
                      <option value="legenda">Legenda (letra menor, discreta)</option>
                    </CFormSelect>
                  </div>
                  <div className="col-sm-6">
                    <CFormLabel htmlFor="m-fundo">Fundo</CFormLabel>
                    <CFormSelect id="m-fundo" value={c.fundo ?? 'transparente'} onChange={(e) => setC('fundo', e.target.value)}>
                      <option value="transparente">Sem fundo</option>
                      <option value="cartao">Cartão, como os outros visuais</option>
                      <option value="destaque">Destaque, com faixa na cor do sistema</option>
                    </CFormSelect>
                  </div>
                  <div className="col-sm-6">
                    <CFormLabel htmlFor="m-alinhar-texto">Alinhamento</CFormLabel>
                    <CFormSelect id="m-alinhar-texto" value={c.alinhamento ?? 'esquerda'} onChange={(e) => setC('alinhamento', e.target.value)}>
                      <option value="esquerda">Esquerda</option>
                      <option value="centro">Centro</option>
                      <option value="direita">Direita</option>
                    </CFormSelect>
                  </div>
                  <div className="col-sm-6">
                    <CFormLabel htmlFor="m-vertical">Posição na altura</CFormLabel>
                    <CFormSelect id="m-vertical" value={c.vertical ?? 'centro'} onChange={(e) => setC('vertical', e.target.value)}>
                      <option value="topo">Em cima</option>
                      <option value="centro">No meio</option>
                      <option value="base">Embaixo</option>
                    </CFormSelect>
                  </div>
                  <div className="col-sm-4">
                    <CFormLabel htmlFor="m-tam-texto">Tamanho (px)</CFormLabel>
                    <CFormInput
                      id="m-tam-texto"
                      type="number"
                      min={10}
                      max={96}
                      placeholder="Do estilo"
                      value={c.tamanho ?? ''}
                      onChange={(e) => setC('tamanho', e.target.value ? Math.min(96, Math.max(10, Number(e.target.value))) : null)}
                    />
                  </div>
                  <div className="col-sm-4">
                    <CFormLabel htmlFor="m-cor-texto">Cor</CFormLabel>
                    <div className="d-flex gap-1">
                      <CFormInput
                        id="m-cor-texto"
                        type="color"
                        className="form-control-color"
                        value={c.cor ?? '#1f2937'}
                        onChange={(e) => setC('cor', e.target.value)}
                      />
                      {c.cor && (
                        <CButton size="sm" color="secondary" variant="ghost" onClick={() => setC('cor', null)}>
                          Padrão
                        </CButton>
                      )}
                    </div>
                  </div>
                  <div className="col-sm-4">
                    <CFormLabel htmlFor="m-cor-texto-escuro">Cor no tema escuro</CFormLabel>
                    <div className="d-flex gap-1">
                      <CFormInput
                        id="m-cor-texto-escuro"
                        type="color"
                        className="form-control-color"
                        value={c.corEscuro ?? '#e5e7eb'}
                        onChange={(e) => setC('corEscuro', e.target.value)}
                      />
                      {c.corEscuro && (
                        <CButton size="sm" color="secondary" variant="ghost" onClick={() => setC('corEscuro', null)}>
                          Padrão
                        </CButton>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
            <div className={`mb-3${v.tipo === 'texto' ? ' d-none' : ''}`}>
              <CFormLabel htmlFor="m-titulo">Título</CFormLabel>
              <CFormInput
                id="m-titulo"
                value={v.titulo}
                maxLength={120}
                onChange={(e) => setV((x) => ({ ...x, titulo: e.target.value }))}
                placeholder="Ex.: Faturamento por filial"
              />
            </div>
            {v.tipo === 'kpi' && (
              <div className="mb-3">
                <CFormLabel htmlFor="m-rotulo">Texto abaixo do número (opcional)</CFormLabel>
                <CFormInput
                  id="m-rotulo"
                  value={c.rotulo ?? ''}
                  maxLength={80}
                  placeholder="Ex.: no mês, sem impostos"
                  onChange={(e) => setC('rotulo', e.target.value || null)}
                />
              </div>
            )}
            <div className="mb-3">
              <CFormLabel htmlFor="m-observacao">Observação (opcional)</CFormLabel>
              <CFormTextarea
                id="m-observacao"
                rows={3}
                maxLength={2000}
                value={c.observacao ?? ''}
                onChange={(e) => setC('observacao', e.target.value)}
                placeholder="Como o valor é obtido, o que o dado significa, de onde vem…"
                aria-describedby="m-observacao-ajuda"
              />
              <div id="m-observacao-ajuda" className="form-text">
                Aparece no botão <span className="visual-info-exemplo">i</span>{' '}
                {v.tipo === 'texto' ? 'no canto do texto' : `ao lado do título${v.tipo === 'imagem' ? ' (ou no canto da imagem, sem título)' : ''}`}.
              </div>
            </div>
            <div className={`mb-3${(consultas.length === 1 && buscarPrevia) || semConsulta(v.tipo) ? ' d-none' : ''}`}>
              <CFormLabel htmlFor="m-consulta">{rotuloOrigem}</CFormLabel>
              <CFormSelect
                id="m-consulta"
                value={v.consultaId}
                onChange={(e) => {
                  const nova = consultas.find((x) => x.id === Number(e.target.value));
                  setPrevia({});
                  setV((x) => ({
                    ...x,
                    consultaId: Number(e.target.value),
                    config: {
                      ...configPadrao(x.tipo, nova),
                      observacao: x.config.observacao ?? null,
                      drills: x.config.drills ?? [],
                      calculadas: calculadasDaOrigem(outros, Number(e.target.value)),
                    },
                  }));
                }}
              >
                {consultas.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nome}
                  </option>
                ))}
              </CFormSelect>
              {consulta?.descricao && <div className="form-text">{consulta.descricao}</div>}
            </div>
            {!semConsulta(v.tipo) && (
              <EditorCalculadas
                calculadas={c.calculadas ?? []}
                colunas={colunasOrigem}
                info={calc.info}
                usos={(nome) => usosDaCalculada(outros, v.consultaId, nome, v.chave)}
                alcance={`todos os visuais ${alcance === 'análise' ? 'deste cubo nesta análise' : 'desta consulta neste painel'}`}
                onChange={(lista, removida) =>
                  setV((x) => ({ ...x, config: { ...(removida ? semReferencias(x.config, removida) : x.config), calculadas: lista } }))
                }
              />
            )}

            {v.tipo === 'imagem' && (
              <>
                <SeletorImagem id="m-imagem" rotulo="Imagem" valor={c.imagem ?? null} onChange={(k) => setC('imagem', k)} />
                <SeletorImagem
                  id="m-imagem-escuro"
                  rotulo="No tema escuro (opcional)"
                  opcaoVazia="A mesma"
                  semAtalho
                  valor={c.imagemEscuro ?? null}
                  onChange={(k) => setC('imagemEscuro', k)}
                />
                <div className="row g-2 mb-3">
                  <div className="col-6">
                    <CFormLabel htmlFor="m-ajuste">Ajuste</CFormLabel>
                    <CFormSelect id="m-ajuste" value={c.ajuste ?? 'conter'} onChange={(e) => setC('ajuste', e.target.value)}>
                      <option value="conter">Caber inteira no espaço</option>
                      <option value="preencher">Preencher o espaço (corta as bordas)</option>
                      <option value="original">Tamanho original</option>
                    </CFormSelect>
                  </div>
                  <div className="col-6">
                    <CFormLabel htmlFor="m-alinhar">Alinhamento</CFormLabel>
                    <CFormSelect id="m-alinhar" value={c.alinhamento ?? 'centro'} onChange={(e) => setC('alinhamento', e.target.value)}>
                      <option value="centro">Centro</option>
                      <option value="esquerda">Esquerda</option>
                      <option value="direita">Direita</option>
                    </CFormSelect>
                  </div>
                </div>
                <div className="mb-3">
                  <CFormLabel htmlFor="m-alt">Descrição para leitores de tela (opcional)</CFormLabel>
                  <CFormInput
                    id="m-alt"
                    value={c.descricao ?? ''}
                    maxLength={200}
                    placeholder="Sem descrição, usa o título"
                    onChange={(e) => setC('descricao', e.target.value || null)}
                  />
                </div>
                <CFormSwitch
                  id="m-mostrar-titulo"
                  className="mb-3"
                  label="Mostrar o título acima da imagem"
                  checked={!!c.mostrarTitulo}
                  onChange={(e) => setC('mostrarTitulo', e.target.checked)}
                />
              </>
            )}
            {v.tipo === 'kpi' && (
              <>
                {selColuna('m-medida', 'Valor', 'medida', c.agregacao === 'contagem' ? valoresContagem : valores)}
                {agregacaoFormato}
                {formatoDoCampo('m-valor-formato', 'Formato próprio do valor (opcional)', c.medida)}
                {selColuna('m-meta', 'Meta (opcional)', 'meta', valores, true)}
              </>
            )}
            {(v.tipo === 'barra' || v.tipo === 'linha') && (
              <>
                {selColuna('m-cat', v.tipo === 'linha' ? 'Eixo horizontal (período ou categoria)' : 'Categoria', 'categoria', colunas)}
                {formatoDoCampo('m-cat-formato', v.tipo === 'linha' ? 'Formato do eixo horizontal' : 'Formato da categoria', c.categoria)}
                {medidasMultiplas}
                {campoCores()}
                {agregacaoFormato}
                {v.tipo === 'barra' && (
                  <>
                    <div className="row g-2 mb-3">
                      <div className="col-7">
                        <CFormLabel htmlFor="m-ordem">Ordem das barras</CFormLabel>
                        <CFormSelect id="m-ordem" value={c.ordenar ?? 'categoria'} onChange={(e) => setC('ordenar', e.target.value)}>
                          <option value="categoria">Pela categoria</option>
                          <option value="valor_desc">Maior valor primeiro</option>
                          <option value="valor_asc">Menor valor primeiro</option>
                        </CFormSelect>
                      </div>
                      <div className="col-5">
                        <CFormLabel htmlFor="m-limite">Mostrar até</CFormLabel>
                        <CFormInput
                          id="m-limite"
                          type="number"
                          min={1}
                          max={100}
                          placeholder="Todas"
                          value={c.limite ?? ''}
                          onChange={(e) => setC('limite', e.target.value ? Math.min(100, Math.max(1, Number(e.target.value))) : null)}
                        />
                      </div>
                    </div>
                    <CFormSwitch
                      id="m-horiz"
                      label="Barras deitadas (bom para nomes longos)"
                      checked={!!c.horizontal}
                      onChange={(e) => setC('horizontal', e.target.checked)}
                    />
                    {(c.medidas ?? []).length > 1 && (
                      <CFormSwitch id="m-empilhar" label="Empilhar as séries" checked={!!c.empilhado} onChange={(e) => setC('empilhado', e.target.checked)} />
                    )}
                  </>
                )}
              </>
            )}
            {v.tipo === 'pizza' && (
              <>
                {selColuna('m-cat', 'Categoria (fatias)', 'categoria', colunas)}
                {formatoDoCampo('m-cat-formato', 'Formato da categoria', c.categoria)}
                {campoCores()}
                {selColuna('m-medida', 'Valor', 'medida', c.agregacao === 'contagem' ? valoresContagem : valores)}
                {agregacaoFormato}
                {formatoDoCampo('m-valor-formato', 'Formato próprio do valor (opcional)', c.medida)}
                <div className="mb-3">
                  <CFormLabel htmlFor="m-fatias">Máximo de fatias</CFormLabel>
                  <CFormSelect id="m-fatias" value={c.limite ?? 6} onChange={(e) => setC('limite', Number(e.target.value))}>
                    {[3, 4, 5, 6, 7, 8].map((n) => (
                      <option key={n} value={n}>
                        {n} (as demais viram "Outros")
                      </option>
                    ))}
                  </CFormSelect>
                </div>
                <CFormSwitch id="m-rosca" label="Formato de rosca" checked={c.rosca !== false} onChange={(e) => setC('rosca', e.target.checked)} />
              </>
            )}
            {v.tipo === 'tabela' && (
              <>
                <div className="mb-3">
                  <CFormSwitch
                    id="m-agrupar"
                    label="Agrupar linhas iguais"
                    checked={!!c.agrupar}
                    onChange={(e) => {
                      const ligar = e.target.checked;
                      setV((y) => {
                        const resumos = { ...(y.config.resumos ?? {}) };
                        // Ao ligar pela primeira vez: valores (moeda, número, com total) começam somados; o resto agrupa
                        if (ligar && !Object.keys(resumos).length) {
                          const marcadas: string[] = y.config.colunas?.length ? y.config.colunas : colunas.map((x) => x.nome);
                          for (const n of marcadas) {
                            const col = colunas.find((x) => x.nome === n);
                            const fm = y.config.formatos?.[n];
                            if (col?.tipo === 'numero' && (y.config.totais?.[n] || ['moeda', 'numero', 'percentual'].includes(fm))) resumos[n] = 'soma';
                          }
                        }
                        return { ...y, config: { ...y.config, agrupar: ligar, resumos } };
                      });
                    }}
                  />
                  <div className="form-text">
                    Junta as linhas com os mesmos valores nas colunas marcadas como "Agrupar" e calcula as demais (soma, contagem...) em cada linha. Útil quando a
                    coluna que diferencia os registros (um número de documento, por exemplo) não aparece na tabela.
                  </div>
                </div>
                <fieldset className="mb-3">
                  <legend className="form-label fs-6">Colunas (nenhuma marcada = todas)</legend>
                  <div className={`colunas-tabela com-formato com-total${c.agrupar ? ' com-agrupar' : ''}`}>
                    <span className="colunas-tabela-cab">Coluna</span>
                    <span className="colunas-tabela-cab">Nome exibido</span>
                    <span className="colunas-tabela-cab">Formato</span>
                    {c.agrupar && <span className="colunas-tabela-cab">Agrupar</span>}
                    <span className="colunas-tabela-cab">Total</span>
                    {colunas.map((x) => {
                      const marcada = (c.colunas ?? []).includes(x.nome);
                      const visivel = marcada || !(c.colunas ?? []).length;
                      return (
                        <div key={x.nome} className="colunas-tabela-linha">
                          <CFormCheck
                            id={`m-col-${x.nome}`}
                            label={<span title={`Coluna no banco: ${x.nome}`}>{nomeColuna(x.nome)}</span>}
                            checked={marcada}
                            onChange={(e) => {
                              const marcar = e.target.checked;
                              const lista = marcar ? [...(c.colunas ?? []), x.nome] : (c.colunas ?? []).filter((m: string) => m !== x.nome);
                              setV((y) => {
                                // Coluna que sai da tabela leva junto o total dela (e, ao marcar a primeira, os totais das outras)
                                const t = Object.fromEntries(Object.entries(y.config.totais ?? {}).filter(([n]) => !lista.length || lista.includes(n)));
                                const resumos = Object.fromEntries(Object.entries(y.config.resumos ?? {}).filter(([n]) => !lista.length || lista.includes(n)));
                                // Ao marcar, o "Nome exibido" vazio recebe o alias da coluna (pode ser editado depois)
                                const rotulos = { ...(y.config.rotulos ?? {}) };
                                if (marcar && !String(rotulos[x.nome] ?? '').trim()) rotulos[x.nome] = aliasColuna(x.nome).slice(0, 80);
                                return { ...y, config: { ...y.config, colunas: lista, totais: t, resumos, rotulos } };
                              });
                            }}
                          />
                          <CFormInput
                            size="sm"
                            aria-label={`Nome exibido para ${x.nome}`}
                            placeholder={nomeColuna(x.nome)}
                            maxLength={80}
                            disabled={!visivel}
                            value={c.rotulos?.[x.nome] ?? ''}
                            onChange={(e) => {
                              const rotulos = { ...(c.rotulos ?? {}) };
                              if (e.target.value) rotulos[x.nome] = e.target.value;
                              else delete rotulos[x.nome];
                              setC('rotulos', rotulos);
                            }}
                          />
                          <SeletorFormato
                            rotuloAria={`Formato de ${x.nome}`}
                            tipo={x.tipo}
                            disabled={!visivel}
                            valor={c.formatos?.[x.nome]}
                            onChange={(fm) => setFormatoColuna(x.nome, fm)}
                          />
                          {c.agrupar && (
                            <CFormSelect
                              size="sm"
                              aria-label={`Agrupamento de ${x.nome}`}
                              disabled={!visivel}
                              title={x.tipo === 'numero' ? undefined : 'Colunas que não são números só têm a contagem'}
                              value={(c.resumos ?? {})[x.nome] ?? ''}
                              onChange={(e) => {
                                const r = { ...(c.resumos ?? {}) };
                                if (e.target.value) r[x.nome] = e.target.value;
                                else delete r[x.nome];
                                setC('resumos', r);
                              }}
                            >
                              <option value="">Agrupar</option>
                              {x.tipo === 'numero' && (
                                <>
                                  <option value="soma">Soma</option>
                                  <option value="media">Média</option>
                                  <option value="minimo">Mínimo</option>
                                  <option value="maximo">Máximo</option>
                                </>
                              )}
                              <option value="contagem">Contagem</option>
                              <option value="distintos">Contagem distinta</option>
                            </CFormSelect>
                          )}
                          <CFormSelect
                            size="sm"
                            aria-label={`Total de ${x.nome}`}
                            disabled={!visivel}
                            title={x.tipo === 'numero' ? undefined : 'Colunas que não são números só têm a contagem'}
                            value={(c.totais ?? {})[x.nome] ?? ''}
                            onChange={(e) => {
                              const t = { ...(c.totais ?? {}) };
                              if (e.target.value) t[x.nome] = e.target.value;
                              else delete t[x.nome];
                              setC('totais', t);
                            }}
                          >
                            <option value="">Nenhum</option>
                            {x.tipo === 'numero' && (
                              <>
                                <option value="soma">Soma</option>
                                <option value="media">Média</option>
                                <option value="minimo">Mínimo</option>
                                <option value="maximo">Máximo</option>
                              </>
                            )}
                            <option value="contagem">Contagem</option>
                          </CFormSelect>
                        </div>
                      );
                    })}
                  </div>
                  <div className="form-text">
                    Em branco, a tabela usa o nome da coluna. A ordem das colunas segue a ordem em que foram marcadas. Formato "Padrão" usa o formato dos
                    números escolhido abaixo.
                  </div>
                </fieldset>
                <div className="mb-3">
                  <CFormLabel htmlFor="m-formato">Formato dos números (padrão)</CFormLabel>
                  <CFormSelect id="m-formato" value={c.formato ?? 'numero'} onChange={(e) => setC('formato', e.target.value)}>
                    {Object.entries(NOMES_FORMATO).map(([k, n]) => (
                      <option key={k} value={k}>
                        {n}
                      </option>
                    ))}
                  </CFormSelect>
                </div>
              </>
            )}
            {((v.tipo !== 'imagem' && v.tipo !== 'texto') || (v.tipo === 'imagem' && c.mostrarTitulo)) && aparencia}
          </div>
          <div className="editor-visual-previa">
            <span className="editor-visual-previa-rotulo">Prévia</span>
            <div
              className="editor-visual-previa-area"
              style={{ height: v.tipo === 'kpi' ? 170 : v.tipo === 'imagem' ? 220 : v.tipo === 'texto' ? Math.max(110, Math.min(360, v.layout.h * 35)) : 360 }}
            >
              <Visual
                tipo={v.tipo}
                titulo={v.tipo === 'texto' ? tituloDoTexto(c.texto) || 'Texto' : v.titulo || 'Sem título'}
                config={v.config}
                dados={previa.dados}
                erro={previa.erro}
              />
            </div>
          </div>
        </div>
        {v.tipo === 'tabela' && (
          <EditorDestaques
            regras={c.destaques ?? []}
            colunas={colunas}
            colunasExibidas={(c.colunas ?? []).length ? c.colunas : colunas.map((x) => x.nome)}
            nomeDe={nomeColuna}
            onChange={(r) => setC('destaques', r)}
          />
        )}
        {erro && (
          <CAlert color="danger" className="mt-3 mb-0">
            {erro}
          </CAlert>
        )}
      </CModalBody>
      <CModalFooter>
        <CButton color="secondary" variant="ghost" onClick={onFechar}>
          Cancelar
        </CButton>
        <CButton color="primary" onClick={aplicar}>
          {textoAplicar ?? (novo ? 'Adicionar ao painel' : 'Aplicar')}
        </CButton>
      </CModalFooter>
    </CModal>
  );
}
