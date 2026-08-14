import { prisma } from '@/lib/db';
import { json, badRequest, notFound, readJson, requireAuth, parseDate, withBoard } from '../../_lib/http';

/** GET /api/exams/:id */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return badRequest('id inválido');
  const exam = await prisma.exam.findUnique({
    where: { id },
    include: { block: true, topics: { include: { topic: true } } },
  });
  if (!exam) return notFound('prova não encontrada');
  return json(exam);
}

/**
 * PATCH /api/exams/:id → rótulo, data, peso e cobertura.
 * `topicCodes` substitui a lista inteira; lista vazia volta a significar "cobre tudo".
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return badRequest('id inválido');

  const existing = await prisma.exam.findUnique({ where: { id } });
  if (!existing) return notFound('prova não encontrada');

  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');

  const data: Record<string, unknown> = {};
  if ('label' in body) data.label = String(body.label);
  if ('weight' in body) data.weight = Number(body.weight);
  if ('date' in body) {
    const d = parseDate(body.date);
    if (!d) return badRequest('date inválida');
    data.date = d;
  }

  if ('topicCodes' in body) {
    const codes = Array.isArray(body.topicCodes) ? body.topicCodes.map(String) : [];
    const topics = codes.length ? await prisma.topic.findMany({ where: { code: { in: codes } } }) : [];
    if (topics.length !== codes.length) {
      const found = new Set(topics.map((t) => t.code));
      return badRequest(`tópicos não encontrados: ${codes.filter((c) => !found.has(c)).join(', ')}`);
    }
    const alheio = topics.find((t) => t.blockId !== existing.blockId);
    if (alheio) return badRequest(`o tópico ${alheio.code} não é da matéria desta prova`);
    await prisma.examTopic.deleteMany({ where: { examId: id } });
    if (topics.length)
      await prisma.examTopic.createMany({ data: topics.map((t) => ({ examId: id, topicId: t.id })) });
  }

  const exam = Object.keys(data).length
    ? await prisma.exam.update({ where: { id }, data, include: { topics: true } })
    : await prisma.exam.findUnique({ where: { id }, include: { topics: true } });
  return withBoard({ exam });
}

/**
 * DELETE /api/exams/:id → apagar uma prova não apaga conteúdo nenhum: só some a data e o
 * boost de urgência que ela dava. Sem confirmação, porque não há histórico em jogo.
 */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return badRequest('id inválido');
  const existing = await prisma.exam.findUnique({ where: { id } });
  if (!existing) return notFound('prova não encontrada');
  await prisma.exam.delete({ where: { id } });
  return withBoard({ deleted: id });
}
