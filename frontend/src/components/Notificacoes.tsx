import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CAlert,
  CButton,
  CDropdown,
  CDropdownMenu,
  CDropdownToggle,
  CFormInput,
  CFormLabel,
  CFormSelect,
  CFormText,
  CFormTextarea,
  CLoadingButton,
  CModal,
  CModalBody,
  CModalFooter,
  CModalHeader,
  CModalTitle,
} from '@coreui/react-pro';
import CIcon from '@coreui/icons-react';
import { cilBell, cilBullhorn, cilCheckAlt, cilTask, cilWarning, cilX } from '@coreui/icons';
import { api, AUTOMATICO, mensagemDeErro } from '../api/client';
import { useAuth } from '../contexts/AuthContext';
import { useAvisos } from '../contexts/AvisosContext';
import { ehAdmin, type GrupoAcesso } from '../types';
import { Markdown, textoSimples } from './Markdown';

interface Notificacao {
  id: number;
  tipo: 'aprovacao' | 'aprovado' | 'reprovado' | 'aviso';
  titulo: string;
  mensagem: string | null;
  /** markdown: aviso longo, lido numa janela */
  formato?: 'texto' | 'markdown';
  link: string | null;
  lida: boolean;
  criadoEm: string;
  criadoPor: string | null;
}

const ICONE = { aprovacao: cilTask, aprovado: cilCheckAlt, reprovado: cilWarning, aviso: cilBullhorn };

/** "agora", "há 5 min", "há 3 h", "ontem", "12/11" */
function quando(s: string) {
  const d = new Date(s);
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.round(min / 60)} h`;
  if (min < 48 * 60) return 'ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

/**
 * Sino no topo: notificações do usuário (aprovações, resultados e avisos), com o
 * contador das não lidas. Atualiza a cada minuto, ao voltar para a aba e quando
 * alguma tela pede (evento "notificacoes:atualizar").
 */
export function Notificacoes() {
  const { usuario } = useAuth();
  const navigate = useNavigate();
  const avisar = useAvisos();
  const [naoLidas, setNaoLidas] = useState(0);
  const [itens, setItens] = useState<Notificacao[] | null>(null);
  const [aberto, setAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [lendo, setLendo] = useState<Notificacao | null>(null);

  const contar = useCallback(() => {
    api
      .get<{ naoLidas: number }>('/notificacoes/contagem', AUTOMATICO)
      .then((r) => setNaoLidas(r.data.naoLidas))
      .catch(() => undefined);
  }, []);
  const carregar = useCallback(() => {
    api
      .get<{ itens: Notificacao[]; naoLidas: number }>('/notificacoes')
      .then((r) => {
        setItens(r.data.itens);
        setNaoLidas(r.data.naoLidas);
      })
      .catch(() => setItens([]));
  }, []);

  useEffect(() => {
    contar();
    const t = window.setInterval(contar, 60_000);
    const aoVoltar = () => document.visibilityState === 'visible' && contar();
    const aoPedir = () => (aberto ? carregar() : contar());
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('notificacoes:atualizar', aoPedir);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('notificacoes:atualizar', aoPedir);
    };
  }, [contar, carregar, aberto]);

  const abrir = (n: Notificacao) => {
    if (!n.lida) {
      api.post(`/notificacoes/${n.id}/lida`).catch(() => undefined);
      setItens((l) => l?.map((x) => (x.id === n.id ? { ...x, lida: true } : x)) ?? l);
      setNaoLidas((c) => Math.max(0, c - 1));
    }
    // Aviso em Markdown: abre a janela de leitura (o link vira um botão lá dentro)
    if (n.formato === 'markdown' && n.mensagem) {
      setAberto(false);
      setLendo(n);
      return;
    }
    if (n.link) {
      setAberto(false);
      navigate(n.link);
    }
  };

  const todasLidas = async () => {
    await api.post('/notificacoes/lidas').catch(() => undefined);
    setItens((l) => l?.map((x) => ({ ...x, lida: true })) ?? l);
    setNaoLidas(0);
  };

  const apagar = async (n: Notificacao) => {
    await api.delete(`/notificacoes/${n.id}`).catch(() => undefined);
    setItens((l) => l?.filter((x) => x.id !== n.id) ?? l);
    if (!n.lida) setNaoLidas((c) => Math.max(0, c - 1));
  };

  const rotulo = naoLidas ? `Notificações: ${naoLidas} não lida${naoLidas > 1 ? 's' : ''}` : 'Notificações';

  return (
    <>
      <CDropdown
        variant="nav-item"
        alignment="end"
        visible={aberto}
        onShow={() => {
          setAberto(true);
          carregar();
        }}
        onHide={() => setAberto(false)}
        autoClose="outside"
      >
        <CDropdownToggle caret={false} className="sino" title={rotulo} aria-label={rotulo}>
          <CIcon icon={cilBell} size="lg" />
          {naoLidas > 0 && (
            <span className="sino-contador" aria-hidden="true">
              {naoLidas > 99 ? '99+' : naoLidas}
            </span>
          )}
        </CDropdownToggle>
        <CDropdownMenu className="notificacoes-menu pt-0">
          <div className="notificacoes-cabeca">
            <strong>Notificações</strong>
            {naoLidas > 0 && (
              <button type="button" className="btn btn-link btn-sm p-0" onClick={todasLidas}>
                Marcar todas como lidas
              </button>
            )}
          </div>
          {!itens ? (
            <p className="notificacoes-vazio">Carregando…</p>
          ) : itens.length === 0 ? (
            <p className="notificacoes-vazio">Nenhuma notificação por enquanto.</p>
          ) : (
            <ul className="notificacoes-lista">
              {itens.map((n) => (
                <li key={n.id} className={n.lida ? undefined : 'nao-lida'}>
                  <button type="button" className="notificacao" onClick={() => abrir(n)}>
                    <CIcon icon={ICONE[n.tipo] ?? cilBell} className={`notificacao-icone notificacao-${n.tipo}`} />
                    <span className="notificacao-texto">
                      <span className="notificacao-titulo">{n.titulo}</span>
                      {n.mensagem && (
                        <span className={`notificacao-mensagem${n.formato === 'markdown' ? ' notificacao-resumo' : ''}`}>
                          {n.formato === 'markdown' ? textoSimples(n.mensagem) : n.mensagem}
                        </span>
                      )}
                      <span className="notificacao-quando">
                        {quando(n.criadoEm)}
                        {n.criadoPor && n.tipo === 'aviso' ? ` · ${n.criadoPor}` : ''}
                      </span>
                    </span>
                    {!n.lida && <span className="visually-hidden">(não lida)</span>}
                  </button>
                  <button
                    type="button"
                    className="notificacao-apagar"
                    title="Apagar notificação"
                    aria-label={`Apagar notificação ${n.titulo}`}
                    onClick={() => apagar(n)}
                  >
                    <CIcon icon={cilX} size="sm" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {ehAdmin(usuario) && (
            <div className="notificacoes-pe">
              <CButton
                size="sm"
                color="secondary"
                variant="ghost"
                onClick={() => {
                  setAberto(false);
                  setEnviando(true);
                }}
              >
                <CIcon icon={cilBullhorn} className="me-1" />
                Enviar aviso
              </CButton>
            </div>
          )}
        </CDropdownMenu>
      </CDropdown>
      {lendo && (
        <CModal visible size="lg" alignment="center" scrollable onClose={() => setLendo(null)}>
          <CModalHeader>
            <CModalTitle>{lendo.titulo}</CModalTitle>
          </CModalHeader>
          <CModalBody>
            <p className="small text-body-secondary">
              {new Date(lendo.criadoEm).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' })}
              {lendo.criadoPor ? ` · ${lendo.criadoPor}` : ''}
            </p>
            <Markdown texto={lendo.mensagem ?? ''} />
          </CModalBody>
          <CModalFooter>
            {lendo.link && (
              <CButton
                color="primary"
                variant="outline"
                onClick={() => {
                  const l = lendo.link!;
                  setLendo(null);
                  navigate(l);
                }}
              >
                Abrir
              </CButton>
            )}
            <CButton color="secondary" variant="ghost" onClick={() => setLendo(null)}>
              Fechar
            </CButton>
          </CModalFooter>
        </CModal>
      )}
      {enviando && (
        <ModalAviso
          onFechar={() => setEnviando(false)}
          onEnviado={(n) => {
            setEnviando(false);
            avisar(n === 1 ? 'Aviso enviado para 1 pessoa.' : `Aviso enviado para ${n} pessoas.`);
            contar();
          }}
        />
      )}
    </>
  );
}

function ModalAviso({ onFechar, onEnviado }: { onFechar: () => void; onEnviado: (n: number) => void }) {
  const [titulo, setTitulo] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [link, setLink] = useState('');
  const [para, setPara] = useState<'todos' | 'perfil' | 'grupo'>('todos');
  const [perfil, setPerfil] = useState<'usuario' | 'gestor' | 'desenvolvedor'>('usuario');
  const [grupoId, setGrupoId] = useState<number | ''>('');
  const [grupos, setGrupos] = useState<GrupoAcesso[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [previa, setPrevia] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);

  /** Envolve a seleção (ou insere no começo da linha) com a marcação do Markdown */
  const marcar = (antes: string, depois = '', noInicioDaLinha = false) => {
    const t = campo.current;
    if (!t) return;
    const { selectionStart: a, selectionEnd: b, value: v } = t;
    let novo: string;
    let cursor: number;
    if (noInicioDaLinha) {
      const ini = v.lastIndexOf('\n', a - 1) + 1;
      novo = v.slice(0, ini) + antes + v.slice(ini);
      cursor = b + antes.length;
    } else {
      const sel = v.slice(a, b) || 'texto';
      novo = v.slice(0, a) + antes + sel + depois + v.slice(b);
      cursor = a + antes.length + sel.length;
    }
    setMensagem(novo.slice(0, 20000));
    requestAnimationFrame(() => {
      t.focus();
      t.setSelectionRange(cursor, cursor);
    });
  };

  useEffect(() => {
    api
      .get<GrupoAcesso[]>('/grupos')
      .then((r) => setGrupos(r.data))
      .catch(() => undefined);
  }, []);

  const enviar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      const r = await api.post<{ enviados: number }>('/notificacoes/avisos', {
        titulo: titulo.trim(),
        mensagem: mensagem.trim() || null,
        link: link.trim() || null,
        para,
        ...(para === 'perfil' ? { perfil } : {}),
        ...(para === 'grupo' && grupoId ? { grupoId } : {}),
      });
      onEnviado(r.data.enviados);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <CModal visible size="lg" alignment="center" backdrop="static" scrollable onClose={onFechar}>
      <CModalHeader>
        <CModalTitle>Enviar aviso</CModalTitle>
      </CModalHeader>
      <CModalBody>
        {erro && <CAlert color="danger">{erro}</CAlert>}
        <div className="mb-3">
          <CFormLabel htmlFor="av-titulo">Título</CFormLabel>
          <CFormInput id="av-titulo" maxLength={160} value={titulo} onChange={(e) => setTitulo(e.target.value)} autoFocus />
        </div>
        <div className="mb-3">
          <div className="aviso-editor-cabeca">
            <CFormLabel htmlFor="av-mensagem" className="mb-0">
              Mensagem (opcional, aceita Markdown)
            </CFormLabel>
            <div className="aviso-abas" role="tablist" aria-label="Modo da mensagem">
              <button type="button" role="tab" aria-selected={!previa} className={!previa ? 'ativo' : ''} onClick={() => setPrevia(false)}>
                Escrever
              </button>
              <button type="button" role="tab" aria-selected={previa} className={previa ? 'ativo' : ''} onClick={() => setPrevia(true)}>
                Pré-visualizar
              </button>
            </div>
          </div>
          {previa ? (
            <div className="aviso-previa">
              {mensagem.trim() ? <Markdown texto={mensagem} /> : <p className="text-body-secondary mb-0">Nada para mostrar ainda.</p>}
            </div>
          ) : (
            <>
              <div className="aviso-ferramentas" role="toolbar" aria-label="Formatação">
                <button type="button" title="Título" onClick={() => marcar('## ', '', true)}>
                  T
                </button>
                <button type="button" title="Negrito" onClick={() => marcar('**', '**')}>
                  <strong>N</strong>
                </button>
                <button type="button" title="Itálico" onClick={() => marcar('*', '*')}>
                  <em>I</em>
                </button>
                <button type="button" title="Lista" onClick={() => marcar('- ', '', true)}>
                  • Lista
                </button>
                <button type="button" title="Lista numerada" onClick={() => marcar('1. ', '', true)}>
                  1. Lista
                </button>
                <button type="button" title="Link" onClick={() => marcar('[', '](/caminho)')}>
                  Link
                </button>
                <button type="button" title="Código" onClick={() => marcar('`', '`')}>
                  {'</>'}
                </button>
              </div>
              <CFormTextarea
                id="av-mensagem"
                ref={campo}
                rows={12}
                maxLength={20000}
                className="aviso-texto"
                placeholder={
                  '## Novidades da versão\n\n- **Drills**: clique num item para abrir o detalhe\n- Notificações no sino\n\nDúvidas? Veja a [página de ajuda](/ajuda).'
                }
                value={mensagem}
                onChange={(e) => setMensagem(e.target.value)}
              />
            </>
          )}
          <CFormText>
            Títulos (##), **negrito**, *itálico*, listas (- ou 1.), links [texto](/caminho), citações (&gt;), tabelas e linhas (---).{' '}
            {mensagem.length.toLocaleString('pt-BR')}/20.000
          </CFormText>
        </div>
        <div className="mb-3">
          <CFormLabel htmlFor="av-link">Abrir ao clicar (opcional)</CFormLabel>
          <CFormInput id="av-link" maxLength={300} placeholder="/painel/12" value={link} onChange={(e) => setLink(e.target.value)} />
          <CFormText>Um endereço da própria ferramenta, começando por "/".</CFormText>
        </div>
        <div className="row g-2">
          <div className="col-sm-6">
            <CFormLabel htmlFor="av-para">Para</CFormLabel>
            <CFormSelect id="av-para" value={para} onChange={(e) => setPara(e.target.value as typeof para)}>
              <option value="todos">Todos os usuários ativos</option>
              <option value="perfil">Um perfil</option>
              <option value="grupo">Um grupo de acesso</option>
            </CFormSelect>
          </div>
          {para === 'perfil' && (
            <div className="col-sm-6">
              <CFormLabel htmlFor="av-perfil">Perfil</CFormLabel>
              <CFormSelect id="av-perfil" value={perfil} onChange={(e) => setPerfil(e.target.value as typeof perfil)}>
                <option value="usuario">Usuários</option>
                <option value="gestor">Gestores</option>
                <option value="desenvolvedor">Desenvolvedores</option>
              </CFormSelect>
            </div>
          )}
          {para === 'grupo' && (
            <div className="col-sm-6">
              <CFormLabel htmlFor="av-grupo">Grupo de acesso</CFormLabel>
              <CFormSelect id="av-grupo" value={grupoId} onChange={(e) => setGrupoId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Escolha</option>
                {grupos.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.nome}
                  </option>
                ))}
              </CFormSelect>
            </div>
          )}
        </div>
      </CModalBody>
      <CModalFooter>
        <CButton color="secondary" variant="ghost" onClick={onFechar}>
          Cancelar
        </CButton>
        <CLoadingButton color="primary" loading={salvando} disabled={!titulo.trim() || (para === 'grupo' && !grupoId)} onClick={enviar}>
          Enviar
        </CLoadingButton>
      </CModalFooter>
    </CModal>
  );
}
