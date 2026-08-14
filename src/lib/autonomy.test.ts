/**
 * AUTONOMIA — questões que só saíram depois de ver o início da resolução.
 *
 * Arquivo próprio porque a extensão é aditiva: `score.test.ts` não é tocado, e o primeiro
 * teste aqui existe justamente para provar isso — sem `questionsAssisted`, o motor produz
 * exatamente os mesmos números de antes. Se este arquivo passar mas `score.test.ts` quebrar,
 * a extensão deixou de ser aditiva e o problema é a extensão, não o teste antigo.
 *
 * A propriedade central: destravar nunca AUMENTA o intervalo, e uma lista fechada à base de
 * destrave não fecha o tópico. Era o buraco — 12/12 com 8 destravadas parecia domínio pleno.
 */

import { describe, it, expect } from 'vitest';
import { replay, isClosed, effectiveAccuracy, autonomyRate, type SessionInput, type TopicInput } from './score';
import { estimateDifficulty, calibration } from './difficulty';
import { POLICY as P } from './policy';

const D = (day: number) => new Date(2026, 0, 1 + day);
const collect = (day: number): SessionInput => ({
  kind: 'COLLECT', questionsTotal: 0, questionsCorrect: 0, occurredAt: D(day),
});
/** `a` ausente = registro anterior à feature. */
const chal = (day: number, n: number, c: number, a?: number | null): SessionInput => ({
  kind: 'CHALLENGE', questionsTotal: n, questionsCorrect: c, questionsAssisted: a, occurredAt: D(day),
});

const topic = (sessions: SessionInput[], tier: TopicInput['tier'] = 'PADRAO'): TopicInput => ({
  code: 'X', name: 'X', tier, blockCode: 'B', order: 1, trackCode: 'T',
  ammoEmbasamento: null, ammoAprofundamento: null, sessions,
});

describe('retrocompatibilidade — o histórico continua valendo o que valia', () => {
  const base = [collect(0), chal(2, 12, 11), chal(9, 10, 9), chal(20, 8, 7)];

  it('sem o campo, replay é idêntico ao comportamento anterior', () => {
    // referência: o mesmo histórico com assisted explicitamente 0
    const semCampo = replay(base).stability;
    const comZero = replay(base.map((s) => (s.kind === 'CHALLENGE' ? { ...s, questionsAssisted: 0 } : s))).stability;
    expect(semCampo).toBe(comZero);
  });

  it('null e undefined são o mesmo que zero — não existe estado intermediário no motor', () => {
    const nulo = replay([collect(0), chal(2, 10, 9, null)]).stability;
    const indef = replay([collect(0), chal(2, 10, 9)]).stability;
    const zero = replay([collect(0), chal(2, 10, 9, 0)]).stability;
    expect(nulo).toBe(indef);
    expect(zero).toBe(indef);
  });

  it('effectiveAccuracy sem destravada é exatamente a taxa de acerto', () => {
    expect(effectiveAccuracy(chal(0, 10, 9))).toBeCloseTo(0.9, 10);
    expect(effectiveAccuracy(chal(0, 8, 8, 0))).toBeCloseTo(1, 10);
    expect(effectiveAccuracy(chal(0, 0, 0))).toBe(0); // sessão sem questão não divide por zero
  });
});

describe('a taxa ponderada', () => {
  it('destravada vale ASSISTED_CREDIT de um acerto', () => {
    // 10 questões, todas certas, 4 destravadas: 6 acertos limpos + 4 × 0,4 = 7,6
    expect(effectiveAccuracy(chal(0, 10, 10, 4))).toBeCloseTo((6 + 4 * P.ASSISTED_CREDIT) / 10, 10);
  });

  it('lista inteira destravada vale ASSISTED_CREDIT da taxa de acerto', () => {
    expect(effectiveAccuracy(chal(0, 10, 10, 10))).toBeCloseTo(P.ASSISTED_CREDIT, 10);
    expect(effectiveAccuracy(chal(0, 10, 8, 8))).toBeCloseTo(0.8 * P.ASSISTED_CREDIT, 10);
  });

  it('fica entre a autonomia e o acerto bruto — nunca fora desse intervalo', () => {
    for (const [n, c, a] of [[10, 10, 4], [10, 8, 3], [12, 12, 8], [10, 6, 4], [7, 5, 5]] as const) {
      const s = chal(0, n, c, a);
      expect(effectiveAccuracy(s)).toBeGreaterThanOrEqual(autonomyRate(s)!);
      expect(effectiveAccuracy(s)).toBeLessThanOrEqual(c / n);
    }
  });

  it('autonomyRate é null sem informação, e não zero — "não sei" não é "nenhuma"', () => {
    expect(autonomyRate(chal(0, 10, 9))).toBeNull();
    expect(autonomyRate(chal(0, 10, 9, null))).toBeNull();
    expect(autonomyRate(chal(0, 10, 9, 0))).toBeCloseTo(0.9, 10);
    expect(autonomyRate(chal(0, 10, 10, 4))).toBeCloseTo(0.6, 10);
  });
});

describe('efeito no intervalo', () => {
  const base = [collect(0), chal(3, 10, 10)];

  it('10/10 com destravadas rende MENOS intervalo que 10/10 limpo', () => {
    const limpo = replay([...base, chal(13, 10, 10, 0)]).stability;
    const travado = replay([...base, chal(13, 10, 10, 4)]).stability;
    expect(travado).toBeLessThan(limpo);
  });

  it('quanto mais destravadas, menor o intervalo — monotonicidade estrita', () => {
    const s = [0, 1, 2, 3, 4, 5].map((a) => replay([...base, chal(13, 10, 10, a)]).stability);
    for (let i = 1; i < s.length; i++) expect(s[i]).toBeLessThan(s[i - 1]);
  });

  it('destravar NUNCA aumenta o intervalo, em nenhuma combinação', () => {
    for (const [n, c] of [[10, 10], [10, 8], [12, 12], [8, 5], [20, 17]] as const) {
      const semAjuda = replay([...base, chal(13, n, c, 0)]).stability;
      for (let a = 1; a <= c; a++) {
        expect(replay([...base, chal(13, n, c, a)]).stability).toBeLessThanOrEqual(semAjuda);
      }
    }
  });

  it('o caso que motivou a feature: 12/12 com 8 destravadas encolhe em vez de disparar', () => {
    const h = [collect(0), chal(3, 10, 9)];
    const antes = replay(h).stability;
    const comoSeFosseDominio = replay([...h, chal(13, 12, 12, 0)]).stability;
    const real = replay([...h, chal(13, 12, 12, 8)]).stability;
    expect(comoSeFosseDominio).toBeGreaterThan(antes); // o comportamento anterior premiava
    expect(real).toBeLessThan(comoSeFosseDominio);
    expect(real / comoSeFosseDominio).toBeLessThan(0.7); // e a diferença é grande, não cosmética
  });

  it('revisões sucessivas com destrave não escapam para meses', () => {
    // sempre 10/10, 30% destravadas, revisando no vencimento. O comportamento anterior
    // chegava a ~239 dias na 6ª revisão; o ponto da feature é que isso não aconteça.
    const sessions: SessionInput[] = [collect(0)];
    let day = 1;
    for (let i = 0; i < 6; i++) {
      sessions.push(chal(day, 10, 10, 3));
      day += Math.max(1, Math.round(replay(sessions).stability));
    }
    expect(replay(sessions).stability).toBeLessThan(100);
  });

  it('não pune duas vezes: continua respeitando o piso de MIN_MULT', () => {
    const h = [collect(0), chal(3, 10, 10), chal(13, 10, 2, 2)];
    const st = replay(h);
    expect(st.stability).toBeGreaterThan(0);
    expect(st.stability).toBeGreaterThanOrEqual(P.S0 * 0.5);
  });
});

describe('fechamento de tópico', () => {
  it('12/12 à base de destrave não fecha o tópico', () => {
    const limpo = topic([collect(0), chal(3, 12, 12, 0)]);
    const travado = topic([collect(0), chal(3, 12, 12, 8)]);
    expect(isClosed(limpo)).toBe(true);
    expect(isClosed(travado)).toBe(false);
  });

  it('poucas destravadas ainda fecham — o limiar é ≥ 70% ponderada, não perfeição', () => {
    expect(isClosed(topic([collect(0), chal(3, 10, 10, 2)]))).toBe(true); // 88%
    expect(isClosed(topic([collect(0), chal(3, 10, 10, 5)]))).toBe(true); // 70% exato, e a fronteira é inclusiva
    expect(isClosed(topic([collect(0), chal(3, 10, 10, 6)]))).toBe(false); // 64%
  });

  it('tópico fechado por registro antigo (sem o campo) continua fechado', () => {
    expect(isClosed(topic([collect(0), chal(3, 10, 9)]))).toBe(true);
  });
});

describe('o que deliberadamente NÃO muda', () => {
  const comDestrave = [collect(0), chal(2, 10, 10, 6), chal(9, 10, 10, 6), chal(16, 10, 10, 6)];

  it('estimateDifficulty continua no acerto BRUTO — senão a destravada é punida duas vezes', () => {
    // as três sessões são 100% de acerto: a dificuldade observada tem de ser a mesma
    // que a de um histórico idêntico sem nenhuma destravada.
    const semCampo = comDestrave.map((s) => (s.kind === 'CHALLENGE' ? { ...s, questionsAssisted: null } : s));
    expect(estimateDifficulty(comDestrave, null).value).toBeCloseTo(estimateDifficulty(semCampo, null).value, 10);
    expect(estimateDifficulty(comDestrave, null).signals.meanAccuracy).toBeCloseTo(1, 10);
  });

  it('calibração continua no acerto BRUTO — a previsão que se digita é de acerto', () => {
    const preditas: SessionInput[] = [0, 7, 14].map((d) => ({
      kind: 'CHALLENGE', questionsTotal: 10, questionsCorrect: 10, questionsAssisted: 6,
      predictedAccuracy: 1, occurredAt: D(d),
    }));
    const cal = calibration(preditas)!;
    expect(cal.samples).toBe(3);
    expect(cal.bias).toBeCloseTo(0, 10); // previu 100%, acertou 100% — calibrado
    expect(cal.overconfident).toBe(false);
  });
});
