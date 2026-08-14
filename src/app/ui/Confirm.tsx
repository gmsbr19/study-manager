'use client';

/**
 * Diálogo destrutivo. Nunca "tem certeza?" genérico: diz o número exato de sessões e
 * subtópicos que somem, e qual é a alternativa que não perde nada. Um aviso que não
 * informa é só um obstáculo — e obstáculo a gente aprende a clicar sem ler.
 */

import type { CallResult } from './api';

export interface ConfirmState {
  title: string;
  body: string;
  /** consequência concreta: "apaga junto 9 sessões e todo o histórico de score". */
  detail?: string | null;
  deleteLabel: string;
  action: () => Promise<CallResult>;
}

export function Confirm({
  state,
  onCancel,
  onConfirm,
}: {
  state: ConfirmState;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      className="confirm-overlay"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-label={state.title}
    >
      <div className="confirm" onClick={(e) => e.stopPropagation()}>
        <div className="confirm-title">{state.title}</div>
        <div className="confirm-body">{state.body}</div>
        {state.detail && <div className="confirm-detail mono">{state.detail}</div>}
        <div className="confirm-actions">
          <button className="confirm-delete" onClick={onConfirm}>
            {state.deleteLabel}
          </button>
          <button className="confirm-cancel" onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
