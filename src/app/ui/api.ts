/**
 * Cliente de API. Toda mutação devolve o board inteiro, então o padrão aqui é:
 * chamar, receber o board novo, trocar o estado. Nunca aplicar a mudança no cliente e
 * torcer para bater com o servidor — num app cujo trabalho é dizer o que estudar,
 * divergência entre a tela e o banco é conselho errado.
 */

import type { Board } from '@/lib/service';

export interface CallResult<T = unknown> {
  ok: boolean;
  data: T | null;
  board: Board | null;
  error: string | null;
}

/**
 * Roda a chamada, troca o board e mostra o erro. Todo componente recebe isto em vez de
 * `fetch` solto — assim não existe caminho em que uma escrita falha em silêncio.
 */
export type Run = <T>(fn: () => Promise<CallResult<T>>) => Promise<CallResult<T>>;

export async function call<T = unknown>(path: string, init?: RequestInit): Promise<CallResult<T>> {
  try {
    const res = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
    const data = (await res.json().catch(() => null)) as (T & { board?: Board; error?: string; hint?: string }) | null;
    if (!res.ok) {
      return {
        ok: false,
        data: data as T | null,
        board: null,
        error: data?.hint ?? data?.error ?? `o servidor respondeu ${res.status}`,
      };
    }
    return { ok: true, data: data as T, board: data?.board ?? null, error: null };
  } catch {
    return { ok: false, data: null, board: null, error: 'sem resposta do servidor — a alteração não foi salva' };
  }
}

export const post = <T = unknown>(path: string, body: unknown) =>
  call<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const patch = <T = unknown>(path: string, body: unknown) =>
  call<T>(path, { method: 'PATCH', body: JSON.stringify(body) });

export const del = <T = unknown>(path: string) => call<T>(path, { method: 'DELETE' });
