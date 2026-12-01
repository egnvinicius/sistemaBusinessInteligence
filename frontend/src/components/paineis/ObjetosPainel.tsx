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
   Biblioteca de objetos dos painéis: as drills dos painéis
   apontam para objetos; alterar o objeto muda todas as drills
   que o usam.
   ========================================================= */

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
    const r = await api.get('/objetos', { params: { fonte: 'biblioteca' } });
    setLista(r.data.map((o: any) => ({ id: o.id, tipo: o.tipo, titulo: o.titulo, consultaId: o.consultaId })));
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
  consultaId: number;
  config: Record<string, any>;
  origem?: string | null;
}) => {
  const corpo = { tipo: o.tipo, titulo: o.titulo, consultaId: o.consultaId, config: o.config };
  if (o.id) {
    await api.put(`/objetos/${o.id}`, corpo);
    return o.id;
  }
  return (await api.post<{ id: number }>('/objetos', { ...corpo, origem: o.origem ?? null })).data.id;
};

/** Visual achado pela busca: de um painel ou da biblioteca */
interface ObjetoBusca extends ObjetoExistente {
  consultaId: number;
  painelId: number | null;
  painelNome: string;
  objetoId: number | null;
}

/** Escolher o objeto da drill: da biblioteca, ou um visual de painel (vira objeto da biblioteca) */
function EscolherObjetoDrill({
  consultas,
  painelId,
  onFechar,
  onEscolher,
}: {
  consultas: ConsultaResumo[];
  painelId?: number;
  onFechar: () => void;
  onEscolher: (o: { objetoId: number; tipo: TipoDrill; titulo: string; consultaId: number; config: Record<string, any> }) => void;
}) {
  const avisar = useAvisos();
  return (
    <IncluirExistente<ObjetoBusca>
      tituloJanela="Escolha o visual da drill"
      semNotaCopia
      destino={{ no: 'como drill', neste: 'na drill' }}
      tipos={TIPOS.filter((t) => (TIPOS_DRILL as string[]).includes(t.tipo))}
      origens={consultas.map((c) => ({ id: c.id, nome: c.nome }))}
      buscar={async (busca, tipo, origem) => {
        const r = await api.get('/paineis/montagem/objetos', { params: { busca, tipo: tipo || undefined, painelId, consultaId: origem || undefined } });
        return (r.data as any[])
          .filter((o) => !semConsulta(o.tipo))
          .map((o) => ({
            ...o,
            origem: o.objetoId ? 'Biblioteca de objetos' : o.painelId === painelId ? `${o.painelNome} (este painel)` : o.painelNome,
            detalhe: [o.local, o.consultaNome].filter(Boolean).join(' · '),
          }));
      }}
      previa={async (o) => {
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
            Uma cópia deste visual entra na biblioteca de objetos e a drill passa a usá-la. O visual do painel continua independente.
          </div>
        )
      }
      onFechar={onFechar}
      onIncluir={async (o, titulo) => {
        try {
          const objetoId =
            o.objetoId ??
            (await salvarObjeto({
              tipo: o.tipo,
              titulo,
              consultaId: o.consultaId,
              config: structuredClone(o.config),
              origem: `Visual "${o.titulo}" do painel ${o.painelNome}`,
            }));
          onEscolher({ objetoId, tipo: o.tipo as TipoDrill, titulo, consultaId: o.consultaId, config: o.config });
        } catch (e) {
          avisar(mensagemDeErro(e), 'erro');
        }
      }}
    />
  );
}

interface PropsDrills {
  titulo: string;
  origem: { tipo: TipoVisual; consultaId: number; config: Record<string, any> };
  drills: DrillConfig[];
  consultas: ConsultaResumo[];
  painelId?: number;
  onFechar: () => void;
  onAplicar: (drills: DrillConfig[]) => void;
}

/** Drills de um visual de painel (ou de um objeto): cada drill aponta para um objeto da biblioteca */
export function DrillsDoPainel({ titulo, origem, drills, consultas, painelId, onFechar, onAplicar }: PropsDrills) {
  const { usuario } = useAuth();
  const biblioteca = useBiblioteca();
  return (
    <EditorDrills
      titulo={titulo}
      origem={{ tipo: origem.tipo, fonteId: origem.consultaId, config: origem.config }}
      drills={drills}
      campoFonte="consultaId"
      colunasDe={(id) => consultas.find((c) => c.id === id)?.colunas}
      nomeFonte={(id) => consultas.find((c) => c.id === id)?.nome}
      podeLigar={ehDesenvolvedor(usuario)}
      objeto={biblioteca.porId}
      incluir={(escolher, fechar) => (
        <EscolherObjetoDrill
          consultas={consultas}
          painelId={painelId}
          onFechar={fechar}
          onEscolher={(o) => {
            biblioteca.recarregar().catch(() => undefined);
            escolher({ tipo: o.tipo, titulo: o.titulo, fonteId: o.consultaId, config: o.config, objetoId: o.objetoId });
          }}
        />
      )}
      editarObjeto={(id, aba, fechar) => (
        <EditorObjeto
          id={id}
          aba={aba}
          consultas={consultas}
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

/**
 * Altera um objeto da biblioteca: o visual (mesmo editor do montador) ou as drills dele.
 * Grava na hora: muda em todos os lugares que usam o objeto.
 */
export function EditorObjeto({
  id,
  aba,
  consultas,
  novo,
  onFechar,
  onSalvo,
}: {
  id: number | null;
  aba: 'visual' | 'drills';
  consultas: ConsultaResumo[];
  /** Objeto novo: tipo e consulta de partida */
  novo?: { tipo: TipoVisual; consultaId: number; config: Record<string, any> };
  onFechar: () => void;
  onSalvo: (id: number) => void;
}) {
  const avisar = useAvisos();
  const [obj, setObj] = useState<ObjetoCompleto | null>(
    novo ? { id: 0, tipo: novo.tipo, titulo: '', consultaId: novo.consultaId, config: novo.config, origem: null, usos: 0 } : null,
  );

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

  const gravar = async (o: { tipo: TipoVisual; titulo: string; consultaId: number; config: Record<string, any> }) => {
    try {
      const salvo = await salvarObjeto({ ...o, id });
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
      <DrillsDoPainel
        titulo={obj.titulo}
        origem={{ tipo: obj.tipo, consultaId: obj.consultaId, config: obj.config }}
        drills={obj.config.drills ?? []}
        consultas={consultas}
        onFechar={onFechar}
        onAplicar={(drills) => gravar({ ...obj, config: { ...obj.config, drills } })}
      />
    );
  }
  return (
    <EditorVisual
      inicial={{
        chave: `o${obj.id}`,
        tipo: obj.tipo,
        titulo: obj.titulo,
        consultaId: obj.consultaId,
        config: obj.config,
        layout: { x: 0, y: 0, w: 12, h: 10 },
      }}
      consultas={consultas}
      novo={!id}
      textoAplicar={id ? 'Salvar objeto' : 'Criar objeto'}
      onFechar={onFechar}
      onAplicar={(v) =>
        gravar({ tipo: v.tipo, titulo: v.titulo, consultaId: v.consultaId, config: { ...v.config, drills: v.config.drills ?? obj.config.drills ?? [] } })
      }
    />
  );
}
