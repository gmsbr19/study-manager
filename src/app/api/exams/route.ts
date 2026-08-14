import { prisma } from '@/lib/db';
import { getBoard } from '@/lib/service';
import { json, badRequest, notFound, readJson, requireAuth, parseDate, withBoard } from '../_lib/http';

/** GET /api/exams → provas, com os tópicos que cada uma cobre. */
export async function GET(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const board = await getBoard(new Date());
  return json(board.exams);
}

/**
 * POST /api/exams → cria uma prova numa matéria.
 *
 * `topicCodes` vazio significa "cobre TODOS os tópicos da matéria" — que é o caso normal
 * e evita marcar doze chips para uma P1 comum. A lista só existe para a prova parcial.
 */
export async function POST(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');
  if (typeof body.blockCode !== 'string') return badRequest('blockCode obrigatório');
  const date = parseDate(body.date);
  if (!date) return badRequest('date obrigatória (ISO ou YYYY-MM-DD)');

  const block = await prisma.block.findUnique({ where: { code: body.blockCode }, include: { exams: true } });
  if (!block) return notFound('matéria (blockCode) não encontrada');

  const topicCodes = Array.isArray(body.topicCodes) ? body.topicCodes.map(String) : [];
  const topics = topicCodes.length
    ? await prisma.topic.findMany({ where: { code: { in: topicCodes } } })
    : [];
  if (topics.length !== topicCodes.length) {
    const found = new Set(topics.map((t) => t.code));
    return badRequest(`tópicos não encontrados: ${topicCodes.filter((c) => !found.has(c)).join(', ')}`);
  }
  const alheio = topics.find((t) => t.blockId !== block.id);
  if (alheio) return badRequest(`o tópico ${alheio.code} não é desta matéria`);

  const exam = await prisma.exam.create({
    data: {
      label: typeof body.label === 'string' && body.label.trim() ? body.label.trim() : `P${block.exams.length + 1}`,
      date,
      weight: body.weight != null ? Number(body.weight) : 1,
      blockId: block.id,
      topics: { create: topics.map((t) => ({ topicId: t.id })) },
    },
    include: { topics: true },
  });
  return withBoard({ exam }, 201);
}
