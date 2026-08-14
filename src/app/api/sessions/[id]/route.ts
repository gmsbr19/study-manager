import { prisma } from '@/lib/db';
import { evaluateTopic } from '@/lib/service';
import { parseAssistedRefs } from '@/lib/data';
import { json, badRequest, notFound, readJson, requireAuth, parseDate, withBoard } from '../../_lib/http';
import type { SessionKind, Stage } from '@/lib/policy';

const KINDS: SessionKind[] = ['COLLECT', 'CONNECT', 'CHALLENGE'];
const STAGES: Stage[] = ['CO', 'CN', 'CH1', 'CH2', 'RETRY', 'REVIEW', 'RELEARN'];

/** GET /api/sessions/:id */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return badRequest('id inválido');
  const s = await prisma.session.findUnique({ where: { id }, include: { topic: true } });
  if (!s) return notFound('sessão não encontrada');
  return json(s);
}

/**
 * PATCH /api/sessions/:id → correção de erro de digitação. Digitar 8 em vez de 18 acertos
 * às 23h acontece, e contamina o score por meses. Recalcula tudo de graça porque nada
 * é cacheado — a fila muda na mesma resposta.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return badRequest('id inválido');

  const existing = await prisma.session.findUnique({ where: { id }, include: { topic: true } });
  if (!existing) return notFound('sessão não encontrada');

  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');

  const data: Record<string, unknown> = {};
  if ('kind' in body) {
    if (!KINDS.includes(body.kind as SessionKind)) return badRequest(`kind deve ser um de ${KINDS.join(', ')}`);
    data.kind = body.kind;
  }
  if ('stage' in body) {
    if (!STAGES.includes(body.stage as Stage)) return badRequest('stage inválido');
    data.stage = body.stage;
  }
  if ('questionsTotal' in body) {
    const n = Number(body.questionsTotal);
    if (!Number.isFinite(n) || n < 0) return badRequest('questionsTotal inválido');
    data.questionsTotal = n;
  }
  if ('questionsCorrect' in body) {
    const n = Number(body.questionsCorrect);
    if (!Number.isFinite(n) || n < 0) return badRequest('questionsCorrect inválido');
    data.questionsCorrect = n;
  }
  if ('questionsAssisted' in body) {
    if (body.questionsAssisted == null) {
      data.questionsAssisted = null;
    } else {
      const n = Number(body.questionsAssisted);
      if (!Number.isFinite(n) || n < 0) return badRequest('questionsAssisted inválido');
      data.questionsAssisted = n;
    }
  }
  if ('questionRefs' in body) {
    data.questionRefs = JSON.stringify(Array.isArray(body.questionRefs) ? body.questionRefs.map(String) : []);
  }
  if ('assistedRefs' in body) {
    data.assistedRefs = JSON.stringify(parseAssistedRefs(JSON.stringify(body.assistedRefs ?? [])));
  }
  if ('predictedAccuracy' in body) {
    data.predictedAccuracy =
      body.predictedAccuracy == null ? null : Math.min(1, Math.max(0, Number(body.predictedAccuracy)));
  }
  if ('note' in body) data.note = body.note == null ? null : String(body.note);
  if ('occurredAt' in body) {
    const d = parseDate(body.occurredAt);
    if (!d) return badRequest('occurredAt inválido');
    data.occurredAt = d;
  }
  if (Object.keys(data).length === 0) return badRequest('nada para atualizar');

  // valida coerência total ≥ correct ≥ assisted após merge. `??` não serve para assisted:
  // null é um valor deliberado ("não informado"), não ausência de chave.
  const total = (data.questionsTotal as number) ?? existing.questionsTotal;
  const correct = (data.questionsCorrect as number) ?? existing.questionsCorrect;
  const assisted = 'questionsAssisted' in data
    ? (data.questionsAssisted as number | null)
    : existing.questionsAssisted;
  if (correct > total) return badRequest('questionsCorrect não pode exceder questionsTotal');
  if (assisted !== null && assisted > correct)
    return badRequest('questionsAssisted não pode exceder questionsCorrect');

  const updated = await prisma.session.update({ where: { id }, data });
  const queueItem = await evaluateTopic(existing.topic.code, new Date());
  return withBoard({ session: updated, queueItem });
}

/** DELETE /api/sessions/:id → apaga a sessão e recalcula o tópico na mesma resposta. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return badRequest('id inválido');

  const existing = await prisma.session.findUnique({ where: { id }, include: { topic: true } });
  if (!existing) return notFound('sessão não encontrada');

  await prisma.session.delete({ where: { id } });
  const queueItem = await evaluateTopic(existing.topic.code, new Date());
  return withBoard({ deleted: id, queueItem });
}
