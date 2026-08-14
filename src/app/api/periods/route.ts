import { prisma } from '@/lib/db';
import { getBoard } from '@/lib/service';
import { json, badRequest, readJson, requireAuth, parseDate, withBoard } from '../_lib/http';

/** GET /api/periods → períodos com status derivado e contagem de matérias. */
export async function GET(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const board = await getBoard(new Date());
  return json(board.periods);
}

/**
 * POST /api/periods → cria um semestre. `name` pode vir vazio: a interface cria o
 * registro e foca o título para você digitar, como no design.
 */
export async function POST(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const body = (await readJson<Record<string, unknown>>(req)) ?? {};

  const start = 'start' in body ? parseDate(body.start) : null;
  const end = 'end' in body ? parseDate(body.end) : null;
  if (start && end && end < start) return badRequest('fim antes do início');

  const maxOrder = await prisma.period.aggregate({ _max: { order: true } });
  const created = await prisma.period.create({
    data: {
      name: typeof body.name === 'string' ? body.name : '',
      start,
      end,
      order: (maxOrder._max.order ?? -1) + 1,
      slots: Number.isFinite(Number(body.slots)) ? Number(body.slots) : 2,
    },
  });
  return withBoard({ period: created }, 201);
}
