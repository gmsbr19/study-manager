import { prisma } from '@/lib/db';
import { getTopicDetail } from '@/lib/service';
import { json, notFound, badRequest, readJson, requireAuth, parseDate, withBoard } from '../../_lib/http';
import type { SelfRating } from '@/lib/difficulty';
import type { Tier } from '@/lib/policy';

/** GET /api/topics/:code → tópico + sessões + difficulty + calibration + QueueItem. */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const detail = await getTopicDetail(code, new Date());
  if (!detail) return notFound('tópico não encontrado');
  return json(detail);
}

const SELF_RATINGS: SelfRating[] = ['VERY_HARD', 'HARD', 'NORMAL', 'EASY', 'VERY_EASY'];
const TIERS: Tier[] = ['NUCLEO', 'PADRAO', 'OPCIONAL', 'CORTADO'];

/**
 * PATCH /api/topics/:code → ações de estado (frozen, keepStudying, active, longTerm),
 * dados (name, tier, selfRating, ammo, note, order) e vínculos (blockCode, parentCode).
 *
 * `code` é chave natural imutável (SPEC §7): nunca aceitar troca aqui.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const { code } = await params;
  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');

  const existing = await prisma.topic.findUnique({ where: { code } });
  if (!existing) return notFound('tópico não encontrado');

  const data: Record<string, unknown> = {};
  if ('frozen' in body) data.frozen = Boolean(body.frozen);
  if ('keepStudying' in body) data.keepStudying = Boolean(body.keepStudying);
  if ('active' in body) data.active = Boolean(body.active);
  if ('longTerm' in body) data.longTerm = Boolean(body.longTerm);
  if ('name' in body) data.name = String(body.name);
  if ('note' in body) data.note = body.note == null ? null : String(body.note);
  if ('order' in body) data.order = Number(body.order);
  if ('ammoEmbasamento' in body)
    data.ammoEmbasamento = body.ammoEmbasamento == null ? null : Number(body.ammoEmbasamento);
  if ('ammoAprofundamento' in body)
    data.ammoAprofundamento = body.ammoAprofundamento == null ? null : Number(body.ammoAprofundamento);
  if ('tier' in body) {
    if (!TIERS.includes(String(body.tier) as Tier)) return badRequest(`tier deve ser um de ${TIERS.join(', ')}`);
    data.tier = body.tier;
  }
  if ('selfRating' in body) {
    const sr = body.selfRating;
    if (sr === null) data.selfRating = null;
    else if (typeof sr === 'string' && SELF_RATINGS.includes(sr as SelfRating)) data.selfRating = sr;
    else return badRequest(`selfRating deve ser um de ${SELF_RATINGS.join(', ')} ou null`);
  }
  if ('examAt' in body) data.examAt = body.examAt === null ? null : parseDate(body.examAt);
  if ('blockCode' in body) {
    const block = await prisma.block.findUnique({ where: { code: String(body.blockCode) } });
    if (!block) return badRequest('matéria (blockCode) não encontrada');
    data.blockId = block.id;
  }
  if ('parentCode' in body) {
    if (body.parentCode === null) data.parentId = null;
    else {
      const parent = await prisma.topic.findUnique({ where: { code: String(body.parentCode) } });
      if (!parent) return badRequest('parentCode não encontrado');
      if (parent.id === existing.id) return badRequest('um tópico não pode ser subtópico de si mesmo');
      if (parent.parentId != null) return badRequest('subtópico de subtópico não é suportado');
      data.parentId = parent.id;
    }
  }

  if (Object.keys(data).length === 0) return badRequest('nada para atualizar');

  await prisma.topic.update({ where: { code }, data });
  return withBoard({ detail: await getTopicDetail(code, new Date()) });
}

/**
 * DELETE /api/topics/:code → deleção REAL (SPEC §7). Apagar tópico apaga as sessões e os
 * subtópicos em cascata, então exige confirmação explícita (?confirm=true). Sem ela, a
 * resposta devolve os números exatos, para o diálogo poder dizer o que vai acontecer.
 * O caminho normal é arquivar (PATCH active:false), que preserva o histórico.
 */
export async function DELETE(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const { code } = await params;
  const confirm = new URL(req.url).searchParams.get('confirm');

  const existing = await prisma.topic.findUnique({
    where: { code },
    include: { _count: { select: { sessions: true, children: true } }, children: true },
  });
  if (!existing) return notFound('tópico não encontrado');

  const childIds = existing.children.map((c) => c.id);
  const childSessions = childIds.length
    ? await prisma.session.count({ where: { topicId: { in: childIds } } })
    : 0;
  const sessionsDeleted = existing._count.sessions + childSessions;

  if (confirm !== 'true')
    return json(
      {
        error: 'confirmação necessária',
        sessionsDeleted,
        subtopicsDeleted: existing._count.children,
        hint:
          `apagar este tópico apaga ${sessionsDeleted} sessão(ões) e ${existing._count.children} subtópico(s) ` +
          `em cascata, com todo o histórico de score. Para tirar da fila sem perder nada use ` +
          `PATCH active:false. Para apagar mesmo assim, repita com ?confirm=true`,
      },
      400,
    );

  await prisma.topic.delete({ where: { code } });
  return withBoard({ deleted: code, sessionsDeleted, subtopicsDeleted: existing._count.children });
}
