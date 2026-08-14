import { prisma } from '@/lib/db';
import { badRequest, notFound, readJson, requireAuth, withBoard } from '../../../_lib/http';
import type { Tier } from '@/lib/policy';

const TIERS: Tier[] = ['NUCLEO', 'PADRAO', 'OPCIONAL', 'CORTADO'];

/**
 * POST /api/blocks/:code/topics — CRIAÇÃO EM LOTE.
 *
 * É o fluxo principal da gestão, não um extra: o programa de uma disciplina chega inteiro,
 * doze assuntos de uma vez, e um formulário de um-por-um transformaria isso em doze
 * formulários. Cola-se a lista, um tópico por linha. Cada linha pode ser:
 *   "CODE | Nome"   ou   "CODE\tNome"   → code explícito
 *   "Nome"                              → code auto: <MATÉRIA>-<n>
 *
 * `tier` e `ammo` default vêm do corpo e valem para todas as linhas. A ordem é a posição
 * na lista, continuando a partir do maior `order` já existente na matéria.
 *
 * Com `parentCode`, as linhas viram SUBTÓPICOS daquele tópico — o detalhamento de
 * conteúdo que a lista mostra como "↳ 3".
 */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const { code } = await params;

  const block = await prisma.block.findUnique({ where: { code } });
  if (!block) return notFound('matéria não encontrada');

  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');
  if (typeof body.text !== 'string' || !body.text.trim())
    return badRequest('campo `text` (multilinha, um tópico por linha) obrigatório');

  const defaultTier = (body.tier as string) ?? 'PADRAO';
  if (!TIERS.includes(defaultTier as Tier)) return badRequest(`tier deve ser um de ${TIERS.join(', ')}`);
  // ammo default: null = banco não rastreado (caso da faculdade). Pode vir no corpo.
  const defaultAmmoEmb = 'ammoEmbasamento' in body ? numOrNull(body.ammoEmbasamento) : null;
  const defaultAmmoApr = 'ammoAprofundamento' in body ? numOrNull(body.ammoAprofundamento) : null;

  let parentId: number | null = null;
  if (body.parentCode != null) {
    const parent = await prisma.topic.findUnique({ where: { code: String(body.parentCode) } });
    if (!parent) return badRequest('parentCode não encontrado');
    if (parent.blockId !== block.id) return badRequest('o tópico-pai é de outra matéria');
    if (parent.parentId != null) return badRequest('subtópico de subtópico não é suportado');
    parentId = parent.id;
  }

  const lines = body.text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return badRequest('nenhuma linha não-vazia');

  const maxOrder = await prisma.topic.aggregate({
    where: { blockId: block.id, parentId },
    _max: { order: true },
  });
  let order = (maxOrder._max.order ?? 0) + 1;

  const parsed: { code: string; name: string; order: number }[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const m = line.match(/^(.+?)\s*(?:\||\t)\s*(.+)$/);
    let tCode: string;
    let name: string;
    if (m) {
      tCode = m[1].trim();
      name = m[2].trim();
    } else {
      name = line;
      tCode = `${code}-${order}`;
    }
    if (seen.has(tCode)) return badRequest(`code duplicado na lista: ${tCode}`);
    seen.add(tCode);
    parsed.push({ code: tCode, name, order: order++ });
  }

  // rejeita se algum code já existe no banco (chave natural única)
  const clash = await prisma.topic.findFirst({ where: { code: { in: parsed.map((p) => p.code) } } });
  if (clash) return badRequest(`code já existente no banco: ${clash.code}`);

  const created = await prisma.$transaction(
    parsed.map((p) =>
      prisma.topic.create({
        data: {
          code: p.code,
          name: p.name,
          order: p.order,
          tier: defaultTier,
          blockId: block.id,
          parentId,
          ammoEmbasamento: defaultAmmoEmb,
          ammoAprofundamento: defaultAmmoApr,
        },
      }),
    ),
  );

  return withBoard({ created: created.length, topics: created }, 201);
}

const numOrNull = (v: unknown) => (v == null ? null : Number(v));
