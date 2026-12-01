import { useCallback, useEffect, useState } from 'react';
import { CModal, CModalBody, CSpinner } from '@coreui/react-pro';
import { api, mensagemDeErro } from '../../api/client';
import { useAuth } from '../../contexts/AuthContext';
import { useAvisos } from '../../contexts/AvisosContext';
import { ehDesenvolvedor } from '../../types';
import { EditorVisual, TIPOS, type ConsultaResumo } from '../../pages/admin/MontarPainelPage';
import { EditorDrills, TIPOS_DRILL, type DrillConfig, type ObjetoResumo, type TipoDrill } from './Drills';
import { IncluirExistente, type ObjetoExistente } from './IncluirExistente';
import { semConsulta, type DadosVisual, type TipoVisual } from './Visual';

/* =========================================================
   Biblioteca de objetos: as drills apontam para objetos;
   alterar o objeto muda todas as drills que o usam.
   Painéis usam objetos de consulta; análises, objetos de cubo.
   ========================================================= */

/** consulta = painéis; cubo = análises */
export type FonteObjeto = 'consulta' | 'cubo';

export interface ObjetoCompleto extends ObjetoResumo {
  config: Record<string, any>;
  origem: string | null;
  /** Quantos lugares usam o objeto como drill */
  usos: number;
}

/** Objetos da biblioteca (resumo), para mostrar nome e origem das drills */
export function useBiblioteca() {
  const [lista, setLista] = useState<ObjetoResumo[]>([]);
  const recarregar = useCallback(async () => {
    const r = await api.get<ObjetoResumo[]>('/objetos/resumo');
    setLista(r.data);
  }, []);
  useEffect(() => {
    recarregar().catch(() => undefined);
  }, [recarregar]);
  return { lista, porId: (id: number) => lista.find((o) => o.id === id), recarregar };
}

export const salvarObjeto = async (o: {
  id?: number | null;
  tipo: TipoVisual;
  titulo: string;
  consultaId?: number | null;
  cuboId?: number | null;
  config: Record<string, any>;
  origem?: string | null;
  /** Se já existe um objeto igual, usa o mesmo em vez de criar outro */
  reaproveitar?: boolean;
}) => {
  const corpo = { tipo: o.tipo, titulo: o.titulo, consultaId: o.cuboId ? null : (o.consultaId ?? null), cuboId: o.cuboId ?? null, config: o.config };
  if (o.id) {
    await api.put(`/objetos/${o.id}`, corpo);
    return o.id;
  }
  return (await api.post<{ id: number }>('/objetos', { ...corpo, origem: o.origem ?? null, reaproveitar: !!o.reaproveitar })).data.id;
};

/** Prévia de um objeto de cubo, calculada só no cubo dele (sem os filtros da análise) */
export const previaCubo = async (v: { tipo: string; titulo: string; config: Record<string, any>; cuboId: number }) => {
  const r = await api.post('/analises/dados', {
    cubos: [v.cuboId],
    visuais: [{ cuboId: v.cuboId, tipo: v.tipo, titulo: v.titulo || 'Visual', config: v.config, layout: { x: 0, y: 0, w: 6, h: 4 } }],
  });
  return { dados: r.data.visuais[0]?.dados as DadosVisual | undefined, erro: r.data.visuais[0]?.erro as string | undefined };
};

/** Visual achado pela busca: de um painel, de uma análise ou da biblioteca */
interface ObjetoBusca extends ObjetoExistente {
  consultaId?: number;
  cuboId?: number;
  cuboNome?: string | null;
  painelId?: number | null;
  painelNome?: string;
  analiseId?: number | null;
  analiseNome?: string;
  objetoId: number | null;
}

/** Escolher o objeto da drill: da biblioteca, ou um visual de painel/análise (uma cópia entra na biblioteca) */
function EscolherObjetoDrill({
  fonte,
  fontes,
  painelId,
  analiseId,
  onFechar,
  onEscolher,
}: {
  fonte: FonteObjeto;
  fontes: ConsultaResumo[];
  painelId?: number;
  analiseId?: number | string;
  onFechar: () => void;
  onEscolher: (o: { objetoId: number; tipo: TipoDrill; titulo: string; fonteId: number; config: Record<string, any> }) => void;
}) {
  const avisar = useAvisos();
  const cubo = fonte === 'cubo';
  return (
    <IncluirExistente<ObjetoBusca>
      tituloJanela="Escolha o visual da drill"
      semNotaCopia
      destino={{ no: 'como drill', neste: 'na drill' }}
      tipos={TIPOS.filter((t) => (TIPOS_DRILL as string[]).includes(t.tipo))}
      origens={fontes.map((c) => ({ id: c.id, nome: c.nome }))}
      rotuloOrigem={cubo ? 'Cubo' : 'Consulta'}
      buscar={async (busca, tipo, origem) => {
        if (cubo) {
          const r = await api.get('/analises/objetos', { params: { busca, tipo: tipo || undefined, analiseId, drill: 1 } });
          return (r.data as any[])
            .filter((o) => !semConsulta(o.tipo) && (!origem || o.cuboId === origem))
            .map((o) => ({
              ...o,
              origem: o.objetoId ? o.analiseNome : String(o.analiseId) === String(analiseId) ? `${o.analiseNome} (esta análise)` : o.analiseNome,
              detalhe: o.cuboNome,
            }));
        }
        const r = await api.get('/paineis/montagem/objetos', { params: { busca, tipo: tipo || undefined, painelId, consultaId: origem || undefined, drill: 1 } });
        return (r.data as any[])
          .filter((o) => !semConsulta(o.tipo))
          .map((o) => ({
            ...o,
            origem: o.objetoId ? 'Biblioteca de objetos' : o.painelId === painelId ? `${o.painelNome} (este painel)` : o.painelNome,
            detalhe: [o.local, o.consultaNome].filter(Boolean).join(' · '),
          }));
      }}
      previa={async (o) => {
        if (cubo) return previaCubo({ tipo: o.tipo, titulo: o.titulo, config: o.config, cuboId: o.cuboId! });
        const r = await api.post('/paineis/montagem/previa', {
          visual: { tipo: o.tipo, titulo: o.titulo, consultaId: o.consultaId, config: o.config, layout: { x: 0, y: 0, w: 6, h: 4 } },
          filtrosIds: [],
          painelId: o.painelId,
        });
        return { dados: r.data.dados as DadosVisual | undefined, erro: r.data.erro as string | undefined };
      }}
      extra={(o) =>
        o.objetoId ? (
          <div className="form-text mt-2">A drill vai usar este objeto da biblioteca: se ele for alterado, todas as drills que o usam mudam juntas.</div>
        ) : (
          <div className="form-text mt-2">
            Uma cópia deste visual entra na biblioteca de objetos e a drill passa a usá-la. Se ele já foi escolhido antes, a drill usa o mesmo objeto, sem criar outro. O visual {cubo ? 'da análise' : 'do painel'} continua independente.
          </div>
        )
      }
      onFechar={onFechar}
      onIncluir={async (o, titulo) => {
        try {
          const fonteId = (cubo ? o.cuboId : o.consultaId)!;
          const objetoId =
            o.objetoId ??
            (await salvarObjeto({
              tipo: o.tipo,
              titulo,
              ...(cubo ? { cuboId: fonteId } : { consultaId: fonteId }),
              config: structuredClone(o.config),
              origem: cubo ? `Visual "${o.titulo}" da análise ${o.analiseNome}` : `Visual "${o.titulo}" do painel ${o.painelNome}`,
              reaproveitar: true,
            }));
          onEscolher({ objetoId, tipo: o.tipo as TipoDrill, titulo, fonteId, config: o.config });
        } catch (e) {
          avisar(mensagemDeErro(e), 'erro');
        }
      }}
    />
  );
}

interface PropsDrills {
  fonte?: FonteObjeto;
  titulo: string;
  /** consultaId = consulta (painéis) ou cubo (análises) do visual de origem */
  origem: { tipo: TipoVisual; consultaId: number; config: Record<string, any> };
  drills: DrillConfig[];
  /** Consultas (painéis) ou cubos (análises), com as colunas */
  consultas: ConsultaResumo[];
  painelId?: number;
  analiseId?: number | string;
  /** Análises: o cubo do objeto escolhido entra na análise */
  aoUsarCubo?: (cuboId: number) => void;
  onFechar: () => void;
  onAplicar: (drills: DrillConfig[]) => void;
}

/** Drills de um visual (ou de um objeto): cada drill aponta para um objeto da biblioteca */
export function DrillsComObjetos({ fonte = 'consulta', titulo, origem, drills, consultas, painelId, analiseId, aoUsarCubo, onFechar, onAplicar }: PropsDrills) {
  const { usuario } = useAuth();
  const biblioteca = useBiblioteca();
  return (
    <EditorDrills
      titulo={titulo}
      origem={{ tipo: origem.tipo, fonteId: origem.consultaId, config: origem.config }}
      drills={drills}
      campoFonte={fonte === 'cubo' ? 'cuboId' : 'consultaId'}
      colunasDe={(id) => consultas.find((c) => c.id === id)?.colunas}
      nomeFonte={(id) => consultas.find((c) => c.id === id)?.nome}
      podeLigar={ehDesenvolvedor(usuario)}
      objeto={biblioteca.porId}
      incluir={(escolher, fechar) => (
        <EscolherObjetoDrill
          fonte={fonte}
          fontes={consultas}
          painelId={painelId}
          analiseId={analiseId}
          onFechar={fechar}
          onEscolher={(o) => {
            biblioteca.recarregar().catch(() => undefined);
            if (fonte === 'cubo') aoUsarCubo?.(o.fonteId);
            escolher({ tipo: o.tipo, titulo: o.titulo, fonteId: o.fonteId, config: o.config, objetoId: o.objetoId });
          }}
        />
      )}
      editarObjeto={(id, aba, fechar) => (
        <EditorObjeto
          id={id}
          aba={aba}
          fonte={fonte}
          consultas={consultas}
          analiseId={analiseId}
          aoUsarCubo={aoUsarCubo}
          onFechar={fechar}
          onSalvo={() => {
            biblioteca.recarregar().catch(() => undefined);
            fechar();
          }}
        />
      )}
      onFechar={onFechar}
      onAplicar={onAplicar}
    />
  );
}

/** Nome antigo (painéis) */
export const DrillsDoPainel = DrillsComObjetos;

/**
 * Altera um objeto da biblioteca: o visual (mesmo editor do montador) ou as drills dele.
 * Grava na hora: muda em todos os lugares que usam o objeto.
 */
export function EditorObjeto({
  id,
  aba,
  fonte = 'consulta',
  consultas,
  novo,
  analiseId,
  aoUsarCubo,
  onFechar,
  onSalvo,
}: {
  id: number | null;
  aba: 'visual' | 'drills';
  fonte?: FonteObjeto;
  /** Consultas (objetos de painel) ou cubos (objetos de análise) */
  consultas: ConsultaResumo[];
  /** Objeto novo: tipo e consulta/cubo de partida */
  novo?: { tipo: TipoVisual; fonteId: number; config: Record<string, any> };
  analiseId?: number | string;
  aoUsarCubo?: (cuboId: number) => void;
  onFechar: () => void;
  onSalvo: (id: number) => void;
}) {
  const avisar = useAvisos();
  const [obj, setObj] = useState<ObjetoCompleto | null>(
    novo
      ? {
          id: 0,
          tipo: novo.tipo,
          titulo: '',
          consultaId: fonte === 'consulta' ? novo.fonteId : null,
          cuboId: fonte === 'cubo' ? novo.fonteId : null,
          config: novo.config,
          origem: null,
          usos: 0,
        }
      : null,
  );
  const cubo = fonte === 'cubo' || !!obj?.cuboId;
  const fonteId = (o: ObjetoResumo) => (o.cuboId ?? o.consultaId)!;

  useEffect(() => {
    if (!id) return;
    api
      .get<ObjetoCompleto>(`/objetos/${id}`)
      .then((r) => setObj(r.data))
      .catch((e) => {
        avisar(mensagemDeErro(e), 'erro');
        onFechar();
      });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const gravar = async (o: { tipo: TipoVisual; titulo: string; fonteId: number; config: Record<string, any> }) => {
    try {
      const salvo = await salvarObjeto({ id, tipo: o.tipo, titulo: o.titulo, config: o.config, ...(cubo ? { cuboId: o.fonteId } : { consultaId: o.fonteId }) });
      avisar(obj && obj.usos > 1 ? `Objeto salvo. Ele é drill em ${obj.usos} lugares: todos já mostram a nova versão.` : 'Objeto salvo.');
      onSalvo(salvo);
    } catch (e) {
      avisar(mensagemDeErro(e), 'erro');
    }
  };

  if (!obj) {
    return (
      <CModal visible alignment="center" onClose={onFechar}>
        <CModalBody className="text-center py-4">
          <CSpinner size="sm" />
        </CModalBody>
      </CModal>
    );
  }
  if (aba === 'drills') {
    return (
      <DrillsComObjetos
        fonte={cubo ? 'cubo' : 'consulta'}
        titulo={obj.titulo}
        origem={{ tipo: obj.tipo, consultaId: fonteId(obj), config: obj.config }}
        drills={obj.config.drills ?? []}
        consultas={consultas}
        analiseId={analiseId}
        aoUsarCubo={aoUsarCubo}
        onFechar={onFechar}
        onAplicar={(drills) => gravar({ ...obj, fonteId: fonteId(obj), config: { ...obj.config, drills } })}
      />
    );
  }
  return (
    <EditorVisual
      inicial={{ chave: `o${obj.id}`, tipo: obj.tipo, titulo: obj.titulo, consultaId: fonteId(obj), config: obj.config, layout: { x: 0, y: 0, w: 12, h: 10 } }}
      consultas={consultas}
      novo={!id}
      textoAplicar={id ? 'Salvar objeto' : 'Criar objeto'}
      {...(cubo
        ? {
            rotuloOrigem: 'Cubo',
            alcance: 'análise' as const,
            buscarPrevia: (v: { tipo: string; titulo: string; config: Record<string, any>; consultaId: number }) =>
              previaCubo({ tipo: v.tipo, titulo: v.titulo, config: v.config, cuboId: v.consultaId }),
          }
        : {})}
      onFechar={onFechar}
      onAplicar={(v) =>
        gravar({ tipo: v.tipo, titulo: v.titulo, fonteId: v.consultaId, config: { ...v.config, drills: v.config.drills ?? obj.config.drills ?? [] } })
      }
    />
  );
}
