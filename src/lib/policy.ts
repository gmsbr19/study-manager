/**
 * TODA constante de política vive aqui. Se você precisar mudar o comportamento do
 * app e o arquivo que abrir não for este, algo vazou para o lugar errado.
 *
 * Calibre depois de ~3 semanas de uso real, não antes. A FORMA das curvas é o que
 * está validado; os números são chute educado.
 */

export type Tier = 'NUCLEO' | 'PADRAO' | 'OPCIONAL' | 'CORTADO';

/**
 * Modo de sequenciamento da trilha. Existe porque as duas fontes de estudo têm
 * naturezas opostas:
 *  - FRONTIER: a ordem é pedagogicamente escolhida (GPE). Conteúdo novo só entra pela
 *    fronteira do bloco aberto mais antigo. Você não avança sem fechar.
 *  - OPEN: a ordem é imposta por terceiros (professor). O conteúdo chega semana a semana,
 *    em paralelo, e você estuda o que está sendo dado — fechou ou não o anterior.
 * Aplicar FRONTIER a uma disciplina da faculdade travaria tudo atrás do primeiro tópico
 * mal resolvido; aplicar OPEN ao GPE destruiria a sequência que você quis preservar.
 */
export type Sequencing = 'FRONTIER' | 'OPEN';
/**
 * Os três modos de contato com um tópico, em ordem crescente de esforço cognitivo:
 *  - COLLECT: coletar a base do zero (aula, fixação, leitura).
 *  - CONNECT: relacionar com o que já se sabe (autoexplicação, interrogação elaborativa).
 *  - CHALLENGE: resolver questões — o único que envolve recuperação ativa.
 */
export type SessionKind = 'COLLECT' | 'CONNECT' | 'CHALLENGE';
/** RETRY é a repescagem (refazer as erradas + inéditas); fecha com 80%, não 85%. */
export type Stage = 'CO' | 'CN' | 'CH1' | 'CH2' | 'RETRY' | 'REVIEW' | 'RELEARN';
export type TopicState = 'LOCKED' | 'NEW' | 'FRESH' | 'DUE' | 'RELEARN' | 'FROZEN';
/** Faixas lúdicas herdadas do Notion (sistema de magia do Skyrim). Só rótulo, nunca decisão. */
export type Rank = 'Novice' | 'Apprentice' | 'Adept' | 'Expert' | 'Master' | 'Frozen';
/**
 * Por que a questão travou. DIAGNÓSTICO PURO: não entra em nenhuma conta, não pondera nada,
 * não muda intervalo. Não há evidência para calibrar peso por motivo, e um peso inventado
 * aqui contaminaria o agendamento de forma invisível — que é exatamente o erro que o resto
 * deste arquivo existe para não repetir.
 *   EST = estratégico (não soube por onde começar)
 *   TEC = técnico     (soube o caminho, travou numa manipulação)
 *   CON = conceitual  (faltava teoria)
 */
export type AssistedReason = 'EST' | 'TEC' | 'CON';
export const ASSISTED_REASONS: AssistedReason[] = ['EST', 'TEC', 'CON'];
export const ASSISTED_REASON_LABEL: Record<AssistedReason, string> = {
  EST: 'estratégico',
  TEC: 'técnico',
  CON: 'conceitual',
};

export const POLICY = {
  // ---------- estabilidade ----------
  /** S = dias até a retenção estimada cair a R_TARGET. Um Collect sozinho vale 2 dias. */
  S0: 2,
  S_MAX: 540,
  /** Releitura (Collect) multiplica pouco e trava num teto baixo: é o custo pedagógico
   *  da ilusão de fluência. Reler não produz retenção durável — o modelo precisa dizer isso. */
  COLLECT_MULT: 1.15,
  COLLECT_CAP: 6,
  /** Connect (elaborar, relacionar com o que já se sabe) é mais durável que reler: a memória
   *  ganha vias de acesso, não só mais uma passada. Por isso multiplica mais e trava mais
   *  alto que o Collect. Mas continua sem recuperação ativa — e sem tentar lembrar não há
   *  como saber o que você NÃO sabe. Daí o teto: elaborar sozinho leva a ~12 dias de
   *  intervalo e para. Passar disso exige questão. */
  CONNECT_MULT: 1.35,
  CONNECT_CAP: 12,
  /** nº de questões para "evidência plena". Abaixo disso o ganho é proporcional:
   *  acertar 3/3 é informação mais fraca que acertar 10/10. */
  FULL_EVIDENCE_N: 8,
  /** ganho = w · (SLOPE·p − MID). Ponto neutro em p = MID/SLOPE = 0.50:
   *  abaixo de 50% de acerto a estabilidade ENCOLHE. Fica logo abaixo do seu
   *  limiar de 55% para "voltar ao Collect", o que é coerente por construção. */
  GAIN_SLOPE: 2.2,
  GAIN_MID: 1.1,
  MIN_MULT: 0.55,
  /** Quanto vale uma questão DESTRAVADA (você viu o início da resolução e seguiu dali) na
   *  taxa que alimenta o motor: 0,4 de um acerto. Ela não é acerto — a recuperação partiu
   *  de fora — mas também não é erro: você conduziu o resto.
   *
   *  NÃO baixe para 0 ("agendar pela autonomia pura"). A taxa de autonomia de uma lista com
   *  60% de destravadas é 0,40, que fica ABAIXO do ponto neutro de 0,50 acima: a estabilidade
   *  passaria a encolher indefinidamente mesmo com 100% de acerto, travando o tópico em 1 dia
   *  para sempre. Medido: 6 revisões a 60% destravadas dão 2,1 → 1,6 → 1,3 → 1,0 → 1,0 → 1,0.
   *  Com 0,4 as mesmas 6 revisões dão 3,4 → 4,3 → 5,7 → 7,4 → 9,7 → 12,7 — conservador, não
   *  degenerado. Para comparação, o comportamento anterior (destravada = acerto cheio) levava
   *  a 239 dias com 30% de destravadas.
   *
   *  Este é o primeiro número a recalibrar depois de algumas semanas de uso: se os intervalos
   *  ficarem curtos demais, suba para 0,5–0,6; nunca para 1 (que é desligar a feature). */
  ASSISTED_CREDIT: 0.4,
  /** Dificuldade desejável: recuperar algo quase esquecido vale mais que recuperar
   *  algo fresco. Se o comportamento ficar estranho, ESTE é o primeiro a zerar. */
  DESIRABLE_DIFFICULTY: 0.6,
  /** Dificuldade observada amortece o crescimento da estabilidade: um tópico difícil
   *  ganha intervalo mais devagar. É AQUI que dificuldade deve entrar — não somada à
   *  confiança, como fazia o Notion. Com 0.55, um tópico "muito difícil" (d≈0.9)
   *  expande o intervalo a ~50% da velocidade de um trivial. */
  DIFFICULTY_DAMPING: 0.55,

  // ---------- retenção e estados ----------
  /** Alvo de "disponível para uso". 0.90 é alto de propósito: você quer fluência,
   *  não aprovação. Baixar para 0.85 alonga muito os intervalos. */
  R_TARGET: 0.9,
  /** Acima disso, revisar é desperdício de sessão: a recuperação é fácil demais
   *  para gerar ganho. O item é suprimido da fila (estado FRESH). */
  R_CEILING: 0.95,
  /** Abaixo disso não é revisão, é reaprender: a fila manda Collect, não Challenge. */
  R_RELEARN: 0.35,

  // ---------- decisão por desempenho (as faixas das folhas HTML) ----------
  /** ≥ 85% fecha; 70–84% repescagem; 55–69% revisão dirigida; < 55% volta ao Collect. */
  P_CLOSE: 0.85,
  P_RETRY: 0.7,
  P_DIRECTED: 0.55,
  /** Challenge 2 (Aprofundamento, só núcleo) fecha com 70%. */
  P_CLOSE_CH2: 0.7,
  /** Repescagem fecha com 80%. */
  P_CLOSE_RETRY: 0.8,

  // ---------- dificuldade observada ----------
  /** evidência plena de dificuldade: 3 challenges E 25 questões. Antes disso a
   *  autoavaliação ainda pesa — depois, peso zero. Subjetividade com prazo de validade. */
  DIFFICULTY_EVIDENCE_CHALLENGES: 3,
  DIFFICULTY_EVIDENCE_QUESTIONS: 25,

  // ---------- calibração (substitui o filtro Dunning-Kruger) ----------
  CALIBRATION_MIN_SAMPLES: 3,
  /** superestimar o próprio acerto em 15+ pontos dispara alerta e desconto de confiança. */
  CALIBRATION_BIAS_THRESHOLD: 0.15,
  CALIBRATION_PENALTY: 1.5,

  // ---------- escala de confiança 0–10 (só exibição) ----------
  /** estabilidade que caracteriza domínio maduro, para normalizar a escala. */
  S_MASTERY: 180,
  RANK_BANDS: { Novice: 2, Apprentice: 4, Adept: 6, Expert: 8 } as Record<string, number>,

  // ---------- provas (opcional, para a faculdade) ----------
  /** Peso máximo do boost de prova. O Notion só reagia na véspera (12 pts a 1 dia, 0,18 a
   *  7 dias); aqui a rampa é de semanas, que é quando dá para fazer algo a respeito. */
  EXAM_BOOST: 1.2,
  EXAM_TAU_DAYS: 8,
  /** a menos de N dias da prova, o teto de retenção é relaxado (revisar fresco passa a valer). */
  EXAM_CEILING_OVERRIDE_DAYS: 3,

  // ---------- prioridade da fila ----------
  TIER_WEIGHT: { NUCLEO: 1.3, PADRAO: 1.0, OPCIONAL: 0.35, CORTADO: 0 } as Record<Tier, number>,
  /** tópico que trava um bloco ainda aberto sobe na fila. */
  BLOCKING_BOOST: 1.4,
  /** piso de prioridade para RELEARN, ponderado pelo tier — senão uma Óptica
   *  opcional esquecida passa na frente de conteúdo novo de núcleo. */
  RELEARN_FLOOR: 85,
  /** prioridade base de conteúdo novo. Só a FRONTEIRA do plano concorre:
   *  a ordem pedagógica do GPE manda, o score não reordena o currículo. */
  NEW_BASE: 45,
  /** quantos módulos novos da fronteira ficam elegíveis ao mesmo tempo (modo FRONTIER). */
  FRONTIER_WIDTH: 2,
  /** em trilhas OPEN não há fronteira; sem limite, 20 tópicos de uma disciplina nova
   *  inundariam a fila como NEW. Este é o teto de conteúdo novo por trilha OPEN. */
  OPEN_NEW_SLOTS: 3,

  // ---------- trilhas ----------
  /** Vagas garantidas por trilha na seleção do dia. É o mecanismo ANTI-ATROPELAMENTO:
   *  numa fila única, tópico com prova sempre vence tópico sem prazo, e a base (que é o
   *  objetivo de longo prazo) desapareceria do topo para sempre. Medido: com 7 disciplinas
   *  em época de prova, a base cai para as últimas posições de forma permanente. */
  DEFAULT_TRACK_SLOTS: 2,

  // ---------- repescagem das destravadas ----------
  /** Uma questão destravada volta em ~2 dias, sozinha, sem esperar a revisão da lista inteira.
   *  Curto de propósito: o objetivo é testar se o destrave virou caminho próprio enquanto a
   *  resolução ainda é lembrada de perto — se esperar o intervalo do tópico, o que se mede
   *  é memória da resolução alheia, não autonomia recuperada. */
  RETRY_QUEUE_DELAY_DAYS: 2,

  // ---------- intercalação ----------
  /** a partir do N-ésimo módulo fechado, toda sessão de Challenge mistura itens antigos. */
  INTERLEAVE_AFTER_CLOSED: 4,
  INTERLEAVE_ITEMS: 2,

  // ---------- amostragem de questões ----------
  /** Challenge 1 usa ~50% do Embasamento; o resto é munição de revisão. */
  CH1_SAMPLE_FRACTION: 0.5,
  CH2_SAMPLE_MIN: 5,
  CH2_SAMPLE_MAX: 8,
  REVIEW_SAMPLE_MIN: 3,
  REVIEW_SAMPLE_MAX: 5,
} as const;
