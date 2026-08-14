/**
 * Paleta e rótulos do design. Um lugar só, para a tela não desenvolver uma segunda
 * opinião sobre o que "DUE" significa.
 *
 * Regra que atravessa este arquivo: cor NUNCA é o único portador de significado. Toda
 * entrada aqui vem com um rótulo textual ao lado, e é o rótulo que a tela mostra.
 */

import { COLORS, type ColorName } from '@/lib/colors';

export { COLORS };
export type { ColorName };

export const TAG: Record<ColorName, { bg: string; fg: string; sw: string; cover: string; name: string }> = {
  gray: { bg: 'rgba(255,255,255,.08)', fg: 'rgba(255,255,255,.62)', sw: '#8b8b8b', cover: 'linear-gradient(135deg,#242424,#2e2e2e)', name: 'Cinza' },
  blue: { bg: 'rgba(58,120,190,.22)', fg: '#8fb6e6', sw: '#5f96d6', cover: 'linear-gradient(135deg,#1b2a3f,#243651)', name: 'Azul' },
  purple: { bg: 'rgba(140,110,220,.20)', fg: '#b79ce6', sw: '#9a7fd6', cover: 'linear-gradient(135deg,#241d33,#332a4a)', name: 'Roxo' },
  orange: { bg: 'rgba(200,130,70,.20)', fg: '#e0a877', sw: '#c67f4d', cover: 'linear-gradient(135deg,#33241a,#442f20)', name: 'Laranja' },
  green: { bg: 'rgba(90,170,110,.18)', fg: '#88c294', sw: '#5faa6f', cover: 'linear-gradient(135deg,#1b2e22,#25402f)', name: 'Verde' },
  yellow: { bg: 'rgba(200,170,80,.18)', fg: '#d9c078', sw: '#c6a84d', cover: 'linear-gradient(135deg,#2e2919,#403823)', name: 'Amarelo' },
  pink: { bg: 'rgba(200,100,160,.18)', fg: '#e390bf', sw: '#c66499', cover: 'linear-gradient(135deg,#2e1f29,#40293a)', name: 'Rosa' },
};

export const tag = (c: string) => TAG[(c as ColorName) in TAG ? (c as ColorName) : 'gray'];

/**
 * Estados. RELEARN precisa ser distinguível de DUE DE RELANCE, porque a ação é outra
 * (reestudar vs. resolver questões) — por isso cada um tem rótulo próprio, e não só cor.
 */
export const STATE: Record<string, { label: string; color: string; bg: string; meaning: string }> = {
  NEW: { label: 'NEW', color: 'rgba(255,255,255,.6)', bg: 'rgba(255,255,255,.08)', meaning: 'nunca estudado' },
  DUE: { label: 'DUE', color: '#d9c078', bg: 'rgba(200,170,80,.16)', meaning: 'retenção caiu ao alvo' },
  RELEARN: { label: 'RELEARN', color: '#e0968c', bg: 'rgba(209,106,94,.16)', meaning: 'retenção colapsou' },
  FRESH: { label: 'FRESH', color: '#88c294', bg: 'rgba(90,170,110,.16)', meaning: 'fresco demais para revisar' },
  FROZEN: { label: 'FROZEN', color: '#8fb6e6', bg: 'rgba(58,120,190,.18)', meaning: 'pausado por você' },
  LOCKED: { label: 'LOCKED', color: 'rgba(255,255,255,.45)', bg: 'rgba(255,255,255,.06)', meaning: 'fora de circulação' },
};

export const state = (s: string) => STATE[s] ?? STATE.NEW;

/** Status do semestre. */
export const PSTAT: Record<string, { label: string; color: string; bg: string }> = {
  active: { label: 'Atual', color: '#88c294', bg: 'rgba(90,170,110,.16)' },
  ended: { label: 'Encerrado', color: 'rgba(255,255,255,.5)', bg: 'rgba(255,255,255,.08)' },
  future: { label: 'Futuro', color: '#8fb6e6', bg: 'rgba(58,120,190,.18)' },
};

/** Cor do veredito por faixa. O `tone` vem do servidor; aqui só se escolhe o pigmento. */
export const TONE: Record<string, string> = {
  close: '#88c294',
  retry: '#d9c078',
  directed: '#e0a877',
  collect: '#e0968c',
};

export const KIND_LABEL: Record<string, string> = {
  COLLECT: 'Collect',
  CONNECT: 'Connect',
  CHALLENGE: 'Challenge',
};

/** O que cada botão significa, no painel. Curto: é rótulo de ação, não tutorial. */
export const REC_LABEL: Record<string, string> = {
  collect: 'Collect — coletar a base do zero',
  connect: 'Connect — relacionar com o que já sabe',
  challenge: 'Challenge — resolver questões',
};

export const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// ---------- datas ----------
export const parseYMD = (s: string | null): Date | null => {
  if (!s) return null;
  const a = String(s).split('-').map(Number);
  if (a.length < 3 || a.some(Number.isNaN)) return null;
  return new Date(a[0], a[1] - 1, a[2]);
};

export const toYMD = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const today = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

export const fmtDate = (s: string | null) => {
  const d = parseYMD(s);
  return d ? `${d.getDate()} ${MES[d.getMonth()]} ${d.getFullYear()}` : '—';
};

export const monthLabel = (s: string | null) => {
  const d = parseYMD(s);
  return d ? `${MES[d.getMonth()]} ${d.getFullYear()}` : 'definir';
};

export const daysUntil = (s: string | null): number | null => {
  const d = parseYMD(s);
  if (!d) return null;
  return Math.round((d.getTime() - today().getTime()) / 86_400_000);
};

/** "hoje", "em 1 dia", "em 9 dias", "há 3d". Escrito por extenso porque prazo é decisão. */
export const untilLabel = (days: number | null) => {
  if (days === null) return '';
  if (days < 0) return `há ${-days}d`;
  if (days === 0) return 'hoje';
  if (days === 1) return 'em 1 dia';
  return `em ${days} dias`;
};

/** Cor da urgência de prova: vermelho na véspera, âmbar nas duas semanas, verde além. */
export const examColor = (days: number | null) => {
  if (days === null) return 'rgba(255,255,255,.4)';
  if (days < 0) return 'rgba(255,255,255,.35)';
  if (days <= 2) return '#e0968c';
  if (days <= 14) return '#d9c078';
  return '#88c294';
};

export const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 100)}%`);
