import { prisma } from '@/lib/db';
import { json, badRequest, readJson, requireAuth, withBoard } from '../_lib/http';

/** Chaves aceitas. Lista fechada de propósito: configuração aqui é exceção, não recurso. */
const KEYS = ['pageTitle'] as const;

/** GET /api/settings */
export async function GET(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const rows = await prisma.setting.findMany();
  return json(Object.fromEntries(rows.map((r) => [r.key, r.value])));
}

/** PATCH /api/settings → { pageTitle } */
export async function PATCH(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');

  const entries = Object.entries(body).filter(([k]) => (KEYS as readonly string[]).includes(k));
  if (entries.length === 0) return badRequest(`nada para atualizar (chaves: ${KEYS.join(', ')})`);

  await prisma.$transaction(
    entries.map(([key, value]) =>
      prisma.setting.upsert({
        where: { key },
        create: { key, value: String(value) },
        update: { value: String(value) },
      }),
    ),
  );
  return withBoard({ updated: entries.map(([k]) => k) });
}
