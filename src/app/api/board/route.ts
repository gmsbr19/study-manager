import { getBoard } from '@/lib/service';
import { json, requireAuth } from '../_lib/http';

/**
 * GET /api/board — tudo o que a página precisa, numa leitura só: filas por faixa,
 * seleção do dia, lista secundária (FRESH/FROZEN), ocultos por período, matérias,
 * períodos, provas e todos os tópicos. Ver a justificativa em service.ts.
 */
export async function GET(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  return json(await getBoard(new Date()));
}
