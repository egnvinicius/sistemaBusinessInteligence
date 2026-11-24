/**
 * Formato por coluna: uma opção pronta (pelo id) ou um padrão personalizado, gravado como
 * "fmt:<padrão>". O padrão segue o FORMAT do SQL Server / .NET: datas (dd/MM/yyyy, MMM/yy…),
 * números (N2, C0, P1, #,##0.00, 0000…). Tudo roda na tela: nada vai para o banco.
 */

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

export interface FormatoPronto {
  id: string;
  nome: string;
  /** Padrão equivalente (datas e números) ou uma transformação de texto */
  padrao?: string;
  texto?: (s: string) => string;
}

const soDigitos = (s: string) => s.replace(/\D/g, '');
const mascara = (s: string, tam: number, m: string) => {
  const d = soDigitos(s).padStart(tam, '0');
  if (d.length !== tam) return s;
  let i = 0;
  return m.replace(/#/g, () => d[i++]);
};

const PRONTOS: FormatoPronto[] = [
  { id: 'ano', nome: 'Ano (2026)', padrao: 'yyyy' },
  { id: 'cnpj', nome: 'CNPJ (00.000.000/0000-00)', texto: (s) => mascara(s, 14, '##.###.###/####-##') },
  { id: 'cpf', nome: 'CPF (000.000.000-00)', texto: (s) => mascara(s, 11, '###.###.###-##') },
  { id: 'data', nome: 'Data (23/11/2026)', padrao: 'dd/MM/yyyy' },
  { id: 'data_curta', nome: 'Data curta (23/11/26)', padrao: 'dd/MM/yy' },
  { id: 'data_hora', nome: 'Data e hora (23/11/2026 18:30)', padrao: 'dd/MM/yyyy HH:mm' },
  { id: 'decimal1', nome: 'Decimal com 1 casa (1.234,5)', padrao: '#,##0.0' },
  { id: 'decimal2', nome: 'Decimal com 2 casas (1.234,56)', padrao: '#,##0.00' },
  { id: 'hora', nome: 'Hora (18:30)', padrao: 'HH:mm' },
  { id: 'inteiro', nome: 'Inteiro (1.235)', padrao: '#,##0' },
  { id: 'maiusculas', nome: 'Maiúsculas (TEXTO)', texto: (s) => s.toLocaleUpperCase('pt-BR') },
  { id: 'mes_ano', nome: 'Mês/ano (11/2026)', padrao: 'MM/yyyy' },
  { id: 'mes_ano_nome', nome: 'Mês/ano abreviado (nov/2026)', padrao: 'MMM/yyyy' },
  { id: 'mes_nome', nome: 'Mês por extenso (novembro)', padrao: 'MMMM' },
  { id: 'minusculas', nome: 'Minúsculas (texto)', texto: (s) => s.toLocaleLowerCase('pt-BR') },
  { id: 'moeda', nome: 'Moeda (R$ 1.234,56)', padrao: 'C2' },
  { id: 'moeda_inteira', nome: 'Moeda sem centavos (R$ 1.235)', padrao: 'C0' },
  { id: 'compacto', nome: 'Número compacto (1,2 mi)' },
  { id: 'sem_milhar', nome: 'Número sem separador de milhar (1234,5)', padrao: '0.##' },
  { id: 'percentual', nome: 'Percentual (12,3%)', padrao: '0.0"%"' },
  { id: 'percentual_fracao', nome: 'Percentual de fração (0,123 → 12,3%)', padrao: 'P1' },
  {
    id: 'primeira_maiuscula',
    nome: 'Primeira letra maiúscula (Texto)',
    texto: (s) => s.toLocaleLowerCase('pt-BR').replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('pt-BR')),
  },
];

const colecao = new Intl.Collator('pt-BR', { sensitivity: 'base' });
/** Opções prontas em ordem alfabética */
export const FORMATOS_PRONTOS = [...PRONTOS].sort((a, b) => colecao.compare(a.nome, b.nome));
export const PREFIXO_PERSONALIZADO = 'fmt:';

/**
 * Lê o que a pessoa digitou: aceita FORMAT([coluna], 'MM/yyyy'), FORMAT(coluna, "MM/yyyy"),
 * 'MM/yyyy' ou só MM/yyyy. Devolve o padrão, ou null se vazio.
 */
export function lerPadrao(entrada: string): string | null {
  let s = entrada.trim();
  const m = /^format\s*\(\s*(?:\[[^\]]*\]|"[^"]*"|[\w.]+)\s*[,;]\s*(['"])([\s\S]*?)\1\s*(?:[,;]\s*['"][^'"]*['"]\s*)?\)$/i.exec(s);
  if (m) s = m[2];
  else if (/^(['"]).*\1$/.test(s)) s = s.slice(1, -1);
  return s ? s.slice(0, 100) : null;
}

/* ---------- Leitura do valor ---------- */

function comoData(v: unknown): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, m[3] ? +m[3] : 1, m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
  m = /^(\d{4})(\d{2})(\d{2})?$/.exec(s); // AAAAMM ou AAAAMMDD (ex.: anomes_referente)
  if (m && +m[2] >= 1 && +m[2] <= 12) return new Date(+m[1], +m[2] - 1, m[3] ? +m[3] : 1);
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (m) return new Date(2000, 0, 1, +m[1], +m[2], m[3] ? +m[3] : 0);
  return null;
}

function comoNumero(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v ?? '').trim();
  if (!s) return null;
  // "1.234,56" (pt-BR) ou "1234.56"
  const t = /,\d+$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/* ---------- Datas ---------- */

const ehPadraoData = (p: string) => {
  const semLiterais = p.replace(/'[^']*'|"[^"]*"|\\./g, '');
  return /[yMdHhms]/.test(semLiterais) && !/[0#]/.test(semLiterais);
};

function formatarData(d: Date, p: string) {
  const dois = (n: number) => String(n).padStart(2, '0');
  let saida = '';
  for (let i = 0; i < p.length; ) {
    const ch = p[i];
    if (ch === "'" || ch === '"') {
      const fim = p.indexOf(ch, i + 1);
      saida += p.slice(i + 1, fim < 0 ? undefined : fim);
      i = fim < 0 ? p.length : fim + 1;
      continue;
    }
    if (ch === '\\') {
      saida += p[i + 1] ?? '';
      i += 2;
      continue;
    }
    let n = 1;
    while (p[i + n] === ch) n++;
    const h12 = d.getHours() % 12 || 12;
    switch (ch) {
      case 'y':
        saida += n <= 2 ? dois(d.getFullYear() % 100) : String(d.getFullYear()).padStart(n, '0');
        break;
      case 'M':
        saida += n === 1 ? d.getMonth() + 1 : n === 2 ? dois(d.getMonth() + 1) : n === 3 ? MESES[d.getMonth()].slice(0, 3) : MESES[d.getMonth()];
        break;
      case 'd':
        saida += n === 1 ? d.getDate() : n === 2 ? dois(d.getDate()) : n === 3 ? DIAS[d.getDay()].slice(0, 3) : DIAS[d.getDay()];
        break;
      case 'H':
        saida += n === 1 ? d.getHours() : dois(d.getHours());
        break;
      case 'h':
        saida += n === 1 ? h12 : dois(h12);
        break;
      case 'm':
        saida += n === 1 ? d.getMinutes() : dois(d.getMinutes());
        break;
      case 's':
        saida += n === 1 ? d.getSeconds() : dois(d.getSeconds());
        break;
      case 't':
        saida += d.getHours() < 12 ? (n === 1 ? 'A' : 'AM') : n === 1 ? 'P' : 'PM';
        break;
      default:
        saida += ch.repeat(n);
    }
    i += n;
  }
  return saida;
}

/* ---------- Números ---------- */

function numeroPadrao(x: number, p: string): string | null {
  const m = /^([NnCcPpDdFf])(\d{0,2})$/.exec(p);
  if (!m) return null;
  const casas = m[2] === '' ? null : Number(m[2]);
  switch (m[1].toUpperCase()) {
    case 'N':
      return x.toLocaleString('pt-BR', { minimumFractionDigits: casas ?? 2, maximumFractionDigits: casas ?? 2 });
    case 'F':
      return x.toLocaleString('pt-BR', { minimumFractionDigits: casas ?? 2, maximumFractionDigits: casas ?? 2, useGrouping: false });
    case 'C':
      return x.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas ?? 2, maximumFractionDigits: casas ?? 2 });
    case 'P':
      return `${(x * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas ?? 2, maximumFractionDigits: casas ?? 2 })}%`;
    default: {
      // D: inteiro com zeros à esquerda
      const s = String(Math.abs(Math.round(x))).padStart(casas ?? 0, '0');
      return x < 0 ? `-${s}` : s;
    }
  }
}

function numeroPersonalizado(x: number, padrao: string): string {
  // Seções: positivo;negativo;zero
  const secoes = padrao.split(/;(?=(?:[^'"]*['"][^'"]*['"])*[^'"]*$)/);
  let p = secoes[0];
  let valor = x;
  if (x < 0 && secoes[1]) {
    p = secoes[1];
    valor = -x;
  } else if (x === 0 && secoes[2]) p = secoes[2];

  // Separa o trecho numérico (0 # , .) dos textos em volta
  const partes: { lit: boolean; s: string }[] = [];
  for (let i = 0; i < p.length; ) {
    const ch = p[i];
    if (ch === "'" || ch === '"') {
      const fim = p.indexOf(ch, i + 1);
      partes.push({ lit: true, s: p.slice(i + 1, fim < 0 ? undefined : fim) });
      i = fim < 0 ? p.length : fim + 1;
    } else if (ch === '\\') {
      partes.push({ lit: true, s: p[i + 1] ?? '' });
      i += 2;
    } else {
      partes.push({ lit: !/[0#,.%]/.test(ch), s: ch });
      i++;
    }
  }
  const mascara = partes.filter((x) => !x.lit && x.s !== '%').map((x) => x.s).join('');
  if (partes.some((x) => !x.lit && x.s === '%')) valor *= 100;
  const [inteira = '', fracao = ''] = mascara.split('.');
  const minFr = (fracao.match(/0/g) ?? []).length;
  const maxFr = minFr + (fracao.match(/#/g) ?? []).length;
  // Vírgulas no fim da parte inteira dividem por mil (como no .NET: "#,##0," = milhares)
  const semDivisao = inteira.replace(/,+$/, '');
  const divisoes = semDivisao.length ? inteira.length - semDivisao.length : 0;
  valor /= 1000 ** divisoes;
  const agrupa = semDivisao.includes(',');
  const minInt = (semDivisao.match(/0/g) ?? []).length;
  const [ip, fp] = Math.abs(valor).toFixed(maxFr).split('.');
  let fr = (fp ?? '').replace(/0+$/, '');
  if (fr.length < minFr) fr = fr.padEnd(minFr, '0');
  let int = ip === '0' && minInt === 0 ? '' : ip.padStart(minInt, '0');
  if (agrupa) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const txt = fr ? `${int},${fr}` : int || '0';
  const sinal = valor < 0 && Number(txt.replace(/\./g, '').replace(',', '.')) !== 0 ? '-' : '';
  // Monta: texto antes + número + texto depois (o número fica onde estava a primeira máscara)
  let saida = '';
  let pos = false;
  for (const x of partes) {
    if (x.lit) saida += x.s;
    else if (x.s === '%') saida += '%';
    else if (!pos) {
      saida += sinal + txt;
      pos = true;
    }
  }
  return saida;
}

const compacto = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumSignificantDigits: 3 });

/* ---------- Aplicação ---------- */

/**
 * Formata um valor com o formato da coluna. Devolve null quando a coluna não tem formato
 * próprio (vale o do visual) ou quando o valor não combina com o formato (vale o texto original).
 */
export function aplicarFormato(v: unknown, formato: string | null | undefined): string | null {
  if (!formato || v === null || v === undefined || v === '') return null;
  const pronto = PRONTOS.find((x) => x.id === formato);
  if (pronto?.texto) return pronto.texto(String(v));
  if (pronto?.id === 'compacto') {
    const n = comoNumero(v);
    return n === null ? null : compacto.format(n);
  }
  const padrao = pronto?.padrao ?? (formato.startsWith(PREFIXO_PERSONALIZADO) ? formato.slice(PREFIXO_PERSONALIZADO.length) : null);
  if (!padrao) return null;
  try {
    if (ehPadraoData(padrao)) {
      const d = comoData(v);
      return d ? formatarData(d, padrao) : null;
    }
    const n = comoNumero(v);
    if (n === null) return null;
    return numeroPadrao(n, padrao) ?? numeroPersonalizado(n, padrao);
  } catch {
    return null;
  }
}

/** Nome do formato para mostrar (lista e resumo) */
export const nomeDoFormato = (f: string | null | undefined) =>
  !f ? 'Padrão do visual' : f.startsWith(PREFIXO_PERSONALIZADO) ? `Personalizado: ${f.slice(PREFIXO_PERSONALIZADO.length)}` : (PRONTOS.find((x) => x.id === f)?.nome ?? f);
