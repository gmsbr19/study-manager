'use client';

/**
 * Painel da matéria — área de manutenção, não de estudo.
 *
 * Aqui a densidade é bem-vinda: você está sentado, no computador, com o programa da
 * disciplina aberto do lado. Por isso a criação em lote é o caminho principal (um campo
 * multilinha, um tópico por linha) e não um formulário de um-por-um.
 */

import { useState } from 'react';
import type { Board } from '@/lib/service';
import type { Run } from './api';
import { patch, post, del } from './api';
import { Icon } from './icons';
import { COLORS, TAG, tag, PSTAT, daysUntil, untilLabel, examColor } from './tokens';
import type { ConfirmState } from './Confirm';

export function SubjectPeek({
  code,
  board,
  run,
  onClose,
  onOpenTopic,
  onConfirm,
}: {
  code: string;
  board: Board;
  run: Run;
  onClose: () => void;
  onOpenTopic: (code: string) => void;
  onConfirm: (c: ConfirmState) => void;
}) {
  const subject = board.subjects.find((s) => s.code === code);
  const [title, setTitle] = useState(subject?.title ?? '');
  const [codeDraft, setCodeDraft] = useState(subject?.code ?? '');
  const [bulk, setBulk] = useState('');
  const [showBulk, setShowBulk] = useState(false);

  if (!subject) {
    return (
      <>
        <Head onClose={onClose} />
        <div className="peek-body">
          <div className="empty">Matéria não encontrada.</div>
        </div>
      </>
    );
  }

  const c = tag(subject.color);
  const topics = board.topics.filter((t) => t.blockCode === subject.code && !t.parentCode);
  const exams = board.exams.filter((e) => e.blockCode === subject.code);
  const set = (body: Record<string, unknown>) => run(() => patch(`/api/blocks/${encodeURIComponent(subject.code)}`, body));

  const sessionCount = 0; // o servidor devolve o número exato na recusa sem ?confirm

  return (
    <>
      <Head
        onClose={onClose}
        onDelete={async () => {
          // Pergunta ao servidor o estrago exato ANTES de mostrar o diálogo: o aviso tem
          // que dizer números reais, não uma estimativa do cliente.
          const probe = await del<{ topicsDeleted: number; sessionsDeleted: number }>(
            `/api/blocks/${encodeURIComponent(subject.code)}`,
          );
          const d = probe.data as { topicsDeleted?: number; sessionsDeleted?: number } | null;
          const nt = d?.topicsDeleted ?? topics.length;
          const ns = d?.sessionsDeleted ?? sessionCount;
          onConfirm({
            title: `Apagar a matéria “${subject.title || 'sem título'}”?`,
            body: 'Remove a matéria e tudo que está dentro dela.',
            detail:
              nt === 0
                ? 'A matéria está vazia — nada de histórico será perdido.'
                : `Apaga junto ${nt} ${nt === 1 ? 'tópico' : 'tópicos'} e ${ns} ${
                    ns === 1 ? 'sessão registrada' : 'sessões registradas'
                  }, com todo o histórico de score. Não é reversível. A alternativa sem perda é mover os tópicos para outra matéria antes.`,
            deleteLabel: nt === 0 ? 'Apagar matéria' : `Apagar matéria + ${nt} tópico(s) + ${ns} sessão(ões)`,
            action: () => del(`/api/blocks/${encodeURIComponent(subject.code)}?confirm=true`),
          });
        }}
      />

      <div
        className="peek-cover"
        style={subject.coverUrl ? { backgroundImage: `url(${subject.coverUrl})` } : { background: c.cover }}
      />

      <div className="peek-body">
        <input
          className="peek-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title !== subject.title && set({ title })}
          placeholder="Nome da matéria…"
          aria-label="Nome da matéria"
        />

        <div className="fields">
          <div className="field tall">
            <span className="field-label">Código</span>
            <input
              className="text-input code-input mono"
              value={codeDraft}
              onChange={(e) => setCodeDraft(e.target.value.toUpperCase().slice(0, 6))}
              onBlur={() => codeDraft && codeDraft !== subject.code && set({ code: codeDraft })}
              placeholder="COD"
              style={{ color: c.fg }}
              aria-label="Código da matéria"
            />
          </div>

          <div className="field tall">
            <span className="field-label">Período</span>
            <select
              className="select"
              value={subject.periodId ?? ''}
              onChange={(e) => set({ periodId: e.target.value === '' ? null : Number(e.target.value) })}
            >
              <option value="">Base · permanente (sem prazo)</option>
              {board.periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name || 'Sem título'} · {PSTAT[p.status].label}
                </option>
              ))}
            </select>
          </div>

          <div className="field top">
            <span className="field-label">Cor</span>
            <div className="swatches">
              {COLORS.map((col) => (
                <button
                  key={col}
                  className="swatch"
                  aria-pressed={subject.color === col}
                  title={TAG[col].name}
                  aria-label={TAG[col].name}
                  style={{ background: TAG[col].sw }}
                  onClick={() => set({ color: col })}
                />
              ))}
            </div>
          </div>

          <div className="field tall">
            <span className="field-label">Capa</span>
            <input
              className="text-input"
              defaultValue={subject.coverUrl ?? ''}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (subject.coverUrl ?? '')) void set({ coverUrl: v || null });
              }}
              placeholder="endereço de uma imagem (opcional)"
              aria-label="Endereço da imagem de capa"
            />
          </div>
        </div>

        <div className="info-box">
          <Icon name="info" size={15} />
          <span>{laneExplanation(subject.periodStatus, subject.periodName)}</span>
        </div>

        <div className="divider" />

        {/* ---------- provas ---------- */}
        <div className="section-label mono">PROVAS · {exams.length}</div>
        <div className="mini-list">
          {exams.map((e) => {
            const dd = daysUntil(e.date);
            const marked = e.topicCodes.filter((tc) => topics.some((t) => t.code === tc));
            return (
              <div className="exam-card" key={e.id}>
                <div className="exam-top">
                  <input
                    className="exam-label-input mono"
                    defaultValue={e.label}
                    onBlur={(ev) => ev.target.value !== e.label && run(() => patch(`/api/exams/${e.id}`, { label: ev.target.value }))}
                    placeholder="P1"
                    aria-label="Rótulo da prova"
                  />
                  <input
                    type="date"
                    className="exam-date-input mono"
                    defaultValue={e.date}
                    onChange={(ev) => ev.target.value && run(() => patch(`/api/exams/${e.id}`, { date: ev.target.value }))}
                    aria-label="Data da prova"
                  />
                  <span className="exam-days mono" style={{ color: examColor(dd) }}>
                    {untilLabel(dd)}
                  </span>
                  <button
                    className="icon-btn danger"
                    style={{ width: 26, height: 26 }}
                    title="Apagar prova"
                    aria-label="Apagar prova"
                    onClick={() =>
                      onConfirm({
                        title: `Apagar a prova ${e.label}?`,
                        body: 'Nenhum tópico, sessão ou histórico é apagado.',
                        detail: 'Some só a data — e com ela a urgência que a prova dava aos tópicos que ela cobre.',
                        deleteLabel: 'Apagar prova',
                        action: () => del(`/api/exams/${e.id}`),
                      })
                    }
                  >
                    <Icon name="trash" size={13} />
                  </button>
                </div>

                {topics.length > 0 ? (
                  <>
                    <div className="exam-sub mono">TÓPICOS QUE CAEM NESTA PROVA</div>
                    <div className="chips">
                      {topics.map((t) => {
                        const on = e.topicCodes.includes(t.code);
                        return (
                          <button
                            key={t.code}
                            className="topic-chip"
                            aria-pressed={on}
                            onClick={() =>
                              run(() =>
                                patch(`/api/exams/${e.id}`, {
                                  topicCodes: on
                                    ? e.topicCodes.filter((x) => x !== t.code)
                                    : [...e.topicCodes, t.code],
                                }),
                              )
                            }
                          >
                            {t.name || 'Sem título'}
                          </button>
                        );
                      })}
                    </div>
                    {marked.length === 0 && (
                      <div className="hint mono">nenhum marcado → cobre todos os tópicos da matéria</div>
                    )}
                  </>
                ) : (
                  <div className="hint mono">adicione tópicos à matéria para marcá-los aqui</div>
                )}
              </div>
            );
          })}
          <button
            className="dashed-btn"
            onClick={() => {
              const d = new Date();
              d.setDate(d.getDate() + 14);
              const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
              void run(() => post('/api/exams', { blockCode: subject.code, date: ymd }));
            }}
          >
            <Icon name="plus" size={14} />
            Adicionar prova
          </button>
        </div>

        <div className="divider" />

        {/* ---------- tópicos ---------- */}
        <div className="section-label mono">TÓPICOS · {topics.length}</div>
        <div className="mini-list">
          {topics.map((t) => (
            <button key={t.code} className="mini-row" onClick={() => onOpenTopic(t.code)}>
              <span className="mini-name">
                {t.name || 'Sem título'}
                {t.subcount > 0 && <span style={{ color: 'rgba(255,255,255,.26)' }}> ↳ {t.subcount}</span>}
              </span>
              <span className="mini-rank mono">
                {t.rankEmoji} {t.rank}
              </span>
            </button>
          ))}
          {topics.length === 0 && <div className="mini-empty">Nenhum tópico nesta matéria ainda.</div>}
        </div>

        {showBulk ? (
          <>
            <textarea
              className="bulk-area"
              rows={7}
              value={bulk}
              onChange={(e) => setBulk(e.target.value)}
              placeholder={
                'Um tópico por linha — é assim que um programa de disciplina entra:\n' +
                'Introdução à Cinemática\n' +
                'Leis de Newton\n' +
                'MEC09 | Trabalho e Energia   ← com código próprio'
              }
              aria-label="Tópicos, um por linha"
            />
            <button
              className="save-btn"
              disabled={!bulk.trim()}
              onClick={async () => {
                const r = await run(() =>
                  post(`/api/blocks/${encodeURIComponent(subject.code)}/topics`, { text: bulk }),
                );
                if (r.ok) {
                  setBulk('');
                  setShowBulk(false);
                }
              }}
            >
              {bulk.trim()
                ? `Criar ${bulk.trim().split('\n').filter((l) => l.trim()).length} tópico(s)`
                : 'Cole a lista acima'}
            </button>
          </>
        ) : (
          <button className="dashed-btn" style={{ marginTop: 10 }} onClick={() => setShowBulk(true)}>
            <Icon name="plus" size={14} />
            Colar programa da disciplina
          </button>
        )}
      </div>
    </>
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

function laneExplanation(status: string | null, name: string | null) {
  if (!status) return 'Sem período: os tópicos desta matéria ficam na faixa Base, que não tem prazo e nunca sai da fila.';
  if (status === 'active') return `${name} está em andamento: os tópicos desta matéria ocupam a faixa do semestre, com vagas próprias na seleção do dia.`;
  if (status === 'ended') return `${name} encerrou: os tópicos saíram da fila, exceto os marcados "manter no longo prazo", que passaram para a Base.`;
  return `${name} ainda não começou: os tópicos entram na fila quando o semestre abrir.`;
}
