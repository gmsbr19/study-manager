/**
 * SERVIÇO — orquestra camada de dados + motor. É o que as rotas de API chamam.
 * Continua sem cache: cada chamada recarrega e recomputa. É de graça (§3).
 *
 * `getBoard()` devolve TUDO o que a página precisa numa leitura só. Não é preguiça:
 * é o que garante coerência. Se a fila viesse de uma chamada e as matérias de outra,
 * uma edição entre as duas produziria uma tela que mistura dois instantes diferentes —
 * e num app cujo trabalho é dizer o que estudar, tela inconsistente é conselho errado.
 */

import { prisma } from './db';
import {
  loadDomain,
  loadTopicByCode,
  toSessionInput,
  periodStatus,
  BASE_LANE,
  type HiddenTopic,
  type PeriodStatus,
} from './data';
import {
  buildQueue,
  dailyPick,
  evaluate,
  frontier,
  replay,
  rankOf,
  confidence,
  retention,
  effectiveAccuracy,
  autonomyRate,
  estimateDifficulty,
  calibration,
  RANK_EMOJI,
  type TrackQueue,
  type QueueItem,
  type TopicInput,
  type SessionInput,
} from './score';
import { pendingRetry } from './retry';
import { POLICY as P, ASSISTED_REASON_LABEL, type Tier, type Sequencing, type Stage } from './policy';
import type { SelfRating } from './difficulty';

// ============================================================
// TIPOS DA INTERFACE
// ============================================================

/** O que o botão em destaque sugere. Não é decisão do motor — é leitura do estado. */
export type Recommended = 'collect' | 'connect' | 'challenge';

export interface QueueRow extends QueueItem {
  blockTitle: string;
  blockColor: string;
  subcount: number;
  recommended: Recommended;
  longTerm: boolean;
  rankEmoji: string;
}

export interface LaneVM {
  code: string;
  name: string;
  sequencing: Sequencing;
  slots: number;
  rows: QueueRow[];
  counts: Record<string, number>;
}

export interface SubjectVM {
  id: number;
  code: string;
  title: string;
  color: string;
  coverUrl: string | null;
  order: number;
  hours: number | null;
  note: string | null;
  periodId: number | null;
  periodName: string | null;
  periodStatus: PeriodStatus | null;
  topicCount: number;
  nextExam: { id: number; label: string; date: string; daysUntil: number } | null;
}

export interface PeriodVM {
  id: number;
  name: string;
  start: string | null;
  end: string | null;
  order: number;
  slots: number;
  status: PeriodStatus;
  subjectCount: number;
}

export interface ExamVM {
  id: number;
  label: string;
  date: string;
  weight: number;
  blockId: number;
  blockCode: string;
  topicCodes: string[];
}

export interface TopicLiteVM {
  code: string;
  name: string;
  order: number;
  tier: Tier;
  blockCode: string;
  parentCode: string | null;
  subcount: number;
  rank: string;
  rankEmoji: string;
  longTerm: boolean;
  frozen: boolean;
  active: boolean;
}

/** Uma repescagem pendente, já decorada com o que a tela precisa mostrar. */
export interface RetryVM {
  topicCode: string;
  topicName: string;
  blockCode: string;
  blockTitle: string;
  blockColor: string;
  /** questões a refazer. `why` é rótulo, nunca conta. */
  refs: { q: string; why: string | null }[];
  /** ISO curto (YYYY-MM-DD), como o resto das datas do board. */
  dueAt: string;
  due: boolean;
  daysUntil: number;
}

export interface Board {
  pageTitle: string;
  lanes: LaneVM[];
  /** códigos da seleção do dia: as primeiras de cada faixa, garantidas. */
  dailyPick: string[];
  /** FRESH e FROZEN: fora da fila, mas acessíveis. Lista secundária, sem destaque. */
  secondary: QueueRow[];
  /** fora de toda faixa por causa do período (encerrado ou ainda não começado). */
  hidden: HiddenTopic[];
  /** destravadas a refazer, vencendo antes da revisão da lista inteira. Derivado. */
  retries: RetryVM[];
  subjects: SubjectVM[];
  periods: PeriodVM[];
  exams: ExamVM[];
  topics: TopicLiteVM[];
  activePeriod: { id: number; name: string } | null;
}

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const daysUntil = (target: Date, now: Date) =>
  Math.round((startOfDay(target).getTime() - startOfDay(now).getTime()) / DAY);
const iso = (d: Date | null) => (d ? startOfDay(d).toISOString().slice(0, 10) : null);

/**
 * Qual dos três botões fica em destaque. Ordem de leitura:
 * nunca estudado ou colapsado → coletar a base; base coletada mas nunca elaborada →
 * relacionar; daí em diante → questões, que é o único modo que mede alguma coisa.
 */
export function recommendedFor(state: QueueItem['state'], sessions: SessionInput[]): Recommended {
  if (state === 'NEW' || state === 'RELEARN') return 'collect';
  const st = replay(sessions);
  if (st.challengeCount === 0 && st.connectCount === 0) return 'connect';
  return 'challenge';
}

/**
 * QUAL ETAPA a próxima sessão é. A tela de registro tem três botões e nada mais — pedir
 * "CH1 ou repescagem?" às 23h seria transferir contabilidade para quem só quer registrar
 * e sair. Então a etapa é inferida do histórico, e o cliente pode sobrepor se quiser.
 *
 *   sem challenge ainda            → CH1
 *   último ≥ 85%                   → CH2 se for núcleo e ainda não teve; senão CH1 (novo ciclo)
 *   último entre 70% e 84%         → RETRY (repescagem: erradas + inéditas, fecha com 80%)
 *   último < 70%                   → CH1 (depois do reestudo, é tentativa cheia de novo)
 */
export function inferStage(
  kind: 'COLLECT' | 'CONNECT' | 'CHALLENGE',
  tier: Tier,
  past: {
    kind: string;
    stage: string;
    questionsTotal: number;
    questionsCorrect: number;
    questionsAssisted?: number | null;
    occurredAt: Date;
  }[],
): Stage {
  if (kind === 'COLLECT') return 'CO';
  if (kind === 'CONNECT') return 'CN';
  const ch = past
    .filter((s) => s.kind === 'CHALLENGE' && s.questionsTotal > 0)
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  if (ch.length === 0) return 'CH1';
  const last = ch[ch.length - 1];
  // ponderada, igual ao motor: uma lista fechada à base de destrave manda repescagem,
  // não CH2. Se a etapa usasse acerto bruto, a tela mandaria avançar enquanto o
  // agendador encurtava o intervalo — as duas metades discordando sobre a mesma lista.
  const acc = effectiveAccuracy({ ...last, kind: 'CHALLENGE' });
  if (acc >= P.P_CLOSE) {
    if (tier === 'NUCLEO' && !ch.some((s) => s.stage === 'CH2')) return 'CH2';
    return 'CH1';
  }
  if (acc >= P.P_RETRY) return 'RETRY';
  return 'CH1';
}

/** Etapas em que faz sentido dar um veredito de desempenho. */
export type VerdictStage = 'CH1' | 'CH2' | 'RETRY';
export const isVerdictStage = (s: string): s is VerdictStage => s === 'CH1' || s === 'CH2' || s === 'RETRY';

/**
 * Rótulo da faixa em que o desempenho caiu. Fica aqui, e não na interface, porque os
 * limiares são política: a tela não pode ter uma segunda cópia deles esperando divergir.
 * `tone` é semântico — a interface escolhe a cor, mas nunca depende só dela.
 */
export function verdictBand(
  accuracy: number,
  stage: VerdictStage,
  /** houve destravada nesta sessão? Se sim, `accuracy` é a taxa PONDERADA e não a de acerto,
   *  e o rótulo precisa dizer isso — senão a tela mostra "70–84%" ao lado de um "10/10" e
   *  parece defeito. Sem destravada as duas coincidem e o rótulo fica idêntico ao de sempre. */
  weighted = false,
): { band: string; tone: 'close' | 'retry' | 'directed' | 'collect' } {
  const b = (band: string, tone: 'close' | 'retry' | 'directed' | 'collect') => ({
    band: weighted ? `${band} pond.` : band,
    tone,
  });
  if (stage === 'CH2') return accuracy >= P.P_CLOSE_CH2 ? b('≥ 70%', 'close') : b('< 70%', 'directed');
  if (stage === 'RETRY') return accuracy >= P.P_CLOSE_RETRY ? b('≥ 80%', 'close') : b('< 80%', 'directed');
  if (accuracy >= P.P_CLOSE) return b('≥ 85%', 'close');
  if (accuracy >= P.P_RETRY) return b('70–84%', 'retry');
  if (accuracy >= P.P_DIRECTED) return b('55–69%', 'directed');
  return b('< 55%', 'collect');
}

// ============================================================
// FILA
// ============================================================

/** GET /api/queue — filas por faixa + seleção do dia. Contrato congelado da SPEC. */
export async function getQueue(now = new Date()): Promise<{
  queues: TrackQueue[];
  dailyPick: QueueItem[];
}> {
  const { topics, tracks } = await loadDomain(now);
  const queues = buildQueue(topics, tracks, now);
  return { queues, dailyPick: dailyPick(queues) };
}

/** GET /api/board — o agregado que a interface consome. Uma leitura, um instante. */
export async function getBoard(now = new Date()): Promise<Board> {
  const snap = await loadDomain(now);
  const { topics, tracks, hidden, blockOf, allTopics, periods } = snap;

  const [blocksRaw, examsRaw, settings] = await Promise.all([
    prisma.block.findMany({ orderBy: { order: 'asc' } }),
    prisma.exam.findMany({ include: { topics: { include: { topic: true } } }, orderBy: { date: 'asc' } }),
    prisma.setting.findMany(),
  ]);

  const sessionsOf = new Map(allTopics.map((t) => [t.code, t.sessions]));
  const decorate = (q: QueueItem): QueueRow => {
    const b = blockOf.get(q.code);
    const lite = allTopics.find((t) => t.code === q.code);
    return {
      ...q,
      blockTitle: b?.title ?? q.blockCode,
      blockColor: b?.color ?? 'gray',
      subcount: lite?.subcount ?? 0,
      longTerm: lite?.longTerm ?? false,
      rankEmoji: RANK_EMOJI[q.rank],
      recommended: recommendedFor(q.state, sessionsOf.get(q.code) ?? []),
    };
  };

  const queues = buildQueue(topics, tracks, now);
  const lanes: LaneVM[] = queues.map((q) => ({
    code: q.track.code,
    name: q.track.name,
    sequencing: q.track.sequencing,
    slots: q.track.slots ?? 2,
    rows: q.items.map(decorate),
    counts: q.counts as unknown as Record<string, number>,
  }));

  // FRESH, FROZEN e LOCKED não vêm na fila — e é justamente por isso que precisam de um
  // lugar. Um tópico que existe e não aparece em canto nenhum da tela é um tópico que
  // some sem aviso: some o assunto que o professor ainda não deu, some o que está preso
  // atrás de um pré-requisito. `buildQueue` os descarta, então reavaliamos por faixa.
  // Custa microssegundos e evita mexer no motor.
  const OUT_OF_QUEUE = ['FRESH', 'LOCKED', 'FROZEN'];
  const secondary: QueueRow[] = [];
  for (const track of tracks) {
    const f = frontier(topics, track);
    for (const t of topics) {
      if (t.trackCode !== track.code || t.tier === 'CORTADO') continue;
      const q = evaluate(t, now, f);
      if (OUT_OF_QUEUE.includes(q.state)) secondary.push(decorate(q));
    }
  }
  secondary.sort(
    (a, b) =>
      OUT_OF_QUEUE.indexOf(a.state) - OUT_OF_QUEUE.indexOf(b.state) || b.stability - a.stability,
  );

  // --- repescagens ---
  // Derivadas da última Challenge de cada tópico (ver retry.ts). Tópicos congelados ou
  // inativos ficam de fora: se o assunto saiu de circulação, cobrar as destravadas dele é
  // ruído. Ordem: as vencidas primeiro, depois por vencimento.
  const retries: RetryVM[] = [];
  for (const t of allTopics) {
    if (t.frozen || t.active === false) continue;
    const pending = pendingRetry(t.sessions, now);
    if (!pending) continue;
    const b = blockOf.get(t.code);
    retries.push({
      topicCode: t.code,
      topicName: t.name,
      blockCode: t.blockCode,
      blockTitle: b?.title ?? t.blockCode,
      blockColor: b?.color ?? 'gray',
      refs: pending.refs.map((r) => ({ q: r.q, why: r.why ? ASSISTED_REASON_LABEL[r.why] : null })),
      dueAt: iso(pending.dueAt)!,
      due: pending.due,
      daysUntil: pending.daysUntil,
    });
  }
  retries.sort((a, b) => Number(b.due) - Number(a.due) || a.daysUntil - b.daysUntil);

  // --- matérias ---
  const topicsByBlock = new Map<string, number>();
  for (const t of allTopics) topicsByBlock.set(t.blockCode, (topicsByBlock.get(t.blockCode) ?? 0) + 1);
  const periodById = new Map(periods.map((p) => [p.id, p]));

  const examVMs: ExamVM[] = examsRaw.map((e) => ({
    id: e.id,
    label: e.label,
    date: iso(e.date)!,
    weight: e.weight,
    blockId: e.blockId,
    blockCode: blocksRaw.find((b) => b.id === e.blockId)?.code ?? '',
    topicCodes: e.topics.map((x) => x.topic.code),
  }));

  const subjects: SubjectVM[] = blocksRaw.map((b) => {
    const per = b.periodId != null ? periodById.get(b.periodId) ?? null : null;
    const upcoming = examsRaw
      .filter((e) => e.blockId === b.id && daysUntil(e.date, now) >= 0)
      .sort((x, y) => x.date.getTime() - y.date.getTime())[0];
    return {
      id: b.id,
      code: b.code,
      title: b.title,
      color: b.color,
      coverUrl: b.coverUrl,
      order: b.order,
      hours: b.hours,
      note: b.note,
      periodId: b.periodId,
      periodName: per?.name ?? null,
      periodStatus: per?.status ?? null,
      topicCount: topicsByBlock.get(b.code) ?? 0,
      nextExam: upcoming
        ? { id: upcoming.id, label: upcoming.label, date: iso(upcoming.date)!, daysUntil: daysUntil(upcoming.date, now) }
        : null,
    };
  });

  const subjectsByPeriod = new Map<number, number>();
  for (const b of blocksRaw) {
    if (b.periodId != null) subjectsByPeriod.set(b.periodId, (subjectsByPeriod.get(b.periodId) ?? 0) + 1);
  }
  const periodVMs: PeriodVM[] = periods.map((p) => ({
    id: p.id,
    name: p.name,
    start: iso(p.start),
    end: iso(p.end),
    order: p.order,
    slots: p.slots,
    status: p.status,
    subjectCount: subjectsByPeriod.get(p.id) ?? 0,
  }));

  // --- todo tópico, com rank, para seletores e listas de matéria ---
  const topicVMs: TopicLiteVM[] = allTopics.map((t) => {
    const st = replay(t.sessions, estimateDifficulty(t.sessions, t.selfRating).value);
    const r = st.lastContact ? retention(st.stability, (now.getTime() - st.lastContact.getTime()) / DAY) : 0;
    const conf = confidence(st.stability, r, calibration(t.sessions));
    const rank = rankOf(conf, t.frozen);
    return {
      code: t.code,
      name: t.name,
      order: t.order,
      tier: t.tier,
      blockCode: t.blockCode,
      parentCode: t.parentCode,
      subcount: t.subcount,
      rank,
      rankEmoji: RANK_EMOJI[rank],
      longTerm: t.longTerm,
      frozen: t.frozen,
      active: t.active,
    };
  });

  const active = periods.find((p) => p.status === 'active');

  return {
    pageTitle: settings.find((s) => s.key === 'pageTitle')?.value ?? 'Plano de Domínio',
    lanes,
    dailyPick: dailyPick(queues).map((q) => q.code),
    secondary,
    hidden,
    retries,
    subjects,
    periods: periodVMs,
    exams: examVMs,
    topics: topicVMs,
    activePeriod: active ? { id: active.id, name: active.name } : null,
  };
}

// ============================================================
// DETALHE DO TÓPICO
// ============================================================

/**
 * GET /api/topics/:code — tópico + sessões + difficulty + calibration + QueueItem.
 * Recomputa a fronteira da faixa do tópico para que `evaluate` classifique NEW/LOCKED
 * corretamente (um tópico nunca-estudado precisa saber se está na fronteira).
 */
export async function getTopicDetail(code: string, now = new Date()) {
  const raw = await loadTopicByCode(code);
  if (!raw) return null;

  const snap = await loadDomain(now);
  const input = snap.topics.find((t) => t.code === code);
  const track = input ? snap.tracks.find((tr) => tr.code === input.trackCode) : undefined;
  const f = track ? frontier(snap.topics, track) : [];
  const item = input ? evaluate(input, now, f) : null;

  const sessions = raw.sessions.map(toSessionInput);
  const per = raw.block.period;
  const pStatus = per ? periodStatus(per, now) : null;
  const lite = snap.allTopics.find((t) => t.code === code);

  return {
    topic: {
      code: raw.code,
      name: raw.name,
      tier: raw.tier as Tier,
      order: raw.order,
      note: raw.note,
      active: raw.active,
      frozen: raw.frozen,
      keepStudying: raw.keepStudying,
      longTerm: raw.longTerm,
      selfRating: (raw.selfRating as SelfRating | null) ?? null,
      examAt: raw.examAt,
      ammoEmbasamento: raw.ammoEmbasamento,
      ammoAprofundamento: raw.ammoAprofundamento,
      parentCode: raw.parent?.code ?? null,
      subcount: lite?.subcount ?? 0,
      children: raw.children.map((c) => ({ code: c.code, name: c.name, order: c.order })),
      blockCode: raw.block.code,
      blockTitle: raw.block.title,
      blockColor: raw.block.color,
      periodId: raw.block.periodId,
      periodName: per?.name ?? null,
      periodStatus: pStatus,
      /** faixa em que ele caiu, ou null se está fora da fila por causa do período. */
      lane: input?.trackCode ?? null,
      inQueue: !!input,
    },
    sessions: raw.sessions,
    difficulty: estimateDifficulty(sessions, (raw.selfRating as SelfRating | null) ?? null),
    calibration: calibration(sessions),
    queueItem: item,
    recommended: item ? recommendedFor(item.state, sessions) : ('collect' as Recommended),
  };
}

/** Recomputa o QueueItem de um único tópico (usado após gravar/editar sessão). */
export async function evaluateTopic(code: string, now = new Date()): Promise<QueueItem | null> {
  const { topics, tracks } = await loadDomain(now);
  const input = topics.find((t) => t.code === code);
  if (!input) return null;
  const track = tracks.find((tr) => tr.code === input.trackCode);
  const f = track ? frontier(topics, track) : [];
  return evaluate(input, now, f);
}

export { BASE_LANE };
export type { TopicInput };
