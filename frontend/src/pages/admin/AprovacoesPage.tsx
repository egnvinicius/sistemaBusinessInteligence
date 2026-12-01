import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CAlert,
  CBadge,
  CButton,
  CButtonGroup,
  CCard,
  CCardBody,
  CFormCheck,
  CFormLabel,
  CFormText,
  CFormTextarea,
  CLoadingButton,
  CModal,
  CModalBody,
  CModalFooter,
  CModalHeader,
  CModalTitle,
  CSpinner,
} from '@coreui/react-pro';
import CIcon from '@coreui/icons-react';
import { cilCheckAlt, cilExternalLink, cilTask, cilX } from '@coreui/icons';
import { api, mensagemDeErro } from '../../api/client';
import { SeletorMultiplo } from '../../components/SeletorMultiplo';
import { useAvisos } from '../../contexts/AvisosContext';
import { useMenu } from '../../contexts/MenuContext';
import { useTituloPagina } from '../../contexts/AparenciaContext';
import type { GrupoAcesso } from '../../types';

interface PainelAprovacao {
  id: number;
  nome: string;
  descricao: string | null;
  visibilidade: 'grupos' | 'subgrupo' | 'privado';
  aprovacao: 'pendente' | 'aprovado' | 'reprovado';
  motivo: string | null;
  publicadoEm: string | null;
  decididoEm: string | null;
  decididoPor: string | null;
  analiseNome: string | null;
  donoNome: string | null;
  local: string;
  grupos: number[];
}

const dataHora = (s: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

/**
 * Administração › Aprovações: painéis publicados por usuários a partir das análises.
 * Até a aprovação, só quem publicou vê o painel no menu.
 */
export function AprovacoesPage() {
  useTituloPagina('Aprovações');
  const avisar = useAvisos();
  const { recarregarMenu } = useMenu();
  const [aba, setAba] = useState<'pendentes' | 'decididos'>('pendentes');
  const [lista, setLista] = useState<PainelAprovacao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gruposAcesso, setGruposAcesso] = useState<GrupoAcesso[]>([]);
  const [aprovando, setAprovando] = useState<PainelAprovacao | null>(null);
  const [reprovando, setReprovando] = useState<PainelAprovacao | null>(null);

  const carregar = useCallback(() => {
    setLista(null);
    api
      .get<PainelAprovacao[]>('/aprovacoes', { params: { situacao: aba } })
      .then((r) => {
        setLista(r.data);
        setErro(null);
      })
      .catch((e) => setErro(mensagemDeErro(e)));
  }, [aba]);

  useEffect(() => {
    carregar();
  }, [carregar]);
  useEffect(() => {
    api
      .get<GrupoAcesso[]>('/grupos')
      .then((r) => setGruposAcesso(r.data))
      .catch(() => undefined);
  }, []);

  const decidido = (texto: string) => {
    avisar(texto);
    setAprovando(null);
    setReprovando(null);
    carregar();
    recarregarMenu();
    window.dispatchEvent(new Event('notificacoes:atualizar'));
  };

  return (
    <>
      <div className="pagina-cabecalho">
        <div>
          <h1 className="pagina-titulo">Aprovações</h1>
          <p className="pagina-descricao">
            Painéis que usuários publicaram a partir das análises. Até a aprovação, só quem publicou vê o painel no menu. Ao aprovar, escolha quem passa a ver.
          </p>
        </div>
        <CButtonGroup role="tablist" aria-label="Situação">
          <CButton
            color="secondary"
            variant={aba === 'pendentes' ? undefined : 'outline'}
            onClick={() => setAba('pendentes')}
            aria-pressed={aba === 'pendentes'}
          >
            Pendentes
          </CButton>
          <CButton
            color="secondary"
            variant={aba === 'decididos' ? undefined : 'outline'}
            onClick={() => setAba('decididos')}
            aria-pressed={aba === 'decididos'}
          >
            Decididos (60 dias)
          </CButton>
        </CButtonGroup>
      </div>
      {erro && <CAlert color="danger">{erro}</CAlert>}
      {!lista ? (
        <div className="py-5 text-center">
          <CSpinner color="primary" />
        </div>
      ) : lista.length === 0 ? (
        <CCard className="estado-vazio">
          <CCardBody>
            <CIcon icon={cilTask} size="3xl" className="estado-vazio-icone" />
            <h2>{aba === 'pendentes' ? 'Nenhum painel esperando aprovação' : 'Nenhuma decisão nos últimos 60 dias'}</h2>
            <p>{aba === 'pendentes' ? 'Quando um usuário publicar uma análise como painel público, ela aparece aqui e você recebe uma notificação.' : ''}</p>
          </CCardBody>
        </CCard>
      ) : (
        <ul className="lista-aprovacoes">
          {lista.map((p) => (
            <li key={p.id}>
              <CCard>
                <CCardBody className="aprovacao-item">
                  <div className="aprovacao-info">
                    <h2 className="aprovacao-nome">{p.nome}</h2>
                    {p.descricao && <p className="mb-1 text-body-secondary">{p.descricao}</p>}
                    <dl className="aprovacao-dados">
                      <div>
                        <dt>Publicado por</dt>
                        <dd>{p.donoNome ?? '—'}</dd>
                      </div>
                      <div>
                        <dt>Local no menu</dt>
                        <dd>{p.local}</dd>
                      </div>
                      {p.analiseNome && (
                        <div>
                          <dt>Análise</dt>
                          <dd>{p.analiseNome}</dd>
                        </div>
                      )}
                      <div>
                        <dt>{aba === 'pendentes' ? 'Pedido em' : 'Decidido em'}</dt>
                        <dd>{aba === 'pendentes' ? dataHora(p.publicadoEm) : `${dataHora(p.decididoEm)}${p.decididoPor ? `, por ${p.decididoPor}` : ''}`}</dd>
                      </div>
                    </dl>
                    {aba === 'decididos' && (
                      <div className="mt-2">
                        {p.aprovacao === 'aprovado' ? (
                          <CBadge color="success">
                            Aprovado ·{' '}
                            {p.visibilidade === 'grupos'
                              ? p.grupos.map((g) => gruposAcesso.find((x) => x.id === g)?.nome ?? '—').join(', ')
                              : p.visibilidade === 'privado'
                                ? 'privado'
                                : 'todos do local do menu'}
                          </CBadge>
                        ) : p.aprovacao === 'reprovado' ? (
                          <CBadge color="danger">Não aprovado{p.motivo ? `: ${p.motivo}` : ''}</CBadge>
                        ) : (
                          <CBadge color="warning" textColor="dark">
                            Pendente de novo
                          </CBadge>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="aprovacao-acoes">
                    <Link to={`/painel/${p.id}`} className="btn btn-sm btn-outline-secondary" target="_blank" rel="noopener">
                      <CIcon icon={cilExternalLink} className="me-1" />
                      Ver painel
                    </Link>
                    {aba === 'pendentes' && (
                      <>
                        <CButton size="sm" color="danger" variant="outline" onClick={() => setReprovando(p)}>
                          <CIcon icon={cilX} className="me-1" />
                          Reprovar
                        </CButton>
                        <CButton size="sm" color="success" className="text-white" onClick={() => setAprovando(p)}>
                          <CIcon icon={cilCheckAlt} className="me-1" />
                          Aprovar
                        </CButton>
                      </>
                    )}
                  </div>
                </CCardBody>
              </CCard>
            </li>
          ))}
        </ul>
      )}

      {aprovando && (
        <ModalAprovar
          painel={aprovando}
          gruposAcesso={gruposAcesso}
          onFechar={() => setAprovando(null)}
          onFeito={() => decidido(`Painel ${aprovando.nome} aprovado.`)}
        />
      )}
      {reprovando && (
        <ModalReprovar
          painel={reprovando}
          onFechar={() => setReprovando(null)}
          onFeito={() => decidido(`Painel ${reprovando.nome} não aprovado. ${reprovando.donoNome ?? 'Quem publicou'} recebeu o motivo.`)}
        />
      )}
    </>
  );
}

function ModalAprovar({
  painel,
  gruposAcesso,
  onFechar,
  onFeito,
}: {
  painel: PainelAprovacao;
  gruposAcesso: GrupoAcesso[];
  onFechar: () => void;
  onFeito: () => void;
}) {
  const [acesso, setAcesso] = useState<'local' | 'grupos'>(painel.visibilidade === 'grupos' ? 'grupos' : 'local');
  const [grupos, setGrupos] = useState<number[]>(painel.grupos);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const aprovar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      await api.post(`/aprovacoes/${painel.id}/aprovar`, { acesso, grupos: acesso === 'grupos' ? grupos : [] });
      onFeito();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  };
  return (
    <CModal visible alignment="center" onClose={onFechar}>
      <CModalHeader>
        <CModalTitle>Aprovar {painel.nome}</CModalTitle>
      </CModalHeader>
      <CModalBody>
        {erro && <CAlert color="danger">{erro}</CAlert>}
        <fieldset>
          <legend className="form-label fs-6">Quem passa a ver o painel</legend>
          <CFormCheck
            type="radio"
            name="ap-acesso"
            id="ap-local"
            checked={acesso === 'local'}
            onChange={() => setAcesso('local')}
            label={`Todos com acesso a ${painel.local}`}
          />
          <CFormCheck
            type="radio"
            name="ap-acesso"
            id="ap-grupos"
            checked={acesso === 'grupos'}
            onChange={() => setAcesso('grupos')}
            label="Só os grupos de acesso escolhidos"
          />
        </fieldset>
        {acesso === 'grupos' && (
          <div className="mt-2">
            <CFormLabel htmlFor="ap-grupos-sel" className="visually-hidden">
              Grupos de acesso
            </CFormLabel>
            <SeletorMultiplo
              id="ap-grupos-sel"
              rotulo="Grupos de acesso"
              opcoes={gruposAcesso.map((g) => ({ value: g.id, label: g.nome }))}
              valor={grupos}
              onChange={setGrupos}
              placeholder="Escolha os grupos"
            />
            <CFormText>Gestores e Desenvolvedores veem sempre. O painel continua no mesmo local do menu.</CFormText>
          </div>
        )}
        <p className="small text-body-secondary mt-3 mb-0">{painel.donoNome ?? 'Quem publicou'} recebe uma notificação com a aprovação.</p>
      </CModalBody>
      <CModalFooter>
        <CButton color="secondary" variant="ghost" onClick={onFechar}>
          Cancelar
        </CButton>
        <CLoadingButton color="success" className="text-white" loading={salvando} disabled={acesso === 'grupos' && !grupos.length} onClick={aprovar}>
          Aprovar
        </CLoadingButton>
      </CModalFooter>
    </CModal>
  );
}

function ModalReprovar({ painel, onFechar, onFeito }: { painel: PainelAprovacao; onFechar: () => void; onFeito: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const reprovar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      await api.post(`/aprovacoes/${painel.id}/reprovar`, { motivo: motivo.trim() });
      onFeito();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  };
  return (
    <CModal visible alignment="center" onClose={onFechar}>
      <CModalHeader>
        <CModalTitle>Reprovar {painel.nome}</CModalTitle>
      </CModalHeader>
      <CModalBody>
        {erro && <CAlert color="danger">{erro}</CAlert>}
        <CFormLabel htmlFor="rp-motivo">Motivo</CFormLabel>
        <CFormTextarea id="rp-motivo" rows={3} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
        <CFormText>{painel.donoNome ?? 'Quem publicou'} recebe o motivo numa notificação. O painel continua visível só para essa pessoa.</CFormText>
      </CModalBody>
      <CModalFooter>
        <CButton color="secondary" variant="ghost" onClick={onFechar}>
          Cancelar
        </CButton>
        <CLoadingButton color="danger" loading={salvando} disabled={!motivo.trim()} onClick={reprovar}>
          Reprovar
        </CLoadingButton>
      </CModalFooter>
    </CModal>
  );
}
