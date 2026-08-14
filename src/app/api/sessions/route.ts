import { prisma } from '@/lib/db';
import { evaluateTopic, inferStage, verdictBand, isVerdictStage } from '@/lib/service';
import { verdict, effectiveAccuracy, autonomyRate } from '@/lib/score';
import { POLICY as P } from '@/lib/policy';
import { parseAssistedRefs } from '@/lib/data';
import { badRequest, notFound, readJson, requireAuth, parseDate, withBoard } from '../_lib/http';
import type { SessionKind, Stage, Tier } from '@/lib/policy';

const KINDS: SessionKind[] = ['COLLECT', 'CONNECT', 'CHALLENGE'];
const STAGES: Stage[] = ['CO', 'CN', 'CH1', 'CH2', 'RETRY', 'REVIEW', 'RELEARN'];

/**
 * POST /api/sessions → grava a sessão e devolve o que a tela precisa mostrar em seguida:
 * o veredito, a faixa em que o desempenho caiu, e o QueueItem atualizado. É a rota mais
 * quente do uso diário — três toques e sair.
 *
 * `stage` é opcional: sem ele, a etapa é inferida do histórico (ver inferStage).
 */
export async function POST(req: Request) {
  const auth = requireAuth(req);
  if (auth) return auth;
  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return badRequest('corpo JSON inválido');

  const topicCode = body.topicCode;
  if (typeof topicCode !== 'string') return badRequest('topicCode obrigatório');
  const topic = await prisma.topic.findUnique({
    where: { code: topicCode },
    include: { sessions: true },
  });
  if (!topic) return notFound('tópico não encontrado');

  const kind = body.kind;
  if (typeof kind !== 'string' || !KINDS.includes(kind as SessionKind))
    return badRequest(`kind deve ser um de ${KINDS.join(', ')}`);

  let stage: Stage;
  if ('stage' in body && body.stage != null) {
    if (typeof body.stage !== 'string' || !STAGES.includes(body.stage as Stage))
      return badRequest(`stage deve ser um de ${STAGES.join(', ')}`);
    stage = body.stage as Stage;
  } else {
    stage = inferStage(kind as 'COLLECT' | 'CONNECT' | 'CHALLENGE', topic.tier as Tier, topic.sessions);
  }

  const questionsTotal = Number(body.questionsTotal ?? 0);
  const questionsCorrect = Number(body.questionsCorrect ?? 0);
  if (!Number.isFinite(questionsTotal) || questionsTotal < 0) return badRequest('questionsTotal inválido');
  if (!Number.isFinite(questionsCorrect) || questionsCorrect < 0 || questionsCorrect > questionsTotal)
    return badRequest('questionsCorrect inválido (0..questionsTotal)');
  if (kind === 'CHALLENGE' && questionsTotal === 0)
    return badRequest('um Challenge precisa de pelo menos uma questão');

  // Destravadas: subconjunto das certas. Ausente ⇒ null ("não informado"), que é diferente
  // de 0 e é o que preserva a leitura honesta do histórico anterior à feature.
  const questionsAssisted = body.questionsAssisted == null ? null : Number(body.questionsAssisted);
  if (
    questionsAssisted !== null &&
    (!Number.isFinite(questionsAssisted) || questionsAssisted < 0 || questionsAssisted > questionsCorrect)
  )
    return badRequest('questionsAssisted inválido (0..questionsCorrect)');

  const refs = Array.isArray(body.questionRefs) ? body.questionRefs.map(String) : [];
  // Quais destravaram. Normalizado pelo mesmo parser da leitura, então aceita tanto
  // ["3","7"] quanto [{"q":"3","why":"TEC"}] e descarta lixo em vez de gravar lixo.
  const assistedRefs = parseAssistedRefs(JSON.stringify(body.assistedRefs ?? []));
  const predictedAccuracy =
    body.predictedAccuracy == null ? null : clamp01(Number(body.predictedAccuracy));
  const occurredAt = parseDate(body.occurredAt) ?? new Date();

  const created = await prisma.session.create({
    data: {
      topicId: topic.id,
      kind,
      stage,
      questionsTotal,
      questionsCorrect,
      questionsAssisted,
      questionRefs: JSON.stringify(refs),
      assistedRefs: JSON.stringify(assistedRefs),
      predictedAccuracy,
      note: typeof body.note === 'string' && body.note.trim() ? body.note : null,
      occurredAt,
    },
  });

  const queueItem = await evaluateTopic(topicCode, new Date());

  // As três taxas, cada uma com o seu dono (ver effectiveAccuracy em score.ts):
  //  - accuracy  (bruta): exibição e calibração — a previsão que você digita é de ACERTO;
  //  - weighted (ponderada): veredito e etapa, para não discordar do agendador;
  //  - autonomy: exibição, o número honesto. null quando não foi informado.
  const accuracy = questionsTotal > 0 ? questionsCorrect / questionsTotal : 0;
  const asSession = { kind: 'CHALLENGE' as const, questionsTotal, questionsCorrect, questionsAssisted, occurredAt };
  const weighted = effectiveAccuracy(asSession);
  const autonomy = autonomyRate(asSession);

  const isChallenge = kind === 'CHALLENGE' && isVerdictStage(stage);
  const hasAssisted = (questionsAssisted ?? 0) > 0;
  const v = isChallenge ? verdict(weighted, stage as 'CH1' | 'CH2' | 'RETRY') : null;
  const band = isChallenge ? verdictBand(weighted, stage as 'CH1' | 'CH2' | 'RETRY', hasAssisted) : null;

  // Superconfiança desta sessão: imediata e falsificável, diferente da calibração agregada
  // (que exige 3 previsões e é a que realmente desconta confiança). A tela mostra as duas
  // em tom factual — a previsão errada é dado, não repreensão.
  const overestimatedBy =
    predictedAccuracy != null && questionsTotal > 0 ? predictedAccuracy - accuracy : null;
  const overconfident = overestimatedBy != null && overestimatedBy >= P.CALIBRATION_BIAS_THRESHOLD;

  return withBoard(
    {
      session: created,
      stage,
      accuracy: questionsTotal > 0 ? accuracy : null,
      weighted: questionsTotal > 0 ? weighted : null,
      autonomy,
      verdict: v,
      band,
      overconfident,
      predictedAccuracy,
      queueItem,
    },
    201,
  );
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);
