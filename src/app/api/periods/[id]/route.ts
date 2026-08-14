import { prisma } from '@/lib/db';
import { json, badRequest, notFound, readJson, requireAuth, parseDate, withBoard } from '../../_lib/http';

/** PATCH /api/periods/:id → nome, início, fim, vagas. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return badRequest('id inválido');

  const existing = await prisma.period.findUnique({ where: { id } });
  if (!existing) return notFound('período não encontrado');

  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');

  const data: Record<string, unknown> = {};
  if ('name' in body) data.name = String(body.name);
  if ('order' in body) data.order = Number(body.order);
  if ('slots' in body) {
    const n = Number(body.slots);
    if (!Number.isInteger(n) || n < 0) return badRequest('slots inválido');
    data.slots = n;
  }
  if ('start' in body) data.start = body.start === null ? null : parseDate(body.start);
  if ('end' in body) data.end = body.end === null ? null : parseDate(body.end);

  const start = (data.start as Date | null) ?? existing.start;
  const end = (data.end as Date | null) ?? existing.end;
  if (start && end && end < start) return badRequest('fim antes do início');
  if (Object.keys(data).length === 0) return badRequest('nada para atualizar');

  const updated = await prisma.period.update({ where: { id }, data });
  return withBoard({ period: updated });
}

/**
 * DELETE /api/periods/:id → apagar um semestre NÃO apaga conteúdo: as matérias dele
 * voltam para "Base · permanente", com tópicos e histórico intactos. É a única exclusão
 * do app que não pede confirmação, porque não há o que perder.
 */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return badRequest('id inválido');

  const existing = await prisma.period.findUnique({
    where: { id },
    include: { _count: { select: { blocks: true } } },
  });
  if (!existing) return notFound('período não encontrado');

  await prisma.block.updateMany({ where: { periodId: id }, data: { periodId: null } });
  await prisma.period.delete({ where: { id } });
  return withBoard({ deleted: id, subjectsMovedToBase: existing._count.blocks });
}

/** GET /api/periods/:id */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return badRequest('id inválido');
  const p = await prisma.period.findUnique({ where: { id }, include: { blocks: true } });
  if (!p) return notFound('período não encontrado');
  return json(p);
}
