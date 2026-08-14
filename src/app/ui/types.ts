/**
 * Tipos do lado do cliente. Existem separados dos do servidor por um motivo concreto:
 * o que chega por JSON não tem `Date`, tem string. Reaproveitar o tipo do Prisma aqui
 * faria o TypeScript garantir uma coisa que o runtime não cumpre.
 */

import type { QueueItem } from '@/lib/score';
import type { DifficultyEstimate, Calibration } from '@/lib/difficulty';
import type { PeriodStatus } from '@/lib/data';
import type { Recommended } from '@/lib/service';

export interface SessionRow {
  id: number;
  kind: string;
  stage: string;
  questionsTotal: number;
  questionsCorrect: number;
  questionsAssisted: number | null;
  predictedAccuracy: number | null;
  note: string | null;
  occurredAt: string;
}

export interface TopicDetail {
  topic: {
    code: string;
    name: string;
    tier: string;
    order: number;
    note: string | null;
    active: boolean;
    frozen: boolean;
    keepStudying: boolean;
    longTerm: boolean;
    selfRating: string | null;
    examAt: string | null;
    ammoEmbasamento: number | null;
    ammoAprofundamento: number | null;
    parentCode: string | null;
    subcount: number;
    children: { code: string; name: string; order: number }[];
    blockCode: string;
    blockTitle: string;
    blockColor: string;
    periodId: number | null;
    periodName: string | null;
    periodStatus: PeriodStatus | null;
    lane: string | null;
    inQueue: boolean;
  };
  sessions: SessionRow[];
  difficulty: DifficultyEstimate;
  calibration: Calibration | null;
  queueItem: QueueItem | null;
  recommended: Recommended;
}

export interface SaveResult {
  session: { id: number; questionsTotal: number; questionsCorrect: number; questionsAssisted: number | null };
  stage: string;
  /** taxa de acerto bruta — o que aparece ao lado de "9/10". */
  accuracy: number | null;
  /** taxa ponderada, a que decidiu o veredito e o intervalo. */
  weighted: number | null;
  /** fração resolvida sozinho. null = não informado. */
  autonomy: number | null;
  verdict: { outcome: string; message: string } | null;
  band: { band: string; tone: string } | null;
  overconfident: boolean;
  predictedAccuracy: number | null;
}
