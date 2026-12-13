import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Lightbulb,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  PassagePack,
  ScaffoldLevel,
  SessionRecord,
  Step5OutputMode,
  Step5ProbeRecord,
  ThinkingLever,
  ViewMode,
  WordLens,
} from '../types';
import { detectAnswerCliches } from '../utils/api';
import {
  THINKING_LEVERS,
  THINKING_LEVER_META,
  WORD_LENSES,
  WORD_LENS_META,
  makeUid,
  synthesizeStep5Draft,
} from '../utils/schema';

interface Step5WordCraftProps {
  passage: PassagePack;
  session: SessionRecord;
  viewMode: ViewMode;
  scaffoldLevel: ScaffoldLevel;
  onHighlightParas: (indices: number[]) => void;
  onUpdateSession: (updater: (prev: SessionRecord) => SessionRecord) => void;
  onRemoveProbe: (probeId: string) => void;
  onUnlockArena: () => void;
}

const SIGNPOSTS = [
  { num: '①', label: '动作/画面慢镜头', ex: '攀、缩、嵌、阔' },
  { num: '②', label: '反常/越界/反语', ex: '太聪明、霹雳、恩惠' },
  { num: '③', label: '虚词/叠词/标点', ex: '似的、悄悄地、破折号' },
  { num: '④', label: '反复/对仗/声口', ex: '三哼经、海日生残夜' },
];

export const Step5WordCraft: React.FC<Step5WordCraftProps> = ({
  passage,
  session,
  viewMode,
  scaffoldLevel,
  onHighlightParas,
  onUpdateSession,
  onRemoveProbe,
  onUnlockArena,
}) => {
  const isPoetry = passage.genreLight === 'green-poetry';
  const [newWord, setNewWord] = useState('');
  const [newParaIndex, setNewParaIndex] = useState<number>(0);
  const [expandedProbeId, setExpandedProbeId] = useState<string | null>(
    () => session.step5Probes[0]?.id ?? null
  );
  // L2: reveal spoiler-free candidate chips one by one on demand
  const [l2ClueCount, setL2ClueCount] = useState(0);

  const probes = session.step5Probes;
  const effectiveExpandedId =
    expandedProbeId === null
      ? null
      : probes.some((p) => p.id === expandedProbeId)
        ? expandedProbeId
        : (probes[0]?.id ?? null);

  const step4EmotionWords = useMemo(
    () =>
      [...new Set(session.step4Claims.map((c) => c.word.trim()).filter(Boolean))],
    [session.step4Claims]
  );

  // Spoiler-free candidate pool from parentGuide.step5KeyWords (up to 3 shown in L1 by default)
  const allCandidates = passage.parentGuide.step5KeyWords;
  const visibleCandidates =
    scaffoldLevel === 'L1'
      ? allCandidates.slice(0, 4)
      : scaffoldLevel === 'L2'
        ? allCandidates.slice(0, l2ClueCount)
        : [];

  const createProbe = (
    word: string,
    paraIndex?: number,
    suggestedLens?: WordLens
  ) => {
    const cleaned = word.trim();
    if (!cleaned) return;
    const pIdx = paraIndex && paraIndex > 0 ? paraIndex : undefined;

    // Deduplicate by (word, paraIndex)
    const existing = probes.find(
      (p) => p.word === cleaned && (p.paraIndex ?? 0) === (pIdx ?? 0)
    );
    if (existing) {
      setExpandedProbeId(existing.id);
      if (pIdx) onHighlightParas([pIdx]);
      return;
    }

    const isLongDetail = cleaned.length > 12;
    const initialLens: WordLens =
      suggestedLens ?? (isLongDetail ? 'detail-voice' : 'kinetic-precision');
    const initialLever: ThinkingLever = WORD_LENS_META[initialLens].defaultLever;
    const id = makeUid('probe');

    onUpdateSession((prev) => ({
      ...prev,
      step5Probes: [
        ...prev.step5Probes,
        {
          id,
          word: cleaned,
          ...(pIdx ? { paraIndex: pIdx } : {}),
          lens: initialLens,
          lever: initialLever,
          swapCandidate: '',
          note: '',
          shellTag: WORD_LENS_META[initialLens].shells[0],
          linkedEmotionWords: [],
          outputMode: 'appreciation',
          examDraft: '',
          examDraftEdited: false,
        },
      ],
    }));
    setExpandedProbeId(id);
    if (pIdx) onHighlightParas([pIdx]);
  };

  const handleManualAdd = () => {
    if (!newWord.trim()) return;
    createProbe(newWord, newParaIndex || undefined);
    setNewWord('');
  };

  const updateProbe = (
    probeId: string,
    patch: Partial<Step5ProbeRecord>,
    options: { resynthesize?: boolean } = {}
  ) => {
    onUpdateSession((prev) => ({
      ...prev,
      step5Probes: prev.step5Probes.map((p) => {
        if (p.id !== probeId) return p;
        const next: Step5ProbeRecord = { ...p, ...patch };
        if (options.resynthesize || !next.examDraftEdited) {
          next.examDraft = synthesizeStep5Draft(next, isPoetry);
        }
        return next;
      }),
    }));
  };

  const handleChangeLens = (probe: Step5ProbeRecord, nextLens: WordLens) => {
    if (probe.lens === nextLens) return;
    const meta = WORD_LENS_META[nextLens];
    updateProbe(probe.id, {
      lens: nextLens,
      shellTag: meta.shells[0],
    });
  };

  const handleChangeOutputMode = (probe: Step5ProbeRecord, nextMode: Step5OutputMode) => {
    const currentMode: Step5OutputMode = probe.outputMode ?? 'appreciation';
    if (currentMode === nextMode) return;
    if (
      probe.examDraftEdited &&
      probe.examDraft?.trim() &&
      !window.confirm('切换考场输出模板将覆盖你手动修改过的草稿，确定切换吗？')
    ) {
      return;
    }
    updateProbe(
      probe.id,
      { outputMode: nextMode, examDraftEdited: false },
      { resynthesize: true }
    );
  };

  const handleResynthesizeDraft = (probe: Step5ProbeRecord) => {
    const synthesized = synthesizeStep5Draft(probe, isPoetry);
    if (
      probe.examDraftEdited &&
      probe.examDraft?.trim() &&
      probe.examDraft.trim() !== synthesized.trim() &&
      !window.confirm('当前考场草稿已手动修改，确定重新生成并覆盖吗？')
    ) {
      return;
    }
    updateProbe(probe.id, { examDraftEdited: false }, { resynthesize: true });
  };

  const handleDeleteProbeClick = (probe: Step5ProbeRecord) => {
    const hasContent = Boolean(
      probe.note.trim() || probe.examDraft?.trim() || probe.swapCandidate?.trim()
    );
    if (hasContent) {
      const markSuffix = probe.sourceMarkId ? '，并同步移除左屏对应的 ★ 标注' : '';
      if (!window.confirm(`确定删除抠词卡「${probe.word}」吗？已填写的抠词笔记与草稿将被删除${markSuffix}。`)) {
        return;
      }
    }
    onRemoveProbe(probe.id);
  };

  const toggleLinkedEmotion = (probe: Step5ProbeRecord, emotionWord: string) => {
    const current = probe.linkedEmotionWords ?? [];
    const next = current.includes(emotionWord)
      ? current.filter((w) => w !== emotionWord)
      : [...current, emotionWord];
    updateProbe(probe.id, { linkedEmotionWords: next });
  };

  const readyProbeCount = probes.filter((p) => p.note.trim()).length;

  return (
    <div className="step-body">
      {/* Parent Guide View (zero duplicate prefix!) */}
      {viewMode === 'guide' && allCandidates.length > 0 && (
        <div className="guide-box">
          <div className="guide-box-title">导学关键选词深度剖析（五维机制）</div>
          <div style={{ display: 'grid', gap: 8 }}>
            {allCandidates.map((kw, i) => (
              <div key={i} className="guide-claim-row">
                <button
                  type="button"
                  className="probe-word-trigger"
                  disabled={kw.paraIndex <= 0}
                  onClick={() => kw.paraIndex > 0 && onHighlightParas([kw.paraIndex])}
                >
                  ★「{kw.word}」（{kw.paraIndex > 0 ? `第${kw.paraIndex}段 · ` : ''}
                  {WORD_LENS_META[kw.lens].shortTitle}）：
                </button>
                <span>{kw.analysis}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5a. Foregrounding Signpost Radar + L1 Spoiler-Free Candidate Chips */}
      <div className="signpost-box">
        <div className="signpost-head">
          <span className="signpost-title">
            <Search size={13} aria-hidden="true" />
            <span>找词雷达 · 去左屏找这 4 类「异常/发光处」（划词点 ★ 送入）</span>
          </span>
          {scaffoldLevel === 'L2' && l2ClueCount < allCandidates.length && (
            <button
              type="button"
              className="secondary-btn compact-btn"
              onClick={() => setL2ClueCount((c) => Math.min(allCandidates.length, c + 1))}
            >
              <Lightbulb size={12} aria-hidden="true" />
              <span>没思路？看 1 个找词线索（{l2ClueCount}/{allCandidates.length}）</span>
            </button>
          )}
        </div>
        <div className="signpost-grid">
          {SIGNPOSTS.map((sp) => (
            <div key={sp.num} className="signpost-pill">
              <strong>
                {sp.num} {sp.label}
              </strong>
              <span className="muted-note">如：{sp.ex}</span>
            </div>
          ))}
        </div>

        {/* L1 default spoiler-free candidate chips / L2 on-demand revealed chips */}
        {visibleCandidates.length > 0 && (
          <div className="candidate-strip">
            <span className="candidate-label">
              <Sparkles size={12} aria-hidden="true" />
              <span>
                {scaffoldLevel === 'L1'
                  ? '本篇无剧透候选词（点击直接开抠，不含解析）：'
                  : '已解锁线索词（点击直接开抠）：'}
              </span>
            </span>
            <div className="capsule-wrap">
              {visibleCandidates.map((kw, idx) => {
                const alreadyAdded = probes.some(
                  (p) => p.word === kw.word && (p.paraIndex ?? 0) === (kw.paraIndex ?? 0)
                );
                return (
                  <button
                    key={`${kw.word}-${idx}`}
                    type="button"
                    className={`candidate-chip ${alreadyAdded ? 'is-added' : ''}`}
                    onClick={() =>
                      // Do NOT pass kw.lens in challenge mode so the student still thinks about the mechanism!
                      createProbe(
                        kw.word,
                        kw.paraIndex,
                        viewMode === 'guide' ? kw.lens : undefined
                      )
                    }
                  >
                    <span>
                      ★「{kw.word}」
                      {kw.paraIndex > 0 ? `（第${kw.paraIndex}段）` : ''}
                    </span>
                    {alreadyAdded && <span className="candidate-done">已入卡</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Manual Add Probe Bar (with paragraph selector) */}
      <div className="inline-input-row" style={{ marginTop: 10 }}>
        <input
          className="field-input compact-input"
          placeholder="也可在左屏划词点 ★，或在此输入待抠词/细节短句……"
          value={newWord}
          onChange={(e) => setNewWord(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') handleManualAdd();
          }}
        />
        <select
          className="field-input compact-input"
          aria-label="选择所在段落"
          style={{ width: 'auto', minWidth: 96 }}
          value={newParaIndex}
          onChange={(e) => setNewParaIndex(Number(e.target.value))}
        >
          <option value={0}>段落(可选)</option>
          {passage.paragraphs.map((p) => (
            <option key={p.index} value={p.index}>
              {isPoetry ? `第${p.index}联` : `第${p.index}段`}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="secondary-btn compact-btn"
          disabled={!newWord.trim()}
          onClick={handleManualAdd}
        >
          <Plus size={14} aria-hidden="true" />
          <span>加入抠词卡</span>
        </button>
      </div>

      {/* 5b. Probe Cards */}
      {probes.length === 0 ? (
        <p className="muted-note" style={{ margin: '12px 0 0' }}>
          {scaffoldLevel === 'L1' && visibleCandidates.length > 0
            ? '点击上方任意一个「无剧透候选词」或在左屏划选词句点 ★，开始用试金石抠出选词深意。'
            : '试试在左屏按上方 4 路标划选一个传神词或反常细节，点击弹出的「★ 送第5步抠词」。'}
        </p>
      ) : (
        <div className="claim-card-list" style={{ marginTop: 12 }}>
          {probes.map((probe) => {
            const isExpanded = probe.id === effectiveExpandedId;
            const lensMeta = WORD_LENS_META[probe.lens];
            const lever: ThinkingLever = probe.lever ?? lensMeta.defaultLever;
            const leverMeta = THINKING_LEVER_META[lever];
            const outputMode: Step5OutputMode = probe.outputMode ?? 'appreciation';
            const isLongDetail = probe.word.length > 12;
            const noteCliches = detectAnswerCliches(probe.note);
            const draftCliches = probe.examDraft ? detectAnswerCliches(probe.examDraft) : [];
            const linkedEmotions = probe.linkedEmotionWords ?? [];
            const staleLinkedEmotions = linkedEmotions.filter(
              (w) => !step4EmotionWords.includes(w)
            );

            return (
              <div
                key={probe.id}
                className={`claim-card ${isExpanded ? 'is-expanded' : ''}`}
              >
                {/* Card Header */}
                <div className="claim-card-header">
                  <button
                    type="button"
                    className="claim-card-toggle"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpandedProbeId(isExpanded ? null : probe.id)
                    }
                  >
                    {isExpanded ? (
                      <ChevronDown size={15} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={15} aria-hidden="true" />
                    )}
                    <span className="claim-stage-badge">★「{probe.word}」</span>
                    <span className="claim-summary-pills">
                      {probe.paraIndex ? (
                        <span className="claim-mini-pill">
                          {isPoetry ? `第${probe.paraIndex}联` : `第${probe.paraIndex}段`}
                        </span>
                      ) : null}
                      {isLongDetail && <span className="claim-mini-pill">细节/句式</span>}
                      <span className="claim-mini-pill is-word">{lensMeta.shortTitle}</span>
                      {probe.note.trim() ? (
                        <span className="claim-mini-pill is-ok">已抠深意 ✓</span>
                      ) : (
                        <span className="claim-mini-pill is-pending">待试金石检验</span>
                      )}
                    </span>
                  </button>

                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {probe.paraIndex && probe.paraIndex > 0 && (
                      <button
                        type="button"
                        className="secondary-btn compact-btn"
                        title="定位到左屏对应段落"
                        onClick={() => onHighlightParas([probe.paraIndex!])}
                      >
                        <MapPin size={12} aria-hidden="true" />
                        <span>定位</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="secondary-btn compact-btn danger-text"
                      aria-label={`删除抠词 ${probe.word}`}
                      onClick={() => handleDeleteProbeClick(probe)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Expanded Body */}
                {isExpanded && (
                  <div className="claim-card-body">
                    {isLongDetail && (
                      <div className="gentle-nudge-bar" style={{ marginBlockStart: 0 }}>
                        你圈选的是完整细节/句式——可直接从「人物声口/细节白描」或「虚词/标点停顿」切入，也可聚焦其中最狠的 1–2 个字眼。
                      </div>
                    )}

                    {/* Micro-step ①: Thinking Lever (Method — Swap / Delete / Anomaly) */}
                    <div className="claim-micro-step" style={{ borderTop: 'none', paddingTop: 0 }}>
                      <div className="claim-micro-head">
                        <span className="claim-step-num">①</span>
                        <span className="claim-micro-title">
                          思维试金石（草稿检验：先用对比逼出妙处）
                        </span>
                        <div className="capsule-wrap">
                          {THINKING_LEVERS.map((lv) => (
                            <button
                              key={lv}
                              type="button"
                              className={`emotion-capsule ${lever === lv ? 'selected' : ''}`}
                              aria-pressed={lever === lv}
                              onClick={() => updateProbe(probe.id, { lever: lv })}
                            >
                              {THINKING_LEVER_META[lv].title}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="lever-input-grid">
                        <input
                          className="field-input compact-input"
                          aria-label={leverMeta.candidateLabel}
                          placeholder={`${leverMeta.candidateLabel}：${leverMeta.candidatePlaceholder}`}
                          value={probe.swapCandidate ?? ''}
                          onChange={(e) =>
                            updateProbe(probe.id, { swapCandidate: e.target.value })
                          }
                        />
                        <textarea
                          className="field-textarea"
                          rows={2}
                          placeholder={
                            isPoetry
                              ? `${leverMeta.notePlaceholder}（古诗词别忘了写出勾勒出的具体画面与意境！）`
                              : leverMeta.notePlaceholder
                          }
                          value={probe.note}
                          onChange={(e) => updateProbe(probe.id, { note: e.target.value })}
                        />
                      </div>

                      {noteCliches.map((c, idx) => (
                        <div key={idx} className="cliche-alert" style={{ marginTop: 4 }}>
                          <strong>空话提醒（{c.label}）</strong>：{c.tip}
                        </div>
                      ))}
                    </div>

                    {/* Micro-step ②: 5 Orthogonal Mechanisms + Dynamic Shell Router */}
                    <div className="claim-micro-step">
                      <div className="claim-micro-head">
                        <span className="claim-step-num">②</span>
                        <span className="claim-micro-title">
                          归入 5 维精妙机制 & 选「① 动态手法外壳」
                        </span>
                      </div>

                      <div className="capsule-wrap">
                        {WORD_LENSES.map((lKey) => (
                          <button
                            key={lKey}
                            type="button"
                            className={`emotion-capsule ${probe.lens === lKey ? 'selected' : ''}`}
                            aria-pressed={probe.lens === lKey}
                            onClick={() => handleChangeLens(probe, lKey)}
                          >
                            {WORD_LENS_META[lKey].title}
                          </button>
                        ))}
                      </div>
                      <div className="muted-note">{lensMeta.hint}</div>

                      <div className="plain-word-bar">
                        <span className="plain-word-label">匹配外壳保底（点选防套错模板）：</span>
                        <div className="capsule-wrap">
                          {lensMeta.shells.map((sh) => {
                            const active = (probe.shellTag || lensMeta.shells[0]) === sh;
                            return (
                              <button
                                key={sh}
                                type="button"
                                className={`plain-word-chip ${active ? 'selected' : ''}`}
                                aria-pressed={active}
                                onClick={() => updateProbe(probe.id, { shellTag: sh })}
                              >
                                {sh}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Micro-step ③: Link to Step 4 Emotion Claims (Halliday-Eco Motivation Gate) */}
                    <div className="claim-micro-step">
                      <div className="claim-micro-head">
                        <span className="claim-step-num">③</span>
                        <span className="claim-micro-title">
                          挂钩第 4 步情感锚点（验证非盲目过度抠词）
                        </span>
                      </div>
                      {step4EmotionWords.length > 0 || staleLinkedEmotions.length > 0 ? (
                        <div className="capsule-wrap">
                          {step4EmotionWords.map((ew) => {
                            const linked = linkedEmotions.includes(ew);
                            return (
                              <button
                                key={ew}
                                type="button"
                                className={`emotion-capsule ${linked ? 'selected' : ''}`}
                                aria-pressed={linked}
                                onClick={() => toggleLinkedEmotion(probe, ew)}
                              >
                                {linked ? '✓ ' : '+ '}
                                {ew}
                              </button>
                            );
                          })}
                          {staleLinkedEmotions.map((sw) => (
                            <button
                              key={`stale-${sw}`}
                              type="button"
                              className="emotion-capsule selected"
                              aria-pressed={true}
                              title="该词在第 4 步中已被修改或移除，点击取消挂钩"
                              onClick={() => toggleLinkedEmotion(probe, sw)}
                            >
                              × {sw}（已失效）
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="muted-note">
                          第 4 步尚未填入情感词；填好后可在此一键挂钩，让“选词”直接服务于“情感”。
                        </div>
                      )}
                    </div>

                    {/* Micro-step ④: Dual-Track Exam Output (Direct Appreciation vs Delete/Swap) */}
                    {(probe.note.trim() || probe.examDraft?.trim()) && (
                      <div className="claim-micro-step">
                        <div className="claim-micro-head">
                          <span className="claim-step-num">④</span>
                          <span className="claim-micro-title">考场落笔双轨转换（同步直通真题区）</span>
                          <div className="capsule-wrap">
                            <button
                              type="button"
                              className={`plain-word-chip ${outputMode === 'appreciation' ? 'selected' : ''}`}
                              aria-pressed={outputMode === 'appreciation'}
                              onClick={() => handleChangeOutputMode(probe, 'appreciation')}
                            >
                              常规赏析（正面直陈）
                            </button>
                            <button
                              type="button"
                              className={`plain-word-chip ${outputMode === 'delete-swap' ? 'selected' : ''}`}
                              aria-pressed={outputMode === 'delete-swap'}
                              onClick={() => handleChangeOutputMode(probe, 'delete-swap')}
                            >
                              能否删换题（正反闭环）
                            </button>
                            <button
                              type="button"
                              className="secondary-btn compact-btn"
                              onClick={() => handleResynthesizeDraft(probe)}
                            >
                              <RefreshCw size={11} aria-hidden="true" />
                              <span>重生成</span>
                            </button>
                          </div>
                        </div>

                        <textarea
                          className="field-textarea"
                          rows={2}
                          value={probe.examDraft ?? ''}
                          onChange={(e) =>
                            updateProbe(probe.id, {
                              examDraft: e.target.value,
                              examDraftEdited: true,
                            })
                          }
                        />
                        {draftCliches.map((c, idx) => (
                          <div key={idx} className="cliche-alert" style={{ marginTop: 4 }}>
                            <strong>草稿套话提醒（{c.label}）</strong>：{c.tip}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Footer */}
      <div className="step-footer-row" style={{ marginTop: 14 }}>
        <span className="muted-note">
          {readyProbeCount > 0
            ? `已完成 ${readyProbeCount} 张抠词精析卡，将自动带入下半场真题区作参考 ✓`
            : probes.length > 0
              ? '建议至少完成 1 张卡的「① 思维试金石」思考，也可口头讨论后直接进入真题实战'
              : '建议至少点选 1 个候选词或左屏划词 ★，也可口头讨论后直接进入真题实战'}
        </span>
        <button type="button" className="primary-btn" onClick={onUnlockArena}>
          完成五步拆解，解锁真题二次升格区
        </button>
      </div>
    </div>
  );
};
