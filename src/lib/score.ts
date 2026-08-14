/**
 * Motor de score. FUNÇÕES PURAS: nenhuma chamada a banco, nenhum Date.now() interno.
 * O `now` sempre entra por parâmetro — é o que torna tudo testável e reproduzível.
 *
 * Regra de ouro deste arquivo: se você não consegue escrever um teste que trave o
 * comportamento, não coloque aqui.
 */

import {
  POLICY as P,
  type Tier,
  type SessionKind,
  type TopicState,
  type Rank,
  type Sequencing,
  type AssistedReason,
} from './policy';
import { estimateDifficulty, calibration, type SelfRating, type DifficultyEstimate, type Calibration } from './difficulty';

/** Uma questão que destravou. `why` é diagnóstico e nunca entra em conta (ver policy.ts). */
export interface AssistedRef {
  /** o número/identificador da questão, como você o escreveu. Texto, não número: listas
   *  vêm com "12b", "3.1", "EMB:7" e forçar Int aqui só criaria atrito de digitação. */
  q: string;
  why?: AssistedReason | null;
}

export interface SessionInput {
  kind: SessionKind;
  questionsTotal: number;
  questionsCorrect: number;
  /** Quantas das CERTAS precisaram ver o início da resolução. Subconjunto de
   *  questionsCorrect. null/undefined = registro anterior à feature: o motor trata como 0,
   *  de modo que todo o histórico continua valendo exatamente o que valia. */
  questionsAssisted?: number | null;
  /** QUAIS destravaram. Opcional e independente do contador: dá para dizer "3 destravaram"
   *  sem dizer quais — só a repescagem fica sem saber o que colocar na lista. */
  assistedRefs?: AssistedRef[];
  occurredAt: Date;
  questionRefs?: string[];
  /** Previsão de acerto feita ANTES de resolver ("acho que acerto ~70%"). Opcional.
   *  É o único autorrelato que se sustenta: é falsificável na hora. Alimenta calibration(). */
  predictedAccuracy?: number | null;
}

export interface TopicInput {
  code: string;
  name: string;
  tier: Tier;
  blockCode: string;
  order: number;
  /** trilha a que o tópico pertence ("GPE_MAT", "FIS", "FACUL_2026_1"...). */
  trackCode: string;
  /** ammo null = banco de questões NÃO rastreado (caso das matérias da faculdade, que não
   *  têm banco pré-contado). Diferente de 0, que significa "acabou a munição". */
  ammoEmbasamento: number | null;
  ammoAprofundamento: number | null;
  /** tópico fora de circulação (ex.: assunto que o professor ainda não deu). */
  active?: boolean;
  sessions: SessionInput[];
  /** pré-requisitos ainda não fechados (códigos). Vazio = liberado. */
  unmetPrereqs?: string[];
  /** este tópico trava algum bloco ainda aberto? */
  blocking?: boolean;
  /** sensação inicial de dificuldade. Vira PRIOR e perde peso conforme dados chegam. */
  selfRating?: SelfRating | null;
  /** congelado: fora da fila, mas preserva histórico. Estado explícito, não número mágico. */
  frozen?: boolean;
  /** "quero estudar isso agora", independente do que o score diga. Ignora o teto. */
  keepStudying?: boolean;
  /** prova da faculdade amarrada a este tópico. */
  examAt?: Date | null;
}

const DAY = 86_400_000;
const days = (a: Date, b: Date) => (a.getTime() - b.getTime()) / DAY;

/** Retenção estimada. S é definido como "dias até R cair a R_TARGET", então R(S) = R_TARGET
 *  por construção — o número no banco é diretamente legível como intervalo em dias. */
export function retention(stability: number, elapsedDays: number): number {
  if (stability <= 0) return 0;
  return Math.pow(P.R_TARGET, Math.max(0, elapsedDays) / stability);
}

/**
 * A taxa que o MOTOR usa. Não é a taxa de acerto: uma questão destravada (você viu o início
 * da resolução e seguiu dali) vale ASSISTED_CREDIT de um acerto.
 *
 * Existem três taxas neste sistema e confundi-las é o erro que esta função previne:
 *   acerto    = correct / total              → exibição, dificuldade observada, calibração
 *   PONDERADA = esta aqui                    → estabilidade, fechamento, etapa, veredito
 *   autonomia = (correct − assisted) / total → exibição — o número honesto, e só isso
 *
 * A autonomia crua NÃO alimenta o motor de propósito: ela cai abaixo do ponto neutro de 0,50
 * com facilidade e faria a estabilidade encolher para sempre (ver ASSISTED_CREDIT em policy).
 *
 * `questionsAssisted` ausente ou null é registro anterior à feature e vale 0 — o resultado é
 * então idêntico, bit a bit, ao acerto bruto. É isso que faz o histórico inteiro continuar
 * valendo exatamente o que valia.
 */
export function effectiveAccuracy(s: SessionInput): number {
  if (s.questionsTotal <= 0) return 0;
  const assisted = s.questionsAssisted ?? 0;
  return (s.questionsCorrect - (1 - P.ASSISTED_CREDIT) * assisted) / s.questionsTotal;
}

/** Fração das questões resolvidas sem nenhuma ajuda. Só exibição — nunca entra em conta. */
export function autonomyRate(s: SessionInput): number | null {
  if (s.questionsTotal <= 0 || s.questionsAssisted == null) return null;
  return (s.questionsCorrect - s.questionsAssisted) / s.questionsTotal;
}

export interface Replay {
  stability: number;
  lastContact: Date | null;
  lastAccuracy: number | null;
  challengeCount: number;
  collectCount: number;
  connectCount: number;
  questionsSeen: number;
  usedRefs: Set<string>;
}

/** Reconstrói o estado do tópico a partir do histórico bruto de sessões. */
export function replay(sessions: SessionInput[], difficulty = 0): Replay {
  const ordered = [...sessions].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  let stability = 0;
  let lastContact: Date | null = null;
  let lastAccuracy: number | null = null;
  let challengeCount = 0;
  let collectCount = 0;
  let connectCount = 0;
  let questionsSeen = 0;
  const usedRefs = new Set<string>();

  for (const s of ordered) {
    const elapsed = lastContact ? days(s.occurredAt, lastContact) : 0;
    const rBefore = stability > 0 ? retention(stability, elapsed) : 0;

    if (s.kind === 'COLLECT' || s.kind === 'CONNECT') {
      // Estudo sem recuperação ativa. Multiplica pouco e trava num teto — a diferença entre
      // Collect e Connect é só QUÃO pouco e QUÃO cedo trava (ver policy.ts).
      const isCollect = s.kind === 'COLLECT';
      const mult = isCollect ? P.COLLECT_MULT : P.CONNECT_MULT;
      const cap = isCollect ? P.COLLECT_CAP : P.CONNECT_CAP;
      if (isCollect) collectCount++;
      else connectCount++;
      if (stability === 0) {
        stability = P.S0;
      } else if (stability < cap) {
        stability = Math.min(stability * mult, cap);
      }
      // acima do teto, reler ou reelaborar não muda nada: nem premia, nem destrói o histórico.
    } else {
      const n = s.questionsTotal;
      const p = effectiveAccuracy(s); // ponderada, não bruta: destravar não é acertar
      const w = Math.min(1, n / P.FULL_EVIDENCE_N); // evidência parcial pesa menos
      let gain = w * (P.GAIN_SLOPE * p - P.GAIN_MID);
      // dificuldade desejável: acerto após esquecimento parcial vale mais
      if (p >= P.P_RETRY && stability > 0) gain *= 1 + P.DESIRABLE_DIFFICULTY * (1 - rBefore);
      // dificuldade OBSERVADA amortece só o ganho (nunca agrava a perda): tópico difícil
      // expande o intervalo mais devagar, que é o efeito pedagógico correto.
      if (gain > 0) gain *= 1 - P.DIFFICULTY_DAMPING * difficulty;
      stability =
        stability === 0
          ? P.S0
          : Math.max(P.S0 * 0.5, Math.min(stability * Math.max(P.MIN_MULT, 1 + gain), P.S_MAX));
      lastAccuracy = p;
      challengeCount++;
      questionsSeen += n;
    }

    for (const r of s.questionRefs ?? []) usedRefs.add(r);
    lastContact = s.occurredAt;
  }

  return { stability, lastContact, lastAccuracy, challengeCount, collectCount, connectCount, questionsSeen, usedRefs };
}

/** Um tópico está fechado quando cumpriu CO + CH1 (+ CH2 se núcleo) com desempenho suficiente. */
export function isClosed(topic: TopicInput): boolean {
  if (topic.tier === 'CORTADO') return true; // não conta como pendência
  const st = replay(topic.sessions, estimateDifficulty(topic.sessions, topic.selfRating ?? null).value);
  // exige estudo de base (Collect ou Connect) E questões: nenhum dos dois fecha sozinho.
  if (st.collectCount + st.connectCount === 0 || st.challengeCount === 0) return false;
  const needed = topic.tier === 'NUCLEO' ? 2 : 1;
  const passing = topic.sessions.filter(
    (s) => s.kind === 'CHALLENGE' && s.questionsTotal > 0 && effectiveAccuracy(s) >= P.P_CLOSE_CH2,
  ).length;
  return passing >= needed && (st.lastAccuracy ?? 0) >= P.P_DIRECTED;
}

/**
 * Fronteira do plano: os próximos módulos ainda não iniciados, em ordem de bloco/módulo,
 * cujos pré-requisitos já estão cumpridos. Só eles concorrem como conteúdo novo — é isso
 * que impede o app de degenerar num Anki que sugere Números Complexos antes de frações.
 */
export interface TrackConfig {
  code: string;
  name: string;
  sequencing: Sequencing;
  /** ordem dos blocos dentro da trilha (só usada em FRONTIER). */
  blockOrder: string[];
  /** vagas garantidas na seleção do dia. */
  slots?: number;
  active?: boolean;
}

/**
 * Conteúdo novo elegível, por trilha.
 *
 * FRONTIER: bloco aberto mais antigo, N módulos, sem atravessar fronteira de bloco.
 * OPEN: sem fronteira (a ordem é do professor), mas com teto de vagas para não inundar.
 *
 * Em ambos: só tópicos ativos e com pré-requisitos cumpridos.
 */
export function frontier(topics: TopicInput[], track: TrackConfig): string[] {
  const inTrack = topics.filter((t) => t.trackCode === track.code);
  const rank = (t: TopicInput) => [track.blockOrder.indexOf(t.blockCode), t.order] as const;
  const candidates = inTrack
    .filter((t) => t.tier !== 'CORTADO')
    .filter((t) => t.active !== false)
    .filter((t) => t.sessions.length === 0)
    .filter((t) => (t.unmetPrereqs ?? []).length === 0)
    .sort((a, b) => {
      const [ab, ao] = rank(a);
      const [bb, bo] = rank(b);
      return ab - bb || ao - bo;
    });
  if (candidates.length === 0) return [];

  if (track.sequencing === 'OPEN') {
    return candidates.slice(0, P.OPEN_NEW_SLOTS).map((t) => t.code);
  }
  // A fronteira NUNCA atravessa a fronteira de bloco: só o bloco aberto mais antigo
  // concorre. Sem isto, um bloco com poucos módulos restantes deixa vazar conteúdo
  // de blocos distantes (bug pego em teste — ver score.test.ts).
  const currentBlock = candidates[0].blockCode;
  return candidates
    .filter((t) => t.blockCode === currentBlock)
    .slice(0, P.FRONTIER_WIDTH)
    .map((t) => t.code);
}

/**
 * CONFIANÇA 0–10 e faixa lúdica. Só EXIBIÇÃO — a fila nunca ordena por isto.
 *
 * Diferença importante em relação ao Notion: lá, um único valor tinha que servir de rótulo
 * E de chave de ordenação, o que forçava hacks (Freeze = 15 para afundar na lista). Aqui as
 * duas coisas são separadas: `priority` ordena, `confidence` descreve. Um tópico pode estar
 * simultaneamente em "Master 👑" e no topo da fila — significa "você sabe muito bem, e faz
 * tempo que não toca". Isso é informação útil, não contradição.
 *
 * Multiplicativo de propósito: exige as DUAS coisas. Retenção alta com estabilidade de 2
 * dias (acabou de ler a aula) dá confiança perto de zero — é o antídoto contra a ilusão
 * de fluência aparecer como progresso.
 */
export function confidence(stability: number, retentionNow: number, cal: Calibration | null): number {
  if (stability <= 0) return 0;
  const maturity = clamp(Math.log(stability / P.S0) / Math.log(P.S_MASTERY / P.S0), 0, 1);
  const raw = 10 * Math.pow(clamp(retentionNow, 0, 1), 1.5) * maturity;
  const penalty = cal?.overconfident ? P.CALIBRATION_PENALTY : 0;
  return clamp(raw - penalty, 0, 10);
}

export function rankOf(confidenceValue: number, frozen: boolean): Rank {
  if (frozen) return 'Frozen';
  const b = P.RANK_BANDS;
  if (confidenceValue <= b.Novice) return 'Novice';
  if (confidenceValue <= b.Apprentice) return 'Apprentice';
  if (confidenceValue <= b.Adept) return 'Adept';
  if (confidenceValue <= b.Expert) return 'Expert';
  return 'Master';
}

/** Glifos do design. Rótulo de estado, nunca troféu — sem animação de "subiu de nível". */
export const RANK_EMOJI: Record<Rank, string> = {
  Novice: '🛡', Apprentice: '⚒', Adept: '⚔', Expert: '🏆', Master: '👑', Frozen: '❄️',
};

/** Boost por prova. Rampa de semanas em vez do pico de véspera do Notion. */
export function examBoost(now: Date, examAt: Date | null | undefined): { boost: number; daysUntil: number | null } {
  if (!examAt) return { boost: 1, daysUntil: null };
  const d = days(examAt, now);
  if (d < 0) return { boost: 1, daysUntil: null };
  return { boost: 1 + P.EXAM_BOOST * Math.exp(-d / P.EXAM_TAU_DAYS), daysUntil: d };
}

export interface QueueItem {
  code: string;
  name: string;
  tier: Tier;
  blockCode: string;
  trackCode: string;
  state: TopicState;
  priority: number;
  retention: number | null;
  stability: number;
  /** ação concreta a exibir. A tela NUNCA mostra só o "o quê" — mostra o porquê. */
  action: string;
  why: string;
  /** null em cada campo = banco não rastreado (não confundir com esgotado). */
  ammoLeft: { embasamento: number | null; aprofundamento: number | null };
  suggestedQuestions: number;
  confidence: number;
  rank: Rank;
  difficulty: DifficultyEstimate;
  calibration: Calibration | null;
  daysUntilExam: number | null;
  /** avisos para a UI: superconfiança medida, recaídas, etc. */
  flags: string[];
}

export function evaluate(topic: TopicInput, now: Date, frontierCodes: string[]): QueueItem {
  const diff = estimateDifficulty(topic.sessions, topic.selfRating ?? null);
  const cal = calibration(topic.sessions);
  const st = replay(topic.sessions, diff.value);
  const tw = P.TIER_WEIGHT[topic.tier] ?? 1;
  const bb = topic.blocking ? P.BLOCKING_BOOST : 1;
  const { boost: eb, daysUntil } = examBoost(now, topic.examAt);

  const ammoLeft = {
    embasamento: topic.ammoEmbasamento === null ? null
      : Math.max(0, topic.ammoEmbasamento - countRefs(st.usedRefs, 'EMB')),
    aprofundamento: topic.ammoAprofundamento === null ? null
      : Math.max(0, topic.ammoAprofundamento - countRefs(st.usedRefs, 'APR')),
  };

  const flags: string[] = [];
  if (cal?.message) flags.push(cal.message);
  if (diff.signals.relearnEvents > 0) flags.push(`${diff.signals.relearnEvents} recaída(s) após fechar — tópico frágil`);
  if (st.collectCount >= 3 && st.challengeCount === 0)
    flags.push('3+ leituras sem nenhuma questão — releitura não produz retenção durável');
  else if (st.collectCount + st.connectCount >= 3 && st.challengeCount === 0)
    flags.push('3+ sessões sem nenhuma questão — sem recuperação ativa a retenção não se sustenta');

  const base = {
    code: topic.code,
    name: topic.name,
    tier: topic.tier,
    blockCode: topic.blockCode,
    trackCode: topic.trackCode,
    stability: st.stability,
    ammoLeft,
    difficulty: diff,
    calibration: cal,
    daysUntilExam: daysUntil,
    flags,
  };

  // --- congelado: estado explícito, fora da fila, histórico preservado ---
  if (topic.frozen) {
    const r = st.lastContact ? retention(st.stability, days(now, st.lastContact)) : 0;
    const conf = confidence(st.stability, r, cal);
    return {
      ...base, state: 'FROZEN', priority: 0, retention: st.lastContact ? r : null,
      confidence: conf, rank: 'Frozen',
      action: 'congelado', why: 'você pausou este tópico — descongele para voltar à fila',
      suggestedQuestions: 0,
    };
  }

  // --- fora de circulação (assunto ainda não dado em aula, p.ex.) ---
  if (topic.active === false) {
    return {
      ...base, state: 'LOCKED', priority: 0, retention: null, confidence: 0, rank: 'Novice',
      action: 'inativo', why: 'tópico marcado como fora de circulação',
      suggestedQuestions: 0,
    };
  }

  // --- nunca estudado ---
  if (!st.lastContact) {
    const unmet = topic.unmetPrereqs ?? [];
    const blocked = unmet.length > 0 || !frontierCodes.includes(topic.code);
    if (blocked && !topic.keepStudying) {
      return {
        ...base, state: 'LOCKED', priority: 0, retention: null, confidence: 0, rank: 'Novice',
        action: 'aguardar',
        why: unmet.length > 0 ? `pré-requisito aberto: ${unmet.join(', ')}` : 'ainda não é a fronteira do plano',
        suggestedQuestions: 0,
      };
    }
    return {
      ...base, state: 'NEW', priority: P.NEW_BASE * tw * bb * eb, retention: null,
      confidence: 0, rank: 'Novice',
      action: 'COLLECT — aula + fixação + 2–3 questões com autoexplicação',
      why: topic.blocking ? 'fronteira do plano · destrava bloco aberto' : 'fronteira do plano',
      suggestedQuestions: 3,
    };
  }

  // --- já estudado ---
  const elapsed = days(now, st.lastContact);
  const r = retention(st.stability, elapsed);
  const conf = confidence(st.stability, r, cal);
  const elapsedTxt = `${Math.round(elapsed)}d sem contato`;
  const ceilingRelaxed = daysUntil !== null && daysUntil <= P.EXAM_CEILING_OVERRIDE_DAYS;

  let state: TopicState;
  if (r < P.R_RELEARN || (st.lastAccuracy !== null && st.lastAccuracy < P.P_DIRECTED)) state = 'RELEARN';
  else if (r > P.R_CEILING && !ceilingRelaxed && !topic.keepStudying) state = 'FRESH';
  else state = 'DUE';

  let priority = Math.min(1, Math.max(0, 1 - r / P.R_TARGET)) * 100 * tw * bb * eb;
  if (state === 'RELEARN') priority = Math.max(priority, P.RELEARN_FLOOR * tw) * eb;
  if (state === 'FRESH') priority = 0;
  if (topic.keepStudying) priority = Math.max(priority, P.NEW_BASE);

  const lowAcc = st.lastAccuracy !== null && st.lastAccuracy < P.P_DIRECTED;
  const tracked = ammoLeft.embasamento !== null;
  const sample = clamp(
    Math.round((ammoLeft.embasamento ?? 25) * 0.2), P.REVIEW_SAMPLE_MIN, P.REVIEW_SAMPLE_MAX,
  );

  const action =
    state === 'RELEARN'
      ? 'COLLECT completo — reestude, depois resolva questões novas'
      : state === 'DUE'
        ? tracked
          ? `CHALLENGE — erradas históricas + ${sample} questões inéditas`
          : `CHALLENGE — erradas históricas + ~${sample} questões novas`
        : 'em dia — não revise agora';

  const examTxt = daysUntil !== null ? ` · prova em ${Math.round(daysUntil)}d` : '';
  const why =
    state === 'RELEARN'
      ? lowAcc
        ? `último desempenho ${pct(st.lastAccuracy!)} (< 55%) · ${elapsedTxt}${examTxt}`
        : `retenção estimada ${pct(r)} · ${elapsedTxt}${examTxt}`
      : state === 'DUE'
        ? `retenção ${pct(r)} (alvo ${pct(P.R_TARGET)}) · ${elapsedTxt} · intervalo atual ${st.stability.toFixed(0)}d${examTxt}`
        : `retenção ${pct(r)} — acima do teto de ${pct(P.R_CEILING)}, revisar agora renderia pouco`;

  return {
    ...base, state, priority, retention: r, confidence: conf, rank: rankOf(conf, false),
    action, why, suggestedQuestions: state === 'FRESH' ? 0 : sample,
  };
}

/**
 * FILAS POR TRILHA — e não uma fila única.
 *
 * Decisão estrutural, com medição por trás. Numa fila única, tópico com prova sempre
 * atropela tópico sem prazo: simulei 3 tópicos de base + 7 disciplinas em época de prova
 * e a base caiu para as posições 8, 9 e 10 de 10, com os cinco primeiros lugares todos
 * ocupados pela faculdade. Como provas acontecem todo semestre por cinco anos, esse não é
 * um pico ocasional — é o estado permanente. O objetivo original (dominar a base) morreria
 * silenciosamente, sem nenhum bug aparente.
 *
 * Por isso cada trilha tem sua própria fila ordenada, e `dailyPick` garante vagas para
 * todas. Urgência compete DENTRO da trilha, nunca entre trilhas.
 */
export interface TrackQueue {
  track: TrackConfig;
  items: QueueItem[];
  /** contagem por estado, para a UI sem recomputar. */
  counts: Record<TopicState, number>;
}

export function buildQueue(topics: TopicInput[], tracks: TrackConfig[], now: Date): TrackQueue[] {
  return tracks
    .filter((tr) => tr.active !== false)
    .map((track) => {
      const f = frontier(topics, track);
      const evaluated = topics
        .filter((t) => t.trackCode === track.code && t.tier !== 'CORTADO')
        .map((t) => evaluate(t, now, f));
      const counts = evaluated.reduce((acc, q) => {
        acc[q.state] = (acc[q.state] ?? 0) + 1;
        return acc;
      }, {} as Record<TopicState, number>);
      const items = evaluated
        .filter((q) => q.state !== 'LOCKED' && q.state !== 'FRESH' && q.state !== 'FROZEN')
        .sort((a, b) => b.priority - a.priority);
      return { track, items, counts };
    });
}

/**
 * Seleção do dia: as N primeiras de cada trilha, garantidas. Se uma trilha não tem itens,
 * a vaga NÃO é redistribuída — sobrar espaço é melhor que reintroduzir o atropelamento
 * pela porta dos fundos.
 */
export function dailyPick(queues: TrackQueue[]): QueueItem[] {
  return queues.flatMap((q) => q.items.slice(0, q.track.slots ?? P.DEFAULT_TRACK_SLOTS));
}

/** Atalho para uso com uma trilha só (mantém compatibilidade e testes simples). */
export function buildSingleQueue(
  topics: TopicInput[],
  blockOrder: string[],
  now: Date,
  sequencing: Sequencing = 'FRONTIER',
): QueueItem[] {
  const code = topics[0]?.trackCode ?? 'DEFAULT';
  return buildQueue(topics, [{ code, name: code, sequencing, blockOrder }], now)[0]?.items ?? [];
}

/** Intercalação: além do item principal, puxe itens antigos para a mesma sessão. */
export function interleaveWith(queue: QueueItem[], closedCount: number): QueueItem[] {
  if (closedCount < P.INTERLEAVE_AFTER_CLOSED) return [];
  return queue.filter((q) => q.state === 'DUE' || q.state === 'RELEARN').slice(1, 1 + P.INTERLEAVE_ITEMS);
}

/** Decisão pós-sessão: as faixas de acerto das folhas HTML, em código. */
export function verdict(accuracy: number, stage: 'CH1' | 'CH2' | 'RETRY'): {
  outcome: 'CLOSE' | 'RETRY' | 'DIRECTED_REVIEW' | 'BACK_TO_COLLECT';
  message: string;
} {
  if (stage === 'CH2') {
    return accuracy >= P.P_CLOSE_CH2
      ? { outcome: 'CLOSE', message: 'Aprofundamento ≥ 70%: módulo fechado. Munição restante fica para revisões.' }
      : { outcome: 'DIRECTED_REVIEW', message: 'Aprofundamento < 70%: reestude os subtópicos das erradas e puxe nova amostra.' };
  }
  if (stage === 'RETRY') {
    return accuracy >= P.P_CLOSE_RETRY
      ? { outcome: 'CLOSE', message: 'Repescagem ≥ 80%: fechado.' }
      : { outcome: 'DIRECTED_REVIEW', message: 'Repescagem < 80%: revisão dirigida nos subtópicos das erradas.' };
  }
  if (accuracy >= P.P_CLOSE) return { outcome: 'CLOSE', message: '≥ 85%: fecha (padrão) ou libera Challenge 2 (núcleo).' };
  if (accuracy >= P.P_RETRY) return { outcome: 'RETRY', message: '70–84%: refaça as erradas + 3–5 inéditas na próxima sessão; fecha com ≥ 80%.' };
  if (accuracy >= P.P_DIRECTED) return { outcome: 'DIRECTED_REVIEW', message: '55–69%: reestude só os subtópicos das erradas, depois nova amostra.' };
  return { outcome: 'BACK_TO_COLLECT', message: '< 55%: volte ao Collect completo do módulo.' };
}

/**
 * Quantas questões sortear, sem repetir munição já usada.
 * Quando o banco não é rastreado (matérias da faculdade, ammo = null), cai para a faixa
 * padrão de revisão em vez de calcular sobre um estoque inexistente.
 */
export function sampleSize(topic: TopicInput, stage: 'CH1' | 'CH2' | 'REVIEW'): number {
  const st = replay(topic.sessions, estimateDifficulty(topic.sessions, topic.selfRating ?? null).value);
  const emb = topic.ammoEmbasamento;
  const apr = topic.ammoAprofundamento;
  if (stage === 'CH1') {
    if (emb === null) return P.REVIEW_SAMPLE_MAX;
    return Math.max(1, Math.round(emb * P.CH1_SAMPLE_FRACTION));
  }
  if (stage === 'CH2') {
    if (apr === null) return P.CH2_SAMPLE_MIN;
    return clamp(apr, P.CH2_SAMPLE_MIN, P.CH2_SAMPLE_MAX);
  }
  if (emb === null) return P.REVIEW_SAMPLE_MIN;
  const embLeft = Math.max(0, emb - countRefs(st.usedRefs, 'EMB'));
  return clamp(Math.round(embLeft * 0.2), P.REVIEW_SAMPLE_MIN, P.REVIEW_SAMPLE_MAX);
}

// helpers
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const countRefs = (refs: Set<string>, prefix: string) =>
  [...refs].filter((r) => r.startsWith(prefix + ':')).length;

export { estimateDifficulty, calibration };
export type { SelfRating, DifficultyEstimate, Calibration };
