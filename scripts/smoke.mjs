/**
 * VERIFICAÇÃO DA API, com o servidor de pé. Exercita a superfície inteira e desfaz tudo
 * no fim — rode quantas vezes quiser.
 *
 *   npm run dev            (num terminal)
 *   npm run check:api      (noutro)
 *
 * A porta vem de PORT, porque o `next dev` pula para 3001 quando a 3000 está ocupada.
 *
 * O script MONTA O PRÓPRIO CENÁRIO (matéria TST, período de teste, tópicos, sessões) em
 * vez de assertar códigos de um seed. É o que permite rodá-lo contra o seu banco real, que
 * muda toda vez que você estuda: os números exatos que ele cobra são os que ele mesmo
 * criou. No fim, compara o board com o snapshot tirado no começo — se sobrou lixo do
 * teste, essa comparação acusa.
 */
const BASE = `http://localhost:${process.env.PORT ?? 3000}`;
let fails = 0;
const ok = (n, c, extra = '') => { console.log(`  ${c ? '✓' : '✗'} ${n}${extra ? ' — ' + extra : ''}`); if (!c) fails++; };
const j = async (m, p, b) => {
  const r = await fetch(BASE + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const head = (s) => console.log(`\n── ${s} ${'─'.repeat(Math.max(0, 60 - s.length))}`);
const die = (msg, r) => { console.error(`\nABORTADO: ${msg}\n  status=${r?.status} body=${JSON.stringify(r?.body)?.slice(0, 300)}`); process.exit(1); };

// ============ 0. snapshot e fixture ============
head('cenário de teste');
const inicial = (await j('GET', '/api/board')).body;
if (!inicial?.lanes) die('o servidor não respondeu /api/board — `npm run dev` está de pé?', { body: inicial });
const faixasIniciais = inicial.lanes.length;
const topicosIniciais = inicial.topics.length;
/** um tópico QUALQUER que já existia — para os testes que precisam de "de outra matéria". */
const alheio = inicial.topics[0]?.code;
console.log(`  banco atual: ${faixasIniciais} faixa(s), ${topicosIniciais} tópico(s)`);

let r = await j('POST', '/api/blocks', { code: 'TST', title: 'Matéria de teste', color: 'pink' });
if (r.status !== 201) die('não consegui criar a matéria TST (sobrou de uma rodada anterior?)', r);
ok('cria matéria de teste', r.status === 201);

r = await j('POST', '/api/blocks/TST/topics', { text: 'Assunto um\nAssunto dois\nTST9 | Assunto com código' });
ok('criação em lote', r.body?.created === 3, r.body?.topics?.map((t) => t.code).join(', '));
const [t1, t2, t3] = (r.body?.topics ?? []).map((t) => t.code);
if (!t3) die('o lote não devolveu os 3 tópicos', r);

// ============ 1. registrar sessão ============
head('registrar sessão (o fluxo quente)');
// Um Collect antes, de propósito: a PRIMEIRA sessão de um tópico ancora em S0 seja qual
// for o desempenho (score.ts:113) — é só da segunda em diante que o acerto multiplica.
// Sem esse Collect, editar 6/10 para 10/10 não mexeria em nada e o teste mediria o nada.
r = await j('POST', '/api/sessions', { topicCode: t1, kind: 'COLLECT' });
const sidCollect = r.body?.session?.id;
const st0 = r.body?.queueItem?.stability ?? 0;

r = await j('POST', '/api/sessions', { topicCode: t1, kind: 'CHALLENGE', questionsTotal: 10, questionsCorrect: 6, predictedAccuracy: 0.9 });
ok('grava e devolve 201', r.status === 201);
ok('infere a etapa sem eu informar', r.body?.stage === 'CH1', `stage=${r.body?.stage}`);
ok('devolve a faixa de desempenho', !!r.body?.band, `${r.body?.band?.band} (${r.body?.band?.tone})`);
ok('devolve o veredito do motor', !!r.body?.verdict, r.body?.verdict?.outcome);
ok('acusa superconfiança da sessão', r.body?.overconfident === true, 'previu 90%, acertou 60%');
ok('devolve o board junto', !!r.body?.board);
const sid = r.body?.session?.id;
const st1 = r.body?.queueItem?.stability;
ok('o Challenge mexe no intervalo herdado do Collect', st1 !== st0, `${st0.toFixed(1)}d → ${st1?.toFixed(1)}d`);

r = await j('PATCH', `/api/sessions/${sid}`, { questionsCorrect: 10 });
ok('editar acertos recalcula na hora', r.body?.queueItem?.stability > st1, `${st1?.toFixed(1)}d → ${r.body?.queueItem?.stability?.toFixed(1)}d`);
r = await j('PATCH', `/api/sessions/${sid}`, { questionsCorrect: 99 });
ok('rejeita acertos maiores que o total', r.status === 400, r.body?.error);
r = await j('DELETE', `/api/sessions/${sid}`);
ok('apagar a sessão desfaz o efeito', Math.abs((r.body?.queueItem?.stability ?? -1) - st0) < 1e-9, `voltou a ${r.body?.queueItem?.stability?.toFixed(1)}d`);
await j('DELETE', `/api/sessions/${sidCollect}`);

head('CONNECT é um tipo de verdade');
r = await j('POST', '/api/sessions', { topicCode: t1, kind: 'CONNECT' });
ok('aceita CONNECT', r.status === 201, `stage=${r.body?.stage}`);
ok('não gera veredito (não há questão para julgar)', r.body?.verdict === null);
if (r.body?.session?.id) await j('DELETE', `/api/sessions/${r.body.session.id}`);
r = await j('POST', '/api/sessions', { topicCode: t1, kind: 'CHALLENGE', questionsTotal: 0, questionsCorrect: 0 });
ok('recusa Challenge sem questão', r.status === 400, r.body?.error);

// ============ 2. período governa a faixa ============
head('período governa a faixa');
r = await j('POST', '/api/periods', { name: 'Teste 2027', start: '2027-08-01', end: '2027-12-20' });
const pid = r.body?.period?.id;
ok('cria período futuro', r.status === 201);
let board = r.body?.board;
ok('período futuro NÃO cria faixa', !board?.lanes.some((l) => l.code === `P${pid}`), `faixas: ${board?.lanes.map((l) => l.code).join(', ')}`);

r = await j('PATCH', '/api/blocks/TST', { periodId: pid });
board = r.body?.board;
ok('mover a matéria para o período futuro oculta os 3', board?.hidden.filter((h) => h.blockCode === 'TST' && h.reason === 'FUTURE_PERIOD').length === 3);

r = await j('PATCH', `/api/periods/${pid}`, { start: '2026-01-01', end: '2030-01-01' });
board = r.body?.board;
ok('tornar o período atual cria a faixa', board?.lanes.some((l) => l.code === `P${pid}`));
ok('e os tópicos entram na fila', board?.lanes.find((l) => l.code === `P${pid}`)?.rows.length === 3);
ok('a Base continua sendo a primeira faixa', board?.lanes[0].code === 'BASE');

r = await j('PATCH', `/api/periods/${pid}`, { end: '2026-01-02' });
board = r.body?.board;
ok('encerrar o período tira os tópicos da fila', !board?.lanes.some((l) => l.code === `P${pid}`));
ok('e diz por quê', board?.hidden.filter((h) => h.blockCode === 'TST' && h.reason === 'ENDED_PERIOD').length === 3);

r = await j('PATCH', `/api/topics/${t2}`, { longTerm: true });
board = r.body?.board;
ok('"longo prazo" tira o tópico dos ocultos', !board?.hidden.some((h) => h.code === t2));
r = await j('GET', `/api/topics/${t2}`);
ok('e ele passa a pertencer à faixa Base', r.body?.topic?.lane === 'BASE');
// A fronteira só disputa entre tópicos INÉDITOS (score.ts:171). Se todo tópico das
// matérias-base já foi estudado, o migrado vira a fronteira legitimamente — então a
// asserção só faz sentido quando existe um inédito nativo para ficar na frente dele.
board = (await j('GET', '/api/board')).body;
const ineditoNativo = board.lanes.find((l) => l.code === 'BASE')
  ?.rows.find((x) => x.state === 'NEW' && x.blockCode !== 'TST');
if (ineditoNativo) {
  ok('nunca estudado, o migrado NÃO fura a fronteira pedagógica',
     r.body?.queueItem?.state === 'LOCKED', `${ineditoNativo.code} vem antes · ${r.body?.queueItem?.why}`);
} else {
  console.log('  — fronteira: nenhum tópico inédito nas matérias-base, o migrado assume por direito');
}
ok('de um jeito ou de outro, ele aparece — na fila ou na gaveta',
   board.secondary.some((s) => s.code === t2) || board.lanes.some((l) => l.rows.some((x) => x.code === t2)));

r = await j('PATCH', '/api/blocks/TST', { periodId: null });
board = r.body?.board;
ok('tirar o período tira a matéria dos ocultos', !board?.hidden.some((h) => h.blockCode === 'TST'));

// ============ 3. provas ============
head('provas');
r = await j('POST', '/api/exams', { blockCode: 'TST', date: '2030-05-10' });
const eid = r.body?.exam?.id;
ok('cria prova com rótulo automático', r.body?.exam?.label === 'P1');
r = await j('PATCH', `/api/exams/${eid}`, { topicCodes: [t3] });
ok('marcar cobertura parcial', r.body?.board?.exams.find((e) => e.id === eid)?.topicCodes.length === 1);
if (alheio) {
  r = await j('PATCH', `/api/exams/${eid}`, { topicCodes: [alheio] });
  ok('recusa tópico de outra matéria', r.status === 400, r.body?.error);
}

// ============ 4. a gaveta explica quem está fora ============
head('nada some sem explicação');
await j('PATCH', `/api/topics/${t3}`, { active: false });
board = (await j('GET', '/api/board')).body;
ok('a gaveta explica o inativo', board.secondary.some((s) => s.code === t3 && s.action === 'inativo'));

r = await j('POST', '/api/prereqs', { dependentCode: t1, prerequisiteCode: t2 });
ok('cria pré-requisito', r.status === 201 || r.status === 200, r.body?.error);
board = (await j('GET', '/api/board')).body;
ok('a gaveta explica o preso por pré-requisito',
   board.secondary.some((s) => s.code === t1 && s.state === 'LOCKED' && /pré-requisito|fronteira/.test(s.why)));
await j('DELETE', '/api/prereqs', { dependentCode: t1, prerequisiteCode: t2 });
await j('PATCH', `/api/topics/${t3}`, { active: true });

// ============ 5. exclusões: números exatos antes de apagar ============
head('exclusões dizem o estrago exato');
// 2 sessões e 2 subtópicos criados agora — os números cobrados abaixo são estes.
await j('POST', '/api/sessions', { topicCode: t1, kind: 'COLLECT' });
await j('POST', '/api/sessions', { topicCode: t1, kind: 'CHALLENGE', questionsTotal: 4, questionsCorrect: 3 });
await j('POST', '/api/topics', { name: 'Sub um', blockCode: 'TST', parentCode: t1 });
await j('POST', '/api/topics', { name: 'Sub dois', blockCode: 'TST', parentCode: t1 });

r = await j('DELETE', `/api/topics/${t1}`);
ok('tópico sem ?confirm recusa e conta', r.status === 400 && r.body?.sessionsDeleted === 2 && r.body?.subtopicsDeleted === 2,
   `${r.body?.sessionsDeleted} sessões, ${r.body?.subtopicsDeleted} subtópicos`);
r = await j('DELETE', '/api/blocks/TST');
ok('matéria sem ?confirm recusa e conta', r.status === 400 && r.body?.topicsDeleted === 5,
   `${r.body?.topicsDeleted} tópicos, ${r.body?.sessionsDeleted} sessões`);
r = await j('GET', `/api/topics/${t1}`);
ok('e nada foi apagado', r.status === 200);

// ============ 6. imutáveis e validações ============
head('regras que não podem ceder');
r = await j('PATCH', `/api/topics/${t1}`, { code: 'OUTRO' });
ok('code do tópico é imutável', r.status === 400 || (await j('GET', `/api/topics/${t1}`)).status === 200);
r = await j('PATCH', '/api/blocks/TST', { color: 'ciano' });
ok('recusa cor fora da paleta', r.status === 400, r.body?.error);
r = await j('POST', '/api/topics', { name: 'Sem matéria' });
ok('tópico exige matéria', r.status === 400, r.body?.error);
r = await j('POST', '/api/blocks/TST/topics', { text: 'X1 | Um\nX1 | Outro' });
ok('lote recusa código duplicado na lista', r.status === 400, r.body?.error);
r = await j('POST', '/api/blocks/TST/topics', { text: `${t1} | Colide com existente` });
ok('lote recusa código já usado no banco', r.status === 400, r.body?.error);

// ============ 7. configurações ============
head('configurações');
const tituloOriginal = inicial.pageTitle;
r = await j('PATCH', '/api/settings', { pageTitle: 'Ad Astra et Ultra' });
ok('título da página persiste', r.body?.board?.pageTitle === 'Ad Astra et Ultra');
await j('PATCH', '/api/settings', { pageTitle: tituloOriginal });

// ============ limpeza ============
head('limpeza');
r = await j('DELETE', '/api/blocks/TST?confirm=true');
ok('remove a matéria de teste', r.status === 200, `${r.body?.topicsDeleted} tópicos`);
r = await j('DELETE', `/api/periods/${pid}`);
ok('remove o período de teste', r.status === 200);

const final = (await j('GET', '/api/board')).body;
ok('o board volta exatamente ao estado inicial',
   final.lanes.length === faixasIniciais && final.topics.length === topicosIniciais,
   `${final.lanes.length} faixa(s), ${final.topics.length} tópico(s) — esperado ${faixasIniciais} e ${topicosIniciais}`);
ok('o título volta ao original', final.pageTitle === tituloOriginal);

head('nada existe sem aparecer em algum lugar');
const naFila = new Set(final.lanes.flatMap((l) => l.rows.map((x) => x.code)));
const naGaveta = new Set([...final.secondary.map((s) => s.code), ...final.hidden.map((h) => h.code)]);
const raizes = final.topics.filter((t) => !t.parentCode);
const sumidos = raizes.filter((t) => !naFila.has(t.code) && !naGaveta.has(t.code));
ok('todo tópico-raiz está na fila OU na gaveta', sumidos.length === 0, sumidos.map((t) => t.code).join(', ') || 'nenhum sumido');
ok('toda linha da gaveta explica o motivo', final.secondary.every((s) => s.why && s.why.length > 10));

console.log(fails ? `\n${fails} FALHA(S)` : '\nTudo passou.');
process.exit(fails ? 1 : 0);
