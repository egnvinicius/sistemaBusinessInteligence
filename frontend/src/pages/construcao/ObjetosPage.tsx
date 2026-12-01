import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CAlert,
  CBadge,
  CButton,
  CCard,
  CCardBody,
  CFormCheck,
  CFormInput,
  CFormLabel,
  CFormSelect,
  CInputGroup,
  CInputGroupText,
  CModal,
  CModalBody,
  CModalFooter,
  CModalHeader,
  CModalTitle,
  CSpinner,
  CTable,
  CTableBody,
  CTableDataCell,
  CTableHead,
  CTableHeaderCell,
  CTableRow,
} from '@coreui/react-pro';
import CIcon from '@coreui/icons-react';
import { cilCopy, cilExternalLink, cilLayers, cilPencil, cilPlus, cilSearch, cilTrash, cilViewModule } from '@coreui/icons';
import { api, mensagemDeErro } from '../../api/client';
import { Confirmar } from '../../components/Confirmar';
import { useAvisos } from '../../contexts/AvisosContext';
import { useAuth } from '../../contexts/AuthContext';
import { useTituloPagina } from '../../contexts/AparenciaContext';
import { EditorObjeto, salvarObjeto } from '../../components/paineis/ObjetosPainel';
import { configPadrao, TIPOS, type ConsultaResumo } from '../admin/MontarPainelPage';
import type { TipoVisual } from '../../components/paineis/Visual';

/* =========================================================
   Objetos: os visuais dos painéis e os da biblioteca
   (drills e visuais tirados dos painéis), com a situação de cada um.
   ========================================================= */

type Situacao = 'painel' | 'analise' | 'drill' | 'sem_uso';
/** consulta (objetos de painel) ou cubo (objetos de análise) */
type Fonte = 'consulta' | 'cubo';

interface ItemObjeto {
  chave: string;
  fonte: 'biblioteca' | 'painel' | 'analise';
  id: number;
  tipo: TipoVisual;
  titulo: string;
  consultaId: number | null;
  cuboId: number | null;
  origemNome: string | null;
  situacao: Situacao;
  painelId?: number;
  analiseId?: number;
  donoId?: number;
  donoNome: string | null;
  usos: string[];
  origem: string | null;
  drills: number;
  atualizadoEm: string | null;
  atualizadoPor: string | null;
}

const SITUACOES: Record<Situacao, { nome: string; cor: string }> = {
  painel: { nome: 'Em painel', cor: 'primary' },
  analise: { nome: 'Em análise', cor: 'primary' },
  drill: { nome: 'Usado em drill', cor: 'info' },
  sem_uso: { nome: 'Sem uso', cor: 'secondary' },
};

const dataHora = (s: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

export function ObjetosPage() {
  useTituloPagina('Objetos');
  const avisar = useAvisos();
  const [lista, setLista] = useState<ItemObjeto[] | null>(null);
  const [consultas, setConsultas] = useState<ConsultaResumo[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState<TipoVisual | ''>('');
  /** c<id> = consulta; k<id> = cubo */
  const [origem, setOrigem] = useState('');
  const [situacao, setSituacao] = useState<Situacao | ''>('');
  const [editando, setEditando] = useState<{
    id: number | null;
    aba: 'visual' | 'drills';
    fonte: Fonte;
    novo?: { tipo: TipoVisual; fonteId: number; config: Record<string, any> };
  } | null>(null);
  const [drillsDe, setDrillsDe] = useState<ItemObjeto | null>(null);
  const [criando, setCriando] = useState<{ tipo: TipoVisual; fonte: Fonte; fonteId: number } | null>(null);
  const [cubos, setCubos] = useState<ConsultaResumo[]>([]);
  const { usuario } = useAuth();
  const [excluindo, setExcluindo] = useState<ItemObjeto | null>(null);

  const carregar = useCallback(() => {
    api
      .get<ItemObjeto[]>('/objetos')
      .then((r) => {
        setLista(r.data);
        setErro(null);
      })
      .catch((e) => setErro(mensagemDeErro(e)));
  }, []);

  useEffect(() => {
    carregar();
    api
      .get<ConsultaResumo[]>('/catalogo/consultas')
      .then((r) => setConsultas(r.data))
      .catch((e) => setErro(mensagemDeErro(e)));
    // Cubos (objetos de análise), no formato do editor
    api
      .get<{ id: number; nome: string; descricao: string | null; colunas: ConsultaResumo['colunas'] }[]>('/analises/cubos')
      .then((r) => setCubos(r.data.map((c) => ({ id: c.id, nome: c.nome, descricao: c.descricao, colunas: c.colunas, parametros: [] }))))
      .catch(() => undefined);
  }, [carregar]);
  const fontesDe = (f: Fonte) => (f === 'cubo' ? cubos : consultas);

  const sem = (x: string) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const visiveis = useMemo(() => {
    const termo = sem(busca.trim());
    return (lista ?? []).filter(
      (o) =>
        (!tipo || o.tipo === tipo) &&
        (!origem || (origem[0] === 'c' ? o.consultaId : o.cuboId) === Number(origem.slice(1))) &&
        (!situacao || o.situacao === situacao) &&
        (!termo || [o.titulo, o.origemNome ?? '', o.donoNome ?? '', ...o.usos, o.origem ?? ''].some((x) => sem(x).includes(termo))),
    );
  }, [lista, busca, tipo, origem, situacao]);

  const contagem = useMemo(() => {
    const c: Record<Situacao, number> = { painel: 0, analise: 0, drill: 0, sem_uso: 0 };
    for (const o of lista ?? []) c[o.situacao]++;
    return c;
  }, [lista]);

  const duplicar = async (o: ItemObjeto) => {
    try {
      const atual = (await api.get(`/objetos/${o.id}`)).data;
      await salvarObjeto({
        tipo: atual.tipo,
        titulo: `${atual.titulo} (cópia)`.slice(0, 120),
        consultaId: atual.consultaId,
        cuboId: atual.cuboId,
        config: atual.config,
        origem: `Cópia de "${atual.titulo}"`,
      });
      avisar('Objeto duplicado.');
      carregar();
    } catch (e) {
      avisar(mensagemDeErro(e), 'erro');
    }
  };

  const nomeTipo = (t: TipoVisual) => TIPOS.find((x) => x.tipo === t);
  /** Consultas e cubos que aparecem na lista, para o filtro de origem */
  const origens = useMemo(() => {
    const juntar = (chave: 'consultaId' | 'cuboId') =>
      [...new Map((lista ?? []).filter((o) => o[chave] && o.origemNome).map((o) => [o[chave]!, o.origemNome!])).entries()].sort((a, b) =>
        a[1].localeCompare(b[1], 'pt-BR'),
      );
    return { consultas: juntar('consultaId'), cubos: juntar('cuboId') };
  }, [lista]);
  const fonteDo = (o: ItemObjeto): Fonte => (o.cuboId && !o.consultaId ? 'cubo' : 'consulta');

  return (
    <>
      <div className="pagina-cabecalho">
        <div>
          <h1 className="pagina-titulo">Objetos</h1>
          <p className="pagina-descricao">
            Todos os visuais da ferramenta: os dos painéis, os das análises e os da biblioteca, usados como drill ou guardados sem uso. Alterar um objeto da
            biblioteca muda todas as drills que o usam.
          </p>
        </div>
        <CButton color="primary" disabled={!consultas.length} onClick={() => setCriando({ tipo: 'tabela', fonte: 'consulta', fonteId: consultas[0]?.id })}>
          <CIcon icon={cilPlus} className="me-1" />
          Novo objeto
        </CButton>
      </div>
      {erro && <CAlert color="danger">{erro}</CAlert>}
      {!lista ? (
        <div className="py-5 text-center">
          <CSpinner color="primary" />
        </div>
      ) : (
        <CCard>
          <CCardBody>
            <div className="objetos-filtros">
              <CInputGroup className="objetos-busca">
                <CInputGroupText>
                  <CIcon icon={cilSearch} />
                </CInputGroupText>
                <CFormInput
                  placeholder="Título, consulta, cubo, painel ou análise"
                  aria-label="Buscar objetos"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                />
              </CInputGroup>
              <CFormSelect aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoVisual | '')}>
                <option value="">Todos os tipos</option>
                {TIPOS.map((t) => (
                  <option key={t.tipo} value={t.tipo}>
                    {t.nome}
                  </option>
                ))}
              </CFormSelect>
              <CFormSelect aria-label="Origem (consulta ou cubo)" value={origem} onChange={(e) => setOrigem(e.target.value)}>
                <option value="">Todas as origens</option>
                {origens.consultas.length > 0 && (
                  <optgroup label="Consultas (painéis)">
                    {origens.consultas.map(([id, nome]) => (
                      <option key={`c${id}`} value={`c${id}`}>
                        {nome}
                      </option>
                    ))}
                  </optgroup>
                )}
                {origens.cubos.length > 0 && (
                  <optgroup label="Cubos (análises)">
                    {origens.cubos.map(([id, nome]) => (
                      <option key={`k${id}`} value={`k${id}`}>
                        {nome}
                      </option>
                    ))}
                  </optgroup>
                )}
              </CFormSelect>
              <CFormSelect aria-label="Situação" value={situacao} onChange={(e) => setSituacao(e.target.value as Situacao | '')}>
                <option value="">Todas as situações ({lista.length})</option>
                {(Object.keys(SITUACOES) as Situacao[]).map((s) => (
                  <option key={s} value={s}>
                    {SITUACOES[s].nome} ({contagem[s]})
                  </option>
                ))}
              </CFormSelect>
            </div>
            {visiveis.length === 0 ? (
              <p className="lista-vazia">{lista.length ? 'Nenhum objeto com esses filtros.' : 'Ainda não há visuais montados.'}</p>
            ) : (
              <CTable hover responsive align="middle" className="mb-0 tabela-lista">
                <CTableHead>
                  <CTableRow>
                    <CTableHeaderCell>Objeto</CTableHeaderCell>
                    <CTableHeaderCell>Origem</CTableHeaderCell>
                    <CTableHeaderCell>Situação</CTableHeaderCell>
                    <CTableHeaderCell>Alterado</CTableHeaderCell>
                    <CTableHeaderCell className="text-end">
                      <span className="visually-hidden">Ações</span>
                    </CTableHeaderCell>
                  </CTableRow>
                </CTableHead>
                <CTableBody>
                  {visiveis.map((o) => {
                    const t = nomeTipo(o.tipo);
                    const biblioteca = o.fonte === 'biblioteca';
                    return (
                      <CTableRow key={o.chave}>
                        <CTableDataCell>
                          <div className="objeto-nome">
                            {t && <CIcon icon={t.icone} className="objeto-icone" title={t.nome} />}
                            <div>
                              <span className="fw-semibold">{o.titulo}</span>
                              <div className="small text-body-secondary">
                                {t?.nome}
                                {o.drills > 0 && ` · ${o.drills} drill${o.drills > 1 ? 's' : ''}`}
                                {biblioteca && o.origem && ` · veio de: ${o.origem}`}
                              </div>
                            </div>
                          </div>
                        </CTableDataCell>
                        <CTableDataCell className="small">
                          {o.origemNome ?? '—'}
                          <div className="text-body-secondary">{o.cuboId ? `Cubo${o.donoNome ? ` · de ${o.donoNome}` : ''}` : 'Consulta'}</div>
                        </CTableDataCell>
                        <CTableDataCell>
                          <CBadge color={SITUACOES[o.situacao].cor} className="badge-leve">
                            {SITUACOES[o.situacao].nome}
                          </CBadge>
                          {o.usos.length > 0 && <ListaUsos usos={o.usos} />}
                        </CTableDataCell>
                        <CTableDataCell className="small text-body-secondary text-nowrap">
                          {dataHora(o.atualizadoEm)}
                          {o.atualizadoPor && <div>{o.atualizadoPor}</div>}
                        </CTableDataCell>
                        <CTableDataCell className="text-end text-nowrap">
                          {biblioteca ? (
                            <>
                              <CButton
                                size="sm"
                                color="secondary"
                                variant="ghost"
                                title="Configurar o objeto"
                                onClick={() => setEditando({ id: o.id, aba: 'visual', fonte: fonteDo(o) })}
                              >
                                <CIcon icon={cilPencil} />
                                <span className="visually-hidden">Configurar {o.titulo}</span>
                              </CButton>
                              {!['imagem', 'texto'].includes(o.tipo) && (
                                <CButton size="sm" color="secondary" variant="ghost" title="Drills do objeto" onClick={() => setDrillsDe(o)}>
                                  <CIcon icon={cilLayers} />
                                  <span className="visually-hidden">Drills de {o.titulo}</span>
                                </CButton>
                              )}
                              <CButton size="sm" color="secondary" variant="ghost" title="Duplicar" onClick={() => duplicar(o)}>
                                <CIcon icon={cilCopy} />
                                <span className="visually-hidden">Duplicar {o.titulo}</span>
                              </CButton>
                              <CButton
                                size="sm"
                                color="danger"
                                variant="ghost"
                                title={o.situacao === 'drill' ? 'Em uso: tire-o das drills antes de excluir' : 'Excluir'}
                                disabled={o.situacao === 'drill'}
                                onClick={() => setExcluindo(o)}
                              >
                                <CIcon icon={cilTrash} />
                                <span className="visually-hidden">Excluir {o.titulo}</span>
                              </CButton>
                            </>
                          ) : o.fonte === 'painel' ? (
                            <Link
                              className="btn btn-sm btn-outline-secondary"
                              to={`/admin/paineis/${o.painelId}/montar`}
                              title="Os visuais dos painéis são alterados no montador"
                            >
                              <CIcon icon={cilExternalLink} className="me-1" />
                              Abrir no montador
                            </Link>
                          ) : o.donoId === usuario?.id ? (
                            <Link
                              className="btn btn-sm btn-outline-secondary"
                              to={`/analises/${o.analiseId}`}
                              title="Os visuais das análises são alterados na própria análise"
                            >
                              <CIcon icon={cilExternalLink} className="me-1" />
                              Abrir análise
                            </Link>
                          ) : (
                            <span className="small text-body-secondary">Análise pessoal</span>
                          )}
                        </CTableDataCell>
                      </CTableRow>
                    );
                  })}
                </CTableBody>
              </CTable>
            )}
          </CCardBody>
        </CCard>
      )}

      {criando && (
        <CModal visible alignment="center" onClose={() => setCriando(null)}>
          <CModalHeader>
            <CModalTitle>Novo objeto</CModalTitle>
          </CModalHeader>
          <CModalBody>
            <p className="text-body-secondary">O objeto fica na biblioteca, pronto para ser usado como drill ou incluído num painel ou análise.</p>
            <fieldset className="mb-3">
              <legend className="form-label fs-6 mb-1">Para usar em</legend>
              <CFormCheck
                inline
                type="radio"
                name="novo-fonte"
                id="novo-consulta-r"
                label="Painéis (consulta)"
                checked={criando.fonte === 'consulta'}
                onChange={() => setCriando({ ...criando, fonte: 'consulta', fonteId: consultas[0]?.id })}
              />
              <CFormCheck
                inline
                type="radio"
                name="novo-fonte"
                id="novo-cubo-r"
                label="Análises (cubo)"
                disabled={!cubos.length}
                checked={criando.fonte === 'cubo'}
                onChange={() => setCriando({ ...criando, fonte: 'cubo', fonteId: cubos[0]?.id })}
              />
            </fieldset>
            <CFormLabel htmlFor="novo-tipo">Tipo</CFormLabel>
            <CFormSelect id="novo-tipo" className="mb-3" value={criando.tipo} onChange={(e) => setCriando({ ...criando, tipo: e.target.value as TipoVisual })}>
              {TIPOS.map((t) => (
                <option key={t.tipo} value={t.tipo}>
                  {t.nome}: {t.uso}
                </option>
              ))}
            </CFormSelect>
            <CFormLabel htmlFor="novo-consulta">{criando.fonte === 'cubo' ? 'Cubo' : 'Consulta'}</CFormLabel>
            <CFormSelect id="novo-consulta" value={criando.fonteId} onChange={(e) => setCriando({ ...criando, fonteId: Number(e.target.value) })}>
              {[...fontesDe(criando.fonte)]
                .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
            </CFormSelect>
          </CModalBody>
          <CModalFooter>
            <CButton color="secondary" variant="ghost" onClick={() => setCriando(null)}>
              Cancelar
            </CButton>
            <CButton
              color="primary"
              onClick={() => {
                const c = fontesDe(criando.fonte).find((x) => x.id === criando.fonteId);
                setEditando({
                  id: null,
                  aba: 'visual',
                  fonte: criando.fonte,
                  novo: { tipo: criando.tipo, fonteId: criando.fonteId, config: configPadrao(criando.tipo, c) },
                });
                setCriando(null);
              }}
            >
              <CIcon icon={cilViewModule} className="me-1" />
              Montar o objeto
            </CButton>
          </CModalFooter>
        </CModal>
      )}

      {editando && (
        <EditorObjeto
          id={editando.id}
          aba={editando.aba}
          fonte={editando.fonte}
          novo={editando.novo}
          consultas={fontesDe(editando.fonte)}
          onFechar={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null);
            carregar();
          }}
        />
      )}

      {drillsDe && (
        <EditorObjeto
          id={drillsDe.id}
          aba="drills"
          fonte={fonteDo(drillsDe)}
          consultas={fontesDe(fonteDo(drillsDe))}
          onFechar={() => setDrillsDe(null)}
          onSalvo={() => {
            setDrillsDe(null);
            carregar();
          }}
        />
      )}

      <Confirmar
        visivel={!!excluindo}
        titulo="Excluir objeto"
        acao="Excluir"
        perigoso
        onFechar={() => setExcluindo(null)}
        onConfirmar={async () => {
          try {
            // Guarda o objeto para poder reverter a exclusão
            const antes = (await api.get(`/objetos/${excluindo!.id}`)).data;
            await api.delete(`/objetos/${excluindo!.id}`);
            carregar();
            avisar(`Objeto "${antes.titulo}" excluído.`, 'info', {
              rotulo: 'Reverter',
              executar: () =>
                salvarObjeto({
                  tipo: antes.tipo,
                  titulo: antes.titulo,
                  consultaId: antes.consultaId,
                  cuboId: antes.cuboId,
                  config: antes.config,
                  origem: antes.origem,
                })
                  .then(() => {
                    avisar(`Objeto "${antes.titulo}" restaurado.`);
                    carregar();
                  })
                  .catch((e) => avisar(mensagemDeErro(e), 'erro')),
            });
          } catch (e) {
            avisar(mensagemDeErro(e), 'erro');
          }
          setExcluindo(null);
        }}
      >
        O objeto <strong>{excluindo?.titulo}</strong> sai da biblioteca. Esta ação não pode ser desfeita.
      </Confirmar>
    </>
  );
}

/** Todos os locais onde o objeto é usado, um por linha; com muitos, mostra os primeiros e o resto num clique */
function ListaUsos({ usos }: { usos: string[] }) {
  const [todos, setTodos] = useState(false);
  const LIMITE = 4;
  const visiveis = todos || usos.length <= LIMITE + 1 ? usos : usos.slice(0, LIMITE);
  return (
    <div className="small text-body-secondary mt-1">
      <ul className="list-unstyled mb-0 lista-usos">
        {visiveis.map((u) => (
          <li key={u}>{u}</li>
        ))}
      </ul>
      {visiveis.length < usos.length && (
        <CButton color="link" size="sm" className="p-0 small" onClick={() => setTodos(true)}>
          Ver todos os {usos.length} locais
        </CButton>
      )}
      {todos && usos.length > LIMITE + 1 && (
        <CButton color="link" size="sm" className="p-0 small" onClick={() => setTodos(false)}>
          Mostrar menos
        </CButton>
      )}
    </div>
  );
}
