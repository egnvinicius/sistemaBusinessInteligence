import { CButton, CModal, CModalBody, CModalFooter, CModalHeader, CModalTitle } from '@coreui/react-pro';

/** "visual" = tira só desta tela (fica na biblioteca de objetos); "permanente" = exclui de todo o sistema */
export type ModoRemover = 'visual' | 'permanente';

/**
 * Pergunta como remover um visual (ou uma tela inteira com os visuais dela).
 * Não tem "Não": o aviso que aparece depois traz "Reverter".
 */
export function ModalRemover({
  titulo,
  texto,
  rotuloVisual = 'Somente visual',
  onEscolher,
  onFechar,
}: {
  titulo: string;
  /** Explicação das duas opções (opcional) */
  texto?: string;
  rotuloVisual?: string;
  onEscolher: (modo: ModoRemover) => void;
  onFechar: () => void;
}) {
  return (
    <CModal visible alignment="center" onClose={onFechar} aria-labelledby="remover-titulo">
      <CModalHeader>
        <CModalTitle id="remover-titulo">{titulo}</CModalTitle>
      </CModalHeader>
      <CModalBody>
        <p className="mb-2">
          {texto ??
            'Somente visual tira o objeto desta tela, mas ele continua em Objetos, pronto para ser incluído de novo ou usado como drill. Excluir permanentemente apaga o objeto de todo o sistema.'}
        </p>
        <p className="small text-body-secondary mb-0">Removeu por engano? O aviso que aparece depois tem a opção Reverter.</p>
      </CModalBody>
      <CModalFooter className="justify-content-between">
        <CButton color="danger" variant="outline" onClick={() => onEscolher('permanente')}>
          Excluir permanentemente
        </CButton>
        <CButton color="primary" autoFocus onClick={() => onEscolher('visual')}>
          {rotuloVisual}
        </CButton>
      </CModalFooter>
    </CModal>
  );
}
