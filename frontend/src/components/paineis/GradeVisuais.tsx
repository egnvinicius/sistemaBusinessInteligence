import { useEffect, useState, type CSSProperties } from 'react';
import { Visual, type DadosVisual, type DefinicaoVisual } from './Visual';

/**
 * Geometria da grade (a mesma no montador, na análise e na visualização):
 * 24 colunas que dividem a largura, e linhas cuja altura acompanha a largura da tela,
 * para o painel manter o formato num notebook, num monitor largo ou na TV.
 * Na largura de referência (tela de 1920 px com o menu aberto) a linha tem 24 px.
 */
export const COLUNAS = 24;
export const ALTURA_BASE = 24;
export const LARGURA_REFERENCIA = 1604;
export const ESPACO = 16;
/** Mantido para quem só precisa de um valor fixo (ex.: a grade empilhada no celular) */
export const ALTURA_LINHA = ALTURA_BASE;

/** Altura da linha e espaço entre visuais para a largura da grade: crescem e diminuem juntos, mantendo o formato */
export const alturaDaLinha = (largura: number) => Math.max(12, Math.round((ALTURA_BASE * largura) / LARGURA_REFERENCIA));
export const espacoDaGrade = (largura: number) => Math.max(8, Math.round((ESPACO * largura) / LARGURA_REFERENCIA));

/** Largura do elemento, acompanhando mudanças (janela, menu recolhido, tela cheia) */
export function useLargura<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null);
  const [largura, setLargura] = useState(0);
  useEffect(() => {
    if (!el) return;
    const medir = () => setLargura(Math.round(el.getBoundingClientRect().width));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, largura];
}

/**
 * Altura (em linhas) que deixa a área de dentro de um quadro de w colunas com a proporção
 * pedida (altura ÷ largura). margemH e margemV: o que o quadro gasta em volta (bordas, título).
 */
export function linhasParaProporcao(w: number, larguraGrade: number, proporcao: number, margemH = 0, margemV = 0) {
  const linha = alturaDaLinha(larguraGrade);
  const espaco = espacoDaGrade(larguraGrade);
  const coluna = (larguraGrade - (COLUNAS - 1) * espaco) / COLUNAS;
  const px = (w * coluna + (w - 1) * espaco - margemH) * proporcao + margemV;
  return Math.max(1, Math.min(80, Math.round((px + espaco) / (linha + espaco))));
}

export interface ItemGrade {
  chave: string;
  layout: { x: number; y: number; w: number; h: number };
  visual: DefinicaoVisual & { dados?: DadosVisual; erro?: string | null; onItem?: (item: Record<string, unknown>) => void };
}

/**
 * Grade do painel (mesma geometria do montador).
 * Em telas estreitas os visuais ficam um embaixo do outro, na ordem da grade.
 */
export function GradeVisuais({ itens }: { itens: ItemGrade[] }) {
  const ordenados = [...itens].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
  const [ref, largura] = useLargura<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className="grade-painel"
      style={
        {
          '--colunas': COLUNAS,
          '--altura-linha': `${largura ? alturaDaLinha(largura) : ALTURA_BASE}px`,
          '--altura-base': `${ALTURA_BASE}px`,
          '--espaco': `${largura ? espacoDaGrade(largura) : ESPACO}px`,
          '--espaco-base': `${ESPACO}px`,
        } as CSSProperties
      }
    >
      {ordenados.map((i) => (
        <div
          key={i.chave}
          className="grade-item"
          style={
            {
              gridColumn: `${i.layout.x + 1} / span ${i.layout.w}`,
              gridRow: `${i.layout.y + 1} / span ${i.layout.h}`,
              '--h': i.layout.h,
            } as CSSProperties
          }
        >
          <Visual {...i.visual} />
        </div>
      ))}
    </div>
  );
}
