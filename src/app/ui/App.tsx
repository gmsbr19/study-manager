'use client';

/**
 * Casca do app: banner, título, abas, busca — e as três áreas.
 *
 * Peso deliberadamente desigual, como o brief pede: Tópicos é o uso diário e recebe todo
 * o cuidado; Matérias e Períodos são manutenção, precisam existir e funcionar sem nunca
 * aparecer no caminho de quem só quer estudar.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Board, QueueRow } from '@/lib/service';
import { Icon } from './icons';
import { call, patch, post, type CallResult, type Run } from './api';
import { PSTAT, TAG, tag, fmtDate, examColor, untilLabel, state as stateOf } from './tokens';
import { TopicPeek } from './TopicPeek';
import { SubjectPeek } from './SubjectPeek';
import { PeriodPeek } from './PeriodPeek';
import { Timeline } from './Timeline';
import { Confirm, type ConfirmState } from './Confirm';

export type Peek =
  | { kind: 'topic'; code: string; startWith?: 'collect' | 'connect' | 'challenge' }
  | { kind: 'topic-draft' }
  | { kind: 'subject'; code: string }
  | { kind: 'period'; id: number };

export default function App({ initial }: { initial: Board }) {
  const [board, setBoard] = useState(initial);
  const [view, setView] = useState<'topics' | 'subjects' | 'periods'>('topics');
  const [periodsMode, setPeriodsMode] = useState<'grade' | 'timeline'>('grade');
  const [peek, setPeek] = useState<Peek | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [title, setTitle] = useState(initial.pageTitle);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  /** Toda chamada passa por aqui: troca o board inteiro ou mostra o erro. Sem meio-termo. */
  const run = useCallback<Run>(async <T,>(fn: () => Promise<CallResult<T>>) => {
    const r = await fn();
    if (r.board) setBoard(r.board);
    setError(r.error);
    return r;
  }, []);

  // Esc fecha o que estiver aberto, do mais interno para o mais externo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirm) setConfirm(null);
      else if (peek) setPeek(null);
      else if (searchOpen) {
        setSearchOpen(false);
        setQuery('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirm, peek, searchOpen]);

  const q = query.trim().toLowerCase();
  const matches = (r: { code: string; name: string; blockCode: string }) =>
    !q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || r.blockCode.toLowerCase().includes(q);

  const lanes = board.lanes.map((l) => ({ ...l, rows: l.rows.filter(matches) }));
  const hasRows = lanes.some((l) => l.rows.length > 0);
  const secondary = board.secondary.filter(matches);
  const hiddenCount = board.hidden.length + board.secondary.length;

  const saveTitle = async () => {
    if (title === board.pageTitle) return;
    await run(() => patch('/api/settings', { pageTitle: title }));
  };

  const openSearch = () => {
    if (searchOpen) {
      setSearchOpen(false);
      setQuery('');
      return;
    }
    setSearchOpen(true);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  return (
    <div className="app">
      <div className="banner" />
      <div className="shell">
        <div className="badge-wrap">
          <div className="badge">
            <Icon name="target" size={26} />
          </div>
        </div>

        <input
          className="page-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={saveTitle}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          aria-label="Título da página"
        />

        <div className="tabbar">
          <div className="tabs" role="tablist">
            <button className="tab" role="tab" aria-selected={view === 'topics'} onClick={() => setView('topics')}>
              <Icon name="list" size={15} />
              Tópicos a estudar
            </button>
            <button className="tab" role="tab" aria-selected={view === 'subjects'} onClick={() => setView('subjects')}>
              <Icon name="grid" size={14} />
              Matérias
            </button>
            <button className="tab" role="tab" aria-selected={view === 'periods'} onClick={() => setView('periods')}>
              <Icon name="calendar" size={14} />
              Períodos
            </button>
          </div>
          <div className="tabbar-right">
            {searchOpen && (
              <input
                ref={searchRef}
                className="search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar…"
                aria-label="Buscar"
              />
            )}
            <button className="icon-btn" onClick={openSearch} title="Buscar" aria-label="Buscar">
              <Icon name="search" size={15} />
            </button>
          </div>
        </div>

        {/* ===== TÓPICOS ===== */}
        {view === 'topics' && (
          <>
            {board.activePeriod && (
              <div className="period-chip mono">
                <span className="dot" style={{ background: PSTAT.active.color }} />
                Semestre atual · {board.activePeriod.name}
              </div>
            )}

            {/* Repescagens vêm ANTES das faixas: são poucas, vencem rápido e custam minutos.
                Enterrá-las embaixo da fila seria garantir que só apareçam depois de vencidas. */}
            {board.retries.length > 0 && (
              <section className="retries">
                <h2 className="lane-head mono">
                  Refazer
                  <span className="lane-meta">
                    destravadas · {board.retries.filter((r) => r.due).length} de {board.retries.length} vencida
                    {board.retries.filter((r) => r.due).length === 1 ? '' : 's'}
                  </span>
                </h2>
                {board.retries.map((r) => (
                  <button
                    key={r.topicCode}
                    className={`retry-row${r.due ? ' due' : ''}`}
                    onClick={() => setPeek({ kind: 'topic', code: r.topicCode, startWith: 'challenge' })}
                  >
                    <span className="retry-qs mono">{r.refs.map((x) => x.q).join(' · ')}</span>
                    <span className="retry-topic">
                      {r.blockCode} {r.topicName}
                    </span>
                    <span className="retry-when mono">
                      {r.due
                        ? r.daysUntil === 0
                          ? 'hoje'
                          : `há ${-r.daysUntil}d`
                        : r.daysUntil === 1
                          ? 'amanhã'
                          : `em ${r.daysUntil}d`}
                    </span>
                  </button>
                ))}
              </section>
            )}

            <div className="rows">
              {lanes.map((lane) => (
                <section key={lane.code}>
                  <h2 className="lane-head mono">
                    {lane.name}
                    <span className="lane-meta">
                      {lane.sequencing === 'FRONTIER' ? 'ordem pedagógica' : 'ordem do professor'} ·{' '}
                      {lane.rows.length === 1 ? '1 item' : `${lane.rows.length} itens`}
                    </span>
                  </h2>
                  {lane.rows.length === 0 ? (
                    <div className="empty">{q ? 'Nenhum item corresponde à busca.' : 'Nada pendente nesta faixa.'}</div>
                  ) : (
                    lane.rows.map((r) => (
                      <Row
                        key={r.code}
                        row={r}
                        onOpen={(startWith) => setPeek({ kind: 'topic', code: r.code, startWith })}
                        onRename={async (name) => {
                          await run(() => patch(`/api/topics/${encodeURIComponent(r.code)}`, { name }));
                        }}
                      />
                    ))
                  )}
                </section>
              ))}

              {!hasRows && !q && <div className="empty">Nenhum tópico na fila.</div>}

              <button className="add-row" onClick={() => setPeek({ kind: 'topic-draft' })}>
                <Icon name="plus" size={15} />
                Novo tópico
              </button>

              {hiddenCount > 0 && (
                <div className="drawer">
                  <button
                    className="drawer-toggle mono"
                    onClick={() => setDrawerOpen((v) => !v)}
                    aria-expanded={drawerOpen}
                  >
                    <Icon name="archive" size={14} />
                    <span style={{ flex: 1 }}>{hiddenLabel(board)}</span>
                    <span style={{ transform: drawerOpen ? 'rotate(180deg)' : 'none', transition: 'transform 110ms' }}>
                      <Icon name="chevDown" size={13} />
                    </span>
                  </button>
                  {drawerOpen && (
                    <div className="drawer-body">
                      {secondary.map((s) => (
                        <DrawerItem
                          key={s.code}
                          badge={stateOf(s.state).label}
                          color={stateOf(s.state).color}
                          code={s.blockCode}
                          name={s.name}
                          why={s.why}
                          onClick={() => setPeek({ kind: 'topic', code: s.code })}
                        />
                      ))}
                      {board.hidden.map((h) => (
                        <DrawerItem
                          key={h.code}
                          badge={h.reason === 'ENDED_PERIOD' ? 'ENCERRADO' : 'FUTURO'}
                          color="rgba(255,255,255,.4)"
                          code={h.blockCode}
                          name={h.name}
                          why={
                            h.reason === 'ENDED_PERIOD'
                              ? `${h.periodName} encerrou · marque "manter no longo prazo" para trazer de volta`
                              : `${h.periodName} ainda não começou`
                          }
                          onClick={() => setPeek({ kind: 'topic', code: h.code })}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* ===== MATÉRIAS ===== */}
        {view === 'subjects' && (
          <div className="card-grid">
            {board.subjects
              .filter((s) => !q || s.title.toLowerCase().includes(q) || s.code.toLowerCase().includes(q))
              .map((s) => {
                const c = tag(s.color);
                const meta = s.periodStatus ? PSTAT[s.periodStatus] : null;
                return (
                  <button key={s.code} className="subject-card" onClick={() => setPeek({ kind: 'subject', code: s.code })}>
                    <div
                      className="subject-cover"
                      style={s.coverUrl ? { backgroundImage: `url(${s.coverUrl})` } : { background: c.cover }}
                    />
                    <div className="subject-body">
                      <div className="subject-name">{s.title || 'Sem título'}</div>
                      <div className="subject-meta">
                        <span className="tag mono" style={{ color: c.fg, background: c.bg }}>
                          {s.code}
                        </span>
                        <span className="mono" style={{ fontSize: 11, color: meta ? meta.color : 'rgba(255,255,255,.35)' }}>
                          {s.periodName ?? 'Base'}
                        </span>
                      </div>
                      <div className="subject-count mono">
                        {s.topicCount === 1 ? '1 tópico' : `${s.topicCount} tópicos`}
                      </div>
                      {s.nextExam && (
                        <div className="subject-exam mono" style={{ color: examColor(s.nextExam.daysUntil) }}>
                          ⚠ {s.nextExam.label} · {untilLabel(s.nextExam.daysUntil)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            <button
              className="add-card"
              onClick={async () => {
                const r = await run(() => post<{ subject: { code: string } }>('/api/blocks', {}));
                if (r.ok && r.data) setPeek({ kind: 'subject', code: r.data.subject.code });
              }}
            >
              <Icon name="plus" size={16} />
              Nova matéria
            </button>
          </div>
        )}

        {/* ===== PERÍODOS ===== */}
        {view === 'periods' && (
          <>
            <div className="segmented" role="tablist">
              <button role="tab" aria-selected={periodsMode === 'grade'} onClick={() => setPeriodsMode('grade')}>
                <Icon name="grid" size={13} />
                Grade
              </button>
              <button role="tab" aria-selected={periodsMode === 'timeline'} onClick={() => setPeriodsMode('timeline')}>
                <Icon name="timeline" size={13} />
                Linha do tempo
              </button>
            </div>

            {periodsMode === 'grade' ? (
              <div className="period-grid">
                {board.periods.map((p) => {
                  const meta = PSTAT[p.status];
                  return (
                    <button key={p.id} className="period-card" onClick={() => setPeek({ kind: 'period', id: p.id })}>
                      <div className="period-card-top">
                        <span className="period-name">{p.name || 'Sem título'}</span>
                        <span className="status-chip mono" style={{ color: meta.color, background: meta.bg }}>
                          {meta.label}
                        </span>
                      </div>
                      <div className="period-range mono">
                        {fmtDate(p.start)} &nbsp;→&nbsp; {fmtDate(p.end)}
                      </div>
                      <div className="period-count mono">
                        {p.subjectCount === 1 ? '1 matéria' : `${p.subjectCount} matérias`}
                      </div>
                    </button>
                  );
                })}
                <button
                  className="add-card short"
                  onClick={async () => {
                    const r = await run(() => post<{ period: { id: number } }>('/api/periods', {}));
                    if (r.ok && r.data) setPeek({ kind: 'period', id: r.data.period.id });
                  }}
                >
                  <Icon name="plus" size={16} />
                  Novo período
                </button>
              </div>
            ) : (
              <Timeline periods={board.periods} onOpen={(id) => setPeek({ kind: 'period', id })} />
            )}
          </>
        )}
      </div>

      {/* ===== PAINEL LATERAL ===== */}
      {peek && (
        <>
          <button className="overlay" onClick={() => setPeek(null)} aria-label="Fechar painel" />
          <div className="peek" role="dialog" aria-modal="true">
            {(peek.kind === 'topic' || peek.kind === 'topic-draft') && (
              <TopicPeek
                key={peek.kind === 'topic' ? `${peek.code}:${peek.startWith ?? ''}` : 'draft'}
                code={peek.kind === 'topic' ? peek.code : null}
                initialKind={peek.kind === 'topic' ? peek.startWith : undefined}
                board={board}
                run={run}
                onClose={() => setPeek(null)}
                onOpenTopic={(code) => setPeek({ kind: 'topic', code })}
                onCreated={(code) => setPeek({ kind: 'topic', code })}
                onConfirm={setConfirm}
              />
            )}
            {peek.kind === 'subject' && (
              <SubjectPeek
                key={peek.code}
                code={peek.code}
                board={board}
                run={run}
                onClose={() => setPeek(null)}
                onOpenTopic={(code) => setPeek({ kind: 'topic', code })}
                onConfirm={setConfirm}
              />
            )}
            {peek.kind === 'period' && (
              <PeriodPeek
                key={peek.id}
                id={peek.id}
                board={board}
                run={run}
                onClose={() => setPeek(null)}
                onOpenSubject={(code) => setPeek({ kind: 'subject', code })}
                onConfirm={setConfirm}
              />
            )}
          </div>
        </>
      )}

      {confirm && (
        <Confirm
          state={confirm}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            const r = await run(confirm.action);
            setConfirm(null);
            if (r.ok) setPeek(null);
          }}
        />
      )}

      {error && (
        <div className="error-bar" role="alert">
          <span style={{ flex: 1 }}>{error}</span>
          <button onClick={() => setError(null)}>fechar</button>
        </div>
      )}
    </div>
  );
}

/**
 * Texto da gaveta: diz quantos e POR QUÊ, nunca só "ocultos". Um contador sem motivo
 * obriga a abrir para descobrir se importa — que é exatamente o trabalho que a linha
 * deveria poupar.
 */
function hiddenLabel(board: Board) {
  const parts: string[] = [];
  const n = (s: string) => board.secondary.filter((x) => x.state === s).length;
  const fresh = n('FRESH');
  const frozen = n('FROZEN');
  const inativos = board.secondary.filter((x) => x.state === 'LOCKED' && x.action === 'inativo').length;
  const esperando = board.secondary.filter((x) => x.state === 'LOCKED' && x.action !== 'inativo').length;
  const ended = board.hidden.filter((h) => h.reason === 'ENDED_PERIOD').length;
  const future = board.hidden.filter((h) => h.reason === 'FUTURE_PERIOD').length;
  if (fresh) parts.push(`${fresh} fresco${fresh > 1 ? 's' : ''} demais para revisar`);
  if (esperando) parts.push(`${esperando} esperando a vez na sequência`);
  if (inativos) parts.push(`${inativos} fora de circulação`);
  if (frozen) parts.push(`${frozen} congelado${frozen > 1 ? 's' : ''}`);
  if (ended) parts.push(`${ended} de semestre encerrado`);
  if (future) parts.push(`${future} de semestre que não começou`);
  const total = fresh + esperando + inativos + frozen + ended + future;
  return `${total} fora da fila — ${parts.join(', ')}`;
}

/** Item da gaveta: nome em cima, motivo embaixo. O motivo é o dado que importa aqui. */
function DrawerItem({
  badge,
  color,
  code,
  name,
  why,
  onClick,
}: {
  badge: string;
  color: string;
  code: string;
  name: string;
  why: string;
  onClick: () => void;
}) {
  return (
    <button className="drawer-item" onClick={onClick}>
      <span className="di-badge mono" style={{ color }}>
        {badge}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="di-name">
          <span className="mono" style={{ color: 'rgba(255,255,255,.3)', marginRight: 7 }}>
            {code}
          </span>
          {name}
        </span>
        <span className="di-why">{why}</span>
      </span>
    </button>
  );
}

/** Uma linha da lista. Enxuta por decisão: o resto do dado mora no painel. */
function Row({
  row,
  onOpen,
  onRename,
}: {
  row: QueueRow;
  onOpen: (startWith?: 'collect' | 'connect' | 'challenge') => void;
  onRename: (name: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) requestAnimationFrame(() => inputRef.current?.select());
  }, [editing]);

  const commit = async () => {
    setEditing(false);
    const next = draft.trim();
    if (next && next !== row.name) await onRename(next);
    else setDraft(row.name);
  };

  return (
    <div className="row" onClick={() => !editing && onOpen()} role="button" tabIndex={0}
      onKeyDown={(e) => { if (!editing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}
      aria-label={`${row.name} — ${row.blockCode}, ${row.rank}`}>
      <span className="row-code mono">{row.blockCode}</span>
      <div className="row-main">
        {editing ? (
          <input
            ref={inputRef}
            className="row-edit"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') {
                setDraft(row.name);
                setEditing(false);
              }
            }}
            aria-label="Nome do tópico"
          />
        ) : (
          <>
            <span
              className="row-name"
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditing(true);
              }}
              title="Toque duplo para renomear"
            >
              {row.name}
            </span>
            {row.subcount > 0 && <span className="row-sub mono">↳ {row.subcount}</span>}
          </>
        )}
      </div>
      <span className="row-rank mono">
        {row.rankEmoji} {row.rank}
      </span>
      <div className="row-actions">
        {(['collect', 'connect', 'challenge'] as const).map((k) => (
          <button
            key={k}
            className="row-action"
            data-primary={row.recommended === k}
            onClick={(e) => {
              e.stopPropagation();
              onOpen(k);
            }}
          >
            {k[0].toUpperCase() + k.slice(1)}
          </button>
        ))}
      </div>
    </div>
  );
}

export { TAG };
