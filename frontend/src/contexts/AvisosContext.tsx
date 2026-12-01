import { createContext, forwardRef, useCallback, useContext, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { CToast, CToastBody, CToastClose, CToaster } from '@coreui/react-pro';

/** Ação no aviso (ex.: "Reverter" depois de excluir por engano) */
export interface AcaoAviso {
  rotulo: string;
  executar: () => void;
}

type Avisar = (texto: string, tipo?: 'sucesso' | 'erro' | 'info', acao?: AcaoAviso) => void;

const Ctx = createContext<Avisar>(() => undefined);

/** Botão do aviso: executa a ação e fecha o aviso (o onClick vem do CToastClose) */
const BotaoAviso = forwardRef<HTMLButtonElement, { onClick?: () => void; executar: () => void; children: ReactNode }>(function BotaoAviso(
  { onClick, executar, children },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className="btn btn-sm btn-light aviso-acao me-2"
      onClick={() => {
        executar();
        onClick?.();
      }}
    >
      {children}
    </button>
  );
});

/** Avisos rápidos (toasts) no canto da tela. */
export function AvisosProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ReactElement<ComponentProps<typeof CToast>> | undefined>();

  const avisar = useCallback<Avisar>((texto, tipo = 'sucesso', acao) => {
    const cor = tipo === 'erro' ? 'danger' : tipo === 'info' ? 'dark' : 'success';
    setToast(
      <CToast autohide delay={acao ? 10000 : tipo === 'erro' ? 6000 : 3500} color={cor} className="text-white">
        <div className="d-flex align-items-center">
          <CToastBody className="flex-grow-1">{texto}</CToastBody>
          {acao && (
            <CToastClose as={BotaoAviso} executar={acao.executar}>
              {acao.rotulo}
            </CToastClose>
          )}
        </div>
      </CToast>,
    );
  }, []);

  return (
    <Ctx.Provider value={avisar}>
      {children}
      <CToaster push={toast} placement="bottom-end" className="p-3" />
    </Ctx.Provider>
  );
}

export const useAvisos = () => useContext(Ctx);
