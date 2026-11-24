import { Fragment, useEffect, useState } from 'react';
import {
  CBadge,
  CButton,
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
import { api, mensagemDeErro } from '../../api/client';
import { duracao, ORIGEM } from '../../lib/execucoes';
import { formatarDataHora } from '../../lib/formato';
import { SITUACAO_ACAO } from './AbaExecucoes';
import type { ExecucaoDetalhe } from '../../types';

interface Passagem {
  execucaoId: number;
  situacao: ExecucaoDetalhe['acoes'][number]['situacao'];
  tentativas: number;
  linhasExcluidas: number | null;
  linhasInseridas: number | null;
  mensagem: string | null;
  inicio: string | null;
  fim: string | null;
  criadoEm: string;
  origem: 'agenda' | 'manual' | 'recuperacao';
  sozinha: boolean;
  solicitadoPor: string | null;
  logs: { nivel: 'info' | 'aviso' | 'erro'; mensagem: string; dataHora: string }[];
}

const numero = (n: number | null) => (n === null ? '—' : n.toLocaleString('pt-BR'));
const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR');

/** Últimas 30 vezes que uma ação rodou nesta tarefa, com as linhas do log que falam dela */
export function HistoricoAcao({ tarefaId, acaoId, nome, onFechar }: { tarefaId: number; acaoId: number; nome: string; onFechar: () => void }) {
  const [lista, setLista] = useState<Passagem[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<number | null>(null);

  useEffect(() => {
    api
      .get<Passagem[]>(`/tarefas/${tarefaId}/acoes/${acaoId}/historico`)
      .then((r) => {
        setLista(r.data);
        setAberta(r.data[0]?.execucaoId ?? null);
      })
      .catch((e) => setErro(mensagemDeErro(e)));
  }, [tarefaId, acaoId]);

  return (
    <CModal visible onClose={onFechar} size="xl" alignment="center" scrollable>
      <CModalHeader>
        <CModalTitle>
          Log da ação <span className="font-mono">{nome}</span>
        </CModalTitle>
      </CModalHeader>
      <CModalBody>
        {erro && <p className="text-danger">{erro}</p>}
        {!lista && !erro ? (
          <div className="py-4 text-center">
            <CSpinner color="primary" />
          </div>
        ) : lista && lista.length === 0 ? (
          <p className="text-body-secondary">Esta ação ainda não rodou nesta tarefa.</p>
        ) : (
          lista && (
            <CTable small responsive className="tabela-lista mb-0">
              <CTableHead>
                <CTableRow>
                  <CTableHeaderCell>Quando</CTableHeaderCell>
                  <CTableHeaderCell>Origem</CTableHeaderCell>
                  <CTableHeaderCell>Situação</CTableHeaderCell>
                  <CTableHeaderCell className="text-end">Excluídas</CTableHeaderCell>
                  <CTableHeaderCell className="text-end">Inseridas</CTableHeaderCell>
                  <CTableHeaderCell>Duração</CTableHeaderCell>
                </CTableRow>
              </CTableHead>
              <CTableBody>
                {lista.map((p) => {
                  const ativo = aberta === p.execucaoId;
                  return (
                    <Fragment key={p.execucaoId}>
                      <CTableRow
                        role="button"
                        tabIndex={0}
                        aria-expanded={ativo}
                        className="linha-clicavel"
                        onClick={() => setAberta(ativo ? null : p.execucaoId)}
                        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setAberta(ativo ? null : p.execucaoId))}
                      >
                        <CTableDataCell className="text-nowrap">{formatarDataHora(p.inicio ?? p.criadoEm)}</CTableDataCell>
                        <CTableDataCell className="small">
                          {ORIGEM[p.origem]}
                          {p.solicitadoPor && <span className="text-body-secondary"> · {p.solicitadoPor}</span>}
                          <div className="text-body-secondary">{p.sozinha ? 'Só esta ação' : 'Tarefa inteira'}</div>
                        </CTableDataCell>
                        <CTableDataCell>
                          <CBadge color={SITUACAO_ACAO[p.situacao].cor} textColor={p.situacao === 'pendente' ? 'dark' : undefined}>
                            {SITUACAO_ACAO[p.situacao].rotulo}
                          </CBadge>
                          {p.tentativas > 1 && <div className="small text-body-secondary">{p.tentativas} tentativas</div>}
                        </CTableDataCell>
                        <CTableDataCell className="text-end">{numero(p.linhasExcluidas)}</CTableDataCell>
                        <CTableDataCell className="text-end">{numero(p.linhasInseridas)}</CTableDataCell>
                        <CTableDataCell className="small text-nowrap">{duracao(p.inicio, p.fim)}</CTableDataCell>
                      </CTableRow>
                      {ativo && (
                        <CTableRow className="linha-detalhe">
                          <CTableDataCell colSpan={6}>
                            {p.mensagem && <p className={`small mb-2 ${p.situacao === 'erro' ? 'text-danger' : ''}`}>{p.mensagem}</p>}
                            {p.logs.length === 0 ? (
                              <p className="small text-body-secondary mb-0">Sem linhas de log desta ação.</p>
                            ) : (
                              <ol className="log-execucao mb-0">
                                {p.logs.map((l, i) => (
                                  <li key={i} className={`log-${l.nivel}`}>
                                    <time>{hora(l.dataHora)}</time>
                                    <span>{l.mensagem}</span>
                                  </li>
                                ))}
                              </ol>
                            )}
                          </CTableDataCell>
                        </CTableRow>
                      )}
                    </Fragment>
                  );
                })}
              </CTableBody>
            </CTable>
          )
        )}
      </CModalBody>
      <CModalFooter>
        <CButton color="secondary" variant="ghost" onClick={onFechar}>
          Fechar
        </CButton>
      </CModalFooter>
    </CModal>
  );
}
