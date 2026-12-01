import { useEffect, useMemo, useState } from 'react';
import {
  CAlert,
  CButton,
  CFormCheck,
  CFormInput,
  CFormLabel,
  CFormSelect,
  CFormText,
  CLoadingButton,
  CModal,
  CModalBody,
  CModalFooter,
  CModalHeader,
  CModalTitle,
  CSpinner,
} from '@coreui/react-pro';
import { api, mensagemDeErro } from '../../api/client';
import { useAvisos } from '../../contexts/AvisosContext';
import { useMenu } from '../../contexts/MenuContext';
import { useAuth } from '../../contexts/AuthContext';

export interface PainelPublicado {
  id: number;
  nome: string;
  descricao: string | null;
  menuSubgrupoId: number | null;
  menuGrupoId?: number | null;
  ativo: boolean;
  visibilidade?: 'grupos' | 'subgrupo' | 'privado';
  aprovacao?: 'pendente' | 'aprovado' | 'reprovado';
  aprovacaoMotivo?: string | null;
}

/** Raiz de um grupo (id nulo) ou subgrupo do menu */
interface Local {
  id: number | null;
  grupoId: number;
  grupo: string;
  caminho: string | null;
  paineis: number;
}

const chaveDe = (l: { id: number | null; grupoId?: number | null }) => (l.id ? `s${l.id}` : `g${l.grupoId}`);

interface Props {
  analiseId: number;
  nomeAnalise: string;
  painel: PainelPublicado | null;
  /** Há alterações ainda não salvas na análise (o painel mostra a versão salva) */
  alterada: boolean;
  onFechar: () => void;
  onMudou: (p: PainelPublicado | null) => void;
}

/**
 * Publica a análise como painel no menu (qualquer perfil, na própria análise).
 * Locais: os grupos e subgrupos do menu a que a pessoa tem acesso, inclusive os vazios.
 * Público = todos com acesso ao subgrupo; privado = só quem publicou.
 */
export function ModalPublicar({ analiseId, nomeAnalise, painel, alterada, onFechar, onMudou }: Props) {
  const avisar = useAvisos();
  const { recarregarMenu } = useMenu();
  const [locais, setLocais] = useState<Local[] | null>(null);
  const [nome, setNome] = useState(painel?.nome ?? nomeAnalise);
  const [descricao, setDescricao] = useState(painel?.descricao ?? '');
  const { usuario } = useAuth();
  /** Usuário comum publicando para outras pessoas: precisa de aprovação */
  const precisaAprovar = usuario?.perfil === 'usuario';
  const [localChave, setLocalChave] = useState<string | null>(painel ? chaveDe({ id: painel.menuSubgrupoId, grupoId: painel.menuGrupoId }) : null);
  const [visibilidade, setVisibilidade] = useState<'subgrupo' | 'privado'>(painel?.visibilidade === 'subgrupo' ? 'subgrupo' : painel ? 'privado' : 'privado');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    api
      .get<Local[]>('/analises/locais-menu')
      .then((r) => {
        setLocais(r.data);
        setLocalChave((s) => s ?? (r.data[0] ? chaveDe(r.data[0]) : null));
      })
      .catch((e) => setErro(mensagemDeErro(e)));
  }, []);

  const porGrupo = useMemo(() => {
    const m = new Map<string, Local[]>();
    for (const l of locais ?? []) m.set(l.grupo, [...(m.get(l.grupo) ?? []), l]);
    return [...m.entries()];
  }, [locais]);
  const local = locais?.find((l) => chaveDe(l) === localChave);
  const nomeLocal = local ? (local.caminho ? `${local.grupo} › ${local.caminho}` : `${local.grupo} (raiz)`) : 'este local do menu';

  const publicar = async () => {
    if (!local) return setErro('Escolha o local no menu.');
    setSalvando(true);
    setErro(null);
    try {
      const corpo = {
        nome: nome.trim(),
        descricao: descricao.trim() || null,
        menuSubgrupoId: local.id,
        menuGrupoId: local.id ? null : local.grupoId,
        visibilidade,
        ativo: painel?.ativo ?? true,
      };
      const r = await api.put<PainelPublicado>(`/analises/${analiseId}/publicacao`, corpo);
      await recarregarMenu();
      avisar(
        r.data.aprovacao === 'pendente'
          ? 'Painel publicado. Por enquanto só você o vê no menu: ele aparece para os outros depois que um Gestor aprovar.'
          : painel
            ? 'Publicação atualizada.'
            : `Análise publicada como o painel ${corpo.nome}.`,
      );
      onMudou(r.data);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  };

  const despublicar = async () => {
    setSalvando(true);
    try {
      await api.delete(`/analises/${analiseId}/publicacao`);
      await recarregarMenu();
      avisar('O painel saiu do menu. A análise continua salva.');
      onMudou(null);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <CModal visible onClose={onFechar} alignment="center" size="lg">
      <CModalHeader>
        <CModalTitle>{painel ? 'Publicação no menu' : 'Publicar como painel'}</CModalTitle>
      </CModalHeader>
      <CModalBody>
        <p className="small text-body-secondary">
          O painel aparece no menu com os mesmos gráficos e filtros da análise, inclusive tela cheia. Quando você salvar mudanças na análise, o painel muda
          junto.
        </p>
        {painel?.aprovacao === 'pendente' && (
          <CAlert color="info">Aguardando aprovação: por enquanto só você vê este painel no menu. Você recebe uma notificação quando ele for aprovado.</CAlert>
        )}
        {painel?.aprovacao === 'reprovado' && (
          <CAlert color="warning">
            Não aprovado{painel.aprovacaoMotivo ? `: ${painel.aprovacaoMotivo}` : '.'} Ajuste e salve a publicação para pedir nova aprovação.
          </CAlert>
        )}
        {alterada && <CAlert color="warning">Há alterações não salvas nesta análise. O painel mostra a última versão salva.</CAlert>}
        {erro && <CAlert color="danger">{erro}</CAlert>}
        {!locais ? (
          <div className="py-3 text-center">
            <CSpinner color="primary" />
          </div>
        ) : locais.length === 0 ? (
          <p className="mb-0">
            Você ainda não tem acesso a nenhum lugar do menu. Peça a um Gestor para liberar um grupo ou subgrupo do menu para o seu grupo de acesso.
          </p>
        ) : (
          <div className="row g-3">
            <div className="col-md-6">
              <CFormLabel htmlFor="pub-nome">Nome do painel</CFormLabel>
              <CFormInput id="pub-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
            </div>
            <div className="col-md-6">
              <CFormLabel htmlFor="pub-local">Local no menu</CFormLabel>
              <CFormSelect id="pub-local" value={localChave ?? ''} onChange={(e) => setLocalChave(e.target.value)}>
                {porGrupo.map(([grupo, lista]) => (
                  <optgroup key={grupo} label={grupo}>
                    {lista.map((l) => (
                      <option key={chaveDe(l)} value={chaveDe(l)}>
                        {l.caminho ?? `${grupo} (raiz do menu)`}
                        {l.paineis === 0 && l.caminho ? ' (vazio)' : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </CFormSelect>
              <CFormText>
                {usuario?.perfil === 'usuario'
                  ? 'Aparecem os grupos (na raiz) e os subgrupos do menu a que você tem acesso.'
                  : 'Aparecem todos os grupos (na raiz) e subgrupos do menu, mesmo sem painéis.'}
              </CFormText>
            </div>
            <div className="col-12">
              <CFormLabel htmlFor="pub-desc">Descrição (opcional)</CFormLabel>
              <CFormInput id="pub-desc" value={descricao} maxLength={255} onChange={(e) => setDescricao(e.target.value)} />
            </div>
            <fieldset className="col-12">
              <legend className="form-label fs-6 mb-1">Quem vê</legend>
              <CFormCheck
                type="radio"
                name="pub-visibilidade"
                id="pub-privado"
                checked={visibilidade === 'privado'}
                onChange={() => setVisibilidade('privado')}
                label="Privado: só eu"
              />
              <CFormCheck
                type="radio"
                name="pub-visibilidade"
                id="pub-publico"
                checked={visibilidade === 'subgrupo'}
                onChange={() => setVisibilidade('subgrupo')}
                label={`Público: todos com acesso a ${nomeLocal}`}
              />
              <CFormText>
                Quem vê o painel não precisa ter acesso aos cubos da análise.
                {precisaAprovar && visibilidade === 'subgrupo' && ' Painel público passa pela aprovação de um Gestor antes de aparecer para os outros.'}
              </CFormText>
            </fieldset>
          </div>
        )}
      </CModalBody>
      <CModalFooter>
        {painel && (
          <CButton color="danger" variant="ghost" className="me-auto" onClick={despublicar} disabled={salvando}>
            Tirar do menu
          </CButton>
        )}
        <CButton color="secondary" variant="ghost" onClick={onFechar}>
          Cancelar
        </CButton>
        <CLoadingButton color="primary" loading={salvando} disabled={!nome.trim() || !locais?.length} onClick={publicar}>
          {painel ? 'Salvar publicação' : 'Publicar'}
        </CLoadingButton>
      </CModalFooter>
    </CModal>
  );
}
