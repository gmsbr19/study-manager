/**
 * Famílias de acento das matérias. Vive aqui, e não na interface nem numa rota, porque
 * é a mesma lista que o servidor valida e que a tela desenha — duas cópias divergiriam
 * na primeira cor nova.
 *
 * Cor é identificação de área (azul para Matemática, laranja para Física), nunca
 * decoração, e nunca o único portador de significado: o código da matéria aparece em
 * texto ao lado, sempre.
 */
export const COLORS = ['blue', 'green', 'orange', 'purple', 'yellow', 'pink', 'gray'] as const;
export type ColorName = (typeof COLORS)[number];
export const isColor = (v: unknown): v is ColorName => COLORS.includes(v as ColorName);
