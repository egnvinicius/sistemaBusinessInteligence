import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import CIcon from '@coreui/icons-react';

/**
 * Menu do botão direito da ferramenta, no lugar do menu do navegador.
 * Cada tela registra os atalhos dela (useMenuContexto); quando o clique cai sobre um
 * visual ([data-visual]), a tela pode oferecer também os atalhos daquele visual.
 * Nos campos de texto e editores o menu do navegador continua (copiar, colar, corretor).
 */

export interface ItemMenu {
  rotulo: string;
  acao: () => void;
  icone?: string[];
  atalho?: string;
  desativado?: boolean;
  perigo?: boolean;
  /** Linha separadora antes deste item */
  separar?: boolean;
}

/** Recebe o elemento clicado e devolve os itens (vazio = nada a oferecer) */
export type MontarMenu = (alvo: HTMLElement) => ItemMenu[];

const Ctx = createContext<{ registrar: (m: { current: MontarMenu }) => () => void } | null>(null);

const EDITAVEIS = 'input, textarea, select, [contenteditable="true"], .cm-editor';

export function ProvedorMenuContexto({ children, padrao }: { children: ReactNode; padrao?: MontarMenu }) {
  const registrados = useRef<{ current: MontarMenu }[]>([]);
  const padraoRef = useRef(padrao);
  padraoRef.current = padrao;
  const [menu, setMenu] = useState<{ x: number; y: number; itens: ItemMenu[] } | null>(null);

  const registrar = useCallback((m: { current: MontarMenu }) => {
    registrados.current.push(m);
    return () => {
      registrados.current = registrados.current.filter((x) => x !== m);
    };
  }, []);

  useEffect(() => {
    const aoAbrir = (e: MouseEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (!alvo || alvo.closest(EDITAVEIS)) return; // menu do navegador nos campos de texto
      e.preventDefault();
      // Telas abertas por último (ex.: um modal) vêm primeiro
      const itens = [...registrados.current].reverse().flatMap((m) => m.current(alvo));
      // Os atalhos gerais (Voltar, Recarregar a página) ficam sempre no fim
      const gerais = (padraoRef.current?.(alvo) ?? []).map((g, i) => (i === 0 && itens.length ? { ...g, separar: true } : g));
      const finais = [...itens, ...gerais];
      setMenu(finais.length ? { x: e.clientX, y: e.clientY, itens: finais } : null);
    };
    document.addEventListener('contextmenu', aoAbrir);
    return () => document.removeEventListener('contextmenu', aoAbrir);
  }, []);

  return (
    <Ctx.Provider value={{ registrar }}>
      {children}
      {menu && <Menu {...menu} onFechar={() => setMenu(null)} />}
    </Ctx.Provider>
  );
}

/** Registra os atalhos do menu do botão direito enquanto a tela está aberta */
export function useMenuContexto(montar: MontarMenu) {
  const ctx = useContext(Ctx);
  const ref = useRef(montar);
  ref.current = montar;
  useEffect(() => ctx?.registrar(ref), [ctx]);
}

/** Chave do visual sob o clique (elemento com data-visual), se houver */
export const visualDoAlvo = (alvo: HTMLElement) => (alvo.closest('[data-visual]') as HTMLElement | null)?.dataset.visual ?? null;

function Menu({ x, y, itens, onFechar }: { x: number; y: number; itens: ItemMenu[]; onFechar: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  // Não deixa o menu sair da tela
  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
    (el.querySelector('button:not([disabled])') as HTMLButtonElement | null)?.focus();
  }, [x, y]);

  useEffect(() => {
    const fora = (e: Event) => {
      if (!caixa.current?.contains(e.target as Node)) onFechar();
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onFechar();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const botoes = [...(caixa.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [])];
      const i = botoes.indexOf(document.activeElement as HTMLButtonElement);
      botoes[(i + (e.key === 'ArrowDown' ? 1 : -1) + botoes.length) % botoes.length]?.focus();
    };
    document.addEventListener('mousedown', fora, true);
    document.addEventListener('keydown', tecla, true);
    window.addEventListener('blur', onFechar);
    window.addEventListener('resize', onFechar);
    window.addEventListener('scroll', onFechar, true);
    return () => {
      document.removeEventListener('mousedown', fora, true);
      document.removeEventListener('keydown', tecla, true);
      window.removeEventListener('blur', onFechar);
      window.removeEventListener('resize', onFechar);
      window.removeEventListener('scroll', onFechar, true);
    };
  }, [onFechar]);

  // Em tela cheia, o menu precisa ficar dentro do elemento em tela cheia para aparecer
  const destino = document.fullscreenElement ?? document.body;
  return createPortal(
    <div ref={caixa} className="menu-contexto" role="menu" style={pos} onContextMenu={(e) => e.preventDefault()}>
      {itens.map((it, i) => (
        <div key={`${it.rotulo}-${i}`}>
          {it.separar && i > 0 && <div className="menu-contexto-separador" role="separator" />}
          <button
            type="button"
            role="menuitem"
            className={it.perigo ? 'perigo' : undefined}
            disabled={it.desativado}
            onClick={() => {
              onFechar();
              it.acao();
            }}
          >
            <span className="menu-contexto-icone">{it.icone && <CIcon icon={it.icone} />}</span>
            <span className="menu-contexto-rotulo">{it.rotulo}</span>
            {it.atalho && <kbd>{it.atalho}</kbd>}
          </button>
        </div>
      ))}
    </div>,
    destino,
  );
}
