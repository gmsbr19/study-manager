/**
 * Estes testes existem por um motivo específico: o app foi feito rápido, e um erro
 * silencioso no agendador não dá tela vermelha — só faz você estudar errado por meses.
 * Cada teste abaixo trava uma propriedade que, se quebrar, quebra a pedagogia.
 *
 *   npm i -D vitest && npx vitest
 */
import { describe, it, expect } from 'vitest';
import { POLICY as P } from './policy';
import {
  retention, replay, frontier, evaluate, buildSingleQueue, dailyPick, sampleSize, verdict, isClosed,
  type TopicInput, type SessionInput, type TrackConfig,
} from './score';

const D = (day: number) => new Date(2026, 0, 1 + day);
const collect = (day: number): SessionInput => ({ kind: 'COLLECT', questionsTotal: 0, questionsCorrect: 0, occurredAt: D(day) });
const chal = (day: number, n: number, c: number, refs: string[] = []): SessionInput => ({
  kind: 'CHALLENGE', questionsTotal: n, questionsCorrect: c, occurredAt: D(day), questionRefs: refs,
});
const topic = (over: Partial<TopicInput> = {}): TopicInput => ({
  code: 'X01', name: 'Teste', tier: 'NUCLEO', blockCode: 'M00', order: 1, trackCode: 'GPE',
  ammoEmbasamento: 20, ammoAprofundamento: 8, sessions: [], ...over,
});
const TRACK = (blockOrder: string[], sequencing: 'FRONTIER' | 'OPEN' = 'FRONTIER'): TrackConfig =>
  ({ code: 'GPE', name: 'GPE', sequencing, blockOrder });

describe('retenção', () => {
  it('S significa literalmente "dias até cair ao alvo"', () => {
    expect(retention(10, 10)).toBeCloseTo(P.R_TARGET, 5);
    expect(retention(30, 30)).toBeCloseTo(P.R_TARGET, 5);
  });
  it('decai monotonicamente e nunca sai de [0,1]', () => {
    const seq = [0, 1, 5, 20, 100, 1000].map((d) => retention(15, d));
    for (let i = 1; i < seq.length; i++) expect(seq[i]).toBeLessThan(seq[i - 1]);
    expect(Math.min(...seq)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...seq)).toBeLessThanOrEqual(1);
  });
});

describe('estabilidade', () => {
  it('releitura repetida NÃO infla o score (guarda contra ilusão de fluência)', () => {
    const s = replay([0, 3, 6, 9, 12].map(collect));
    expect(s.stability).toBeLessThanOrEqual(P.COLLECT_CAP);
  });

  it('releitura de tópico já forte não destrói o histórico', () => {
    const strong = [collect(0), chal(2, 12, 11), chal(9, 8, 7)];
    const before = replay(strong).stability;
    const after = replay([...strong, collect(12)]).stability;
    expect(after).toBeCloseTo(before, 5);
    expect(before).toBeGreaterThan(P.COLLECT_CAP);
  });

  it('acerto alto expande o intervalo; acerto abaixo de 50% o encolhe', () => {
    const base = [collect(0), chal(2, 12, 11)];
    const good = replay([...base, chal(9, 10, 10)]).stability;
    const bad = replay([...base, chal(9, 10, 4)]).stability;
    expect(good).toBeGreaterThan(replay(base).stability);
    expect(bad).toBeLessThan(replay(base).stability);
  });

  it('evidência parcial pesa menos: 3/3 rende menos que 10/10', () => {
    const a = replay([collect(0), chal(2, 3, 3)]).stability;
    const b = replay([collect(0), chal(2, 10, 10)]).stability;
    expect(a).toBeLessThan(b);
  });

  it('intervalos expandem ao longo de revisões bem-sucedidas', () => {
    const hist: SessionInput[] = [collect(0)];
    const snapshots: number[] = [];
    let day = 0;
    for (let i = 0; i < 6; i++) {
      day += Math.max(1, Math.round(replay(hist).stability));
      hist.push(chal(day, 6, 6));
      snapshots.push(replay(hist).stability);
    }
    for (let i = 1; i < snapshots.length; i++) expect(snapshots[i]).toBeGreaterThan(snapshots[i - 1]);
    expect(snapshots.at(-1)!).toBeGreaterThan(60); // chega a meses, não fica preso em dias
  });

  it('estabilidade nunca estoura o teto nem fica negativa', () => {
    const many: SessionInput[] = [collect(0)];
    for (let i = 1; i <= 40; i++) many.push(chal(i * 30, 10, 10));
    const s = replay(many).stability;
    expect(s).toBeLessThanOrEqual(P.S_MAX);
    expect(s).toBeGreaterThan(0);
  });

  it('ordem das sessões não depende da ordem do array (replay ordena)', () => {
    const a = replay([collect(0), chal(2, 10, 9), chal(20, 6, 6)]).stability;
    const b = replay([chal(20, 6, 6), collect(0), chal(2, 10, 9)]).stability;
    expect(a).toBeCloseTo(b, 6);
  });
});

describe('fronteira do plano', () => {
  const blockOrder = ['M00', 'M01', 'M13'];
  it('conteúdo novo segue a ordem pedagógica, não o score', () => {
    const ts = [
      topic({ code: 'MB01', blockCode: 'M00', order: 1 }),
      topic({ code: 'MB02', blockCode: 'M00', order: 2 }),
      topic({ code: 'NCP01', blockCode: 'M13', order: 1 }),
    ];
    expect(frontier(ts, TRACK(blockOrder))).toEqual(['MB01', 'MB02']);
  });

  it('pré-requisito aberto trava o tópico', () => {
    const t = topic({ code: 'F00', unmetPrereqs: ['FX03'] });
    expect(evaluate(t, D(10), ['F00']).state).toBe('LOCKED');
  });

  it('módulo distante nunca aparece como novo', () => {
    const ts = [topic({ code: 'MB01', blockCode: 'M00', order: 1 }), topic({ code: 'NCP01', blockCode: 'M13', order: 1 })];
    const q = buildSingleQueue(ts, blockOrder, D(5));
    expect(q.map((x) => x.code)).not.toContain('NCP01');
  });
});

describe('fila de prioridade', () => {
  it('suprime o que está fresco demais para render ganho', () => {
    const t = topic({ sessions: [collect(0), chal(2, 10, 10), chal(18, 6, 6)] });
    const q = evaluate(t, D(20), []);
    expect(q.state).toBe('FRESH');
    expect(q.priority).toBe(0);
  });

  it('desempenho < 55% manda reaprender, não revisar', () => {
    const t = topic({ sessions: [collect(0), chal(2, 12, 5)] });
    const q = evaluate(t, D(5), []);
    expect(q.state).toBe('RELEARN');
    expect(q.action).toMatch(/COLLECT/);
  });

  it('opcional esquecido NÃO passa na frente de núcleo novo', () => {
    const optForgotten = topic({ code: 'B10', tier: 'OPCIONAL', blockCode: 'M00', order: 9, sessions: [collect(0), chal(2, 10, 8)] });
    const coreNew = topic({ code: 'TG03', tier: 'NUCLEO', blockCode: 'M00', order: 1 });
    const q = buildSingleQueue([optForgotten, coreNew], ['M00'], D(200));
    expect(q[0].code).toBe('TG03');
  });

  it('tópico que trava bloco aberto sobe na fila', () => {
    const s = [collect(0), chal(2, 10, 8)];
    const plain = evaluate(topic({ code: 'A', sessions: s }), D(40), []);
    const block = evaluate(topic({ code: 'B', sessions: s, blocking: true }), D(40), []);
    expect(block.priority).toBeGreaterThan(plain.priority);
  });

  it('todo item da fila carrega o motivo legível (o erro tem que ser visível)', () => {
    const ts = [topic({ code: 'A', sessions: [collect(0), chal(2, 10, 8)] }), topic({ code: 'B', blockCode: 'M00', order: 2 })];
    for (const q of buildSingleQueue(ts, ['M00'], D(60))) {
      expect(q.why.length).toBeGreaterThan(8);
      expect(q.action.length).toBeGreaterThan(4);
    }
  });

  it('munição inédita diminui conforme as questões são usadas', () => {
    const t = topic({ ammoEmbasamento: 20, sessions: [collect(0), chal(2, 3, 3, ['EMB:1', 'EMB:2', 'EMB:3'])] });
    expect(evaluate(t, D(5), []).ammoLeft.embasamento).toBe(17);
  });

  it('cortado nunca entra na fila', () => {
    const q = buildSingleQueue([topic({ code: 'BN01', tier: 'CORTADO', sessions: [] })], ['M00'], D(1));
    expect(q).toHaveLength(0);
  });
});

describe('veredito por faixa de acerto', () => {
  it('reproduz exatamente as faixas das folhas HTML', () => {
    expect(verdict(0.9, 'CH1').outcome).toBe('CLOSE');
    expect(verdict(0.78, 'CH1').outcome).toBe('RETRY');
    expect(verdict(0.6, 'CH1').outcome).toBe('DIRECTED_REVIEW');
    expect(verdict(0.4, 'CH1').outcome).toBe('BACK_TO_COLLECT');
    expect(verdict(0.72, 'CH2').outcome).toBe('CLOSE');
    expect(verdict(0.65, 'CH2').outcome).toBe('DIRECTED_REVIEW');
    expect(verdict(0.82, 'RETRY').outcome).toBe('CLOSE');
  });
  it('as fronteiras das faixas são inclusivas embaixo', () => {
    expect(verdict(P.P_CLOSE, 'CH1').outcome).toBe('CLOSE');
    expect(verdict(P.P_RETRY, 'CH1').outcome).toBe('RETRY');
    expect(verdict(P.P_DIRECTED, 'CH1').outcome).toBe('DIRECTED_REVIEW');
  });
});

describe('fechamento de módulo', () => {
  it('núcleo exige dois challenges aprovados; padrão exige um', () => {
    const s = [collect(0), chal(2, 12, 11)];
    expect(isClosed(topic({ tier: 'NUCLEO', sessions: s }))).toBe(false);
    expect(isClosed(topic({ tier: 'PADRAO', sessions: s }))).toBe(true);
    expect(isClosed(topic({ tier: 'NUCLEO', sessions: [...s, chal(9, 6, 5)] }))).toBe(true);
  });
});

// ============================================================
// v2 — porte do modelo do Notion
// ============================================================
import { estimateDifficulty, calibration } from './difficulty';
import { confidence, rankOf, examBoost } from './score';

const chalP = (day: number, n: number, c: number, pred?: number): SessionInput => ({
  kind: 'CHALLENGE', questionsTotal: n, questionsCorrect: c, occurredAt: D(day), predictedAccuracy: pred ?? null,
});

describe('dificuldade observada', () => {
  it('sem dados, usa a sensação apenas como prior', () => {
    const d = estimateDifficulty([], 'VERY_HARD');
    expect(d.source).toBe('PRIOR');
    expect(d.value).toBeGreaterThan(0.7);
  });

  it('a sensação perde peso conforme os dados chegam (prazo de validade)', () => {
    const good = [chalP(1, 10, 10), chalP(5, 10, 9), chalP(12, 10, 10)];
    const d = estimateDifficulty(good, 'VERY_HARD');
    expect(d.source).toBe('OBSERVED');
    expect(d.value).toBeLessThan(0.35); // desempenho venceu a sensação de "muito difícil"
  });

  it('sensação de fácil não sobrevive a desempenho ruim', () => {
    const bad = [chalP(1, 10, 5), chalP(5, 10, 4), chalP(12, 10, 6)];
    const d = estimateDifficulty(bad, 'VERY_EASY');
    expect(d.value).toBeGreaterThan(0.6);
  });

  it('dificuldade freia o crescimento do intervalo, sem alterar a confiança direto', () => {
    const hist = [collect(0), chal(2, 10, 9), chal(9, 10, 9)];
    const easy = replay(hist, 0).stability;
    const hard = replay(hist, 0.9).stability;
    expect(hard).toBeLessThan(easy);
    expect(hard).toBeGreaterThan(0);
  });

  it('dificuldade nunca AGRAVA a perda (só amortece o ganho)', () => {
    // isola UMA sessão de ganho negativo: o multiplicador tem de ser idêntico,
    // porque punir duas vezes o mesmo fracasso é o erro que o Notion cometia.
    const fail = [collect(0), chal(2, 10, 2)];
    expect(replay(fail, 0.9).stability).toBeCloseTo(replay(fail, 0).stability, 6);
    // e o ganho positivo, sim, é amortecido
    const win = [collect(0), chal(2, 10, 9)];
    expect(replay(win, 0.9).stability).toBeLessThan(replay(win, 0).stability);
  });

  it('recaídas após fechar aumentam a dificuldade estimada', () => {
    const stable = [chalP(1, 10, 9), chalP(10, 10, 9), chalP(20, 10, 9)];
    const fragile = [chalP(1, 10, 9), chalP(10, 10, 4), chalP(20, 10, 9)];
    expect(estimateDifficulty(fragile, null).value).toBeGreaterThan(estimateDifficulty(stable, null).value);
    expect(estimateDifficulty(fragile, null).signals.relearnEvents).toBe(1);
  });

  it('sempre entrega explicação legível e auditável', () => {
    const d = estimateDifficulty([chalP(1, 12, 7), chalP(8, 12, 11)], 'NORMAL');
    expect(d.explanation).toMatch(/acerto médio/);
  });
});

describe('calibração (substitui Dunning-Kruger)', () => {
  it('sem previsões, não penaliza nada', () => {
    expect(calibration([chal(1, 10, 5), chal(5, 10, 5), chal(9, 10, 5)])).toBeNull();
  });

  it('detecta superconfiança medida, não sentida', () => {
    const c = calibration([chalP(1, 10, 5, 0.9), chalP(5, 10, 6, 0.9), chalP(9, 10, 5, 0.85)])!;
    expect(c.overconfident).toBe(true);
    expect(c.bias).toBeGreaterThan(0.15);
    expect(c.message).toMatch(/superestima/);
  });

  it('detecta subestimação e sugere avançar', () => {
    const c = calibration([chalP(1, 10, 9, 0.6), chalP(5, 10, 10, 0.6), chalP(9, 10, 9, 0.65)])!;
    expect(c.overconfident).toBe(false);
    expect(c.message).toMatch(/subestima/);
  });

  it('superconfiança desconta da confiança exibida', () => {
    const over = calibration([chalP(1, 10, 5, 0.95), chalP(5, 10, 5, 0.95), chalP(9, 10, 5, 0.95)])!;
    expect(confidence(60, 0.9, over)).toBeLessThan(confidence(60, 0.9, null));
  });
});

describe('confiança 0–10 e faixas do Skyrim', () => {
  it('só ler a aula NÃO produz confiança (antídoto da ilusão de fluência)', () => {
    const st = replay([collect(0), collect(3), collect(6)]);
    expect(confidence(st.stability, 1.0, null)).toBeLessThan(2);
    expect(rankOf(confidence(st.stability, 1.0, null), false)).toBe('Novice');
  });

  it('exige as duas coisas: retenção alta E estabilidade madura', () => {
    expect(confidence(2, 1.0, null)).toBeLessThan(1);   // fresco mas raso
    expect(confidence(180, 0.2, null)).toBeLessThan(2); // maduro mas esquecido
    expect(confidence(180, 0.95, null)).toBeGreaterThan(8);
  });

  it('trajetória completa de núcleo chega a Master', () => {
    const hist: SessionInput[] = [collect(0)];
    let day = 0;
    for (let i = 0; i < 7; i++) { day += Math.max(1, Math.round(replay(hist).stability)); hist.push(chal(day, 6, 6)); }
    const st = replay(hist);
    expect(rankOf(confidence(st.stability, 0.95, null), false)).toBe('Master');
  });

  it('congelado é ESTADO, não número mágico na escala', () => {
    const t = topic({ frozen: true, sessions: [collect(0), chal(2, 10, 9)] });
    const q = evaluate(t, D(90), []);
    expect(q.state).toBe('FROZEN');
    expect(q.priority).toBe(0);
    expect(q.rank).toBe('Frozen');
    expect(buildSingleQueue([t], ['M00'], D(90))).toHaveLength(0);
  });

  it('keepStudying fura o teto e traz de volta à fila', () => {
    const s = [collect(0), chal(2, 10, 10), chal(18, 6, 6)];
    expect(evaluate(topic({ sessions: s }), D(20), []).state).toBe('FRESH');
    expect(evaluate(topic({ sessions: s, keepStudying: true }), D(20), []).state).toBe('DUE');
  });

  it('confiança e prioridade são eixos independentes', () => {
    const hist: SessionInput[] = [collect(0)];
    let day = 0;
    for (let i = 0; i < 7; i++) { day += Math.max(1, Math.round(replay(hist).stability)); hist.push(chal(day, 6, 6)); }
    const q = evaluate(topic({ sessions: hist }), D(day + 250), []);
    expect(q.rank).toMatch(/Expert|Master/); // sabe bem
    expect(q.priority).toBeGreaterThan(0);   // e ainda assim está na fila
  });
});

describe('provas: rampa de semanas, não pico de véspera', () => {
  it('uma prova a 7 dias move a fila de forma perceptível', () => {
    expect(examBoost(D(0), D(7)).boost).toBeGreaterThan(1.4);
    expect(examBoost(D(0), D(21)).boost).toBeGreaterThan(1.05);
  });
  it('sem prova, boost neutro', () => {
    expect(examBoost(D(0), null).boost).toBe(1);
    expect(examBoost(D(10), D(5)).boost).toBe(1); // prova passada
  });
  it('na véspera, o teto de retenção é relaxado', () => {
    const s = [collect(0), chal(2, 10, 10), chal(18, 6, 6)];
    expect(evaluate(topic({ sessions: s }), D(20), []).state).toBe('FRESH');
    expect(evaluate(topic({ sessions: s, examAt: D(22) }), D(20), []).state).toBe('DUE');
  });
});

describe('avisos', () => {
  it('alerta quem só relê sem resolver questão', () => {
    const q = evaluate(topic({ sessions: [collect(0), collect(4), collect(8)] }), D(10), []);
    expect(q.flags.some((f) => /releitura/.test(f))).toBe(true);
  });
});

// ============================================================
// v3 — trilhas paralelas (base GPE + matérias da faculdade)
// ============================================================
import { buildQueue as buildTrackQueues } from './score';

const GPE: TrackConfig = { code: 'GPE', name: 'Base', sequencing: 'FRONTIER', blockOrder: ['M00', 'M01'], slots: 2 };
const FAC: TrackConfig = { code: 'FAC', name: 'Faculdade', sequencing: 'OPEN', blockOrder: ['CALC1', 'FIS1'], slots: 2 };

const uni = (over: Partial<TopicInput> = {}): TopicInput => ({
  code: 'U01', name: 'Assunto', tier: 'PADRAO', blockCode: 'CALC1', order: 1, trackCode: 'FAC',
  ammoEmbasamento: null, ammoAprofundamento: null, sessions: [], ...over,
});

describe('trilhas: anti-atropelamento', () => {
  it('a base NÃO é atropelada por matérias com prova (o bug estrutural da fila única)', () => {
    // base bem cuidada, sem prazo
    const base = [1, 2, 3].map((i) =>
      topic({ code: `B0${i}`, blockCode: 'M00', order: i, sessions: [collect(0), chal(2, 12, 11), chal(20, 8, 7)] }),
    );
    // 7 disciplinas negligenciadas com prova chegando
    const facul = [10, 13, 17, 21, 24, 28, 31].map((p, i) =>
      uni({ code: `U0${i}`, order: i, examAt: D(60 + p), sessions: [collect(40), chal(42, 10, 6)] }),
    );
    const queues = buildTrackQueues([...base, ...facul], [GPE, FAC], D(60));
    const pick = dailyPick(queues);

    expect(queues).toHaveLength(2);
    // com vagas garantidas, a base SEMPRE aparece na seleção do dia
    expect(pick.filter((q) => q.trackCode === 'GPE').length).toBe(2);
    expect(pick.filter((q) => q.trackCode === 'FAC').length).toBe(2);
  });

  it('vaga de trilha vazia não é redistribuída (não reabre o atropelamento)', () => {
    const facul = [1, 2, 3, 4].map((i) => uni({ code: `U0${i}`, order: i, sessions: [collect(0), chal(2, 10, 5)] }));
    const pick = dailyPick(buildTrackQueues(facul, [GPE, FAC], D(40)));
    expect(pick).toHaveLength(2);
    expect(pick.every((q) => q.trackCode === 'FAC')).toBe(true);
  });

  it('urgência compete dentro da trilha, nunca entre trilhas', () => {
    const base = topic({ code: 'B01', blockCode: 'M00', order: 1, sessions: [collect(0), chal(2, 10, 9)] });
    const urgent = uni({ code: 'U01', examAt: D(31), sessions: [collect(0), chal(2, 10, 4)] });
    const queues = buildTrackQueues([base, urgent], [GPE, FAC], D(30));
    expect(queues.find((q) => q.track.code === 'GPE')!.items[0].code).toBe('B01');
    expect(queues.find((q) => q.track.code === 'FAC')!.items[0].code).toBe('U01');
  });
});

describe('trilha OPEN (faculdade)', () => {
  it('não aplica fronteira: assunto novo não fica preso atrás de anterior aberto', () => {
    const ts = [
      uni({ code: 'U01', blockCode: 'CALC1', order: 1 }),
      uni({ code: 'U02', blockCode: 'CALC1', order: 2 }),
      uni({ code: 'U03', blockCode: 'FIS1', order: 1 }), // outro bloco/disciplina
    ];
    const f = frontier(ts, FAC);
    expect(f).toContain('U03'); // em FRONTIER isso estaria travado
    expect(f.length).toBeLessThanOrEqual(3);
  });

  it('mas tem teto: 20 assuntos novos não inundam a fila', () => {
    const many = Array.from({ length: 20 }, (_, i) => uni({ code: `U${i}`, order: i }));
    expect(frontier(many, FAC).length).toBe(3);
  });

  it('a base continua com fronteira estrita', () => {
    const ts = [
      topic({ code: 'A1', blockCode: 'M00', order: 1 }),
      topic({ code: 'A2', blockCode: 'M00', order: 2 }),
      topic({ code: 'Z1', blockCode: 'M01', order: 1 }),
    ];
    expect(frontier(ts, GPE)).toEqual(['A1', 'A2']);
  });

  it('tópico inativo (assunto ainda não dado em aula) sai da fila', () => {
    const t = uni({ code: 'U09', active: false });
    expect(evaluate(t, D(10), ['U09']).state).toBe('LOCKED');
    expect(frontier([t], FAC)).toHaveLength(0);
  });
});

describe('banco de questões não rastreado', () => {
  it('distingue "não rastreado" (null) de "munição esgotada" (0)', () => {
    const untracked = evaluate(uni({ sessions: [collect(0), chal(2, 10, 7)] }), D(30), []);
    expect(untracked.ammoLeft.embasamento).toBeNull();

    const exhausted = evaluate(
      topic({ ammoEmbasamento: 2, sessions: [collect(0), chal(2, 2, 1, ['EMB:1', 'EMB:2'])] }),
      D(30), [],
    );
    expect(exhausted.ammoLeft.embasamento).toBe(0);
  });

  it('não promete contagem de questões inéditas que não sabe rastrear', () => {
    const q = evaluate(uni({ sessions: [collect(0), chal(2, 10, 7)] }), D(30), []);
    expect(q.action).not.toMatch(/inéditas/);
    expect(q.action).toMatch(/questões novas/);
  });

  it('sampleSize funciona sem banco declarado', () => {
    const t = uni();
    expect(sampleSize(t, 'CH1')).toBeGreaterThan(0);
    expect(sampleSize(t, 'CH2')).toBeGreaterThan(0);
    expect(sampleSize(t, 'REVIEW')).toBeGreaterThan(0);
  });
});
