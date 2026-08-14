import { prisma } from '@/lib/db';
import { json, badRequest, notFound, readJson, requireAuth, parseDate, withBoard } from '../_lib/http';
import type { Tier } from '@/lib/policy';
import type { SelfRating } from '@/lib/difficulty';

const TIERS: Tier[] = ['NUCLEO', 'PADRAO', 'OPCIONAL', 'CORTADO'];
const SELF_RATINGS: SelfRating[] = ['VERY_HARD', 'HARD', 'NORMAL', 'EASY', 'VERY_EASY'];

/** GET /api/topics → lista (opcional ?block=CODE ou ?parent=CODE). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const block = url.searchParams.get('block');
  const parent = url.searchParams.get('parent');
  const where: Record<string, unknown> = {};
  if (block) where.block = { code: block };
  if (parent) where.parent = { code: parent };
  const topics = await prisma.topic.findMany({
    where,
    include: { block: true },
    orderBy: [{ blockId: 'asc' }, { order: 'asc' }],
  });
  return json({ topics });
}

/**
 * POST /api/topics → cria um único tópico (o lote fica em /api/blocks/:code/topics).
 *
 * `blockCode` é obrigatório porque tópico sem matéria não teria faixa: é o período da
 * matéria que decide em que fila ele entra. Sem `code`, gera um a partir da matéria.
 */
export async function POST(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');
  if (typeof body.name !== 'string' || !body.name.trim()) return badRequest('name obrigatório');
  if (typeof body.blockCode !== 'string') return badRequest('blockCode obrigatório');

  const tier = (body.tier as string) ?? 'PADRAO';
  if (!TIERS.includes(tier as Tier)) return badRequest(`tier deve ser um de ${TIERS.join(', ')}`);
  if ('selfRating' in body && body.selfRating != null && !SELF_RATINGS.includes(body.selfRating as SelfRating))
    return badRequest('selfRating inválido');

  const block = await prisma.block.findUnique({ where: { code: body.blockCode } });
  if (!block) return notFound('matéria (blockCode) não encontrada');

  let parentId: number | null = null;
  if (body.parentCode != null) {
    const parent = await prisma.topic.findUnique({ where: { code: String(body.parentCode) } });
    if (!parent) return badRequest('parentCode não encontrado');
    if (parent.parentId != null) return badRequest('subtópico de subtópico não é suportado');
    parentId = parent.id;
  }

  const maxOrder = await prisma.topic.aggregate({
    where: { blockId: block.id, parentId },
    _max: { order: true },
  });
  const order = body.order != null ? Number(body.order) : (maxOrder._max.order ?? 0) + 1;

  let code = typeof body.code === 'string' && body.code.trim() ? body.code.trim() : '';
  if (code) {
    const clash = await prisma.topic.findUnique({ where: { code } });
    if (clash) return badRequest(`já existe tópico com o código ${code}`);
  } else {
    let n = order;
    // eslint-disable-next-line no-await-in-loop
    while (await prisma.topic.findUnique({ where: { code: `${block.code}-${n}` } })) n++;
    code = `${block.code}-${n}`;
  }

  const topic = await prisma.topic.create({
    data: {
      code,
      name: body.name.trim(),
      order,
      tier,
      blockId: block.id,
      parentId,
      note: typeof body.note === 'string' ? body.note : null,
      ammoEmbasamento: body.ammoEmbasamento != null ? Number(body.ammoEmbasamento) : null,
      ammoAprofundamento: body.ammoAprofundamento != null ? Number(body.ammoAprofundamento) : null,
      selfRating: body.selfRating != null ? String(body.selfRating) : null,
      active: body.active != null ? Boolean(body.active) : true,
      longTerm: Boolean(body.longTerm),
      examAt: parseDate(body.examAt),
    },
  });
  return withBoard({ topic }, 201);
}
