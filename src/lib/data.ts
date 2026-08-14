/**
 * CAMADA DE DADOS — a ponte entre o Prisma e o motor puro (`score.ts`).
 *
 * O motor não sabe nada de banco: recebe `TopicInput[]` + `TrackConfig[]` e devolve filas.
 * Aqui vivem os três trabalhos não triviais:
 *
 *  1. resolver `unmetPrereqs` e `blocking` a partir das relações, usando `isClosed()`;
 *  2. decidir em QUE FAIXA cada tópico entra — derivado do período da matéria, não guardado;
 *  3. derivar `examAt` das provas que cobrem o tópico.
 *
 * Nada é cacheado — cada leitura reconstrói tudo. Com ~130 tópicos é sub-milissegundo,
 * e é o que garante que editar uma sessão recalcule a fila de graça.
 */

import { prisma } from './db';
import {
  isClosed,
  type TopicInput,
  type SessionInput,
  type TrackConfig,
  type AssistedRef,
} from './score';
import { ASSISTED_REASONS, type Tier, type SessionKind, type AssistedReason } from './policy';
import type { SelfRating } from './difficulty';

// ============================================================
// PERÍODOS E FAIXAS
// ============================================================

export type PeriodStatus = 'future' | 'active' | 'ended';

/** Código da faixa permanente — matérias sem período (a base, sem prazo). */
export const BASE_LANE = 'BASE';
export const BASE_LANE_NAME = 'Base · permanente';
/** Cada período ativo vira uma faixa própria. */
export const laneOfPeriod = (periodId: number) => `P${periodId}`;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * Status do semestre, por dia inteiro (não por hora): o dia da prova ainda é "atual".
 * Sem início definido, já começou; sem fim definido, não acaba.
 */
export function periodStatus(
  period: { start: Date | null; end: Date | null },
  now: Date,
): PeriodStatus {
  const t = startOfDay(now).getTime();
  if (period.start && t < startOfDay(period.start).getTime()) return 'future';
  if (period.end && t > startOfDay(period.end).getTime()) return 'ended';
  return 'active';
}

/** Por que um tópico não está em nenhuma faixa. Existe para a interface poder DIZER. */
export type HiddenReason = 'ENDED_PERIOD' | 'FUTURE_PERIOD';

export interface LaneAssignment {
  lane: string | null;
  hiddenReason: HiddenReason | null;
}

/**
 * NÚCLEO PURO da decisão de faixa — sem Prisma, testável direto (ver data.test.ts).
 *
 * É aqui que mora o anti-atropelamento, agora expresso pelo período:
 *
 *   sem período          → Base (FRONTIER, sem prazo)
 *   semestre atual       → faixa do semestre (OPEN, ordem do professor)
 *   semestre encerrado   → fora da fila, A MENOS que o tópico seja "longo prazo",
 *                          e aí ele migra para a Base — vira ferramenta permanente
 *   semestre futuro      → fora da fila até o semestre começar
 */
export function assignLane(topic: {
  periodId: number | null;
  periodStatus: PeriodStatus | null;
  longTerm: boolean;
}): LaneAssignment {
  if (topic.periodId === null || topic.periodStatus === null) {
    return { lane: BASE_LANE, hiddenReason: null };
  }
  if (topic.periodStatus === 'active') {
    return { lane: laneOfPeriod(topic.periodId), hiddenReason: null };
  }
  if (topic.periodStatus === 'ended') {
    return topic.longTerm
      ? { lane: BASE_LANE, hiddenReason: null }
      : { lane: null, hiddenReason: 'ENDED_PERIOD' };
  }
  return { lane: null, hiddenReason: 'FUTURE_PERIOD' };
}

// ============================================================
// PRÉ-REQUISITOS E BLOQUEIO
// ============================================================

/**
 * NÚCLEO PURO da resolução de relações — sem Prisma, testável direto (ver data.test.ts).
 *
 * Dado o conjunto de TopicInputs (já com blockCode) e as arestas de pré-requisito por code,
 * calcula, para cada tópico, `unmetPrereqs` e `blocking`, usando `isClosed()` do motor.
 *
 *  - unmetPrereqs: códigos dos pré-requisitos cujo tópico-origem ainda NÃO fechou.
 *  - blocking: o tópico está ativo, não é CORTADO, ainda não fechou, e pertence a um bloco
 *    que continua aberto (tem ≥1 tópico ativo não-fechado) — logo, ele segura o bloco.
 */
export function deriveRelations(
  inputs: TopicInput[],
  prereqEdges: { dependent: string; prerequisite: string }[],
): Map<string, { unmetPrereqs: string[]; blocking: boolean }> {
  const byCode = new Map<string, TopicInput>();
  for (const t of inputs) byCode.set(t.code, t);

  const closedCache = new Map<string, boolean>();
  const closedOf = (code: string): boolean => {
    const c = closedCache.get(code);
    if (c !== undefined) return c;
    const input = byCode.get(code);
    const result = input ? isClosed(input) : true; // ausente = não bloqueia
    closedCache.set(code, result);
    return result;
  };

  // blocos abertos = têm ao menos um tópico ativo, não-cortado, ainda não fechado
  const openBlocks = new Set<string>();
  for (const t of inputs) {
    if (t.active !== false && t.tier !== 'CORTADO' && !closedOf(t.code)) openBlocks.add(t.blockCode);
  }

  // arestas de prereq agrupadas por dependente
  const edgesByDependent = new Map<string, string[]>();
  for (const e of prereqEdges) {
    const arr = edgesByDependent.get(e.dependent) ?? [];
    arr.push(e.prerequisite);
    edgesByDependent.set(e.dependent, arr);
  }

  const out = new Map<string, { unmetPrereqs: string[]; blocking: boolean }>();
  for (const t of inputs) {
    const unmet = (edgesByDependent.get(t.code) ?? []).filter((pre) => !closedOf(pre));
    const blocking =
      t.active !== false &&
      t.tier !== 'CORTADO' &&
      openBlocks.has(t.blockCode) &&
      !closedOf(t.code);
    out.set(t.code, { unmetPrereqs: unmet, blocking });
  }
  return out;
}

// ============================================================
// PROVAS
// ============================================================

/**
 * NÚCLEO PURO da derivação de prova — sem Prisma, testável direto.
 *
 * A próxima prova FUTURA que cobre este tópico. Uma prova sem tópicos marcados cobre a
 * matéria inteira — que é o caso normal e evita marcar 12 chips para uma P1 comum.
 */
export function nextExamFor(
  topic: { id: number; blockId: number },
  exams: { blockId: number; date: Date; topicIds: number[] }[],
  now: Date,
): Date | null {
  const t = startOfDay(now).getTime();
  const covering = exams
    .filter((e) => e.blockId === topic.blockId)
    .filter((e) => e.topicIds.length === 0 || e.topicIds.includes(topic.id))
    .filter((e) => startOfDay(e.date).getTime() >= t)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  return covering[0]?.date ?? null;
}

// ============================================================
// CARGA
// ============================================================

/** Formato cru vindo do Prisma que precisamos para montar um TopicInput. */
type RawSession = {
  kind: string;
  questionsTotal: number;
  questionsCorrect: number;
  questionsAssisted: number | null;
  occurredAt: Date;
  questionRefs: string;
  assistedRefs: string;
  predictedAccuracy: number | null;
};

function toSessionInput(s: RawSession): SessionInput {
  let refs: string[] = [];
  try {
    const parsed = JSON.parse(s.questionRefs);
    if (Array.isArray(parsed)) refs = parsed.map(String);
  } catch {
    refs = [];
  }
  return {
    kind: s.kind as SessionKind,
    questionsTotal: s.questionsTotal,
    questionsCorrect: s.questionsCorrect,
    questionsAssisted: s.questionsAssisted,
    occurredAt: s.occurredAt,
    questionRefs: refs,
    assistedRefs: parseAssistedRefs(s.assistedRefs),
    predictedAccuracy: s.predictedAccuracy,
  };
}

/**
 * JSON malformado no banco não pode derrubar a fila inteira — a mesma postura já aplicada a
 * questionRefs logo acima. Aceita tanto o formato de objetos quanto uma lista crua de strings
 * (que é o que um `assistedRefs: ["3","7"]` enviado à mão produziria).
 */
export function parseAssistedRefs(raw: string): AssistedRef[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((r): AssistedRef | null => {
        if (typeof r === 'string' || typeof r === 'number') return { q: String(r), why: null };
        if (r && typeof r === 'object' && 'q' in r) {
          const why = (r as { why?: unknown }).why;
          return {
            q: String((r as { q: unknown }).q),
            why: ASSISTED_REASONS.includes(why as AssistedReason) ? (why as AssistedReason) : null,
          };
        }
        return null;
      })
      .filter((r): r is AssistedRef => r !== null && r.q.trim() !== '');
  } catch {
    return [];
  }
}

/** Um tópico que existe mas está fora de toda faixa — a interface precisa saber por quê. */
export interface HiddenTopic {
  code: string;
  name: string;
  blockCode: string;
  blockTitle: string;
  reason: HiddenReason;
  periodName: string | null;
}

/** Todo tópico do banco — inclusive subtópico e oculto — no mínimo que a interface precisa. */
export interface TopicLite {
  id: number;
  code: string;
  name: string;
  order: number;
  tier: Tier;
  blockCode: string;
  parentCode: string | null;
  active: boolean;
  frozen: boolean;
  keepStudying: boolean;
  longTerm: boolean;
  selfRating: SelfRating | null;
  subcount: number;
  sessions: SessionInput[];
}

export interface DomainSnapshot {
  topics: TopicInput[];
  tracks: TrackConfig[];
  hidden: HiddenTopic[];
  /** quantos subtópicos cada tópico-pai tem (o "↳ 3" da lista). */
  childCount: Map<string, number>;
  /** matéria de cada tópico, para a interface não ter que recarregar. */
  blockOf: Map<string, { code: string; title: string; color: string; periodId: number | null }>;
  /** todo tópico do banco, inclusive os que não entram em faixa nenhuma. */
  allTopics: TopicLite[];
  periods: { id: number; name: string; start: Date | null; end: Date | null; order: number; slots: number; status: PeriodStatus }[];
}

/**
 * Carrega tudo o que o motor precisa e resolve as três relações derivadas.
 *
 * Só TÓPICOS-RAIZ entram na fila: subtópico é detalhamento de conteúdo, não item de
 * agendamento — as sessões são registradas no pai, e é o pai que a fila marca.
 */
export async function loadDomain(now = new Date()): Promise<DomainSnapshot> {
  const [periodsRaw, blocksRaw, topicsRaw, examsRaw] = await Promise.all([
    prisma.period.findMany({ orderBy: { order: 'asc' } }),
    prisma.block.findMany({ orderBy: { order: 'asc' } }),
    prisma.topic.findMany({
      include: {
        block: true,
        sessions: true,
        requires: { include: { prerequisite: true } },
      },
      orderBy: { order: 'asc' },
    }),
    prisma.exam.findMany({ include: { topics: true } }),
  ]);

  const statusOf = new Map<number, PeriodStatus>();
  for (const p of periodsRaw) statusOf.set(p.id, periodStatus(p, now));

  const exams = examsRaw.map((e) => ({
    blockId: e.blockId,
    date: e.date,
    topicIds: e.topics.map((t) => t.topicId),
  }));

  const childCount = new Map<string, number>();
  const byId = new Map(topicsRaw.map((t) => [t.id, t]));
  for (const t of topicsRaw) {
    if (t.parentId == null) continue;
    const parent = byId.get(t.parentId);
    if (parent) childCount.set(parent.code, (childCount.get(parent.code) ?? 0) + 1);
  }

  const blockOf = new Map<string, { code: string; title: string; color: string; periodId: number | null }>();
  const hidden: HiddenTopic[] = [];
  const inputs: TopicInput[] = [];
  const allTopics: TopicLite[] = [];
  /** blocos de semestre encerrado que ainda trazem tópicos "longo prazo" para a Base. */
  const migratedBlocks = new Set<string>();

  for (const t of topicsRaw) {
    blockOf.set(t.code, {
      code: t.block.code,
      title: t.block.title,
      color: t.block.color,
      periodId: t.block.periodId,
    });

    allTopics.push({
      id: t.id,
      code: t.code,
      name: t.name,
      order: t.order,
      tier: t.tier as Tier,
      blockCode: t.block.code,
      parentCode: t.parentId != null ? byId.get(t.parentId)?.code ?? null : null,
      active: t.active,
      frozen: t.frozen,
      keepStudying: t.keepStudying,
      longTerm: t.longTerm,
      selfRating: (t.selfRating as SelfRating | null) ?? null,
      subcount: childCount.get(t.code) ?? 0,
      sessions: t.sessions.map(toSessionInput),
    });

    if (t.parentId != null) continue; // subtópico: fora da fila, por construção

    const pStatus = t.block.periodId != null ? statusOf.get(t.block.periodId) ?? null : null;
    const { lane, hiddenReason } = assignLane({
      periodId: t.block.periodId,
      periodStatus: pStatus,
      longTerm: t.longTerm,
    });

    if (lane === null) {
      const period = periodsRaw.find((p) => p.id === t.block.periodId);
      hidden.push({
        code: t.code,
        name: t.name,
        blockCode: t.block.code,
        blockTitle: t.block.title,
        reason: hiddenReason!,
        periodName: period?.name ?? null,
      });
      continue;
    }
    if (lane === BASE_LANE && t.block.periodId != null) migratedBlocks.add(t.block.code);

    inputs.push({
      code: t.code,
      name: t.name,
      tier: t.tier as Tier,
      blockCode: t.block.code,
      order: t.order,
      trackCode: lane,
      ammoEmbasamento: t.ammoEmbasamento,
      ammoAprofundamento: t.ammoAprofundamento,
      active: t.active,
      sessions: t.sessions.map(toSessionInput),
      selfRating: (t.selfRating as SelfRating | null) ?? null,
      frozen: t.frozen,
      keepStudying: t.keepStudying,
      // prova da matéria vence o atalho do tópico; sem nenhuma das duas, null.
      examAt: nextExamFor({ id: t.id, blockId: t.blockId }, exams, now) ?? t.examAt,
    });
  }

  const prereqEdges = topicsRaw.flatMap((t) =>
    t.requires.map((r) => ({ dependent: t.code, prerequisite: r.prerequisite.code })),
  );
  const derived = deriveRelations(inputs, prereqEdges);
  for (const input of inputs) {
    const d = derived.get(input.code);
    if (d) {
      input.unmetPrereqs = d.unmetPrereqs;
      input.blocking = d.blocking;
    }
  }

  // --- faixas: Base primeiro, depois os semestres atuais.
  // A ordem importa: a faculdade não pode aparecer como a lista principal só porque tem
  // mais itens e datas de prova. A base é o objetivo de longo prazo.
  const baseBlocks = blocksRaw.filter((b) => b.periodId === null).map((b) => b.code);
  // blocos migrados entram no fim da ordem: um tópico "longo prazo" nunca estudado não
  // deve furar a fronteira pedagógica da base.
  const tracks: TrackConfig[] = [
    {
      code: BASE_LANE,
      name: BASE_LANE_NAME,
      sequencing: 'FRONTIER',
      slots: 2,
      active: true,
      blockOrder: [...baseBlocks, ...[...migratedBlocks].filter((c) => !baseBlocks.includes(c))],
    },
    ...periodsRaw
      .filter((p) => statusOf.get(p.id) === 'active')
      .map((p) => ({
        code: laneOfPeriod(p.id),
        name: p.name,
        sequencing: 'OPEN' as const,
        slots: p.slots,
        active: true,
        blockOrder: blocksRaw.filter((b) => b.periodId === p.id).map((b) => b.code),
      })),
  ];

  return {
    topics: inputs,
    tracks,
    hidden,
    childCount,
    blockOf,
    allTopics,
    periods: periodsRaw.map((p) => ({ ...p, status: statusOf.get(p.id)! })),
  };
}

/** Carrega um único tópico pelo `code`, com tudo que o painel lateral mostra. */
export async function loadTopicByCode(code: string) {
  return prisma.topic.findUnique({
    where: { code },
    include: {
      block: { include: { period: true, exams: { include: { topics: true } } } },
      sessions: { orderBy: { occurredAt: 'desc' } },
      children: { orderBy: { order: 'asc' } },
      parent: true,
      requires: { include: { prerequisite: true } },
    },
  });
}

export { toSessionInput };
