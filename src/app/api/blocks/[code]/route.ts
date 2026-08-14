import { prisma } from '@/lib/db';
import { json, badRequest, notFound, readJson, requireAuth, withBoard } from '../../_lib/http';
import { COLORS, isColor } from '@/lib/colors';

/** GET /api/blocks/:code → matéria com tópicos e provas. */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const b = await prisma.block.findUnique({
    where: { code },
    include: { period: true, topics: { orderBy: { order: 'asc' } }, exams: { include: { topics: true } } },
  });
  if (!b) return notFound('matéria não encontrada');
  return json(b);
}

/**
 * PATCH /api/blocks/:code → código, nome, cor, período, capa, carga horária, ordem.
 *
 * Mudar o período move a matéria de faixa: para um semestre atual ela entra na fila do
 * semestre; para "sem período" ela vira base permanente. Nada é copiado — a faixa é
 * derivada na leitura seguinte.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const { code } = await params;

  const existing = await prisma.block.findUnique({ where: { code } });
  if (!existing) return notFound('matéria não encontrada');

  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');

  const data: Record<string, unknown> = {};
  if ('code' in body) {
    const next = String(body.code).trim().toUpperCase();
    if (!next) return badRequest('código não pode ficar vazio');
    if (next !== code) {
      const clash = await prisma.block.findUnique({ where: { code: next } });
      if (clash) return badRequest(`já existe matéria com o código ${next}`);
      data.code = next;
    }
  }
  if ('title' in body) data.title = String(body.title);
  if ('color' in body) {
    if (!isColor(body.color)) return badRequest(`color deve ser um de ${COLORS.join(', ')}`);
    data.color = body.color;
  }
  if ('periodId' in body) {
    if (body.periodId === null) data.periodId = null;
    else {
      const pid = Number(body.periodId);
      const p = await prisma.period.findUnique({ where: { id: pid } });
      if (!p) return badRequest('período não encontrado');
      data.periodId = pid;
    }
  }
  if ('coverUrl' in body) data.coverUrl = body.coverUrl == null ? null : String(body.coverUrl);
  if ('hours' in body) data.hours = body.hours == null ? null : Number(body.hours);
  if ('note' in body) data.note = body.note == null ? null : String(body.note);
  if ('gate' in body) data.gate = body.gate == null ? null : String(body.gate);
  if ('order' in body) data.order = Number(body.order);
  if (Object.keys(data).length === 0) return badRequest('nada para atualizar');

  const updated = await prisma.block.update({ where: { code }, data });
  return withBoard({ subject: updated });
}

/**
 * DELETE /api/blocks/:code → destrutivo de verdade, e por isso exige ?confirm=true.
 *
 * Apagar a matéria apaga os tópicos dela E o histórico de sessões deles, em cascata.
 * A resposta sem confirmação devolve os números exatos para o diálogo poder mostrá-los:
 * "tem certeza?" genérico não é aviso, é ruído.
 */
export async function DELETE(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const { code } = await params;
  const confirm = new URL(req.url).searchParams.get('confirm');

  const existing = await prisma.block.findUnique({ where: { code }, include: { topics: true } });
  if (!existing) return notFound('matéria não encontrada');

  const topicIds = existing.topics.map((t) => t.id);
  const sessions = topicIds.length
    ? await prisma.session.count({ where: { topicId: { in: topicIds } } })
    : 0;

  if (confirm !== 'true')
    return json(
      {
        error: 'confirmação necessária',
        topicsDeleted: topicIds.length,
        sessionsDeleted: sessions,
        hint:
          `apagar a matéria apaga ${topicIds.length} tópico(s) e ${sessions} sessão(ões) em cascata. ` +
          `Para tirar da fila sem perder histórico, mova os tópicos para outra matéria ou marque-os inativos. ` +
          `Para apagar mesmo assim, repita com ?confirm=true`,
      },
      400,
    );

  await prisma.block.delete({ where: { code } });
  return withBoard({ deleted: code, topicsDeleted: topicIds.length, sessionsDeleted: sessions });
}
