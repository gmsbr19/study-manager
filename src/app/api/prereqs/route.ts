import { prisma } from '@/lib/db';
import { json, badRequest, notFound, readJson, requireAuth, withBoard } from '../_lib/http';

/**
 * POST /api/prereqs → cria "dependent requer prerequisite" (por code).
 * Pouco usado na faculdade, essencial no GPE (§7).
 */
export async function POST(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');
  const dependentCode = body.dependentCode;
  const prerequisiteCode = body.prerequisiteCode;
  if (typeof dependentCode !== 'string' || typeof prerequisiteCode !== 'string')
    return badRequest('dependentCode e prerequisiteCode obrigatórios');
  if (dependentCode === prerequisiteCode) return badRequest('um tópico não pode requerer a si mesmo');

  const [dep, pre] = await Promise.all([
    prisma.topic.findUnique({ where: { code: dependentCode } }),
    prisma.topic.findUnique({ where: { code: prerequisiteCode } }),
  ]);
  if (!dep) return notFound(`tópico dependente não encontrado: ${dependentCode}`);
  if (!pre) return notFound(`tópico pré-requisito não encontrado: ${prerequisiteCode}`);

  const exists = await prisma.prereq.findUnique({
    where: { dependentId_prerequisiteId: { dependentId: dep.id, prerequisiteId: pre.id } },
  });
  if (exists) return badRequest('esse pré-requisito já existe');

  const prereq = await prisma.prereq.create({
    data: { dependentId: dep.id, prerequisiteId: pre.id },
  });
  return withBoard({ prereq }, 201);
}

/** DELETE /api/prereqs → remove o vínculo (mesmos codes no corpo). */
export async function DELETE(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');
  const dependentCode = body.dependentCode;
  const prerequisiteCode = body.prerequisiteCode;
  if (typeof dependentCode !== 'string' || typeof prerequisiteCode !== 'string')
    return badRequest('dependentCode e prerequisiteCode obrigatórios');

  const [dep, pre] = await Promise.all([
    prisma.topic.findUnique({ where: { code: dependentCode } }),
    prisma.topic.findUnique({ where: { code: prerequisiteCode } }),
  ]);
  if (!dep || !pre) return notFound('tópico não encontrado');

  await prisma.prereq.deleteMany({ where: { dependentId: dep.id, prerequisiteId: pre.id } });
  return withBoard({ removed: { dependentCode, prerequisiteCode } });
}
