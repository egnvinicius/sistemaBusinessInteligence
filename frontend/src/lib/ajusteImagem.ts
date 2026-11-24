import { api } from '../api/client';
import { linhasParaProporcao } from '../components/paineis/GradeVisuais';

let lista: Promise<Map<string, { largura: number | null; altura: number | null }>> | null = null;

/** Tamanho original das imagens da biblioteca (lido uma vez por sessão da página) */
function tamanhos() {
  if (!lista) {
    lista = api
      .get('/imagens')
      .then((r) => new Map((r.data as any[]).map((i) => [i.chave as string, { largura: i.largura ?? null, altura: i.altura ?? null }])))
      .catch((e) => {
        lista = null;
        throw e;
      });
  }
  return lista;
}

/**
 * Altura (em linhas da grade) para o quadro de uma imagem ficar com a proporção dela,
 * mantendo a largura atual. null se a imagem não tem tamanho conhecido.
 */
export async function alturaParaImagem(v: { layout: { w: number }; config: Record<string, any> }, larguraGrade: number): Promise<number | null> {
  if (!v.config.imagem || !larguraGrade) return null;
  const t = (await tamanhos()).get(v.config.imagem);
  if (!t?.largura || !t.altura) return null;
  // Margens do quadro de imagem: 0,5rem sem título; com título, as do card mais o cabeçalho
  const titulo = !!v.config.mostrarTitulo;
  return linhasParaProporcao(v.layout.w, larguraGrade, t.altura / t.largura, titulo ? 32 : 16, titulo ? 58 : 16);
}
