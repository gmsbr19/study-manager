'use client';

/**
 * Painel do semestre. O que se define aqui — início e fim — decide qual faixa da fila
 * existe hoje, então a caixa de explicação não é decoração: é a consequência da data.
 *
 * O seletor é por MÊS, não por dia: semestre começa "em agosto", e pedir o dia exato
 * seria precisão falsa que só custa toques.
 */

import { useState } from 'react';
import type { Board } from '@/lib/service';
import type { Run } from './api';
import { patch, del } from './api';
import { Icon } from './icons';
import { MES, PSTAT, monthLabel, parseYMD, tag, today } from './tokens';
import type { ConfirmState } from './Confirm';

export function PeriodPeek({
  id,
  board,
  run,
  onClose,
  onOpenSubject,
  onConfirm,
}: {
  id: number;
  board: Board;
  run: Run;
  onClose: () => void;
  onOpenSubject: (code: string) => void;
  onConfirm: (c: ConfirmState) => void;
}) {
  const period = board.periods.find((p) => p.id === id);
  const [name, setName] = useState(period?.name ?? '');
  const [picking, setPicking] = useState<'start' | 'end' | null>(null);
  const [year, setYear] = useState<number | null>(null);

  if (!period) {
    return (
      <>
        <Head onClose={onClose} />
        <div className="peek-body">
          <div className="empty">Período não encontrado.</div>
        </div>
      </>
    );
  }

  const meta = PSTAT[period.status];
  const subjects = board.subjects.filter((s) => s.periodId === period.id);
  const set = (body: Record<string, unknown>) => run(() => patch(`/api/periods/${period.id}`, body));

  const openPicker = (which: 'start' | 'end') => {
    if (picking === which) {
      setPicking(null);
      return;
    }
    setPicking(which);
    setYear((parseYMD(which === 'start' ? period.start : period.end) ?? today()).getFullYear());
  };

  /** Início = dia 1 do mês; fim = último dia do mês. Sem pedir o dia. */
  const pickMonth = (m: number) => {
    if (!picking || year === null) return;
    const mm = String(m + 1).padStart(2, '0');
    const value =
      picking === 'start'
        ? `${year}-${mm}-01`
        : `${year}-${mm}-${String(new Date(year, m + 1, 0).getDate()).padStart(2, '0')}`;
    setPicking(null);
    void set({ [picking]: value });
  };

  return (
    <>
      <Head
        onClose={onClose}
        onDelete={() =>
          onConfirm({
            title: `Apagar o período “${period.name || 'sem título'}”?`,
            body: 'Nenhum tópico, sessão ou histórico é apagado.',
            detail:
              subjects.length > 0
                ? `As ${subjects.length} ${subjects.length === 1 ? 'matéria volta' : 'matérias voltam'} para "Base · permanente" e ${
                    subjects.length === 1 ? 'seus tópicos entram' : 'seus tópicos entram'
                  } na fila da base, sem prazo.`
                : 'O período está vazio.',
            deleteLabel: 'Apagar período',
            action: () => del(`/api/periods/${period.id}`),
          })
        }
      />

      <div className="peek-body">
        <input
          className="peek-title"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name !== period.name && set({ name })}
          placeholder="Nome do período…"
          aria-label="Nome do período"
        />

        <div
          className="status-chip mono"
          style={{ marginTop: 12, display: 'inline-flex', color: meta.color, background: meta.bg, padding: '3px 10px', borderRadius: 6, fontSize: 11 }}
        >
          {meta.label}
        </div>

        <div className="fields" style={{ marginTop: 18, gap: 8 }}>
          <div className="field tall">
            <span className="field-label">Início</span>
            <button className="date-btn mono" aria-expanded={picking === 'start'} onClick={() => openPicker('start')}>
              <Icon name="calendar" size={13} />
              {monthLabel(period.start)}
            </button>
          </div>
          {picking === 'start' && <MonthPicker year={year!} setYear={setYear} current={period.start} onPick={pickMonth} />}

          <div className="field tall">
            <span className="field-label">Fim</span>
            <button className="date-btn mono" aria-expanded={picking === 'end'} onClick={() => openPicker('end')}>
              <Icon name="calendar" size={13} />
              {monthLabel(period.end)}
            </button>
          </div>
          {picking === 'end' && <MonthPicker year={year!} setYear={setYear} current={period.end} onPick={pickMonth} />}
        </div>

        <div className="info-box">
          <Icon name="info" size={15} />
          <span>
            {period.status === 'active'
              ? 'Semestre atual — as matérias deste período têm faixa própria na fila, com vagas garantidas na seleção do dia.'
              : period.status === 'ended'
                ? 'Semestre encerrado — as matérias saíram da fila, exceto tópicos marcados "manter no longo prazo", que passaram para a Base.'
                : 'Semestre futuro — as matérias entram na fila quando o período começar.'}
          </span>
        </div>

        <div className="divider" />

        <div className="section-label mono">MATÉRIAS · {subjects.length}</div>
        <div className="mini-list">
          {subjects.map((s) => {
            const c = tag(s.color);
            return (
              <button key={s.code} className="mini-row" onClick={() => onOpenSubject(s.code)}>
                <span className="tag mono" style={{ color: c.fg, background: c.bg }}>
                  {s.code}
                </span>
                <span className="mini-name">{s.title || 'Sem título'}</span>
              </button>
            );
          })}
          {subjects.length === 0 && (
            <div className="mini-empty">
              Nenhuma matéria neste período. Abra uma matéria e defina o Período para este semestre.
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function MonthPicker({
  year,
  setYear,
  current,
  onPick,
}: {
  year: number;
  setYear: (y: number) => void;
  current: string | null;
  onPick: (m: number) => void;
}) {
  const d = parseYMD(current);
  const curM = d ? d.getMonth() : -1;
  const curY = d ? d.getFullYear() : -1;
  return (
    <div className="month-picker">
      <div className="mp-head">
        <button className="mp-btn" onClick={() => setYear(year - 1)} aria-label="Ano anterior">
          <Icon name="chevL" size={16} />
        </button>
        <span className="mp-year mono">{year}</span>
        <button className="mp-btn" onClick={() => setYear(year + 1)} aria-label="Próximo ano">
          <Icon name="chevR" size={16} />
        </button>
      </div>
      <div className="mp-grid">
        {MES.map((m, i) => (
          <button
            key={m}
            className="mp-month mono"
            aria-pressed={i === curM && year === curY}
            onClick={() => onPick(i)}
          >
            {m}
          </button>
        ))}
      </div>
    </div>
  );
}

function Head({ onClose, onDelete }: { onClose: () => void; onDelete?: () => void }) {
  return (
    <div className="peek-head">
      <button className="icon-btn" onClick={onClose} title="Fechar" aria-label="Fechar">
        <Icon name="chevrons" size={18} />
      </button>
      {onDelete && (
        <button className="icon-btn danger" onClick={onDelete} title="Apagar" aria-label="Apagar">
          <Icon name="trash" size={16} />
        </button>
      )}
    </div>
  );
}
