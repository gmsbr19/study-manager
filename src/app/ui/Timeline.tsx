'use client';

/**
 * Linha do tempo dos semestres. Não é gráfico de progresso — é o calendário do plano:
 * mostra o que já passou, o que está correndo e o que vem, com a marca de hoje.
 */

import type { PeriodVM } from '@/lib/service';
import { MES, parseYMD, today } from './tokens';

const STATUS_COLOR: Record<string, { bg: string; bd: string; tx: string }> = {
  active: { bg: 'rgba(90,170,110,.22)', bd: 'rgba(90,170,110,.5)', tx: '#bfe3c6' },
  future: { bg: 'rgba(58,120,190,.2)', bd: 'rgba(58,120,190,.45)', tx: '#aacdef' },
  ended: { bg: 'rgba(255,255,255,.06)', bd: 'rgba(255,255,255,.13)', tx: 'rgba(255,255,255,.62)' },
};

export function Timeline({ periods, onOpen }: { periods: PeriodVM[]; onOpen: (id: number) => void }) {
  const withDates = periods.filter((p) => p.start && p.end);
  if (withDates.length === 0) {
    return (
      <div className="timeline">
        <div className="empty">Defina início e fim de um período para vê-lo aqui.</div>
      </div>
    );
  }

  let min = Infinity;
  let max = -Infinity;
  for (const p of withDates) {
    const a = parseYMD(p.start)!.getTime();
    const b = parseYMD(p.end)!.getTime();
    if (a < min) min = a;
    if (b > max) max = b;
  }
  const t = today().getTime();
  if (t < min) min = t;
  if (t > max) max = t;
  const pad = Math.max(1, max - min) * 0.04;
  min -= pad;
  max += pad;
  const span = Math.max(1, max - min);
  const pos = (ts: number) => ((ts - min) / span) * 100;

  const bars = [...withDates]
    .sort((a, b) => parseYMD(a.start)!.getTime() - parseYMD(b.start)!.getTime())
    .map((p) => {
      const a = parseYMD(p.start)!.getTime();
      const b = parseYMD(p.end)!.getTime();
      const col = STATUS_COLOR[p.status];
      return {
        id: p.id,
        name: p.name || 'Sem título',
        left: `${pos(a).toFixed(2)}%`,
        width: `${Math.max(3, pos(b) - pos(a)).toFixed(2)}%`,
        col,
      };
    });

  // marcas de mês, raleadas para não virar ruído em janelas longas
  const months: Date[] = [];
  const dMin = new Date(min);
  let cy = dMin.getFullYear();
  let cm = dMin.getMonth();
  if (new Date(cy, cm, 1).getTime() < min) {
    cm++;
    if (cm > 11) {
      cm = 0;
      cy++;
    }
  }
  let guard = 0;
  while (new Date(cy, cm, 1).getTime() <= max && guard < 72) {
    months.push(new Date(cy, cm, 1));
    cm++;
    if (cm > 11) {
      cm = 0;
      cy++;
    }
    guard++;
  }
  const step = months.length > 10 ? Math.ceil(months.length / 8) : 1;
  const ticks = months
    .map((d, i) => ({ d, i }))
    .filter(({ i }) => i % step === 0)
    .map(({ d }) => ({
      label: `${MES[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
      left: `${pos(d.getTime()).toFixed(2)}%`,
    }));

  return (
    <div className="timeline">
      <div className="timeline-inner">
        <div className="tl-ticks">
          {ticks.map((tk) => (
            <span key={tk.left} className="tl-tick-label mono" style={{ left: tk.left }}>
              {tk.label}
            </span>
          ))}
        </div>
        <div className="tl-body">
          {ticks.map((tk) => (
            <div key={`g${tk.left}`} className="tl-gridline" style={{ left: tk.left }} />
          ))}
          <div className="tl-today" style={{ left: `${pos(t).toFixed(2)}%` }}>
            <span className="mono">hoje</span>
          </div>
          {bars.map((b) => (
            <div key={b.id} className="tl-lane">
              <button
                className="tl-bar"
                onClick={() => onOpen(b.id)}
                title={b.name}
                style={{ left: b.left, width: b.width, background: b.col.bg, border: `1px solid ${b.col.bd}` }}
              >
                <span style={{ color: b.col.tx }}>{b.name}</span>
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
