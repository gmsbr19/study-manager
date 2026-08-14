/**
 * CONNECT — o terceiro modo de contato, entre reler e resolver questões.
 *
 * Estes testes travam a única coisa que importa a respeito dele: onde ele fica na escala.
 * Acima do Collect (elaborar cria vias de acesso que reler não cria), abaixo do Challenge
 * (sem tentar lembrar, você não descobre o que não sabe). Se alguém calibrar as constantes
 * em policy.ts e inverter essa ordem, é aqui que quebra.
 */
import { describe, it, expect } from 'vitest';
import { POLICY as P } from './policy';
import { replay, isClosed, evaluate, type SessionInput, type TopicInput } from './score';
import { estimateDifficulty } from './difficulty';

const D = (day: number) => new Date(2026, 0, 1 + day);
const collect = (day: number): SessionInput => ({ kind: 'COLLECT', questionsTotal: 0, questionsCorrect: 0, occurredAt: D(day) });
const connect = (day: number): SessionInput => ({ kind: 'CONNECT', questionsTotal: 0, questionsCorrect: 0, occurredAt: D(day) });
const chal = (day: number, n: number, c: number): SessionInput => ({ kind: 'CHALLENGE', questionsTotal: n, questionsCorrect: c, occurredAt: D(day) });

const topic = (over: Partial<TopicInput> = {}): TopicInput => ({
  code: 'X01', name: 'T', tier: 'PADRAO', blockCode: 'M00', order: 1, trackCode: 'BASE',
  ammoEmbasamento: 20, ammoAprofundamento: 8, sessions: [], ...over,
});

describe('CONNECT — estabilidade', () => {
  it('primeiro contato vale o mesmo que um Collect: S0', () => {
    expect(replay([connect(0)]).stability).toBe(P.S0);
  });

  it('rende mais que releitura, partindo do mesmo ponto', () => {
    const comCollect = replay([collect(0), collect(3)]).stability;
    const comConnect = replay([collect(0), connect(3)]).stability;
    expect(comConnect).toBeGreaterThan(comCollect);
  });

  it('rende menos que resolver questões bem', () => {
    const comConnect = replay([collect(0), connect(3)]).stability;
    const comChallenge = replay([collect(0), chal(3, 10, 9)]).stability;
    expect(comConnect).toBeLessThan(comChallenge);
  });

  it('trava no teto: elaborar sozinho não leva a intervalo longo', () => {
    const muitos = [collect(0), ...Array.from({ length: 20 }, (_, i) => connect(i + 1))];
    expect(replay(muitos).stability).toBeLessThanOrEqual(P.CONNECT_CAP);
  });

  it('acima do teto, não muda nada — nem premia, nem destrói o histórico', () => {
    const base: SessionInput[] = [collect(0), chal(2, 12, 12), chal(20, 10, 10), chal(60, 10, 10)];
    const antes = replay(base).stability;
    expect(antes).toBeGreaterThan(P.CONNECT_CAP);
    expect(replay([...base, connect(61)]).stability).toBe(antes);
  });

  it('o teto do Connect é mais alto que o do Collect', () => {
    const soCollect = replay([collect(0), ...Array.from({ length: 20 }, (_, i) => collect(i + 1))]).stability;
    const soConnect = replay([collect(0), ...Array.from({ length: 20 }, (_, i) => connect(i + 1))]).stability;
    expect(soConnect).toBeGreaterThan(soCollect);
  });
});

describe('CONNECT — fechamento e avisos', () => {
  it('Connect conta como estudo de base: Connect + Challenge fecha um tópico padrão', () => {
    expect(isClosed(topic({ sessions: [connect(0), chal(2, 10, 9)] }))).toBe(true);
  });

  it('Connect sozinho não fecha nada — falta a questão', () => {
    expect(isClosed(topic({ sessions: [connect(0), connect(4), connect(8)] }))).toBe(false);
  });

  it('quem só elabora e nunca resolve questão recebe aviso', () => {
    const q = evaluate(topic({ sessions: [collect(0), connect(4), connect(8)] }), D(10), []);
    expect(q.flags.some((f) => /recuperação ativa/.test(f))).toBe(true);
  });

  it('não entra na estimativa de dificuldade — dificuldade só se mede com questão', () => {
    const semQuestao = estimateDifficulty([collect(0), connect(4)], null);
    expect(semQuestao.source).toBe('PRIOR');
    expect(semQuestao.signals.meanAccuracy).toBeNull();
  });
});
