import { Component, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Chart, type ChartConfiguration } from 'chart.js';
import CIcon from '@coreui/icons-react';
import { cilArrowBottom, cilArrowTop, cilChartLine, cilFilter, cilLayers, cilList } from '@coreui/icons';
import { useTema } from '../../contexts/TemaContext';
import { textoSobre } from '../../lib/cores';
import { iconeIndicador } from '../../lib/iconesPainel';
import { descreverFiltros } from '../../lib/filtrosVisual';
import { aplicarFormato } from '../../lib/formatos';
import { formatar, formatarCurto, lerPaletaCores, paletaDoTema, rotuloCategoria, rotuloColuna, type Formato, type PaletaGrafico } from '../../lib/graficos';

/* ---------- Tipos compartilhados ---------- */

export type TipoVisual = 'kpi' | 'barra' | 'linha' | 'pizza' | 'tabela' | 'imagem' | 'texto';

/** Imagem e texto não consultam dados */
export const semConsulta = (tipo: TipoVisual) => tipo === 'imagem' || tipo === 'texto';

export interface DadosKpi {
  valor: number | null;
  meta: number | null;
  percentualMeta: number | null;
  linhas: number;
  aviso: string | null;
}
export interface DadosSeries {
  categorias: string[];
  series: { nome: string; valores: (number | null)[] }[];
  omitidas: number;
  aviso: string | null;
}
export interface DadosPizza {
  fatias: { nome: string; valor: number }[];
  aviso: string | null;
}
export interface EstiloDestaque {
  fundo?: string;
  fonte?: string;
  piscar?: boolean;
  legenda?: string;
}
export interface DadosTabela {
  colunas: { nome: string; tipo: 'numero' | 'texto' | 'data' }[];
  linhas: unknown[][];
  /** Destaques por linha (mesma ordem de `linhas`) */
  estilos?: ({ linha?: EstiloDestaque; marcador?: EstiloDestaque; celulas?: Record<number, EstiloDestaque> } | null)[];
  marcador?: boolean;
  /** Linha de total: valor de cada coluna com total (sobre todas as linhas filtradas) */
  totais?: Record<string, number | null>;
  /** Tabela agrupada: colunas que são resumo (soma, contagem...) e não agrupam */
  agrupada?: string[];
  total: number;
  aviso: string | null;
}
export type DadosVisual = DadosKpi | DadosSeries | DadosPizza | DadosTabela;

export interface DefinicaoVisual {
  tipo: TipoVisual;
  titulo: string;
  config: Record<string, any>;
}

interface Props extends DefinicaoVisual {
  dados?: DadosVisual;
  erro?: string | null;
  carregando?: boolean;
  /**
   * Clique num item (barra, ponto, fatia, linha da tabela) de um visual com drills:
   * { coluna: valor } do item; vazio = o visual todo (indicador ou botão do cabeçalho)
   */
  onItem?: (item: Record<string, unknown>) => void;
}

/** Um visual do painel: indicador, gráfico ou tabela, com estados de carga e erro. */
export function Visual(props: Props) {
  // Um erro ao desenhar um visual fica só nele, sem derrubar a tela
  return (
    <ProtecaoVisual chave={`${props.tipo}|${JSON.stringify(props.config)}`} titulo={props.titulo}>
      <VisualInterno {...props} dados={props.dados && dadosDoTipo(props.tipo, props.dados) ? props.dados : undefined} />
    </ProtecaoVisual>
  );
}

/** Confere se os dados têm o formato do tipo (ex.: ao trocar Barras por Pizza, a resposta antiga ainda é de barras). */
export function dadosDoTipo(tipo: TipoVisual, d: unknown): boolean {
  if (!d || typeof d !== 'object') return false;
  const x = d as Record<string, unknown>;
  switch (tipo) {
    case 'kpi':
      return 'valor' in x && 'linhas' in x;
    case 'barra':
    case 'linha':
      return Array.isArray(x.categorias) && Array.isArray(x.series);
    case 'pizza':
      return Array.isArray(x.fatias);
    case 'tabela':
      return Array.isArray(x.colunas) && Array.isArray(x.linhas);
    case 'imagem':
      return x.imagem === true;
    case 'texto':
      return x.texto === true;
  }
}

class ProtecaoVisual extends Component<{ chave: string; titulo: string; children: ReactNode }, { falhou: boolean; chave: string }> {
  state = { falhou: false, chave: this.props.chave };
  static getDerivedStateFromError() {
    return { falhou: true };
  }
  static getDerivedStateFromProps(p: { chave: string }, s: { falhou: boolean; chave: string }) {
    // Mudou a configuração: tenta desenhar de novo
    return p.chave !== s.chave ? { falhou: false, chave: p.chave } : null;
  }
  componentDidCatch(e: unknown) {
    console.warn('Falha ao desenhar o visual', this.props.titulo, e);
  }
  render() {
    if (!this.state.falhou) return this.props.children;
    return (
      <section className="visual" aria-label={this.props.titulo}>
        <header className="visual-cabeca">
          <h2 className="visual-titulo">{this.props.titulo}</h2>
        </header>
        <div className="visual-corpo">
          <div className="visual-estado visual-erro">Não foi possível desenhar este visual. Revise a configuração dele.</div>
        </div>
      </section>
    );
  }
}

/**
 * Botão "i" com a observação do visual (como o valor é obtido, o que significa…).
 * Abre ao passar o mouse ou ao focar, e fica aberta com clique/toque até clicar fora ou Esc.
 * O balão vai para o fim da página para não ser cortado pelo card do visual.
 */
function ObservacaoVisual({ texto, titulo, canto = false }: { texto: string; titulo: string; canto?: boolean }) {
  const botao = useRef<HTMLButtonElement>(null);
  const [hover, setHover] = useState(false);
  const [fixo, setFixo] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const id = useMemo(() => `obs-${Math.random().toString(36).slice(2, 9)}`, []);
  const aberto = hover || fixo;

  useEffect(() => {
    if (!aberto || !botao.current) return;
    const r = botao.current.getBoundingClientRect();
    const largura = Math.min(340, window.innerWidth - 24);
    const left = Math.max(12, Math.min(r.right - largura, window.innerWidth - largura - 12));
    const abaixo = window.innerHeight - r.bottom > 180 || r.top < 200;
    setPos({ position: 'fixed', left, width: largura, ...(abaixo ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }) });
  }, [aberto]);

  useEffect(() => {
    if (!fixo) return;
    const fora = (e: MouseEvent) => {
      if (!botao.current?.contains(e.target as Node) && !(e.target as HTMLElement)?.closest?.(`#${id}`)) setFixo(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setFixo(false);
    const rolar = () => setFixo(false);
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    window.addEventListener('scroll', rolar, true);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('scroll', rolar, true);
    };
  }, [fixo, id]);

  return (
    <>
      <button
        ref={botao}
        type="button"
        className={`visual-info${canto ? ' no-canto' : ''}${aberto ? ' ativo' : ''}`}
        aria-label={`Observação sobre ${titulo}`}
        aria-expanded={aberto}
        aria-controls={aberto ? id : undefined}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setFixo((x) => !x);
        }}
      >
        <span aria-hidden="true">i</span>
      </button>
      {aberto &&
        createPortal(
          <div id={id} role="note" className="visual-observacao" style={pos} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
            <strong>Observações do objeto</strong>
            <p>{texto}</p>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Endereço público de uma imagem da biblioteca, pela chave. */
export const urlImagem = (chave: string) => `/api/imagens/arquivo/${chave}`;

/** Visual "Imagem": logo ou figura da biblioteca, com versão opcional para o tema escuro. */
function VisualImagem({ titulo, config }: { titulo: string; config: Record<string, any> }) {
  const { tema } = useTema();
  const chave: string | null = (tema === 'escuro' ? (config.imagemEscuro ?? config.imagem) : config.imagem) ?? null;
  const [falhou, setFalhou] = useState(false);
  useEffect(() => setFalhou(false), [chave]);
  return (
    <section className={`visual visual--imagem${config.mostrarTitulo ? '' : ' sem-titulo'}`} aria-label={titulo}>
      {config.mostrarTitulo && (
        <header className="visual-cabeca">
          <h2
            className="visual-titulo"
            style={{ ...(config.tituloCor ? { color: config.tituloCor } : {}), ...(config.tituloTamanho ? { fontSize: `${config.tituloTamanho}px` } : {}) }}
          >
            {titulo}
          </h2>
          {config.observacao && <ObservacaoVisual texto={config.observacao} titulo={titulo} />}
        </header>
      )}
      {!config.mostrarTitulo && config.observacao && <ObservacaoVisual texto={config.observacao} titulo={titulo} canto />}
      <div className={`visual-imagem alinhar-${config.alinhamento ?? 'centro'} ajuste-${config.ajuste ?? 'conter'}`}>
        {!chave ? (
          <div className="visual-estado">Escolha a imagem.</div>
        ) : falhou ? (
          <div className="visual-estado visual-erro">A imagem não foi encontrada. Ela pode ter sido excluída da biblioteca.</div>
        ) : (
          <img src={urlImagem(chave)} alt={config.descricao || titulo} onError={() => setFalhou(true)} draggable={false} />
        )}
      </div>
    </section>
  );
}

/** Trechos entre ** viram negrito; o resto fica como foi escrito (quebras de linha valem) */
function comNegrito(texto: string): ReactNode[] {
  return texto.split(/(\*\*[^*\n]+\*\*)/g).map((p, i) => (/^\*\*[^*\n]+\*\*$/.test(p) ? <strong key={i}>{p.slice(2, -2)}</strong> : p));
}

/** Visual "Texto": título de seção, legenda ou uma informação escrita no painel. */
function VisualTexto({ titulo, config }: { titulo: string; config: Record<string, any> }) {
  const { tema } = useTema();
  const estilo: string = config.estilo ?? 'paragrafo';
  const cor = tema === 'escuro' ? (config.corEscuro ?? null) : (config.cor ?? null);
  const Tag = estilo === 'titulo' ? 'h2' : estilo === 'subtitulo' ? 'h3' : 'p';
  const texto = String(config.texto ?? '');
  return (
    <section
      className={`visual visual--texto fundo-${config.fundo ?? 'transparente'} vertical-${config.vertical ?? 'centro'}`}
      aria-label={estilo === 'titulo' || estilo === 'subtitulo' ? undefined : titulo}
    >
      <Tag
        className={`visual-texto estilo-${estilo} alinhar-${config.alinhamento ?? 'esquerda'}`}
        style={{ ...(cor ? { color: cor } : {}), ...(config.tamanho ? { fontSize: `${config.tamanho}px` } : {}) }}
      >
        {texto ? comNegrito(texto) : <span className="text-body-secondary">Escreva o texto.</span>}
      </Tag>
      {config.observacao && <ObservacaoVisual texto={config.observacao} titulo={titulo} canto />}
    </section>
  );
}

function VisualInterno(props: Props) {
  if (props.tipo === 'imagem') return <VisualImagem titulo={props.titulo} config={props.config} />;
  if (props.tipo === 'texto') return <VisualTexto titulo={props.titulo} config={props.config} />;
  return <VisualDados {...props} />;
}

/** Colunas calculadas aparecem pelo nome dado a elas, a menos que o visual tenha outro nome exibido */
function comRotulosCalculados(config: Record<string, any>) {
  const calc: { nome: string; rotulo: string }[] = config.calculadas ?? [];
  if (!calc.length) return config;
  return { ...config, rotulos: { ...Object.fromEntries(calc.map((x) => [x.nome, x.rotulo])), ...(config.rotulos ?? {}) } };
}

function VisualDados({ tipo, titulo, config: configOriginal, dados, erro, carregando, onItem }: Props) {
  const config = useMemo(() => comRotulosCalculados(configOriginal), [configOriginal]);
  const { tema } = useTema();
  const paleta = paletaDoTema(tema);
  const [verTabela, setVerTabela] = useState(false);
  const formato = (config.formato ?? 'numero') as Formato;
  const temGrafico = tipo === 'barra' || tipo === 'linha' || tipo === 'pizza';
  const vazio = dados && estaVazio(tipo, dados);
  // Drills: o clique num item abre a janela da drill filtrada por ele
  const comDrill = !!onItem && (config.drills?.length ?? 0) > 0 && !!dados && !vazio;
  const nomesDrills = comDrill ? (config.drills as { titulo?: string; visual?: { titulo: string } }[]).map((d) => d.titulo || d.visual?.titulo || 'Drill').join(', ') : '';
  const clicarIndice = (i: number) => {
    if (!onItem || !dados) return;
    if (tipo === 'pizza') {
      const f = (dados as DadosPizza).fatias;
      // "Outros" junta várias categorias: não dá para filtrar por ela
      if (f[i]?.nome === 'Outros' && i === f.length - 1 && f.length >= (config.limite ?? 6)) return;
      onItem({ [config.categoria]: f[i]?.nome });
    } else onItem({ [config.categoria]: (dados as DadosSeries).categorias[i] });
  };

  return (
    <section className={`visual visual--${tipo}${comDrill ? ' visual--drill' : ''}`} aria-label={titulo}>
      <header className="visual-cabeca">
        <h2
          className="visual-titulo"
          style={{ ...(config.tituloCor ? { color: config.tituloCor } : {}), ...(config.tituloTamanho ? { fontSize: `${config.tituloTamanho}px` } : {}) }}
        >
          {titulo}
        </h2>
        {config.observacao && <ObservacaoVisual texto={config.observacao} titulo={titulo} />}
        {config.filtrosVisual?.length > 0 && (
          <span className="visual-filtrado" title={`Filtrado: ${descreverFiltros(config.filtrosVisual, config.rotulos)}`}>
            <CIcon icon={cilFilter} size="sm" />
            <span className="visually-hidden">Filtrado: {descreverFiltros(config.filtrosVisual, config.rotulos)}</span>
          </span>
        )}
        {comDrill && (
          <button
            type="button"
            className="visual-alternar visual-drill-botao"
            onClick={() => onItem!({})}
            title={`Drill: ${nomesDrills}. ${tipo === 'kpi' ? 'Clique no número' : tipo === 'tabela' ? 'Clique numa linha' : 'Clique num item'} para abrir filtrado por ele, ou aqui para abrir sem o filtro do item.`}
          >
            <CIcon icon={cilLayers} />
            <span className="visually-hidden">Abrir drill ({nomesDrills})</span>
          </button>
        )}
        {temGrafico && dados && !vazio && (
          <button
            type="button"
            className="visual-alternar"
            onClick={() => setVerTabela((v) => !v)}
            aria-pressed={verTabela}
            title={verTabela ? 'Ver gráfico' : 'Ver dados em tabela'}
          >
            <CIcon icon={verTabela ? cilChartLine : cilList} />
            <span className="visually-hidden">{verTabela ? 'Ver gráfico' : 'Ver dados em tabela'}</span>
          </button>
        )}
      </header>
      <div className="visual-corpo">
        {erro ? (
          <div className="visual-estado visual-erro">{erro}</div>
        ) : !dados ? (
          <div className="visual-estado">{carregando !== false ? <span className="visual-carregando" aria-label="Carregando" /> : 'Sem dados.'}</div>
        ) : vazio ? (
          <div className="visual-estado">Nenhum dado para os filtros escolhidos.</div>
        ) : tipo === 'kpi' ? (
          comDrill ? (
            <button type="button" className="kpi-drill" onClick={() => onItem!({})} title={`Abrir drill: ${nomesDrills}`}>
              <Kpi d={dados as DadosKpi} formato={formato} config={config} tema={tema} />
            </button>
          ) : (
            <Kpi d={dados as DadosKpi} formato={formato} config={config} tema={tema} />
          )
        ) : tipo === 'tabela' ? (
          <Tabela
            d={dados as DadosTabela}
            formato={formato}
            rotulos={config.rotulos}
            formatos={config.formatos}
            tipoTotal={config.totais}
            aoClicarLinha={
              comDrill
                ? (l) => {
                    // Tabela agrupada: a drill filtra pelas colunas que agrupam (os resumos não são valores das linhas)
                    const resumos = new Set((dados as DadosTabela).agrupada ?? []);
                    onItem!(Object.fromEntries((dados as DadosTabela).colunas.flatMap((c, j) => (resumos.has(c.nome) ? [] : [[c.nome, l[j]]]))));
                  }
                : undefined
            }
          />
        ) : verTabela ? (
          <TabelaDoGrafico tipo={tipo} d={dados} formato={formato} config={config} />
        ) : (
          <Grafico tipo={tipo as "barra" | "linha" | "pizza"} config={config} d={dados} paleta={paleta} formato={formato} aoClicar={comDrill ? clicarIndice : undefined} />
        )}
      </div>
      {dados && (dados.aviso || (tipo === 'barra' && (dados as DadosSeries).omitidas > 0)) && (
        <footer className="visual-rodape">
          {dados.aviso ?? `Mostrando as ${config.limite} primeiras categorias; ${(dados as DadosSeries).omitidas} ficaram de fora.`}
        </footer>
      )}
    </section>
  );
}

/** Formato próprio de uma coluna (config.formatos), se houver */
const formatoDe = (config: Record<string, any>, coluna: string | null | undefined) => (coluna ? (config.formatos?.[coluna] as string | undefined) : undefined);
/** Rótulo de categoria: o formato da coluna da categoria, ou o padrão (jan/26, 05/01/26…) */
const rotuloCat = (config: Record<string, any>, c: string) => aplicarFormato(c, formatoDe(config, config.categoria)) ?? rotuloCategoria(c);
/** Valor completo: o formato da coluna, ou o do visual */
const valorFmt = (config: Record<string, any>, coluna: string | null | undefined, v: number | null | undefined, formato: Formato) =>
  aplicarFormato(v, formatoDe(config, coluna)) ?? formatar(v, formato);

function estaVazio(tipo: TipoVisual, d: DadosVisual) {
  if (tipo === 'kpi') return (d as DadosKpi).valor === null && (d as DadosKpi).linhas === 0;
  if (tipo === 'pizza') return !(d as DadosPizza).fatias.length;
  if (tipo === 'tabela') return !(d as DadosTabela).linhas.length;
  return !(d as DadosSeries).categorias.length;
}

/* ---------- Indicador ---------- */

function Kpi({ d, formato, config, tema }: { d: DadosKpi; formato: Formato; config: Record<string, any>; tema: string }) {
  // Cor do ícone por tema; se só uma foi escolhida, vale para os dois
  const corIcone = (tema === 'escuro' ? (config.iconeCorEscuro ?? config.iconeCor) : (config.iconeCor ?? config.iconeCorEscuro)) ?? 'var(--bi-primary)';
  const pct = d.percentualMeta;
  const acima = pct !== null && pct >= 100;
  const icone = config.icone === 'circulo' ? null : iconeIndicador(config.icone);
  const tamIcone = Number(config.iconeTamanho) || 48;
  const px = (n: unknown) => (n ? `${n}px` : undefined);
  return (
    <div className={`kpi${config.icone ? ' kpi-com-icone' : ''}`}>
      {config.icone === 'circulo' && (
        <span className="kpi-icone kpi-circulo" aria-hidden="true" style={{ width: tamIcone, height: tamIcone, backgroundColor: corIcone }} />
      )}
      {icone && (
        <span className="kpi-icone" aria-hidden="true" style={{ color: corIcone }}>
          <CIcon icon={icone} width={tamIcone} height={tamIcone} />
        </span>
      )}
      <div className="kpi-textos">
        <div className="kpi-valor" title={valorFmt(config, config.medida, d.valor, formato)} style={{ color: config.valorCor ?? undefined, fontSize: config.valorTamanho ? `min(${config.valorTamanho}px, 17cqw)` : undefined }}>
          {aplicarFormato(d.valor, formatoDe(config, config.medida)) ?? formatarCurto(d.valor, formato)}
        </div>
        {config.rotulo && (
          <div className="kpi-rotulo" style={{ color: config.rotuloCor ?? undefined, fontSize: px(config.rotuloTamanho) }}>
            {config.rotulo}
          </div>
        )}
        {d.meta !== null && d.meta !== undefined && (
          <div className="kpi-meta">
            <span className={`kpi-status ${acima ? 'bom' : 'abaixo'}`}>
              <CIcon icon={acima ? cilArrowTop : cilArrowBottom} size="sm" />
              {formatar(pct, 'percentual')} da meta
            </span>
            <span className="kpi-meta-valor">Meta {aplicarFormato(d.meta, formatoDe(config, config.meta)) ?? formatarCurto(d.meta, formato)}</span>
            <div
              className="kpi-barra"
              role="progressbar"
              aria-valuenow={Math.round(pct ?? 0)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Atingimento da meta"
            >
              <span style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%` }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- Gráficos ---------- */

function Grafico({
  tipo,
  config,
  d,
  paleta,
  formato,
  aoClicar,
}: {
  tipo: 'barra' | 'linha' | 'pizza';
  config: Record<string, any>;
  d: DadosVisual;
  paleta: PaletaGrafico;
  formato: Formato;
  /** Clique numa barra, ponto ou fatia (índice da categoria) */
  aoClicar?: (indice: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const grafico = useRef<Chart | null>(null);
  const clique = useRef(aoClicar);
  clique.current = aoClicar;

  const cfg = useMemo(() => montarConfig(tipo, config, d, paleta, formato), [tipo, config, d, paleta, formato]);

  useEffect(() => {
    if (!canvas.current) return;
    grafico.current?.destroy();
    const el = canvas.current;
    grafico.current = new Chart(el, {
      ...cfg,
      options: {
        ...cfg.options,
        onClick: (_e, itens) => {
          if (itens.length && clique.current) clique.current(itens[0].index);
        },
        onHover: (_e, itens) => {
          el.style.cursor = itens.length && clique.current ? 'pointer' : '';
        },
      },
    } as ChartConfiguration);
    return () => {
      grafico.current?.destroy();
      grafico.current = null;
    };
  }, [cfg]);

  const descricao =
    tipo === 'pizza'
      ? `Gráfico de pizza com ${(d as DadosPizza).fatias.length} fatias.`
      : `Gráfico de ${tipo === 'barra' ? 'barras' : 'linhas'} com ${(d as DadosSeries).categorias.length} categorias e ${(d as DadosSeries).series.length} ${(d as DadosSeries).series.length === 1 ? 'série' : 'séries'}. Use o botão de tabela para ver os valores.`;

  return (
    <div className="visual-grafico">
      <canvas ref={canvas} role="img" aria-label={descricao} />
    </div>
  );
}

function montarConfig(
  tipo: 'barra' | 'linha' | 'pizza',
  config: Record<string, any>,
  d: DadosVisual,
  p: PaletaGrafico,
  formato: Formato,
): ChartConfiguration {
  // Cores informadas no visual (HEX separados por "|"), repetidas do começo quando acabam
  const informadas = lerPaletaCores(config.paletaCores);
  const corDaVez = (i: number) => (informadas.length ? informadas[i % informadas.length] : p.series[i % p.series.length]);
  const fonte = { family: "'IBM Plex Sans', system-ui, sans-serif", size: 12 };
  const tooltip = {
    backgroundColor: p.superficie,
    titleColor: p.texto,
    bodyColor: p.texto,
    borderColor: p.eixo,
    borderWidth: 1,
    padding: 10,
    boxPadding: 4,
    usePointStyle: true,
    titleFont: { ...fonte, weight: 600 as const },
    bodyFont: fonte,
  };

  if (tipo === 'pizza') {
    const pz = d as DadosPizza;
    const total = pz.fatias.reduce((a, b) => a + b.valor, 0);
    return {
      type: config.rosca === false ? 'pie' : 'doughnut',
      data: {
        labels: pz.fatias.map((f) => rotuloCat(config, f.nome)),
        datasets: [
          {
            data: pz.fatias.map((f) => f.valor),
            backgroundColor: pz.fatias.map((_, i) => corDaVez(i)),
            borderColor: p.superficie,
            borderWidth: 2,
            hoverOffset: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 250 },
        ...(config.rosca === false ? {} : { cutout: '62%' }),
        plugins: {
          legend: {
            position: 'right',
            labels: {
              color: p.texto,
              font: fonte,
              usePointStyle: true,
              pointStyle: 'circle',
              pointStyleWidth: 9,
              boxWidth: 9,
              boxHeight: 9,
              padding: 12,
              generateLabels: (chart) =>
                pz.fatias.map((f, i) => ({
                  text: `${rotuloCat(config, f.nome)}  ${formatar((f.valor / total) * 100, 'percentual')}`,
                  fillStyle: corDaVez(i),
                  strokeStyle: corDaVez(i),
                  fontColor: p.texto,
                  hidden: !chart.getDataVisibility(i),
                  index: i,
                  pointStyle: 'circle',
                })),
            },
            onClick: (_e, item, legend) => {
              legend.chart.toggleDataVisibility(item.index!);
              legend.chart.update();
            },
          },
          tooltip: {
            ...tooltip,
            callbacks: {
              label: (c) => ` ${c.label}: ${valorFmt(config, config.medida, c.parsed as number, formato)} (${formatar(((c.parsed as number) / total) * 100, 'percentual')})`,
            },
          },
        },
      },
    };
  }

  const s = d as DadosSeries;
  const horizontal = tipo === 'barra' && !!config.horizontal;
  const empilhado = tipo === 'barra' && !!config.empilhado && s.series.length > 1;
  const varias = s.series.length > 1;
  // Eixo dos valores: o formato próprio das séries, quando todas usam o mesmo
  const proprios = new Set(s.series.map((x) => formatoDe(config, x.nome) ?? ''));
  const formatoEixo = proprios.size === 1 ? [...proprios][0] || null : null;
  const eixoValor = {
    beginAtZero: tipo === 'barra',
    stacked: empilhado,
    grid: { color: p.grade, drawTicks: false },
    border: { display: false },
    ticks: {
      color: p.textoSecundario,
      font: fonte,
      padding: 8,
      maxTicksLimit: 6,
      callback: (v: string | number) => (formatoEixo ? aplicarFormato(Number(v), formatoEixo) : null) ?? formatarCurto(Number(v), formato),
    },
  };
  const eixoCategoria = {
    stacked: empilhado,
    grid: { display: false },
    border: { color: p.eixo },
    ticks: { color: p.textoSecundario, font: fonte, autoSkip: true, maxRotation: 0, autoSkipPadding: 12 },
  };

  return {
    type: tipo === 'barra' ? 'bar' : 'line',
    data: {
      labels: s.categorias.map((c) => rotuloCat(config, c)),
      datasets: s.series.map((serie, i) => {
        // Cor própria da série > cores informadas (por série) > cores do tema
        const cor = config.cores?.[serie.nome] ?? corDaVez(i);
        // Uma série só de barras, sem cor própria: as cores informadas valem barra a barra
        const porBarra = tipo === 'barra' && !varias && informadas.length > 0 && !config.cores?.[serie.nome];
        const corBarra = porBarra ? s.categorias.map((_, k) => informadas[k % informadas.length]) : cor;
        return tipo === 'barra'
          ? {
              label: config.rotulos?.[serie.nome]?.trim() || rotuloColuna(serie.nome),
              data: serie.valores,
              backgroundColor: corBarra,
              hoverBackgroundColor: corBarra,
              borderRadius: empilhado ? 0 : 4,
              borderSkipped: 'start' as const,
              borderColor: p.superficie,
              borderWidth: empilhado ? { top: 2 } : 0,
              maxBarThickness: 40,
              categoryPercentage: 0.72,
              barPercentage: varias && !empilhado ? 0.92 : 1,
            }
          : {
              label: config.rotulos?.[serie.nome]?.trim() || rotuloColuna(serie.nome),
              data: serie.valores,
              borderColor: cor,
              backgroundColor: cor,
              borderWidth: 2,
              pointRadius: s.categorias.length > 24 ? 0 : 3,
              pointHoverRadius: 5,
              pointBorderColor: p.superficie,
              pointBorderWidth: 2,
              tension: 0.2,
              spanGaps: true,
            };
      }),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      indexAxis: horizontal ? 'y' : 'x',
      interaction: { mode: 'index', intersect: false, axis: horizontal ? 'y' : 'x' },
      layout: { padding: { top: 4, right: 8 } },
      scales: horizontal ? { x: eixoValor, y: eixoCategoria } : { x: eixoCategoria, y: eixoValor },
      plugins: {
        legend: {
          display: varias,
          position: 'top',
          align: 'start',
          labels: { color: p.texto, font: fonte, usePointStyle: true, pointStyle: 'rectRounded', boxWidth: 10, boxHeight: 10, pointStyleWidth: 12, padding: 14 },
        },
        tooltip: {
          ...tooltip,
          callbacks: {
            title: (itens: any[]) => (itens[0] ? s.categorias[itens[0].dataIndex] && rotuloCat(config, s.categorias[itens[0].dataIndex]) : ''),
            label: (c: any) => ` ${c.dataset.label}: ${valorFmt(config, s.series[c.datasetIndex]?.nome, horizontal ? c.parsed.x : c.parsed.y, formato)}`,
          },
        },
      },
    } as any,
  };
}

/* ---------- Tabelas ---------- */

function celula(v: unknown, tipo: string, formato: Formato, proprio?: string) {
  if (v === null || v === undefined) return '—';
  const f = aplicarFormato(v, proprio);
  if (f !== null) return f;
  if (tipo === 'numero' && typeof v === 'number') return formatar(v, formato);
  if (tipo === 'data' && typeof v === 'string') return rotuloCategoria(v.slice(0, 10));
  return String(v);
}

const ordenador = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

/** Cor e efeito de um destaque; sem cor de fonte escolhida, usa a de melhor contraste com o fundo. */
function estiloCss(e?: EstiloDestaque): CSSProperties | undefined {
  if (!e) return undefined;
  return {
    ...(e.fundo ? { backgroundColor: e.fundo } : {}),
    ...(e.fonte ? { color: e.fonte } : e.fundo ? { color: textoSobre(e.fundo) } : {}),
  };
}

type Ordem = { coluna: number; sentido: 'desc' | 'asc' } | null;

function Tabela({
  d,
  formato,
  rotulos,
  formatos,
  tipoTotal,
  aoClicarLinha,
}: {
  d: DadosTabela;
  formato: Formato;
  rotulos?: Record<string, string>;
  formatos?: Record<string, string>;
  /** Tipo de cada total (soma, média…), da configuração */
  tipoTotal?: Record<string, string>;
  /** Clique numa linha (drill) */
  aoClicarLinha?: (linha: unknown[]) => void;
}) {
  const [ordem, setOrdem] = useState<Ordem>(null);

  // Clique no título: decrescente → crescente → sem ordenação
  const alternar = (j: number) =>
    setOrdem((o) => (!o || o.coluna !== j ? { coluna: j, sentido: 'desc' } : o.sentido === 'desc' ? { coluna: j, sentido: 'asc' } : null));

  const indices = useMemo(() => {
    const idx = d.linhas.map((_, i) => i);
    if (!ordem) return idx;
    const { coluna: j, sentido } = ordem;
    const fator = sentido === 'asc' ? 1 : -1;
    return idx.sort((a, b) => {
      const x = d.linhas[a][j];
      const y = d.linhas[b][j];
      const vx = x === null || x === undefined || x === '';
      const vy = y === null || y === undefined || y === '';
      if (vx || vy) return vx === vy ? a - b : vx ? 1 : -1; // vazios sempre no fim
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : ordenador.compare(String(x), String(y));
      return c * fator || a - b;
    });
  }, [d.linhas, ordem]);

  return (
    <div className="visual-tabela" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {d.marcador && (
              <th scope="col" className="tabela-marcador">
                <span className="visually-hidden">Destaque</span>
              </th>
            )}
            {d.colunas.map((c, j) => {
              const ativa = ordem?.coluna === j ? ordem.sentido : null;
              return (
                <th
                  key={c.nome}
                  className={c.tipo === 'numero' ? 'num' : ''}
                  scope="col"
                  aria-sort={ativa === 'asc' ? 'ascending' : ativa === 'desc' ? 'descending' : 'none'}
                >
                  <button type="button" className="tabela-ordenar" onClick={() => alternar(j)} title="Ordenar">
                    {rotulos?.[c.nome]?.trim() || rotuloColuna(c.nome)}
                    <CIcon icon={ativa === 'asc' ? cilArrowTop : cilArrowBottom} size="sm" className={`tabela-seta ${ativa ? 'ativa' : ''}`} aria-hidden="true" />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {indices.map((i) => {
            const l = d.linhas[i];
            const e = d.estilos?.[i];
            return (
              <tr
                key={i}
                className={[e?.linha?.piscar ? 'destaque-piscar' : '', aoClicarLinha ? 'linha-drill' : ''].filter(Boolean).join(' ') || undefined}
                style={estiloCss(e?.linha)}
                title={e?.linha?.legenda ?? (aoClicarLinha ? 'Clique para abrir a drill desta linha' : undefined)}
                onClick={aoClicarLinha ? () => (window.getSelection()?.toString() ? undefined : aoClicarLinha(l)) : undefined}
              >
                {d.marcador && (
                  <td className="tabela-marcador">
                    {e?.marcador && (
                      <span
                        className={`marcador${e.marcador.piscar ? ' destaque-piscar' : ''}`}
                        style={{ backgroundColor: e.marcador.fundo ?? e.marcador.fonte }}
                        title={e.marcador.legenda}
                      >
                        {e.marcador.legenda && <span className="visually-hidden">{e.marcador.legenda}</span>}
                      </span>
                    )}
                  </td>
                )}
                {l.map((v, j) => {
                  const ec = e?.celulas?.[j];
                  return (
                    <td
                      key={j}
                      className={`${d.colunas[j].tipo === 'numero' ? 'num' : ''}${ec?.piscar ? ' destaque-piscar' : ''}`}
                      style={estiloCss(ec)}
                      title={ec?.legenda}
                    >
                      {celula(v, d.colunas[j].tipo, formato, formatos?.[d.colunas[j].nome])}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
        {d.totais && Object.keys(d.totais).length > 0 && (
          <tfoot>
            <tr>
              {d.marcador && <td className="tabela-marcador" />}
              {d.colunas.map((c, j) => {
                const tem = !!d.totais && c.nome in d.totais;
                // Contagem é sempre um número inteiro, seja qual for o formato da coluna
                const contagem = tipoTotal?.[c.nome] === 'contagem';
                const v = tem ? d.totais![c.nome] : null;
                const rotulo = j === 0 && !tem;
                return (
                  <td key={c.nome} className={tem ? 'num' : ''} {...(rotulo ? { scope: 'row' } : {})}>
                    {rotulo ? 'Total' : tem ? (contagem ? formatar(v, 'numero') : celula(v, 'numero', formato, formatos?.[c.nome])) : ''}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function TabelaDoGrafico({ tipo, d, formato, config }: { tipo: TipoVisual; d: DadosVisual; formato: Formato; config: Record<string, any> }) {
  const rotulos: Record<string, string> | undefined = config.rotulos;
  if (tipo === 'pizza') {
    const pz = d as DadosPizza;
    return (
      <Tabela
        formato={formato}
        formatos={config.medida && config.formatos?.[config.medida] ? { valor: config.formatos[config.medida] } : undefined}
        d={{ colunas: [{ nome: 'categoria', tipo: 'texto' }, { nome: 'valor', tipo: 'numero' }], linhas: pz.fatias.map((f) => [rotuloCat(config, f.nome), f.valor]), total: pz.fatias.length, aviso: null }}
      />
    );
  }
  const s = d as DadosSeries;
  return (
    <Tabela
      formato={formato}
      rotulos={rotulos}
      formatos={config.formatos}
      d={{
        colunas: [{ nome: 'categoria', tipo: 'texto' }, ...s.series.map((x) => ({ nome: x.nome, tipo: 'numero' as const }))],
        linhas: s.categorias.map((c, i) => [rotuloCat(config, c), ...s.series.map((x) => x.valores[i])]),
        total: s.categorias.length,
        aviso: null,
      }}
    />
  );
}
