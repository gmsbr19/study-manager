'use client';

/**
 * A TELA MAIS IMPORTANTE: ver o que fazer e registrar que fez.
 *
 * Otimizada para dedo cansado, uma mão, 23h, celular. A ordem dos campos é a ordem do
 * esforço crescente: tipo (dois toques grandes) → previsão (opcional, e pedida ANTES dos
 * acertos, senão não vale nada) → números → nota. Meta: três toques e sair.
 *
 * O que vem depois de salvar é informação de decisão, não parabéns. Sem confete.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Board } from '@/lib/service';
import type { AssistedRef } from '@/lib/score';
import { ASSISTED_REASONS, ASSISTED_REASON_LABEL, type AssistedReason } from '@/lib/policy';
import type { Run } from './api';
import type { TopicDetail, SaveResult } from './types';
import { call, patch, post, del } from './api';
import { Icon } from './icons';
import {
  REC_LABEL, TONE, KIND_LABEL, state as stateOf, tag, PSTAT,
  untilLabel, examColor, pct,
} from './tokens';
import type { ConfirmState } from './Confirm';

const KINDS = ['collect', 'connect', 'challenge'] as const;
type Kind = (typeof KINDS)[number];
const sani = (v: string) => v.replace(/[^0-9]/g, '');

export function TopicPeek({
  code,
  initialKind,
  initialDetail,
  board,
  run,
  onClose,
  onOpenTopic,
  onCreated,
  onConfirm,
}: {
  code: string | null;
  initialKind?: Kind;
  /** Detalhe já pronto, para renderizar o painel preenchido sem esperar a rede. */
  initialDetail?: TopicDetail;
  board: Board;
  run: Run;
  onClose: () => void;
  onOpenTopic: (code: string) => void;
  onCreated: (code: string) => void;
  onConfirm: (c: ConfirmState) => void;
}) {
  const isDraft = code === null;
  const [detail, setDetail] = useState<TopicDetail | null>(initialDetail ?? null);
  const [name, setName] = useState(initialDetail?.topic.name ?? '');
  const [blockCode, setBlockCode] = useState(initialDetail?.topic.blockCode ?? '');
  const [kind, setKind] = useState<Kind | null>(initialKind ?? initialDetail?.recommended ?? null);
  const [pred, setPred] = useState('');
  const [total, setTotal] = useState('');
  const [acertos, setAcertos] = useState('');
  /** destravadas. Vazio = não informado (null), que é diferente de zero. */
  const [destravei, setDestravei] = useState('');
  /** "quais travaram?" — passo OPCIONAL, e depois de salvar. A sessão já está gravada quando
   *  esta pergunta aparece, então ignorá-la não custa nada além da repescagem. */
  const [quais, setQuais] = useState('');
  /** null = ainda não respondeu; [] = pulou; lista = as questões, já gravadas. */
  const [refsSalvos, setRefsSalvos] = useState<AssistedRef[] | null>(null);
  const [note, setNote] = useState('');
  const [result, setResult] = useState<SaveResult | null>(null);
  const [bulk, setBulk] = useState('');
  const [showBulk, setShowBulk] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!code) return;
    const r = await call<TopicDetail>(`/api/topics/${encodeURIComponent(code)}`);
    if (r.ok && r.data) {
      const d = r.data;
      setDetail(d);
      setName(d.topic.name);
      setBlockCode(d.topic.blockCode);
      setKind((k) => k ?? d.recommended);
    }
  }, [code]);

  useEffect(() => {
    if (isDraft) requestAnimationFrame(() => titleRef.current?.focus());
    else void load();
  }, [isDraft, load]);

  // ---------- rascunho: tópico ainda não existe ----------
  if (isDraft) {
    const canCreate = name.trim().length > 0 && blockCode !== '';
    return (
      <>
        <Head onClose={onClose} />
        <div className="peek-body">
          <input
            ref={titleRef}
            className="peek-title"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome do tópico…"
            aria-label="Nome do tópico"
          />
          <div className="fields">
            <div className="field tall">
              <span className="field-label">Matéria</span>
              <select className="select" value={blockCode} onChange={(e) => setBlockCode(e.target.value)}>
                <option value="">Selecione a matéria…</option>
                {board.subjects.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} · {s.title || 'Sem título'}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="info-box" style={{ marginTop: 18 }}>
            <Icon name="info" size={15} />
            <span>
              A matéria decide em que faixa da fila o tópico entra: sem período, ele vai para a base
              permanente; com um semestre atual, para a fila do semestre.
            </span>
          </div>
          <button
            className="save-btn"
            disabled={!canCreate}
            onClick={async () => {
              const r = await run(() =>
                post<{ topic: { code: string } }>('/api/topics', { name: name.trim(), blockCode }),
              );
              if (r.ok && r.data) onCreated(r.data.topic.code);
            }}
          >
            {canCreate ? 'Criar tópico' : 'Preencha o nome e a matéria'}
          </button>
        </div>
      </>
    );
  }

  if (!detail) {
    return (
      <>
        <Head onClose={onClose} />
        <div className="peek-body">
          <div className="empty">Carregando…</div>
        </div>
      </>
    );
  }

  const t = detail.topic;
  const item = detail.queueItem;
  const st = stateOf(item?.state ?? (t.inQueue ? 'NEW' : 'LOCKED'));
  const isChallenge = kind === 'challenge';
  const totalN = Number(total || 0);
  const acertosN = Number(acertos || 0);
  // vazio = não informado. Só vira número quando você digita algo.
  const destraveiN = destravei === '' ? null : Number(destravei);
  const numbersOk =
    total !== '' && acertos !== '' && totalN > 0 && acertosN <= totalN && (destraveiN === null || destraveiN <= acertosN);
  const canSave = !!kind && (!isChallenge || numbersOk);
  const saveLabel = !kind
    ? 'Selecione o tipo'
    : !isChallenge
      ? 'Salvar sessão'
      : total === '' || acertos === ''
        ? 'Preencha total e acertos'
        : acertosN > totalN
          ? 'Acertos não podem passar do total'
          : destraveiN !== null && destraveiN > acertosN
            ? 'Destravadas são um subconjunto dos acertos'
            : 'Salvar sessão';

  const examDays = item?.daysUntilExam ?? null;

  const setField = async (body: Record<string, unknown>) => {
    await run(() => patch(`/api/topics/${encodeURIComponent(t.code)}`, body));
    await load();
  };

  const save = async () => {
    if (!canSave) return;
    const r = await run(() =>
      post<SaveResult>('/api/sessions', {
        topicCode: t.code,
        kind: kind!.toUpperCase(),
        questionsTotal: isChallenge ? totalN : 0,
        questionsCorrect: isChallenge ? acertosN : 0,
        questionsAssisted: isChallenge ? destraveiN : null,
        predictedAccuracy: isChallenge && pred !== '' ? Number(pred) / 100 : null,
        note: note.trim() || null,
      }),
    );
    if (r.ok && r.data) {
      setResult(r.data);
      setTotal('');
      setAcertos('');
      setDestravei('');
      setPred('');
      setNote('');
      setQuais('');
      setRefsSalvos(null);
      await load();
    }
  };

  /** Grava QUAIS destravaram na sessão recém-criada. Separa por espaço, vírgula ou ponto e
   *  vírgula — "3 7 12", "3,7,12" e "3, 7, 12" têm de funcionar sem você pensar nisso. */
  const gravarRefs = async (refs: AssistedRef[]) => {
    if (!result) return;
    const r = await run(() => patch(`/api/sessions/${result.session.id}`, { assistedRefs: refs }));
    if (r.ok) {
      setRefsSalvos(refs);
      await load();
    }
  };

  const salvarQuais = () =>
    gravarRefs(
      quais
        .split(/[\s,;]+/)
        .map((x) => x.trim())
        .filter(Boolean)
        .map((q) => ({ q, why: null })),
    );

  /** Um toque marca o GRUPO inteiro — é o caso comum: a lista travou pelo mesmo motivo. */
  const marcarTodas = (why: AssistedReason) =>
    gravarRefs((refsSalvos ?? []).map((r) => ({ ...r, why: r.why === why ? null : why })));

  /** Tocar um chip individual sobrepõe o motivo só dele, ciclando pelos três e voltando a nada. */
  const ciclarChip = (i: number) =>
    gravarRefs(
      (refsSalvos ?? []).map((r, k) => {
        if (k !== i) return r;
        const pos = r.why ? ASSISTED_REASONS.indexOf(r.why) : -1;
        return { ...r, why: ASSISTED_REASONS[pos + 1] ?? null };
      }),
    );

  return (
    <>
      <Head
        onClose={onClose}
        onDelete={() =>
          onConfirm({
            title: `Apagar “${t.name || 'sem título'}”?`,
            body: 'Remove o tópico do plano permanentemente.',
            detail: destructionLine(detail),
            deleteLabel:
              detail.sessions.length > 0
                ? `Apagar tópico + ${detail.sessions.length} ${detail.sessions.length === 1 ? 'sessão' : 'sessões'}`
                : 'Apagar tópico',
            action: () => del(`/api/topics/${encodeURIComponent(t.code)}?confirm=true`),
          })
        }
      />

      <div className="peek-body">
        <input
          className="peek-title"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== t.name && setField({ name: name.trim() })}
          placeholder="Sem título"
          aria-label="Nome do tópico"
        />

        <div className="fields">
          <div className="field tall">
            <span className="field-label">Matéria</span>
            <select
              className="select"
              value={blockCode}
              onChange={(e) => {
                setBlockCode(e.target.value);
                void setField({ blockCode: e.target.value });
              }}
            >
              {board.subjects.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} · {s.title || 'Sem título'}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <span className="field-label">Código</span>
            <span className="mono value" style={{ color: 'rgba(255,255,255,.55)' }}>
              {t.code}
            </span>
          </div>

          <div className="field">
            <span className="field-label">Período</span>
            <span
              className="mono value"
              style={{ color: t.periodStatus ? PSTAT[t.periodStatus].color : 'rgba(255,255,255,.5)' }}
            >
              {t.periodName ? `${t.periodName} · ${PSTAT[t.periodStatus!].label}` : 'Base · permanente'}
            </span>
          </div>

          <div className="field">
            <span className="field-label">Estado</span>
            <span className="chip mono" style={{ color: st.color, background: st.bg }}>
              {st.label}
            </span>
            <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,.32)' }}>{st.meaning}</span>
          </div>

          <div className="field">
            <span className="field-label">Rank</span>
            <span className="mono rank-value">
              {item ? `${rankEmoji(item.rank)} ${item.rank}` : '—'}
            </span>
            {item && (
              <span className="mono" style={{ fontSize: 11.5, color: 'rgba(255,255,255,.32)' }}>
                confiança {item.confidence.toFixed(1)}/10
              </span>
            )}
          </div>

          {examDays !== null && (
            <div className="field">
              <span className="field-label">Prova</span>
              <span
                className="chip mono"
                style={{ color: examColor(Math.round(examDays)), background: 'rgba(214,178,90,.12)' }}
              >
                ⚠ {untilLabel(Math.round(examDays))}
              </span>
            </div>
          )}
        </div>

        <button
          className="toggle-card"
          aria-pressed={t.longTerm}
          onClick={() => setField({ longTerm: !t.longTerm })}
        >
          <div style={{ minWidth: 0 }}>
            <div className="toggle-title">Manter no longo prazo</div>
            <div className="toggle-sub">continua na fila mesmo após o semestre encerrar</div>
          </div>
          <div className="switch">
            <i />
          </div>
        </button>

        {/* Ações de estado: raras, mas nunca enterradas. */}
        <div className="fields" style={{ marginTop: 10, gap: 6 }}>
          <StateToggle
            on={t.frozen}
            label="Congelado"
            hint={t.frozen ? 'fora da fila; histórico preservado' : 'pausa deliberada, sem perder nada'}
            onToggle={() => setField({ frozen: !t.frozen })}
          />
          <StateToggle
            on={!t.active}
            label="Fora de circulação"
            hint={t.active ? 'para assunto que o professor ainda não deu' : 'sai da fila até você reativar'}
            onToggle={() => setField({ active: !t.active })}
          />
          <StateToggle
            on={t.keepStudying}
            label="Quero estudar agora"
            hint="entra na fila mesmo que o cálculo diga que não vale"
            onToggle={() => setField({ keepStudying: !t.keepStudying })}
          />
        </div>

        <div className="divider" />

        <div className="section-label mono">PRÓXIMO PASSO</div>
        <div className="next-step">
          <div className="next-label">{REC_LABEL[detail.recommended]}</div>
          <div className="next-why">{item ? item.why : whyOutOfQueue(t)}</div>
          {item && (
            <div className="next-meta mono">
              <span>{item.action}</span>
              <span>{ammoText(item.ammoLeft)}</span>
              <span>{detail.difficulty.explanation}</span>
            </div>
          )}
          {item?.flags.map((f) => (
            <div className="warn" key={f}>
              <i>⚑</i>
              <span>{f}</span>
            </div>
          ))}
        </div>

        <div className="section-label mono spaced">REGISTRAR SESSÃO</div>
        <div className="kind-picker">
          {KINDS.map((k) => (
            <button
              key={k}
              className="kind-btn"
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                setResult(null);
              }}
            >
              {KIND_LABEL[k.toUpperCase()]}
            </button>
          ))}
        </div>

        {isChallenge && (
          <>
            <div className="predict">
              <span>acho que acerto ~</span>
              <input
                className="mono"
                inputMode="numeric"
                value={pred}
                onChange={(e) => {
                  setPred(sani(e.target.value).slice(0, 3));
                  setResult(null);
                }}
                placeholder="__"
                aria-label="Previsão de acerto, opcional"
              />
              <span style={{ fontSize: 14 }}>%</span>
              <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,.3)', marginLeft: 'auto' }}>opcional</span>
            </div>

            <div className="num-grid">
              <div>
                <div className="num-label mono">TOTAL</div>
                <input
                  className="num-input mono"
                  inputMode="numeric"
                  value={total}
                  onChange={(e) => {
                    setTotal(sani(e.target.value));
                    setResult(null);
                  }}
                  placeholder="0"
                  aria-label="Total de questões"
                />
              </div>
              <div>
                <div className="num-label mono">ACERTOS</div>
                <input
                  className="num-input mono"
                  inputMode="numeric"
                  value={acertos}
                  onChange={(e) => {
                    setAcertos(sani(e.target.value));
                    setResult(null);
                  }}
                  placeholder="0"
                  aria-label="Questões corretas"
                />
              </div>
              {/* Terceiro campo, deliberadamente OPCIONAL: deixar em branco não impede salvar,
                  e é o que mantém o custo de uma lista limpa exatamente onde estava. */}
              <div>
                <div className="num-label mono">DESTRAVEI</div>
                <input
                  className="num-input mono"
                  inputMode="numeric"
                  value={destravei}
                  onChange={(e) => {
                    setDestravei(sani(e.target.value));
                    setResult(null);
                  }}
                  placeholder="—"
                  aria-label="Questões que precisaram ver o início da resolução"
                />
              </div>
            </div>
            <div className="num-hint">
              <b>destravei</b>: quantas das <i>certas</i> só saíram depois de ver o início da resolução. Em branco =
              não informado, e a sessão conta como sempre contou.
            </div>
          </>
        )}

        <textarea
          className="note-input"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="nota — autoexplicação, erro conceitual… (opcional)"
          aria-label="Nota"
        />

        <button className="save-btn" disabled={!canSave} onClick={save}>
          {saveLabel}
        </button>

        {result && (
          <div className="verdict">
            <div className="verdict-top">
              {result.band && (
                <span className="verdict-band mono" style={{ color: TONE[result.band.tone] }}>
                  {result.band.band}
                </span>
              )}
              <span className="verdict-pct mono">
                {result.accuracy !== null
                  ? `${result.session.questionsCorrect}/${result.session.questionsTotal} · ${pct(result.accuracy)}`
                  : 'registrado'}
              </span>
            </div>
            {/* A autonomia é o número honesto; a ponderada é a que decidiu. Só aparecem quando
                houve destravada — numa lista limpa as três coincidem e repetir seria ruído. */}
            {result.autonomy !== null && result.weighted !== null && (result.session.questionsAssisted ?? 0) > 0 && (
              <div className="verdict-rates mono">
                sozinho {result.session.questionsCorrect - (result.session.questionsAssisted ?? 0)}/
                {result.session.questionsTotal} · autonomia {pct(result.autonomy)} · ponderada {pct(result.weighted)}
              </div>
            )}
            <div className="verdict-next">{result.verdict?.message ?? registeredMessage(result.stage)}</div>
            {result.overconfident && result.predictedAccuracy !== null && result.accuracy !== null && (
              <div className="warn" style={{ fontSize: 12 }}>
                <i>⚑</i>
                <span>
                  Previu {pct(result.predictedAccuracy)}, acertou {pct(result.accuracy)}. A diferença entra na
                  calibração deste tópico.
                </span>
              </div>
            )}
            {detail.calibration?.message && (
              <div className="warn" style={{ fontSize: 12 }}>
                <i>⚑</i>
                <span>{detail.calibration.message}</span>
              </div>
            )}

            {/* Passo opcional, DEPOIS de salvar: a sessão já está no banco, isto só alimenta a
                repescagem. Sem isso, o número de destravadas ainda contou no intervalo — o que
                se perde é a lista do que refazer, não o registro. */}
            {(result.session.questionsAssisted ?? 0) > 0 && refsSalvos === null && (
              <div className="retry-ask">
                <div className="retry-ask-label">
                  quais travaram? <span>opcional — vira uma repescagem em 2 dias</span>
                </div>
                <div className="retry-ask-row">
                  <input
                    className="mono"
                    value={quais}
                    onChange={(e) => setQuais(e.target.value)}
                    placeholder="3 7 12"
                    aria-label="Números das questões que travaram"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && quais.trim()) salvarQuais();
                    }}
                  />
                  <button className="dashed-btn" disabled={!quais.trim()} onClick={salvarQuais}>
                    agendar
                  </button>
                  <button className="dashed-btn ghost" onClick={() => setRefsSalvos([])}>
                    pular
                  </button>
                </div>
              </div>
            )}

            {/* Motivo do travamento. DIAGNÓSTICO PURO — não entra em nenhuma conta (ver
                AssistedReason em policy.ts). Um toque marca o grupo todo; tocar um chip
                sobrepõe só ele. Não responder deixa tudo sem motivo e não quebra nada. */}
            {refsSalvos !== null && refsSalvos.length > 0 && (
              <div className="retry-ask">
                <div className="retry-ask-label">
                  por que travaram? <span>opcional — só diagnóstico, não muda o intervalo</span>
                </div>
                <div className="reason-btns">
                  {ASSISTED_REASONS.map((w) => (
                    <button
                      key={w}
                      className="reason-btn"
                      aria-pressed={refsSalvos.every((r) => r.why === w)}
                      onClick={() => marcarTodas(w)}
                    >
                      {ASSISTED_REASON_LABEL[w]}
                    </button>
                  ))}
                </div>
                <div className="reason-chips">
                  {refsSalvos.map((r, i) => (
                    <button
                      key={`${r.q}-${i}`}
                      className={`reason-chip mono${r.why ? ' tagged' : ''}`}
                      onClick={() => ciclarChip(i)}
                      title="tocar para mudar só esta"
                    >
                      {r.q}
                      {r.why && <i>{ASSISTED_REASON_LABEL[r.why].slice(0, 3)}</i>}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ---------- subtópicos ---------- */}
        {!t.parentCode && (
          <>
            <div className="divider" />
            <div className="section-label mono">SUBTÓPICOS · {t.children.length}</div>
            <div className="mini-list">
              {t.children.map((c) => (
                <button key={c.code} className="mini-row" onClick={() => onOpenTopic(c.code)}>
                  <span className="mini-name">{c.name}</span>
                  <span className="mini-rank mono">{c.code}</span>
                </button>
              ))}
              {t.children.length === 0 && !showBulk && (
                <div className="mini-empty">
                  Nenhum subtópico. Eles detalham o conteúdo — a fila continua agendando este tópico.
                </div>
              )}
            </div>
            {showBulk ? (
              <>
                <textarea
                  className="bulk-area"
                  rows={5}
                  value={bulk}
                  onChange={(e) => setBulk(e.target.value)}
                  placeholder={'Um por linha:\nCircunferência trigonométrica\nIdentidades fundamentais\nCOD | Nome com código próprio'}
                  aria-label="Subtópicos, um por linha"
                />
                <button
                  className="save-btn"
                  disabled={!bulk.trim()}
                  onClick={async () => {
                    const r = await run(() =>
                      post(`/api/blocks/${encodeURIComponent(t.blockCode)}/topics`, {
                        text: bulk,
                        parentCode: t.code,
                        tier: t.tier,
                      }),
                    );
                    if (r.ok) {
                      setBulk('');
                      setShowBulk(false);
                      await load();
                    }
                  }}
                >
                  {bulk.trim() ? `Criar ${bulk.trim().split('\n').filter((l) => l.trim()).length} subtópico(s)` : 'Cole a lista acima'}
                </button>
              </>
            ) : (
              <button className="dashed-btn" style={{ marginTop: 10 }} onClick={() => setShowBulk(true)}>
                <Icon name="plus" size={14} />
                Colar lista de subtópicos
              </button>
            )}
          </>
        )}

        {/* ---------- histórico ---------- */}
        <div className="divider" />
        <button
          className="section-label mono"
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8 }}
          onClick={() => setShowHistory((v) => !v)}
          aria-expanded={showHistory}
        >
          HISTÓRICO · {detail.sessions.length}
          <span style={{ transform: showHistory ? 'rotate(180deg)' : 'none', transition: 'transform 110ms' }}>
            <Icon name="chevDown" size={12} />
          </span>
        </button>
        {showHistory && (
          <div className="mini-list">
            {detail.sessions.length === 0 && <div className="mini-empty">Nenhuma sessão registrada.</div>}
            {detail.sessions.map((s) => (
              <SessionEditor
                key={s.id}
                session={s}
                onSave={async (body) => {
                  await run(() => patch(`/api/sessions/${s.id}`, body));
                  await load();
                }}
                onDelete={() =>
                  onConfirm({
                    title: 'Apagar esta sessão?',
                    body: 'O score é recalculado do zero a partir das sessões restantes.',
                    detail: `${KIND_LABEL[s.kind] ?? s.kind} de ${new Date(s.occurredAt).toLocaleDateString('pt-BR')}${
                      s.questionsTotal > 0 ? ` · ${s.questionsCorrect}/${s.questionsTotal}` : ''
                    }. O tópico continua no plano.`,
                    deleteLabel: 'Apagar sessão',
                    action: async () => {
                      const r = await del(`/api/sessions/${s.id}`);
                      await load();
                      return r;
                    },
                  })
                }
              />
            ))}
          </div>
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

function StateToggle({
  on,
  label,
  hint,
  onToggle,
}: {
  on: boolean;
  label: string;
  hint: string;
  onToggle: () => void;
}) {
  return (
    <button
      className="toggle-card"
      aria-pressed={on}
      onClick={onToggle}
      style={{ marginTop: 0, padding: '9px 12px' }}
    >
      <div style={{ minWidth: 0 }}>
        <div className="toggle-title" style={{ fontSize: 13 }}>
          {label}
        </div>
        <div className="toggle-sub" style={{ fontSize: 11.5 }}>
          {hint}
        </div>
      </div>
      <div className="switch" style={{ width: 34, height: 20 }}>
        <i style={{ width: 16, height: 16, left: on ? 16 : 2 }} />
      </div>
    </button>
  );
}

/** Edição de sessão: existe porque digitar 8 em vez de 18 às 23h contamina o score. */
function SessionEditor({
  session,
  onSave,
  onDelete,
}: {
  session: {
    id: number;
    kind: string;
    stage: string;
    questionsTotal: number;
    questionsCorrect: number;
    questionsAssisted: number | null;
    occurredAt: string;
  };
  onSave: (body: Record<string, unknown>) => Promise<void>;
  onDelete: () => void;
}) {
  const [total, setTotal] = useState(String(session.questionsTotal));
  const [correct, setCorrect] = useState(String(session.questionsCorrect));
  // string vazia representa null aqui também — dá para "desinformar" uma sessão de volta.
  const asStr = (v: number | null) => (v == null ? '' : String(v));
  const [assisted, setAssisted] = useState(asStr(session.questionsAssisted));
  const dirty =
    total !== String(session.questionsTotal) ||
    correct !== String(session.questionsCorrect) ||
    assisted !== asStr(session.questionsAssisted);
  const assistedN = assisted === '' ? null : Number(assisted);
  const valid = Number(correct) <= Number(total) && (assistedN === null || assistedN <= Number(correct));

  return (
    <div className="session-row">
      <span className="sr-kind mono" style={{ background: 'rgba(255,255,255,.06)', color: 'rgba(255,255,255,.6)' }}>
        {KIND_LABEL[session.kind] ?? session.kind}
      </span>
      <span className="sr-when mono">{new Date(session.occurredAt).toLocaleDateString('pt-BR')}</span>
      {session.questionsTotal > 0 ? (
        <span className="sr-score" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <input
            className="session-edit mono"
            inputMode="numeric"
            value={correct}
            onChange={(e) => setCorrect(sani(e.target.value))}
            aria-label="Acertos"
          />
          <span style={{ color: 'rgba(255,255,255,.3)' }}>/</span>
          <input
            className="session-edit mono"
            inputMode="numeric"
            value={total}
            onChange={(e) => setTotal(sani(e.target.value))}
            aria-label="Total"
          />
          <span style={{ color: 'rgba(255,255,255,.22)', fontSize: 11 }} title="destravadas">
            ⇱
          </span>
          <input
            className="session-edit mono"
            inputMode="numeric"
            value={assisted}
            onChange={(e) => setAssisted(sani(e.target.value))}
            placeholder="—"
            aria-label="Destravadas"
          />
          {dirty && (
            <button
              className="dashed-btn"
              style={{ padding: '3px 8px', fontSize: 11 }}
              disabled={!valid}
              onClick={() =>
                onSave({
                  questionsTotal: Number(total),
                  questionsCorrect: Number(correct),
                  questionsAssisted: assistedN,
                })
              }
            >
              {valid ? 'salvar' : Number(correct) > Number(total) ? 'acertos > total' : 'destravei > acertos'}
            </button>
          )}
        </span>
      ) : (
        <span className="sr-score mono" style={{ fontSize: 11, color: 'rgba(255,255,255,.35)' }}>
          sem questões
        </span>
      )}
      <button className="icon-btn danger" style={{ width: 24, height: 24 }} onClick={onDelete} title="Apagar sessão" aria-label="Apagar sessão">
        <Icon name="trash" size={13} />
      </button>
    </div>
  );
}

// ---------- textos ----------

const RANK_EMOJI: Record<string, string> = {
  Novice: '🛡', Apprentice: '⚒', Adept: '⚔', Expert: '🏆', Master: '👑', Frozen: '❄️',
};
const rankEmoji = (r: string) => RANK_EMOJI[r] ?? '🛡';

/** null (não rastreado) e 0 (esgotada) NUNCA podem parecer a mesma coisa. */
function ammoText(a: { embasamento: number | null; aprofundamento: number | null }) {
  if (a.embasamento === null && a.aprofundamento === null) return 'munição: banco não rastreado';
  const one = (n: number | null, label: string) =>
    n === null ? `${label} não rastreado` : n === 0 ? `${label} esgotado` : `${n} de ${label}`;
  return `munição: ${one(a.embasamento, 'embasamento')} · ${one(a.aprofundamento, 'aprofundamento')}`;
}

/**
 * O que exatamente se perde. Números reais, e a alternativa que não perde nada —
 * porque a saída certa quase sempre é arquivar, não apagar.
 */
function destructionLine(d: TopicDetail) {
  const s = d.sessions.length;
  const c = d.topic.children.length;
  if (s === 0 && c === 0) return 'Nenhuma sessão registrada — nada de histórico será perdido.';
  const partes: string[] = [];
  if (s > 0) partes.push(`${s} ${s === 1 ? 'sessão registrada' : 'sessões registradas'}`);
  if (c > 0) partes.push(`${c} ${c === 1 ? 'subtópico' : 'subtópicos'}`);
  return `Apaga junto ${partes.join(' e ')}, com todo o histórico de score. Não é reversível. Para tirar da fila sem perder nada, use "Fora de circulação" ou "Congelado".`;
}

function whyOutOfQueue(t: TopicDetail['topic']) {
  if (t.parentCode) return `subtópico de ${t.parentCode} — a fila agenda o tópico-pai, não este`;
  if (t.periodStatus === 'ended')
    return `${t.periodName} encerrou. Marque "manter no longo prazo" para continuar na fila, na base permanente.`;
  if (t.periodStatus === 'future') return `${t.periodName} ainda não começou — entra na fila quando o semestre abrir.`;
  return 'fora da fila';
}

function registeredMessage(stage: string) {
  if (stage === 'CO') return 'Base coletada. Quando o intervalo vencer, o próximo passo vira Connect ou Challenge.';
  if (stage === 'CN') return 'Conexões registradas. Próximo passo: Challenge, que é o único que mede.';
  return 'Sessão registrada.';
}
