import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CAlert,
  CBadge,
  CButton,
  CCard,
  CCardBody,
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
import { useTituloPagina } from '../../contexts/AparenciaContext';
import { EditorObjeto, salvarObjeto } from '../../components/paineis/ObjetosPainel';
import { configPadrao, TIPOS, type ConsultaResumo } from '../admin/MontarPainelPage';
import type { TipoVisual } from '../../components/paineis/Visual';

/* =========================================================
   Objetos: os visuais dos painéis e os da biblioteca
   (drills e visuais tirados dos painéis), com a situação de cada um.
   ========================================================= */

type Situacao = 'painel' | 'drill' | 'sem_uso';

interface ItemObjeto {
  chave: string;
  fonte: 'biblioteca' | 'painel';
  id: number;
  tipo: TipoVisual;
  titulo: string;
  consultaId: number;
  consultaNome: string;
  situacao: Situacao;
  painelId?: number;
  usos: string[];
  origem: string | null;
  drills: number;
  atualizadoEm: string | null;
  atualizadoPor: string | null;
}

const SITUACOES: Record<Situacao, { nome: string; cor: string }> = {
  painel: { nome: 'Em painel', cor: 'primary' },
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
  const [origem, setOrigem] = useState<number | ''>('');
  const [situacao, setSituacao] = useState<Situacao | ''>('');
  const [editando, setEditando] = useState<{
    id: number | null;
    aba: 'visual' | 'drills';
    novo?: { tipo: TipoVisual; consultaId: number; config: Record<string, any> };
  } | null>(null);
  const [drillsDe, setDrillsDe] = useState<ItemObjeto | null>(null);
  const [criando, setCriando] = useState<{ tipo: TipoVisual; consultaId: number } | null>(null);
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
  }, [carregar]);

  const sem = (x: string) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const visiveis = useMemo(() => {
    const termo = sem(busca.trim());
    return (lista ?? []).filter(
      (o) =>
        (!tipo || o.tipo === tipo) &&
        (!origem || o.consultaId === origem) &&
        (!situacao || o.situacao === situacao) &&
        (!termo || [o.titulo, o.consultaNome, ...o.usos, o.origem ?? ''].some((x) => sem(x).includes(termo))),
    );
  }, [lista, busca, tipo, origem, situacao]);

  const contagem = useMemo(() => {
    const c: Record<Situacao, number> = { painel: 0, drill: 0, sem_uso: 0 };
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
  const origens = useMemo(
    () => [...new Map((lista ?? []).map((o) => [o.consultaId, o.consultaNome])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')),
    [lista],
  );

  return (
    <>
      <div className="pagina-cabecalho">
        <div>
          <h1 className="pagina-titulo">Objetos</h1>
          <p className="pagina-descricao">
            Todos os visuais da ferramenta: os que estão nos painéis e os da biblioteca, usados como drill ou guardados sem uso. Alterar um objeto da biblioteca
            muda todas as drills que o usam.
          </p>
        </div>
        <CButton color="primary" disabled={!consultas.length} onClick={() => setCriando({ tipo: 'tabela', consultaId: consultas[0]?.id })}>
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
                <CFormInput placeholder="Título, consulta ou painel" aria-label="Buscar objetos" value={busca} onChange={(e) => setBusca(e.target.value)} />
              </CInputGroup>
              <CFormSelect aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoVisual | '')}>
                <option value="">Todos os tipos</option>
                {TIPOS.map((t) => (
                  <option key={t.tipo} value={t.tipo}>
                    {t.nome}
                  </option>
                ))}
              </CFormSelect>
              <CFormSelect aria-label="Origem (consulta)" value={origem} onChange={(e) => setOrigem(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Todas as consultas</option>
                {origens.map(([id, nome]) => (
                  <option key={id} value={id}>
                    {nome}
                  </option>
                ))}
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
                    <CTableHeaderCell>Consulta</CTableHeaderCell>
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
                        <CTableDataCell className="small">{o.consultaNome}</CTableDataCell>
                        <CTableDataCell>
                          <CBadge color={SITUACOES[o.situacao].cor} className="badge-leve">
                            {SITUACOES[o.situacao].nome}
                          </CBadge>
                          {o.usos.length > 0 && (
                            <div className="small text-body-secondary mt-1">
                              {o.usos.slice(0, 3).join('; ')}
                              {o.usos.length > 3 && ` e mais ${o.usos.length - 3}`}
                            </div>
                          )}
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
                                onClick={() => setEditando({ id: o.id, aba: 'visual' })}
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
                          ) : (
                            <Link
                              className="btn btn-sm btn-outline-secondary"
                              to={`/admin/paineis/${o.painelId}/montar`}
                              title="Os visuais dos painéis são alterados no montador"
                            >
                              <CIcon icon={cilExternalLink} className="me-1" />
                              Abrir no montador
                            </Link>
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
            <p className="text-body-secondary">O objeto fica na biblioteca, pronto para ser usado como drill ou incluído num painel.</p>
            <CFormLabel htmlFor="novo-tipo">Tipo</CFormLabel>
            <CFormSelect id="novo-tipo" className="mb-3" value={criando.tipo} onChange={(e) => setCriando({ ...criando, tipo: e.target.value as TipoVisual })}>
              {TIPOS.map((t) => (
                <option key={t.tipo} value={t.tipo}>
                  {t.nome}: {t.uso}
                </option>
              ))}
            </CFormSelect>
            <CFormLabel htmlFor="novo-consulta">Consulta</CFormLabel>
            <CFormSelect id="novo-consulta" value={criando.consultaId} onChange={(e) => setCriando({ ...criando, consultaId: Number(e.target.value) })}>
              {[...consultas]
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
                const c = consultas.find((x) => x.id === criando.consultaId);
                setEditando({ id: null, aba: 'visual', novo: { tipo: criando.tipo, consultaId: criando.consultaId, config: configPadrao(criando.tipo, c) } });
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
          novo={editando.novo}
          consultas={consultas}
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
          consultas={consultas}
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
                salvarObjeto({ tipo: antes.tipo, titulo: antes.titulo, consultaId: antes.consultaId, config: antes.config, origem: antes.origem })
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
