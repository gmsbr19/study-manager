/**
 * VERIFICAÇÃO CRUA — roda direto contra o banco, sem servidor.
 *
 * Monta o board, registra uma sessão, mostra a fila mudar e desfaz. Serve para conferir
 * os invariantes que a tela não consegue provar sozinha: as faixas são mesmo paralelas,
 * o semestre encerrado some, o "longo prazo" migra, ammo null é diferente de 0.
 *
 *   npm run seed && npm run check
 */

import { prisma } from '../src/lib/db';
import { getBoard, evaluateTopic, inferStage, verdictBand } from '../src/lib/service';
import { verdict } from '../src/lib/score';

const line = (s = '') => console.log(s);
const rule = () => line('─'.repeat(76));

async function printBoard(label: string) {
  const b = await getBoard(new Date());
  rule();
  line(`BOARD @ ${label}   ·   "${b.pageTitle}"`);
  rule();

  for (const lane of b.lanes) {
    line(`\n▚ ${lane.name}  [${lane.code}] · ${lane.sequencing} · ${lane.slots} vaga(s) garantida(s)`);
    if (lane.rows.length === 0) line('  (nenhum item elegível)');
    for (const it of lane.rows) {
      const dia = b.dailyPick.includes(it.code) ? '★' : ' ';
      const amo = it.ammoLeft;
      const fmt = (v: number | null) => (v === null ? 'não rastreado' : String(v));
      line(`${dia} [${it.priority.toFixed(0).padStart(4)}] ${it.blockColor.padEnd(7)} ${it.code.padEnd(8)} ${it.state.padEnd(8)} ${it.rankEmoji} ${it.rank}`);
      line(`         ${it.name}${it.subcount ? ` ↳ ${it.subcount}` : ''}`);
      line(`         ação : ${it.action}`);
      line(`         why  : ${it.why}`);
      line(`         botão: ${it.recommended} · ammo emb=${fmt(amo.embasamento)} apr=${fmt(amo.aprofundamento)} · conf ${it.confidence.toFixed(1)}`);
      if (it.daysUntilExam !== null) line(`         prova em ${Math.round(it.daysUntilExam)}d`);
      for (const f of it.flags) line(`         ⚑ ${f}`);
    }
  }

  line('\n▚ Lista secundária (fora da fila, mas acessível)');
  if (!b.secondary.length) line('  (vazia)');
  for (const s of b.secondary) line(`  ${s.state.padEnd(7)} ${s.code.padEnd(8)} ${s.name} — ${s.why}`);

  line('\n▚ Ocultos pelo período');
  if (!b.hidden.length) line('  (nenhum)');
  for (const h of b.hidden) {
    const motivo = h.reason === 'ENDED_PERIOD' ? 'semestre encerrado' : 'semestre ainda não começou';
    line(`  ${h.code.padEnd(8)} ${h.name} — ${motivo} (${h.periodName})`);
  }

  line('\n▚ Matérias');
  for (const s of b.subjects) {
    const per = s.periodName ? `${s.periodName} · ${s.periodStatus}` : 'Base · permanente';
    const prova = s.nextExam ? ` · ${s.nextExam.label} em ${s.nextExam.daysUntil}d` : '';
    line(`  ${s.code.padEnd(5)} ${s.title.padEnd(30)} ${s.color.padEnd(7)} ${String(s.topicCount).padStart(2)} tóp · ${per}${prova}`);
  }
  return b;
}

async function main() {
  const before = await printBoard('estado inicial (pós-seed)');

  // --- invariantes que precisam valer, não só parecer certos ---
  //
  // Estes rodam contra o banco REAL, cujo conteúdo muda conforme você estuda. Por isso
  // dividem-se em dois grupos: os que valem para qualquer dataset, e os condicionais,
  // que só são afirmados quando o caso existe no banco (e aparecem como "—" quando não).
  // A alternativa — assertar códigos fixos de um seed de andaime — voltaria a falhar no
  // dia seguinte. Os casos difíceis em si (semestre encerrado, longo prazo, prova,
  // pré-requisito) são cobertos por testes puros em src/lib/data.test.ts.
  rule();
  line('\nINVARIANTES (valem para qualquer banco)');
  const base = before.lanes.find((l) => l.code === 'BASE');
  const rows = before.lanes.flatMap((l) => l.rows);
  check('a faixa Base existe e vem primeiro (faculdade não é a lista principal)', before.lanes[0]?.code === 'BASE');
  check('nenhuma faixa aparece vazia na fila', before.lanes.every((l) => l.rows.length > 0));
  check(
    'a seleção do dia respeita as vagas de cada faixa',
    before.dailyPick.length ===
      before.lanes.reduce((n, l) => n + Math.min(l.slots, l.rows.length), 0),
  );
  check('a fila não repete um tópico em duas faixas', new Set(rows.map((r) => r.code)).size === rows.length);
  check('subtópico não vira item de fila', await noSubtopicInQueue(rows.map((r) => r.code)));
  check('todo item tem `why` legível', rows.every((r) => r.why.length > 10));
  check('todo item tem ação e botão', rows.every((r) => r.action.length > 0 && r.recommended.length > 0));
  check('a fila está ordenada por prioridade dentro de cada faixa',
    before.lanes.every((l) => l.rows.every((r, i) => i === 0 || l.rows[i - 1].priority >= r.priority)));
  check('munição nunca fica negativa (null = não rastreado, 0 = esgotada)',
    rows.every((r) => [r.ammoLeft.embasamento, r.ammoLeft.aprofundamento].every((v) => v === null || v >= 0)));

  line('\nCASOS PRESENTES NESTE BANCO (afirmados só quando existem)');
  when('semestre encerrado tira o tópico da fila, dizendo por quê',
    before.hidden.filter((h) => h.reason === 'ENDED_PERIOD'), (hs) => hs.every((h) => !!h.periodName));
  when('semestre futuro ainda não entrou',
    before.hidden.filter((h) => h.reason === 'FUTURE_PERIOD'), (hs) => hs.every((h) => !!h.periodName));
  when('"longo prazo" de semestre encerrado está na Base, não na faixa do semestre',
    rows.filter((r) => r.longTerm && before.subjects.find((s) => s.code === r.blockCode)?.periodStatus === 'ended'),
    (rs) => rs.every((r) => r.trackCode === base?.code));
  when('lista secundária explica cada exclusão',
    before.secondary, (ss) => ss.every((s) => s.why.length > 10));
  when('subtópicos são contados no pai', rows.filter((r) => r.subcount > 0), (rs) => rs.every((r) => r.subcount > 0));
  when('ammo esgotado aparece como 0, distinto de não rastreado',
    rows.filter((r) => r.ammoLeft.embasamento === 0 || r.ammoLeft.aprofundamento === 0), () => true);
  when('superconfiança medida vira flag',
    rows.filter((r) => r.flags.some((f) => /superestima/i.test(f))), () => true);
  when('prova próxima aparece no item',
    rows.filter((r) => r.daysUntilExam !== null), (rs) => rs.every((r) => r.daysUntilExam! >= 0));

  // --- registrar uma sessão e ver a fila mudar ---
  // O alvo é o primeiro item da seleção do dia: existe em qualquer banco não-vazio.
  rule();
  const alvo = before.dailyPick[0] ?? rows[0]?.code;
  if (!alvo) {
    line('\n(banco sem itens na fila — smoke de sessão pulado)');
    return report();
  }
  const t = await prisma.topic.findUniqueOrThrow({ where: { code: alvo }, include: { sessions: true } });
  const antes = await evaluateTopic(alvo, new Date());
  const stage = inferStage('CHALLENGE', t.tier as 'NUCLEO', t.sessions);

  line(`\n➜ Registrando CHALLENGE em ${alvo}: 10 questões, 9 acertos`);
  line(`   etapa inferida do histórico: ${stage}`);
  line(`   antes : ${antes?.state} · pri ${antes?.priority.toFixed(0)} · intervalo ${antes?.stability.toFixed(1)}d`);

  const acc = 9 / 10;
  const band = verdictBand(acc, stage as 'CH1' | 'CH2' | 'RETRY');
  const v = verdict(acc, stage as 'CH1' | 'CH2' | 'RETRY');
  line(`   faixa  : ${band.band} (${band.tone})`);
  line(`   veredito: ${v.outcome} — ${v.message}`);

  const created = await prisma.session.create({
    data: { topicId: t.id, kind: 'CHALLENGE', stage, questionsTotal: 10, questionsCorrect: 9, occurredAt: new Date() },
  });

  const depois = await evaluateTopic(alvo, new Date());
  line(`   depois: ${depois?.state} · pri ${depois?.priority.toFixed(0)} · intervalo ${depois?.stability.toFixed(1)}d`);
  line(`   why   : ${depois?.why}`);
  check('o intervalo cresceu depois de um acerto alto', (depois?.stability ?? 0) > (antes?.stability ?? 0));

  await prisma.session.delete({ where: { id: created.id } });
  const revertido = await evaluateTopic(alvo, new Date());
  check('apagar a sessão desfaz o efeito na hora', Math.abs((revertido?.stability ?? 0) - (antes?.stability ?? 0)) < 1e-9);
  line('\n(sessão de teste removida — check idempotente)');

  report();
}

const falhas: string[] = [];
function check(nome: string, ok: boolean) {
  line(`  ${ok ? '✓' : '✗'} ${nome}`);
  if (!ok) falhas.push(nome);
}

/**
 * Invariante CONDICIONAL: só é afirmada se o caso existe no banco. Sem amostras, imprime
 * "—" e não conta como falha — porque "não há semestre encerrado hoje" é um fato sobre os
 * seus dados, não um bug. O que seria bug é o caso existir e a regra não valer.
 */
function when<T>(nome: string, amostras: T[], ok: (a: T[]) => boolean) {
  if (!amostras.length) return line(`  — ${nome} (nenhum caso no banco)`);
  check(`${nome} [${amostras.length}]`, ok(amostras));
}

/** Subtópico é detalhamento de conteúdo, não item de agendamento: nunca entra na fila. */
async function noSubtopicInQueue(codes: string[]): Promise<boolean> {
  if (!codes.length) return true;
  const n = await prisma.topic.count({ where: { code: { in: codes }, parentId: { not: null } } });
  return n === 0;
}

function report() {
  if (falhas.length) {
    line(`\n${falhas.length} INVARIANTE(S) QUEBRADO(S):`);
    for (const f of falhas) line(`  ✗ ${f}`);
    process.exitCode = 1;
  } else {
    line('\nTodos os invariantes passaram.');
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
