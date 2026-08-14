/**
 * REPESCAGEM — o que trava aqui é a regra de expiração sem estado. Se ela quebrar, ou a
 * repescagem some cedo demais (e você não refaz nada), ou nunca some (e a tela vira um
 * mural de dívidas que não somem nem quando você as paga).
 */

import { describe, it, expect } from 'vitest';
import { pendingRetry } from './retry';
import { parseAssistedRefs } from './data';
import { POLICY as P } from './policy';
import type { SessionInput } from './score';

const D = (day: number) => new Date(2026, 0, 1 + day, 12, 0, 0);
const collect = (day: number): SessionInput => ({
  kind: 'COLLECT', questionsTotal: 0, questionsCorrect: 0, occurredAt: D(day),
});
const chal = (day: number, n: number, c: number, a?: number | null, refs?: string[]): SessionInput => ({
  kind: 'CHALLENGE', questionsTotal: n, questionsCorrect: c, questionsAssisted: a,
  assistedRefs: refs?.map((q) => ({ q, why: null })), occurredAt: D(day),
});

describe('quando existe repescagem', () => {
  it('as destravadas da última Challenge viram pendência', () => {
    const r = pendingRetry([collect(0), chal(3, 10, 10, 3, ['3', '7', '12'])], D(3));
    expect(r).not.toBeNull();
    expect(r!.refs.map((x) => x.q)).toEqual(['3', '7', '12']);
  });

  it('vence RETRY_QUEUE_DELAY_DAYS depois da sessão', () => {
    const s = [collect(0), chal(3, 10, 10, 1, ['5'])];
    expect(pendingRetry(s, D(3))!.due).toBe(false);
    expect(pendingRetry(s, D(3))!.daysUntil).toBe(P.RETRY_QUEUE_DELAY_DAYS);
    expect(pendingRetry(s, D(3 + P.RETRY_QUEUE_DELAY_DAYS))!.due).toBe(true);
    expect(pendingRetry(s, D(3 + P.RETRY_QUEUE_DELAY_DAYS))!.daysUntil).toBe(0);
    expect(pendingRetry(s, D(10))!.daysUntil).toBeLessThan(0); // atrasada
  });

  it('não depende da ordem do array', () => {
    const desordenado = [chal(9, 10, 10, 1, ['B']), collect(0), chal(3, 10, 10, 1, ['A'])];
    expect(pendingRetry(desordenado, D(9))!.refs.map((x) => x.q)).toEqual(['B']);
  });
});

describe('quando NÃO existe repescagem', () => {
  it('sem sessões, sem pendência', () => {
    expect(pendingRetry([], D(0))).toBeNull();
    expect(pendingRetry([collect(0)], D(0))).toBeNull();
  });

  it('destravadas contadas mas não listadas não geram repescagem', () => {
    // o contador já entrou no intervalo pela taxa ponderada; o que falta é só a lista
    expect(pendingRetry([collect(0), chal(3, 10, 10, 4)], D(5))).toBeNull();
  });

  it('registro antigo (sem nada disso) não gera pendência', () => {
    expect(pendingRetry([collect(0), chal(3, 10, 9)], D(5))).toBeNull();
  });
});

describe('expiração sem estado — a parte que precisa estar certa', () => {
  const comPendencia = [collect(0), chal(3, 10, 10, 3, ['3', '7', '12'])];

  it('a Challenge seguinte consome a pendência, sem botão de "feito"', () => {
    const depois = [...comPendencia, chal(6, 3, 3, 0)];
    expect(pendingRetry(comPendencia, D(6))).not.toBeNull();
    expect(pendingRetry(depois, D(6))).toBeNull();
  });

  it('se a repescagem também destravou, a pendência é a NOVA — o ciclo se fecha sozinho', () => {
    const depois = [...comPendencia, chal(6, 3, 3, 1, ['7'])];
    expect(pendingRetry(depois, D(6))!.refs.map((x) => x.q)).toEqual(['7']);
  });

  it('Collect posterior NÃO consome a pendência: reler não é refazer', () => {
    const depois = [...comPendencia, collect(5)];
    expect(pendingRetry(depois, D(6))!.refs).toHaveLength(3);
  });
});

describe('parseAssistedRefs aguenta o que vier do banco', () => {
  it('aceita o formato de objetos', () => {
    expect(parseAssistedRefs('[{"q":"3","why":"TEC"},{"q":"7"}]')).toEqual([
      { q: '3', why: 'TEC' },
      { q: '7', why: null },
    ]);
  });

  it('aceita lista crua de strings e de números', () => {
    expect(parseAssistedRefs('["3","7"]')).toEqual([{ q: '3', why: null }, { q: '7', why: null }]);
    expect(parseAssistedRefs('[3,7]')).toEqual([{ q: '3', why: null }, { q: '7', why: null }]);
  });

  it('descarta motivo inválido em vez de propagar lixo', () => {
    expect(parseAssistedRefs('[{"q":"3","why":"BANANA"}]')).toEqual([{ q: '3', why: null }]);
  });

  it('JSON quebrado não derruba a fila — devolve vazio', () => {
    expect(parseAssistedRefs('não é json')).toEqual([]);
    expect(parseAssistedRefs('{"q":"3"}')).toEqual([]); // objeto, não array
    expect(parseAssistedRefs('[null,"",{"nada":1}]')).toEqual([]);
  });

  it('preserva identificadores que não são números — listas reais têm "12b" e "3.1"', () => {
    expect(parseAssistedRefs('["12b","3.1","EMB:7"]').map((r) => r.q)).toEqual(['12b', '3.1', 'EMB:7']);
  });
});
