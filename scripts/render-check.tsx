/** Temporário: renderiza cada painel fora do navegador para pegar erro de render. */
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import App from '../src/app/ui/App';
import { TopicPeek } from '../src/app/ui/TopicPeek';
import { SubjectPeek } from '../src/app/ui/SubjectPeek';
import { PeriodPeek } from '../src/app/ui/PeriodPeek';
import { Timeline } from '../src/app/ui/Timeline';
import { Confirm } from '../src/app/ui/Confirm';
import { getBoard, getTopicDetail } from '../src/lib/service';
import { prisma } from '../src/lib/db';
import type { TopicDetail } from '../src/app/ui/types';

const noop = async () => ({ ok: true, data: null, board: null, error: null });

async function main() {
  const board = await getBoard(new Date());
  const fails: string[] = [];
  const render = (nome: string, el: React.ReactElement) => {
    try {
      const html = renderToStaticMarkup(el);
      console.log(`  ✓ ${nome.padEnd(28)} ${html.length} bytes`);
    } catch (e) {
      console.log(`  ✗ ${nome.padEnd(28)} ${(e as Error).message}`);
      fails.push(nome);
    }
  };

  const run = noop as never;

  render('App (fila)', <App initial={board} />);
  render('TopicPeek (rascunho)', (
    <TopicPeek code={null} board={board} run={run} onClose={() => {}}
      onOpenTopic={() => {}} onCreated={() => {}} onConfirm={() => {}} />
  ));
  render('TopicPeek (carregando)', (
    <TopicPeek code="MB02" board={board} run={run} onClose={() => {}}
      onOpenTopic={() => {}} onCreated={() => {}} onConfirm={() => {}} />
  ));

  // painel preenchido: todo tópico do banco, cada um num estado diferente
  for (const t of board.topics) {
    const d = (await getTopicDetail(t.code, new Date())) as unknown as TopicDetail;
    render(`TopicPeek ${t.code} (${d.queueItem?.state ?? 'fora da fila'})`, (
      <TopicPeek code={t.code} initialDetail={d} board={board} run={run}
        onClose={() => {}} onOpenTopic={() => {}} onCreated={() => {}} onConfirm={() => {}} />
    ));
  }
  for (const s of board.subjects) {
    render(`SubjectPeek ${s.code}`, (
      <SubjectPeek code={s.code} board={board} run={run} onClose={() => {}}
        onOpenTopic={() => {}} onConfirm={() => {}} />
    ));
  }
  for (const p of board.periods) {
    render(`PeriodPeek ${p.status}`, (
      <PeriodPeek id={p.id} board={board} run={run} onClose={() => {}}
        onOpenSubject={() => {}} onConfirm={() => {}} />
    ));
  }
  render('PeriodPeek inexistente', (
    <PeriodPeek id={99999} board={board} run={run} onClose={() => {}}
      onOpenSubject={() => {}} onConfirm={() => {}} />
  ));
  render('SubjectPeek inexistente', (
    <SubjectPeek code="NAO_EXISTE" board={board} run={run} onClose={() => {}}
      onOpenTopic={() => {}} onConfirm={() => {}} />
  ));
  render('Timeline', <Timeline periods={board.periods} onOpen={() => {}} />);
  render('Timeline sem datas', <Timeline periods={[]} onOpen={() => {}} />);
  render('Confirm', (
    <Confirm state={{ title: 'T', body: 'B', detail: 'D', deleteLabel: 'Apagar', action: noop as never }}
      onCancel={() => {}} onConfirm={() => {}} />
  ));
  render('App sem nada', (
    <App initial={{ ...board, lanes: [], secondary: [], hidden: [], subjects: [], periods: [], exams: [], topics: [], activePeriod: null }} />
  ));

  console.log(fails.length ? `\n${fails.length} painel(éis) quebrado(s)` : '\nTodos os painéis renderizam.');
  if (fails.length) process.exitCode = 1;
}

main().then(() => prisma.$disconnect());
