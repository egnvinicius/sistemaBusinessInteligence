import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import { aplicarCorPrimaria } from '../lib/cores';
import { APARENCIA_PADRAO, type Aparencia } from '../types';

interface AparenciaContexto {
  aparencia: Aparencia;
  carregada: boolean;
  definirAparencia: (a: Aparencia) => void;
  recarregar: () => Promise<void>;
  /** Nome da página aberta (painel, análise…), mostrado na aba depois do nome do sistema */
  definirTituloPagina: (t: string | null) => void;
}

const Ctx = createContext<AparenciaContexto | null>(null);

export function AparenciaProvider({ children }: { children: ReactNode }) {
  const [aparencia, setAparencia] = useState<Aparencia>(APARENCIA_PADRAO);
  const [carregada, setCarregada] = useState(false);
  const [tituloPagina, setTituloPagina] = useState<string | null>(null);

  const recarregar = useCallback(async () => {
    try {
      const { data } = await api.get<Aparencia>('/aparencia');
      setAparencia(data);
    } catch {
      // Sem API: segue com a aparência padrão para a tela de login não ficar em branco
    } finally {
      setCarregada(true);
    }
  }, []);

  useEffect(() => {
    recarregar();
  }, [recarregar]);

  useEffect(() => {
    aplicarCorPrimaria(aparencia.corPrimaria);
  }, [aparencia.corPrimaria]);

  // Aba do navegador: "Sistema - Painel" quando há um painel ou análise aberto
  useEffect(() => {
    document.title = tituloPagina ? `${aparencia.nomeSistema} - ${tituloPagina}` : aparencia.nomeSistema;
  }, [aparencia.nomeSistema, tituloPagina]);


  return (
    <Ctx.Provider value={{ aparencia, carregada, definirAparencia: setAparencia, recarregar, definirTituloPagina: setTituloPagina }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAparencia() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAparencia fora do AparenciaProvider');
  return ctx;
}

/** Mostra o nome da página na aba do navegador enquanto ela está aberta */
export function useTituloPagina(titulo: string | null | undefined) {
  const { definirTituloPagina } = useAparencia();
  useEffect(() => {
    definirTituloPagina(titulo?.trim() || null);
  }, [titulo, definirTituloPagina]);
  useEffect(() => () => definirTituloPagina(null), [definirTituloPagina]);
}
