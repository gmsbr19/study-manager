/**
 * SEED — dados reais, importados do Notion (Subject DB + Topics DB, export de 25/07/2026).
 *
 * O que veio de lá, e o que não veio:
 *
 *   · 8 matérias, com o código que você já usava (MBA, ARI, TGE, ALG, FME, MEC, TEO, ELM).
 *   · 8 tópicos e 24 sessões, com as datas e os placares reais de cada Challenge.
 *   · Difficulty do Notion vira `selfRating` — e só PRIOR, nunca soma na confiança
 *     (é a correção descrita em difficulty.ts). Só 3 tópicos tinham o campo preenchido.
 *
 * O Notion NÃO tinha: tier, munição contada, previsão de acerto, provas, pré-requisitos
 * nem subtópicos. Nada disso é inventado aqui — tier fica PADRAO, munição fica `null`
 * ("banco não rastreado", que é diferente de 0), e as tabelas de prova/prereq nascem vazias.
 *
 * TODAS as matérias entram SEM período: viram a faixa "Base · permanente" (FRONTIER,
 * ordem pedagógica sua). O "Semestre 3" do Notion (1/1/2026–30/6/2026) foi descartado de
 * propósito — ele já estava vencido no dia do export, e importá-lo tiraria todo tópico da
 * fila. Quando uma disciplina de faculdade de verdade começar, crie o período pela
 * interface e mova a matéria para ele.
 *
 * As datas aqui são ABSOLUTAS, não relativas: são os dias em que você estudou.
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/** Meio-dia local, para nenhum fuso empurrar a sessão para o dia anterior. */
const on = (iso: string) => new Date(`${iso}T12:00:00`);

async function main() {
  // limpeza idempotente (ordem respeita as FKs)
  await prisma.session.deleteMany();
  await prisma.examTopic.deleteMany();
  await prisma.exam.deleteMany();
  await prisma.prereq.deleteMany();
  await prisma.topic.deleteMany();
  await prisma.block.deleteMany();
  await prisma.period.deleteMany();
  await prisma.setting.deleteMany();

  await prisma.setting.create({ data: { key: 'pageTitle', value: 'Plano de Domínio' } });

  // ---------------- Matérias ----------------
  // Cor é identificação de área: azul = Matemática, laranja = Física. O código em texto
  // ao lado é que carrega a distinção entre as matérias da mesma área.
  const mba = await prisma.block.create({
    data: { code: 'MBA', title: 'Matemática Básica', order: 0, color: 'blue' },
  });
  const ari = await prisma.block.create({
    data: { code: 'ARI', title: 'Aritmética', order: 1, color: 'blue' },
  });
  const fme = await prisma.block.create({
    data: { code: 'FME', title: 'Fundamentos de Mecânica', order: 4, color: 'orange' },
  });
  const mec = await prisma.block.create({
    data: { code: 'MEC', title: 'Mecânica', order: 5, color: 'orange' },
  });
  // Geometria, Álgebra, Termodinâmica e Óptica e Eletricidade e Magnetismo existem no
  // Notion sem nenhum tópico ainda — ficam cadastradas e vazias, exatamente como estavam.
  await prisma.block.createMany({
    data: [
      { code: 'TGE', title: 'Geometria', order: 2, color: 'blue' },
      { code: 'ALG', title: 'Álgebra', order: 3, color: 'blue' },
      { code: 'TEO', title: 'Termodinâmica e Óptica', order: 6, color: 'orange' },
      { code: 'ELM', title: 'Eletricidade e Magnetismo', order: 7, color: 'orange' },
    ],
  });

  // ---------------- Matemática Básica ----------------

  await prisma.topic.create({
    data: {
      code: 'MBA01', name: 'Frações e Equações', order: 1, tier: 'PADRAO', blockId: mba.id,
      selfRating: 'EASY', // Notion: Difficulty = Easy
      sessions: {
        create: [
          { kind: 'COLLECT', stage: 'CO', occurredAt: on('2026-04-08') },
          { kind: 'CHALLENGE', stage: 'CH1', questionsTotal: 8, questionsCorrect: 6, occurredAt: on('2026-04-08') },
          { kind: 'CHALLENGE', stage: 'RETRY', questionsTotal: 9, questionsCorrect: 6, occurredAt: on('2026-04-17') },
        ],
      },
    },
  });

  await prisma.topic.create({
    data: {
      code: 'MBA02', name: 'Fatoração e Manipulações Algébricas', order: 2, tier: 'PADRAO', blockId: mba.id,
      sessions: {
        create: [
          { kind: 'COLLECT', stage: 'CO', occurredAt: on('2026-04-17') },
          { kind: 'CHALLENGE', stage: 'CH1', questionsTotal: 4, questionsCorrect: 4, occurredAt: on('2026-04-17') },
          { kind: 'CHALLENGE', stage: 'CH2', questionsTotal: 20, questionsCorrect: 10, occurredAt: on('2026-04-18') },
        ],
      },
    },
  });

  await prisma.topic.create({
    data: {
      code: 'MBA03', name: 'Potenciação e Radiciação', order: 3, tier: 'PADRAO', blockId: mba.id,
      sessions: {
        create: [
          { kind: 'COLLECT', stage: 'CO', occurredAt: on('2026-04-19') },
          { kind: 'CHALLENGE', stage: 'CH1', questionsTotal: 32, questionsCorrect: 23, occurredAt: on('2026-04-19') },
        ],
      },
    },
  });

  await prisma.topic.create({
    data: {
      code: 'MBA04', name: 'Razão e Proporção', order: 4, tier: 'PADRAO', blockId: mba.id,
      sessions: {
        create: [
          { kind: 'COLLECT', stage: 'CO', occurredAt: on('2026-04-20') },
          { kind: 'CHALLENGE', stage: 'CH1', questionsTotal: 7, questionsCorrect: 7, occurredAt: on('2026-04-20') },
          { kind: 'CHALLENGE', stage: 'CH2', questionsTotal: 6, questionsCorrect: 5, occurredAt: on('2026-04-23') },
        ],
      },
    },
  });

  // ---------------- Aritmética ----------------

  await prisma.topic.create({
    data: {
      code: 'ARI01', name: 'Divisibilidade, MDC e MMC', order: 1, tier: 'PADRAO', blockId: ari.id,
      selfRating: 'EASY', // Notion: Difficulty = Easy
      sessions: {
        create: [
          { kind: 'COLLECT', stage: 'CO', occurredAt: on('2026-07-22') },
          { kind: 'CHALLENGE', stage: 'CH1', questionsTotal: 2, questionsCorrect: 2, occurredAt: on('2026-07-22') },
        ],
      },
    },
  });

  // ---------------- Fundamentos de Mecânica ----------------

  // No Notion, o tópico tem o mesmo nome da matéria: é a introdução dela.
  await prisma.topic.create({
    data: {
      code: 'FME01', name: 'Fundamentos de Mecânica', order: 1, tier: 'PADRAO', blockId: fme.id,
      selfRating: 'NORMAL', // Notion: Difficulty = Normal
      sessions: {
        create: [
          { kind: 'COLLECT', stage: 'CO', occurredAt: on('2026-04-08') },
          { kind: 'CHALLENGE', stage: 'CH1', questionsTotal: 4, questionsCorrect: 4, occurredAt: on('2026-04-08') },
          { kind: 'CHALLENGE', stage: 'CH2', questionsTotal: 3, questionsCorrect: 3, occurredAt: on('2026-04-18') },
          { kind: 'CHALLENGE', stage: 'REVIEW', questionsTotal: 9, questionsCorrect: 9, occurredAt: on('2026-07-22') },
        ],
      },
    },
  });

  await prisma.topic.create({
    data: {
      code: 'FME02', name: 'Vetores', order: 2, tier: 'PADRAO', blockId: fme.id,
      sessions: {
        create: [
          { kind: 'COLLECT', stage: 'CO', occurredAt: on('2026-04-18') },
          { kind: 'CHALLENGE', stage: 'CH1', questionsTotal: 5, questionsCorrect: 5, occurredAt: on('2026-04-18') },
          { kind: 'CHALLENGE', stage: 'CH2', questionsTotal: 10, questionsCorrect: 9, occurredAt: on('2026-04-20') },
        ],
      },
    },
  });

  // ---------------- Mecânica ----------------

  await prisma.topic.create({
    data: {
      code: 'MEC01', name: 'Introdução à Cinemática', order: 1, tier: 'PADRAO', blockId: mec.id,
      sessions: {
        create: [
          { kind: 'COLLECT', stage: 'CO', occurredAt: on('2026-04-20') },
          { kind: 'CHALLENGE', stage: 'CH1', questionsTotal: 3, questionsCorrect: 3, occurredAt: on('2026-04-20') },
          { kind: 'COLLECT', stage: 'CO', occurredAt: on('2026-04-24') },
          { kind: 'CHALLENGE', stage: 'CH2', questionsTotal: 5, questionsCorrect: 5, occurredAt: on('2026-04-24') },
        ],
      },
    },
  });

  const [blocks, topics, sessions] = await Promise.all([
    prisma.block.count(),
    prisma.topic.count(),
    prisma.session.count(),
  ]);
  console.log('Seed concluído (dados reais do Notion):');
  console.log(`  ${blocks} matérias · ${topics} tópicos · ${sessions} sessões`);
  console.log('  Faixa única: Base · permanente (FRONTIER) — nenhuma matéria tem período');
  console.log('  Sem provas, pré-requisitos ou subtópicos: o Notion não tinha esses campos');
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
