/**
 * Helpers das rotas de API. Nada de framework de validação — a superfície é pequena e
 * a SPEC pede o mínimo. Validação manual, mensagens de erro legíveis.
 */

import { NextResponse } from 'next/server';

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export const badRequest = (msg: string) => json({ error: msg }, 400);
export const notFound = (msg = 'não encontrado') => json({ error: msg }, 404);
export const unauthorized = () => json({ error: 'senha inválida' }, 401);

/**
 * Auth mínima (SPEC §2: "uma senha em variável de ambiente basta"). Só é exigida se
 * APP_PASSWORD estiver definida e diferente do placeholder — assim a verificação crua
 * roda sem atrito, e você liga a senha quando abrir no celular.
 */
export function requireAuth(req: Request): NextResponse | null {
  const pw = process.env.APP_PASSWORD;
  if (!pw || pw === 'troque-isto') return null; // não configurada -> aberto
  const provided = req.headers.get('x-app-password');
  return provided === pw ? null : unauthorized();
}

/**
 * Toda mutação devolve o board inteiro junto com o seu resultado específico.
 *
 * Parece exagero e é o contrário: o board é derivado por completo a cada leitura, então
 * devolvê-lo custa a mesma consulta que a interface faria em seguida — e elimina a janela
 * em que a tela mostra o resultado da edição ao lado de uma fila de antes dela.
 */
export async function withBoard(extra: Record<string, unknown> = {}, status = 200) {
  const { getBoard } = await import('@/lib/service');
  return json({ ...extra, board: await getBoard(new Date()) }, status);
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

/** Converte Date de entrada (string ISO ou number) para Date, ou null se ausente/ inválida. */
export function parseDate(v: unknown): Date | null {
  if (v == null) return null;
  const d = new Date(v as string | number);
  return isNaN(d.getTime()) ? null : d;
}
