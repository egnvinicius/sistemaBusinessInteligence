import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

/* =========================================================
   Markdown simples e seguro para os avisos.

   Monta elementos React (nunca HTML cru), então nada do texto
   vira script. Aceita: títulos (#, ##, ###), **negrito**,
   *itálico*, `código`, blocos ``` , listas (- e 1.), citações (>),
   linha (---), tabelas simples (| a | b |) e links
   [texto](https://… ou /caminho-da-ferramenta).
   ========================================================= */

/** Link só para http(s), e-mail ou caminho da própria ferramenta */
function linkSeguro(url: string) {
  const u = url.trim();
  if (/^\/(?!\/)/.test(u)) return { interno: true, url: u };
  if (/^(https?:\/\/|mailto:)/i.test(u)) return { interno: false, url: u };
  return null;
}

/** Negrito, itálico, código, links e quebras dentro de uma linha */
function emLinha(texto: string, chave: string): ReactNode[] {
  const saida: ReactNode[] = [];
  // código | link | **negrito** | __negrito__ | *itálico* | _itálico_
  const re = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|(?<![\w])_([^_\s][^_]*)_(?![\w])/g;
  let ultimo = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(texto))) {
    if (m.index > ultimo) saida.push(texto.slice(ultimo, m.index));
    const k = `${chave}-${i++}`;
    if (m[1] !== undefined) saida.push(<code key={k}>{m[1]}</code>);
    else if (m[2] !== undefined) {
      const l = linkSeguro(m[3]);
      saida.push(
        !l ? (
          m[2]
        ) : l.interno ? (
          <Link key={k} to={l.url}>
            {emLinha(m[2], k)}
          </Link>
        ) : (
          <a key={k} href={l.url} target="_blank" rel="noopener noreferrer">
            {emLinha(m[2], k)}
          </a>
        ),
      );
    } else if (m[4] !== undefined || m[5] !== undefined) saida.push(<strong key={k}>{emLinha(m[4] ?? m[5], k)}</strong>);
    else saida.push(<em key={k}>{emLinha(m[6] ?? m[7], k)}</em>);
    ultimo = re.lastIndex;
  }
  if (ultimo < texto.length) saida.push(texto.slice(ultimo));
  return saida;
}

/** Junta as linhas de um parágrafo, com quebra onde a linha termina com dois espaços ou \ */
function paragrafo(linhas: string[], chave: string) {
  return linhas.map((l, i) => (
    <Fragment key={i}>
      {emLinha(l.replace(/(\s{2,}|\\)$/, ''), `${chave}-${i}`)}
      {i < linhas.length - 1 && (/(\s{2,}|\\)$/.test(l) ? <br /> : ' ')}
    </Fragment>
  ));
}

const celulas = (l: string) =>
  l
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

export function Markdown({ texto, className = 'markdown' }: { texto: string; className?: string }) {
  const linhas = texto.replace(/\r\n?/g, '\n').split('\n');
  const blocos: ReactNode[] = [];
  let i = 0;
  let n = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    const k = `b${n++}`;
    if (!l.trim()) {
      i++;
      continue;
    }
    // Bloco de código
    if (/^```/.test(l.trim())) {
      const corpo: string[] = [];
      i++;
      while (i < linhas.length && !/^```/.test(linhas[i].trim())) corpo.push(linhas[i++]);
      i++;
      blocos.push(
        <pre key={k}>
          <code>{corpo.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    // Títulos
    const t = /^(#{1,4})\s+(.*)$/.exec(l);
    if (t) {
      // # e ## viram o título maior (h3), ### h4, #### h5: ficam abaixo do título da janela
      const nivel = Math.max(3, t[1].length + 1);
      const Tag = `h${nivel}` as 'h3';
      blocos.push(<Tag key={k}>{emLinha(t[2], k)}</Tag>);
      i++;
      continue;
    }
    // Linha horizontal
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) {
      blocos.push(<hr key={k} />);
      i++;
      continue;
    }
    // Citação
    if (/^\s*>/.test(l)) {
      const corpo: string[] = [];
      while (i < linhas.length && /^\s*>/.test(linhas[i])) corpo.push(linhas[i++].replace(/^\s*>\s?/, ''));
      blocos.push(
        <blockquote key={k}>
          <Markdown texto={corpo.join('\n')} className="" />
        </blockquote>,
      );
      continue;
    }
    // Tabela: | a | b | seguida de | --- | --- |
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < linhas.length && /^\s*\|?\s*:?-{3,}/.test(linhas[i + 1])) {
      const cab = celulas(l);
      i += 2;
      const corpo: string[][] = [];
      while (i < linhas.length && /^\s*\|.*\|\s*$/.test(linhas[i])) corpo.push(celulas(linhas[i++]));
      blocos.push(
        <div key={k} className="table-responsive">
          <table className="table table-sm">
            <thead>
              <tr>
                {cab.map((c, j) => (
                  <th key={j}>{emLinha(c, `${k}h${j}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {corpo.map((r, ri) => (
                <tr key={ri}>
                  {r.map((c, j) => (
                    <td key={j}>{emLinha(c, `${k}r${ri}c${j}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    // Listas (- * + ou 1.)
    const marcador = /^\s*([-*+]|\d+[.)])\s+/;
    if (marcador.test(l)) {
      const ordenada = /^\s*\d/.test(l);
      const mesmoTipo = (x: string) => marcador.test(x) && /^\s*\d/.test(x) === ordenada;
      const itens: string[][] = [];
      while (i < linhas.length && (mesmoTipo(linhas[i]) || (/^\s{2,}\S/.test(linhas[i]) && !marcador.test(linhas[i]) && itens.length))) {
        if (marcador.test(linhas[i])) itens.push([linhas[i].replace(marcador, '')]);
        else itens[itens.length - 1].push(linhas[i].trim());
        i++;
      }
      const Tag = ordenada ? 'ol' : 'ul';
      blocos.push(
        <Tag key={k}>
          {itens.map((it, j) => (
            <li key={j}>{paragrafo(it, `${k}-${j}`)}</li>
          ))}
        </Tag>,
      );
      continue;
    }
    // Parágrafo
    const corpo: string[] = [];
    while (
      i < linhas.length &&
      linhas[i].trim() &&
      !/^(```|#{1,4}\s|\s*>|\s*([-*+]|\d+[.)])\s+)/.test(linhas[i]) &&
      !/^\s*([-*_])(\s*\1){2,}\s*$/.test(linhas[i])
    )
      corpo.push(linhas[i++]);
    if (!corpo.length) corpo.push(linhas[i++]);
    blocos.push(<p key={k}>{paragrafo(corpo, k)}</p>);
  }
  return className ? <div className={className}>{blocos}</div> : <>{blocos}</>;
}

/** Texto sem marcação, para a prévia curta na lista de notificações */
export function textoSimples(md: string) {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, '')
    .replace(/[|*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
