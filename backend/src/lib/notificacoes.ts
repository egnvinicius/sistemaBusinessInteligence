import { query } from '../db/pool.js';

/* =========================================================
   Notificações dos usuários (sino no topo da tela):
   aprovações de painéis, resultados das aprovações e avisos.
   ========================================================= */

export interface NovaNotificacao {
  tipo: 'aprovacao' | 'aprovado' | 'reprovado' | 'aviso';
  titulo: string;
  mensagem?: string | null;
  /** Caminho dentro da ferramenta (ex.: /admin/aprovacoes) */
  link?: string | null;
  criadoPor?: number | null;
  /** markdown: a mensagem é mostrada formatada (avisos longos) */
  formato?: 'texto' | 'markdown';
}

export async function notificar(usuarioIds: number[], n: NovaNotificacao) {
  const ids = [...new Set(usuarioIds)];
  if (!ids.length) return 0;
  const { rowCount } = await query(
    `INSERT INTO notificacoes (usuario_id, tipo, titulo, mensagem, link, criado_por, formato)
     SELECT u.id, $2, $3, $4, $5, $6, $7 FROM usuarios u WHERE u.id = ANY($1::int[]) AND u.ativo`,
    [ids, n.tipo, n.titulo.slice(0, 160), n.mensagem?.slice(0, 20000) ?? null, n.link ?? null, n.criadoPor ?? null, n.formato ?? 'texto'],
  );
  return rowCount ?? 0;
}

/** Quem aprova painéis: Gestores e Desenvolvedores ativos (menos quem causou a notificação) */
export async function notificarAprovadores(n: NovaNotificacao, exceto?: number) {
  const { rows } = await query(`SELECT id FROM usuarios WHERE ativo AND perfil IN ('gestor', 'desenvolvedor') AND id <> $1`, [exceto ?? 0]);
  return notificar(
    rows.map((r) => r.id),
    n,
  );
}
