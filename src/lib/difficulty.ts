/**
 * DIFICULDADE OBSERVADA — o coração da correção sobre o modelo do Notion.
 *
 * Problema original: `DifficultyValue` era uma sensação ("Very Hard"…"Very Easy") somada
 * DIRETO na confiança, valendo até 1,67 ponto numa escala de 10. Dois erros embutidos:
 *
 *   (a) subjetividade sem prazo de validade — a sensação nunca era confrontada com dados;
 *   (b) lugar errado na equação — dificuldade não deve CONCEDER confiança, deve governar a
 *       VELOCIDADE DE ESQUECIMENTO. Um tópico difícil não é um tópico em que você confia
 *       menos: é um tópico que decai mais rápido e precisa de mais evidência para fechar.
 *       Achar fácil não te deixa mais competente; e achar difícil não deveria te punir com
 *       menos confiança se você acerta 90% das questões.
 *
 * Solução: dificuldade estimada a partir do COMPORTAMENTO, com a autoavaliação rebaixada a
 * PRIOR — ela vale enquanto não há dados, e é substituída conforme os dados chegam. Depois
 * de 3 challenges, o peso da sensação é zero. Subjetividade com prazo de validade.
 */

import { POLICY as P, type Tier } from './policy';
import type { SessionInput } from './score';

export type SelfRating = 'VERY_HARD' | 'HARD' | 'NORMAL' | 'EASY' | 'VERY_EASY';

/** Prior a partir da sensação inicial. Só isso: um ponto de partida. */
const PRIOR: Record<SelfRating, number> = {
  VERY_HARD: 0.85, HARD: 0.68, NORMAL: 0.5, EASY: 0.32, VERY_EASY: 0.15,
};

export interface DifficultyEstimate {
  /** 0 = trivial, 1 = muito difícil. */
  value: number;
  /** quanto da estimativa vem de comportamento observado (0 = puro chute inicial). */
  evidence: number;
  source: 'PRIOR' | 'MIXED' | 'OBSERVED';
  signals: {
    firstAttemptAccuracy: number | null;
    meanAccuracy: number | null;
    challengesToClose: number | null;
    relearnEvents: number;
    volatility: number | null;
  };
  /** explicação legível — vai para a UI, porque estimativa invisível é estimativa não auditável. */
  explanation: string;
}

export function estimateDifficulty(
  sessions: SessionInput[],
  selfRating: SelfRating | null,
): DifficultyEstimate {
  const challenges = sessions
    .filter((s) => s.kind === 'CHALLENGE' && s.questionsTotal > 0)
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());

  const accuracies = challenges.map((s) => s.questionsCorrect / s.questionsTotal);
  const prior = selfRating ? PRIOR[selfRating] : 0.5;

  const signals: DifficultyEstimate['signals'] = {
    firstAttemptAccuracy: accuracies[0] ?? null,
    meanAccuracy: accuracies.length ? mean(accuracies) : null,
    challengesToClose: null,
    relearnEvents: 0,
    volatility: accuracies.length > 1 ? stdev(accuracies) : null,
  };

  // quantos challenges foram necessários para atingir o limiar de fechamento
  const idxClose = accuracies.findIndex((a) => a >= P.P_CLOSE);
  if (idxClose >= 0) signals.challengesToClose = idxClose + 1;

  // recaídas: desempenho abaixo do limiar de reaprender DEPOIS de já ter fechado uma vez
  let closedOnce = false;
  for (const a of accuracies) {
    if (a >= P.P_CLOSE) closedOnce = true;
    else if (closedOnce && a < P.P_DIRECTED) signals.relearnEvents++;
  }

  // ---- sinais normalizados em [0,1], onde 1 = mais difícil ----
  // acerto médio: 90%+ -> 0 ; 40%- -> 1
  const dAccuracy = signals.meanAccuracy === null ? null
    : clamp01(1 - (signals.meanAccuracy - 0.4) / 0.5);
  // esforço até fechar: 1 tentativa -> 0 ; 4+ -> 1. Se ainda não fechou, usa o nº de tentativas.
  const attempts = signals.challengesToClose ?? (challenges.length > 0 ? challenges.length + 1 : null);
  const dEffort = attempts === null ? null : clamp01((attempts - 1) / 3);
  // recaídas: cada uma pesa meio ponto
  const dRelearn = clamp01(signals.relearnEvents / 2);
  // instabilidade de desempenho: oscilar entre 95% e 50% indica compreensão frágil
  const dVolatility = signals.volatility === null ? null : clamp01(signals.volatility / 0.25);

  const parts: Array<[number, number]> = []; // [valor, peso]
  if (dAccuracy !== null) parts.push([dAccuracy, 0.45]);
  if (dEffort !== null) parts.push([dEffort, 0.25]);
  parts.push([dRelearn, 0.15]);
  if (dVolatility !== null) parts.push([dVolatility, 0.15]);

  const observed = parts.length
    ? parts.reduce((acc, [v, w]) => acc + v * w, 0) / parts.reduce((acc, [, w]) => acc + w, 0)
    : prior;

  // Peso da evidência: cresce com o nº de challenges E com o volume de questões.
  // Acertar 3/3 uma vez não é evidência; 3 challenges com 30 questões é.
  const byCount = challenges.length / P.DIFFICULTY_EVIDENCE_CHALLENGES;
  const byVolume = challenges.reduce((a, s) => a + s.questionsTotal, 0) / P.DIFFICULTY_EVIDENCE_QUESTIONS;
  const evidence = clamp01(Math.min(byCount, byVolume));

  const value = clamp01(evidence * observed + (1 - evidence) * prior);
  const source: DifficultyEstimate['source'] =
    evidence <= 0.01 ? 'PRIOR' : evidence >= 0.99 ? 'OBSERVED' : 'MIXED';

  return { value, evidence, source, signals, explanation: explain(value, source, signals, selfRating) };
}

function explain(
  value: number,
  source: DifficultyEstimate['source'],
  s: DifficultyEstimate['signals'],
  selfRating: SelfRating | null,
): string {
  const label = value >= 0.75 ? 'muito difícil' : value >= 0.55 ? 'difícil' : value >= 0.4 ? 'média' : value >= 0.25 ? 'fácil' : 'trivial';
  if (source === 'PRIOR') return `${label} — estimativa inicial${selfRating ? ' (sua sensação)' : ''}, sem dados ainda`;
  const bits: string[] = [];
  if (s.meanAccuracy !== null) bits.push(`acerto médio ${pct(s.meanAccuracy)}`);
  if (s.challengesToClose !== null) bits.push(`fechou em ${s.challengesToClose} tentativa${s.challengesToClose > 1 ? 's' : ''}`);
  if (s.relearnEvents > 0) bits.push(`${s.relearnEvents} recaída${s.relearnEvents > 1 ? 's' : ''}`);
  if (s.volatility !== null && s.volatility > 0.15) bits.push('desempenho oscilante');
  return `${label} — ${source === 'OBSERVED' ? 'medido' : 'parcialmente medido'}: ${bits.join(', ')}`;
}

/**
 * CALIBRAÇÃO (substitui o filtro Dunning-Kruger por uma versão medida).
 *
 * O filtro original comparava a SENSAÇÃO de facilidade com o acerto real — bom instinto,
 * mas dependia da sensação. Aqui a comparação é entre uma PREVISÃO explícita ("acho que
 * acerto ~70%") e o resultado. É o único autorrelato que se justifica: ele é falsificável
 * na hora, e receber o erro de volta é o que melhora a metacognição ao longo do tempo.
 *
 * Previsão é opcional por sessão. Sem previsões, retorna null e nada é penalizado.
 */
export interface Calibration {
  bias: number;        // > 0 = superestima a própria competência
  absError: number;    // erro médio absoluto
  samples: number;
  overconfident: boolean;
  message: string | null;
}

export function calibration(sessions: SessionInput[]): Calibration | null {
  const withPrediction = sessions.filter(
    (s) => s.kind === 'CHALLENGE' && s.questionsTotal > 0 && s.predictedAccuracy != null,
  );
  if (withPrediction.length < P.CALIBRATION_MIN_SAMPLES) return null;

  const diffs = withPrediction.map((s) => s.predictedAccuracy! - s.questionsCorrect / s.questionsTotal);
  const bias = mean(diffs);
  const absError = mean(diffs.map(Math.abs));
  const overconfident = bias >= P.CALIBRATION_BIAS_THRESHOLD;
  return {
    bias, absError, samples: withPrediction.length, overconfident,
    message: overconfident
      ? `Você superestima o próprio acerto em ${pct(bias)} neste tópico — trate a sensação de domínio com desconfiança aqui.`
      : bias <= -P.CALIBRATION_BIAS_THRESHOLD
        ? `Você subestima o próprio acerto em ${pct(-bias)} — provavelmente pode avançar mais rápido.`
        : null,
  };
}

// helpers
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const stdev = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const pct = (v: number) => `${Math.round(v * 100)}%`;
