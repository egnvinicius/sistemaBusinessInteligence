import { useEffect, useState } from 'react';
import { CAlert, CButton, CModal, CModalBody, CModalFooter, CModalHeader, CModalTitle, CSpinner } from '@coreui/react-pro';
import { api, mensagemDeErro } from '../api/client';
import { Markdown } from './Markdown';

interface DadosSobre {
  nome: string;
  /** Linha abaixo do nome */
  informacoes: string | null;
  versao: string;
  dataVersao: string | null;
  /** Linha de créditos, abaixo da data da versão */
  creditos: string | null;
  descricao: string | null;
}

const dataLonga = (s: string | null) => {
  if (!s) return '—';
  const [a, m, d] = s.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
};

/** Janela "Sobre": nome, versão e data da versão (mantidos por SQL na tabela sistema_sobre) */
export function Sobre({ onFechar }: { onFechar: () => void }) {
  const [dados, setDados] = useState<DadosSobre | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<DadosSobre>('/sobre')
      .then((r) => setDados(r.data))
      .catch((e) => setErro(mensagemDeErro(e)));
  }, []);

  return (
    <CModal visible alignment="center" onClose={onFechar} aria-labelledby="sobre-titulo">
      <CModalHeader>
        <CModalTitle id="sobre-titulo">Sobre</CModalTitle>
      </CModalHeader>
      <CModalBody>
        {erro ? (
          <CAlert color="danger" className="mb-0">
            {erro}
          </CAlert>
        ) : !dados ? (
          <div className="text-center py-3">
            <CSpinner size="sm" />
          </div>
        ) : (
          <>
            <p className="sobre-nome">{dados.nome}</p>
            {dados.informacoes && <p className="sobre-informacoes">{dados.informacoes}</p>}
            <dl className="sobre-dados">
              <div>
                <dt>Versão</dt>
                <dd>{dados.versao}</dd>
              </div>
              <div>
                <dt>Data da versão</dt>
                <dd>{dataLonga(dados.dataVersao)}</dd>
              </div>
            </dl>
            {dados.creditos && <p className="sobre-creditos">{dados.creditos}</p>}
            {dados.descricao && (
              <div className="sobre-descricao">
                <Markdown texto={dados.descricao} />
              </div>
            )}
          </>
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
