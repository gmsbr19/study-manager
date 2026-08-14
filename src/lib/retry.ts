/**
 * REPESCAGEM DAS DESTRAVADAS.
 *
 * Uma questão que só saiu depois de ver o início da resolução não foi resolvida: foi
 * acompanhada. O intervalo da lista inteira é longo demais para testar isso — quando a
 * revisão chegar, o que se mede é se a resolução alheia ficou na memória, não se o caminho
 * virou seu. Então essas questões voltam sozinhas, em ~2 dias, fora da fila normal.
 *
 * DERIVADO, NUNCA ARMAZENADO — a mesma regra do resto do sistema (ver schema.prisma): não há
 * coluna de "pendente", não há data de vencimento gravada, não há estado para dessincronizar.
 * A pendência é uma leitura do histórico:
 *
 *   pendente = os assistedRefs da ÚLTIMA Challenge do tópico.
 *
 * Registrar a próxima Challenge consome a pendência automaticamente, porque a "última" passa
 * a ser outra. É isso que dispensa um botão de "marcar como feita": a repescagem some quando
 * você faz questões de novo, que é exatamente quando ela deixou de fazer sentido.
 *
 * Consequência aceita: se você refizer as destravadas e registrar a sessão, a pendência some
 * mesmo que você tenha destravado de novo — a não ser que informe as novas, que então viram
 * a pendência seguinte. O ciclo se fecha sozinho.
 */

import { POLICY as P } from './policy';
import type { AssistedRef, SessionInput } from './score';

const DAY = 86_400_000;

export interface PendingRetry {
  /** as questões a refazer, na ordem em que foram informadas. */
  refs: AssistedRef[];
  /** quando a lista original foi feita. */
  occurredAt: Date;
  /** quando a repescagem vence. */
  dueAt: Date;
  /** já venceu? */
  due: boolean;
  /** dias até vencer; negativo = atrasada. Em dias inteiros, para a interface. */
  daysUntil: number;
}

/**
 * A repescagem pendente de UM tópico, ou null se não há.
 * Puro: `now` entra por parâmetro, como no resto do motor.
 */
export function pendingRetry(sessions: SessionInput[], now: Date): PendingRetry | null {
  const challenges = sessions
    .filter((s) => s.kind === 'CHALLENGE')
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const last = challenges[challenges.length - 1];
  if (!last) return null;

  const refs = last.assistedRefs ?? [];
  // Sem quais, não há repescagem — o contador sozinho diz QUANTAS travaram, e isso já entrou
  // no intervalo pela taxa ponderada. Aqui só se resolve o que dá para listar.
  if (refs.length === 0) return null;

  const dueAt = new Date(last.occurredAt.getTime() + P.RETRY_QUEUE_DELAY_DAYS * DAY);
  const daysUntil = Math.ceil((startOfDay(dueAt).getTime() - startOfDay(now).getTime()) / DAY);
  return {
    refs,
    occurredAt: last.occurredAt,
    dueAt,
    due: now.getTime() >= dueAt.getTime(),
    daysUntil,
  };
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
