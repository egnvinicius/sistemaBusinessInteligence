import type { FastifyInstance } from 'fastify';
import { query } from '../db/pool.js';
import { autenticado } from '../lib/auth.js';

/**
 * "Sobre" do menu do usuário: nome, versão e data da versão.
 * Só leitura: os dados ficam na tabela sistema_sobre e mudam por SQL ou migração (migrations/020_sobre_sistema.sql).
 */
export async function rotasSobre(app: FastifyInstance) {
  app.get('/', { preHandler: autenticado }, async () => {
    const { rows } = await query(
      `SELECT nome, informacoes, versao, to_char(data_versao, 'YYYY-MM-DD') AS "dataVersao", creditos, descricao FROM sistema_sobre WHERE id = 1`,
    );
    return rows[0] ?? { nome: 'BI', informacoes: null, versao: '—', dataVersao: null, creditos: null, descricao: null };
  });
}
