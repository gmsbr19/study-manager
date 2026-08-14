import { prisma } from '@/lib/db';
import { getBoard } from '@/lib/service';
import { json, badRequest, readJson, requireAuth, withBoard } from '../_lib/http';
import { COLORS, isColor } from '@/lib/colors';

/** GET /api/blocks → matérias com período, contagem de tópicos e próxima prova. */
export async function GET(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const board = await getBoard(new Date());
  return json(board.subjects);
}

/**
 * POST /api/blocks → cria uma matéria. Sem `code`, gera um livre (MAT1, MAT2…): a
 * interface cria o registro e deixa você digitar o código e o nome no painel, como no
 * design. `periodId` nulo = base permanente, sem prazo.
 */
export async function POST(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const body = (await readJson<Record<string, unknown>>(req)) ?? {};

  let code = typeof body.code === 'string' && body.code.trim() ? body.code.trim().toUpperCase() : '';
  if (code) {
    const clash = await prisma.block.findUnique({ where: { code } });
    if (clash) return badRequest(`já existe matéria com o código ${code}`);
  } else {
    const taken = new Set((await prisma.block.findMany({ select: { code: true } })).map((b) => b.code));
    let n = taken.size + 1;
    while (taken.has(`MAT${n}`)) n++;
    code = `MAT${n}`;
  }

  const color = typeof body.color === 'string' ? body.color : 'gray';
  if (!isColor(color)) return badRequest(`color deve ser um de ${COLORS.join(', ')}`);

  const periodId = body.periodId == null ? null : Number(body.periodId);
  if (periodId !== null) {
    const p = await prisma.period.findUnique({ where: { id: periodId } });
    if (!p) return badRequest('período não encontrado');
  }

  const maxOrder = await prisma.block.aggregate({ _max: { order: true } });
  const created = await prisma.block.create({
    data: {
      code,
      title: typeof body.title === 'string' ? body.title : '',
      order: (maxOrder._max.order ?? -1) + 1,
      color,
      periodId,
      coverUrl: typeof body.coverUrl === 'string' ? body.coverUrl : null,
      hours: body.hours == null ? null : Number(body.hours),
      note: typeof body.note === 'string' ? body.note : null,
    },
  });
  return withBoard({ subject: created }, 201);
}
