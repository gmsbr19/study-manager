/**
 * Testa o núcleo PURO da camada de dados, sem Prisma:
 *  - deriveRelations: unmetPrereqs e blocking, usando isClosed() do motor;
 *  - periodStatus / assignLane: em que faixa da fila cada tópico cai (o anti-atropelamento);
 *  - nextExamFor: qual prova cobre o tópico.
 */
import { describe, it, expect } from 'vitest';
import { deriveRelations, periodStatus, assignLane, nextExamFor, BASE_LANE, laneOfPeriod } from './data';
import type { TopicInput, SessionInput } from './score';

const D = (day: number) => new Date(2026, 0, 1 + day);
const collect = (day: number): SessionInput => ({ kind: 'COLLECT', questionsTotal: 0, questionsCorrect: 0, occurredAt: D(day) });
const chal = (day: number, n: number, c: number): SessionInput => ({ kind: 'CHALLENGE', questionsTotal: n, questionsCorrect: c, occurredAt: D(day) });

const topic = (over: Partial<TopicInput> = {}): TopicInput => ({
  code: 'X01', name: 'T', tier: 'NUCLEO', blockCode: 'M00', order: 1, trackCode: 'GPE',
  ammoEmbasamento: 20, ammoAprofundamento: 8, sessions: [], ...over,
});

// núcleo fechado exige 2 challenges >= 70%; padrão exige 1.
const closedCore: SessionInput[] = [collect(0), chal(2, 12, 11), chal(9, 8, 7)];
const openWork: SessionInput[] = [collect(0), chal(2, 10, 6)]; // não fecha

describe('deriveRelations — unmetPrereqs', () => {
  it('pré-requisito NÃO fechado aparece como unmet', () => {
    const inputs = [
      topic({ code: 'MB01', blockCode: 'M00', sessions: openWork }),
      topic({ code: 'MA01', blockCode: 'M01', sessions: [] }),
    ];
    const d = deriveRelations(inputs, [{ dependent: 'MA01', prerequisite: 'MB01' }]);
    expect(d.get('MA01')!.unmetPrereqs).toEqual(['MB01']);
  });

  it('pré-requisito fechado NÃO aparece como unmet', () => {
    const inputs = [
      topic({ code: 'MB01', tier: 'PADRAO', blockCode: 'M00', sessions: closedCore }),
      topic({ code: 'MA01', blockCode: 'M01', sessions: [] }),
    ];
    const d = deriveRelations(inputs, [{ dependent: 'MA01', prerequisite: 'MB01' }]);
    expect(d.get('MA01')!.unmetPrereqs).toEqual([]);
  });

  it('múltiplos prereqs: só os abertos entram', () => {
    const inputs = [
      topic({ code: 'A', tier: 'PADRAO', sessions: closedCore }),
      topic({ code: 'B', tier: 'PADRAO', sessions: openWork }),
      topic({ code: 'C', blockCode: 'M02', sessions: [] }),
    ];
    const d = deriveRelations(inputs, [
      { dependent: 'C', prerequisite: 'A' },
      { dependent: 'C', prerequisite: 'B' },
    ]);
    expect(d.get('C')!.unmetPrereqs).toEqual(['B']);
  });
});

describe('deriveRelations — blocking', () => {
  it('tópico não-fechado num bloco aberto está blocking', () => {
    const inputs = [topic({ code: 'MB01', sessions: openWork })];
    const d = deriveRelations(inputs, []);
    expect(d.get('MB01')!.blocking).toBe(true);
  });

  it('tópico fechado não está blocking', () => {
    const inputs = [topic({ code: 'MB01', tier: 'PADRAO', sessions: closedCore })];
    const d = deriveRelations(inputs, []);
    expect(d.get('MB01')!.blocking).toBe(false);
  });

  it('bloco totalmente fechado não gera blocking para ninguém', () => {
    const inputs = [
      topic({ code: 'A', tier: 'PADRAO', blockCode: 'M00', sessions: closedCore }),
      topic({ code: 'B', tier: 'PADRAO', blockCode: 'M00', sessions: closedCore }),
    ];
    const d = deriveRelations(inputs, []);
    expect(d.get('A')!.blocking).toBe(false);
    expect(d.get('B')!.blocking).toBe(false);
  });

  it('tópico inativo ou CORTADO nunca está blocking', () => {
    const inputs = [
      topic({ code: 'A', blockCode: 'M00', active: false, sessions: openWork }),
      topic({ code: 'B', blockCode: 'M00', tier: 'CORTADO', sessions: [] }),
    ];
    const d = deriveRelations(inputs, []);
    expect(d.get('A')!.blocking).toBe(false);
    expect(d.get('B')!.blocking).toBe(false);
  });
});

describe('periodStatus', () => {
  const per = { start: D(10), end: D(100) };

  it('antes do início: futuro', () => expect(periodStatus(per, D(5))).toBe('future'));
  it('no meio: atual', () => expect(periodStatus(per, D(50))).toBe('active'));
  it('depois do fim: encerrado', () => expect(periodStatus(per, D(120))).toBe('ended'));

  it('o dia do fim ainda é atual — o semestre acaba por dia, não por hora', () => {
    expect(periodStatus(per, new Date(2026, 0, 101, 23, 59))).toBe('active');
  });

  it('sem datas definidas, o período está em andamento', () => {
    expect(periodStatus({ start: null, end: null }, D(50))).toBe('active');
  });
});

describe('assignLane — o anti-atropelamento, derivado do período', () => {
  it('matéria sem período vai para a Base', () => {
    expect(assignLane({ periodId: null, periodStatus: null, longTerm: false }).lane).toBe(BASE_LANE);
  });

  it('semestre atual tem faixa própria — não disputa com a base', () => {
    const a = assignLane({ periodId: 7, periodStatus: 'active', longTerm: false });
    expect(a.lane).toBe(laneOfPeriod(7));
    expect(a.lane).not.toBe(BASE_LANE);
  });

  it('semestre encerrado tira o tópico da fila, dizendo por quê', () => {
    const a = assignLane({ periodId: 7, periodStatus: 'ended', longTerm: false });
    expect(a.lane).toBeNull();
    expect(a.hiddenReason).toBe('ENDED_PERIOD');
  });

  it('"manter no longo prazo" sobrevive ao fim do semestre, migrando para a Base', () => {
    const a = assignLane({ periodId: 7, periodStatus: 'ended', longTerm: true });
    expect(a.lane).toBe(BASE_LANE);
    expect(a.hiddenReason).toBeNull();
  });

  it('semestre futuro fica fora da fila mesmo marcado como longo prazo', () => {
    const a = assignLane({ periodId: 7, periodStatus: 'future', longTerm: true });
    expect(a.lane).toBeNull();
    expect(a.hiddenReason).toBe('FUTURE_PERIOD');
  });
});

describe('nextExamFor', () => {
  const alvo = { id: 1, blockId: 10 };
  const prova = (blockId: number, day: number, topicIds: number[] = []) => ({ blockId, date: D(day), topicIds });

  it('prova sem tópicos marcados cobre a matéria inteira', () => {
    expect(nextExamFor(alvo, [prova(10, 20)], D(1))).toEqual(D(20));
  });

  it('prova com tópicos marcados só cobre os marcados', () => {
    expect(nextExamFor(alvo, [prova(10, 20, [2, 3])], D(1))).toBeNull();
    expect(nextExamFor(alvo, [prova(10, 20, [1, 3])], D(1))).toEqual(D(20));
  });

  it('prova de outra matéria não conta', () => {
    expect(nextExamFor(alvo, [prova(99, 20)], D(1))).toBeNull();
  });

  it('prova já feita é ignorada; vale a próxima que vem', () => {
    expect(nextExamFor(alvo, [prova(10, 5), prova(10, 40), prova(10, 25)], D(10))).toEqual(D(25));
  });

  it('a prova de hoje ainda conta', () => {
    expect(nextExamFor(alvo, [prova(10, 10)], new Date(2026, 0, 11, 22, 0))).toEqual(D(10));
  });
});
