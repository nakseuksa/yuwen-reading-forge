import React, { useEffect, useRef, useState } from 'react';
import {
  MapPin,
  Sparkles,
  Copy,
  Bookmark,
  RotateCcw,
  Lock,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type {
  PassagePack,
  PassageQuestion,
  QuestionAttempt,
  QuestionType,
  ScaffoldLevel,
  SessionRecord,
  ViewMode,
} from '../types';
import { api, createDefaultAttempt, detectAnswerCliches, errorMessage } from '../utils/api';
import { PATTERN_META, WORD_LENS_META, ownGet } from '../utils/schema';

interface QuestionArenaProps {
  passage: PassagePack;
  session: SessionRecord;
  viewMode: ViewMode;
  scaffoldLevel: ScaffoldLevel;
  unlocked: boolean;
  onHighlightParas: (indices: number[]) => void;
  onUpdateSession: (updater: (prev: SessionRecord) => SessionRecord) => void;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  summary: '情节/事件概括题',
  appreciation: '炼字/词句赏析题',
  meaning: '深层含义理解题',
  psychology: '心理/情感变化题',
  character: '人物形象分析题',
  function: '段落/环境/标题作用题',
};

const getDefaultAttempt = createDefaultAttempt;

export const QuestionArena: React.FC<QuestionArenaProps> = ({
  passage,
  session,
  viewMode,
  scaffoldLevel,
  unlocked,
  onHighlightParas,
  onUpdateSession,
}) => {
  // One flag per question, so concurrent diagnoses don't clobber each other's loading state.
  const [diagnosingIds, setDiagnosingIds] = useState<Set<string>>(() => new Set());
  const [aiError, setAiError] = useState<Record<string, string>>({});
  const [aiNotice, setAiNotice] = useState<Record<string, string>>({});
  const [upgradeWarn, setUpgradeWarn] = useState<Record<string, string>>({});
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const updateAttempt = (qId: string, updater: (cur: QuestionAttempt) => QuestionAttempt) => {
    // onUpdateSession is a true functional update bound to this passage, so it is safe to call
    // after an `await` — edits made while the request was in flight are preserved.
    onUpdateSession((prev) => {
      const current = ownGet(prev.questionAttempts, qId) || getDefaultAttempt(qId);
      return {
        ...prev,
        questionAttempts: {
          ...prev.questionAttempts,
          [qId]: updater(current),
        },
      };
    });
  };

  const runAiDiagnose = async (q: PassageQuestion, initialAnswer: string) => {
    const sentAnswer = initialAnswer.trim();
    const initialHitsKey = [...(ownGet(sessionRef.current.questionAttempts, q.id)?.hitRubricIds ?? [])]
      .sort()
      .join(',');
    setDiagnosingIds((prev) => new Set(prev).add(q.id));
    setAiError((prev) => ({ ...prev, [q.id]: '' }));
    setAiNotice((prev) => ({ ...prev, [q.id]: '' }));
    try {
      const step5ProbesSummary = session.step5Probes
        .filter((p) => p.note.trim() || p.examDraft?.trim())
        .map(
          (p) =>
            `「${p.word}」(${WORD_LENS_META[p.lens].shortTitle}${p.shellTag ? `·${p.shellTag}` : ''})：${p.examDraft?.trim() || p.note.trim()}`
        );
      const res = await api.aiDiagnoseAnswer({
        passageTitle: passage.title,
        gradeLevel: passage.gradeLevel,
        step4AnchorSentence: session.step4CompositeDraft,
        step5ProbesSummary,
        question: q,
        initialAnswer,
      });
      const validIds = new Set(q.rubricPoints.map((r) => r.id));
      const hits = Array.isArray(res.hitRubricIds)
        ? [...new Set(res.hitRubricIds.filter((id): id is string => typeof id === 'string' && validIds.has(id)))]
        : [];
      const nextHint = typeof res.socraticHint === 'string' ? res.socraticHint : '';

      const latestAttempt = ownGet(sessionRef.current.questionAttempts, q.id) || getDefaultAttempt(q.id);
      if (latestAttempt.initialAnswer.trim() !== sentAnswer) {
        if (mountedRef.current) {
          setAiNotice((prev) => ({
            ...prev,
            [q.id]: '等待 AI 判点期间你修改了初答，旧版诊断结果已跳过，请重新点击「AI 智能判点与追问」。',
          }));
        }
        return;
      }

      const latestHitsKey = [...latestAttempt.hitRubricIds].sort().join(',');
      const manualHitsChanged = latestHitsKey !== initialHitsKey;

      updateAttempt(q.id, (cur) => {
        if (cur.initialAnswer.trim() !== sentAnswer) return cur;
        const curHitsKey = [...cur.hitRubricIds].sort().join(',');
        const preserveManual = manualHitsChanged || curHitsKey !== initialHitsKey;
        return {
          ...cur,
          initialSubmitted: true,
          hitRubricIds: preserveManual ? cur.hitRubricIds : hits,
          aiSocraticHint: nextHint,
        };
      });

      if (manualHitsChanged && mountedRef.current) {
        setAiNotice((prev) => ({
          ...prev,
          [q.id]: 'AI 补漏追问已更新（因诊断期间你手动调整了采分点勾选，已保留你的手动勾选）。',
        }));
      }
    } catch (err) {
      if (mountedRef.current) {
        setAiError((prev) => ({
          ...prev,
          [q.id]: errorMessage(err),
        }));
      }
    } finally {
      if (mountedRef.current) {
        setDiagnosingIds((prev) => {
          const next = new Set(prev);
          next.delete(q.id);
          return next;
        });
      }
    }
  };

  if (!unlocked) {
    return (
      <div className="step-card locked arena-section">
        <div className="step-header" style={{ cursor: 'default' }}>
          <div className="step-header-left">
            <span className="step-badge">
              <Lock size={13} />
            </span>
            <div>
              <div className="step-title">真题精练与防照抄二次升格区（待解锁）</div>
              <div className="step-subtitle">
                按顺序完成上方五步拆解，或切换至顶栏「L3 考场速记」后自动开启
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="arena-section">
      <div className="arena-header">
        <h2 className="arena-heading">真题精练与二次升格重写</h2>
        <span className="muted-note tnum">共 {passage.questions.length} 题 · 建议每次挑 1–2 题吃透</span>
      </div>

      {scaffoldLevel !== 'L3' && session.step4CompositeDraft.trim() && (
        <details className="arena-anchor-ref" open>
          <summary className="arena-anchor-summary">
            <span>
              第 4 步情感锚定句
              {session.step4Pattern ? `（${PATTERN_META[session.step4Pattern].name}）` : ''}
            </span>
            <span className="muted-note">作答时可直接调用</span>
          </summary>
          <div className="arena-anchor-text">{session.step4CompositeDraft}</div>
        </details>
      )}

      {scaffoldLevel !== 'L3' && session.step5Probes.length > 0 && (
        <details className="arena-anchor-ref arena-step5-ref" open>
          <summary className="arena-anchor-summary">
            <span>第 5 步抠词精析卡片（共 {session.step5Probes.length} 词）</span>
            <span className="muted-note">赏析/含义/删换题可直接调用</span>
          </summary>
          <div className="arena-step5-list">
            {session.step5Probes.map((p) => (
              <div key={p.id} className="arena-step5-item">
                <div className="arena-step5-head">
                  <strong>★「{p.word}」</strong>
                  <span className="claim-mini-pill is-word">{WORD_LENS_META[p.lens].shortTitle}</span>
                  {p.shellTag && <span className="claim-mini-pill">{p.shellTag}</span>}
                  {p.paraIndex && p.paraIndex > 0 && (
                    <button
                      type="button"
                      className="evidence-link-btn"
                      style={{ marginInlineStart: 2 }}
                      onClick={() => onHighlightParas([p.paraIndex!])}
                    >
                      定位第{p.paraIndex}段
                    </button>
                  )}
                </div>
                <div className="arena-step5-body">
                  {p.examDraft?.trim() || p.note.trim() || '（尚未填写抠词笔记）'}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}

      {passage.questions.map((q, idx) => {
        const attempt = ownGet(session.questionAttempts, q.id) || getDefaultAttempt(q.id);
        const qAiError = ownGet(aiError, q.id);
        const qAiNotice = ownGet(aiNotice, q.id);
        const qUpgradeWarn = ownGet(upgradeWarn, q.id);
        const hasRubric = q.rubricPoints.length > 0;
        const hasMissedRubric =
          hasRubric && q.rubricPoints.some((r) => !attempt.hitRubricIds.includes(r.id));
        const cliches = detectAnswerCliches(attempt.initialAnswer);
        const upgradeCliches = detectAnswerCliches(attempt.upgradedAnswer);
        const earnedScore = q.rubricPoints
          .filter((r) => attempt.hitRubricIds.includes(r.id))
          .reduce((sum, r) => sum + r.score, 0);

        return (
          <div key={q.id} className="step-card active">
            <div className="step-body" style={{ borderTop: 'none' }}>
              {/* Question Header Metadata */}
              <div className="question-meta-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className="question-type-label">
                    {QUESTION_TYPE_LABELS[q.type]} · {q.score} 分
                  </span>
                  {q.targetParaIndices.length > 0 && (
                    <button
                      type="button"
                      className="secondary-btn compact-btn"
                      onClick={() => onHighlightParas(q.targetParaIndices)}
                    >
                      <MapPin size={13} aria-hidden="true" />
                      <span>定位左屏第 {q.targetParaIndices.join('、')} 段</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className={`secondary-btn compact-btn ${attempt.needsReviewFlag ? 'active' : ''}`}
                  aria-pressed={attempt.needsReviewFlag}
                  onClick={() =>
                    updateAttempt(q.id, (cur) => ({
                      ...cur,
                      needsReviewFlag: !cur.needsReviewFlag,
                    }))
                  }
                >
                  <Bookmark size={13} aria-hidden="true" />
                  <span>{attempt.needsReviewFlag ? '已收进回炉错题本' : '加入回炉错题本'}</span>
                </button>
              </div>

              {/* Question Stem */}
              <div className="question-stem">
                第 {idx + 1} 题：{q.stem}
              </div>

              {/* Formula Hint in L1/L2 */}
              {scaffoldLevel !== 'L3' && (
                <div className="formula-hint-bar">
                  <strong>满分调用链提示</strong>：{q.formulaHint}
                </div>
              )}

              {/* STAGE 1: Initial Answer */}
              <div>
                <label className="field-label">第一轮 · 独立键盘初答</label>
                <textarea
                  className="field-textarea"
                  rows={3}
                  placeholder="请结合刚才梳理的五步线索，尝试按采分点分条写出你的初答……"
                  value={attempt.initialAnswer}
                  onChange={(e) => {
                    if (qAiNotice) setAiNotice((prev) => ({ ...prev, [q.id]: '' }));
                    updateAttempt(q.id, (cur) => ({ ...cur, initialAnswer: e.target.value }));
                  }}
                />

                {/* Live Cliché Radar */}
                {cliches.map((c, cIdx) => (
                  <div key={cIdx} className="cliche-alert">
                    <strong>套话雷达提醒（{c.label}）</strong>：{c.tip}
                  </div>
                ))}

                <div className="step-footer-row" style={{ justifyContent: 'flex-start', gap: 10 }}>
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={!attempt.initialAnswer.trim()}
                    onClick={() =>
                      updateAttempt(q.id, (cur) => ({ ...cur, initialSubmitted: true }))
                    }
                  >
                    提交初答，展开采分缺口检核
                  </button>

                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={!attempt.initialAnswer.trim() || diagnosingIds.has(q.id) || !hasRubric}
                    title={!hasRubric ? '本题未预设细化采分点，暂不支持 AI 自动判点' : undefined}
                    onClick={() => runAiDiagnose(q, attempt.initialAnswer)}
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    <span>{diagnosingIds.has(q.id) ? 'AI 正在判点…' : 'AI 智能判点与追问'}</span>
                  </button>
                </div>

                {qAiError && (
                  <div className="error-note" style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>{qAiError}</span>
                  </div>
                )}

                {qAiNotice && (
                  <div className="gentle-nudge-bar" role="status" style={{ marginTop: 8 }}>
                    {qAiNotice}
                  </div>
                )}
              </div>

              {/* STAGE 2: Anti-Copying Rubric Gap Checklist */}
              {(attempt.initialSubmitted || viewMode === 'guide') && (
                <div className="rubric-checklist">
                  <div className="rubric-head">
                    <span className="rubric-head-title">
                      {hasRubric
                        ? `第二轮 · 采分缺口定损（初答命中：${earnedScore} / ${q.score} 分）`
                        : `第二轮 · 对照参考标杆检核（满分 ${q.score} 分）`}
                    </span>
                    <span className="muted-note">
                      {hasRubric
                        ? '勾选初答已命中项，未勾项即为升格突破口'
                        : '本题未预设细化采分点，可直接对照参考答案升格'}
                    </span>
                  </div>

                  {attempt.aiSocraticHint && (
                    <div className="guide-box" style={{ margin: '8px 0 12px' }}>
                      <strong>苏格拉底教练补漏提示</strong>：{attempt.aiSocraticHint}
                    </div>
                  )}

                  {!hasRubric ? (
                    <div className="guide-box" style={{ margin: '8px 0 10px' }}>
                      本题未预设细化采分点，可直接对照参考答案完成二次升格。
                    </div>
                  ) : (
                    q.rubricPoints.map((rp) => {
                      const hit = attempt.hitRubricIds.includes(rp.id);
                      return (
                        <label key={rp.id} className="rubric-row">
                          <input
                            type="checkbox"
                            checked={hit}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              if (qUpgradeWarn) setUpgradeWarn((prev) => ({ ...prev, [q.id]: '' }));
                              updateAttempt(q.id, (cur) => ({
                                ...cur,
                                hitRubricIds: checked
                                  ? [...new Set([...cur.hitRubricIds, rp.id])]
                                  : cur.hitRubricIds.filter((x) => x !== rp.id),
                              }));
                            }}
                          />
                          <span>
                            <span className={`rubric-tag ${hit ? 'hit' : ''}`}>
                              [{rp.stepTag.toUpperCase()} · {rp.score}分]
                            </span>{' '}
                            {rp.criterionHint}
                          </span>
                        </label>
                      );
                    })
                  )}

                  {/* STAGE 3: Second-Pass Upgrade Input */}
                  <div className="step-sub-section">
                    <div className="rubric-head">
                      <label className="field-label" style={{ marginBottom: 0 }}>
                        第三轮 · 针对上方未勾缺口，亲手完成二次升格重写
                      </label>
                      <button
                        type="button"
                        className="secondary-btn compact-btn"
                        onClick={() =>
                          updateAttempt(q.id, (cur) => ({
                            ...cur,
                            upgradedAnswer: cur.upgradedAnswer || cur.initialAnswer,
                          }))
                        }
                      >
                        <Copy size={12} aria-hidden="true" />
                        <span>复制初答作底稿增补</span>
                      </button>
                    </div>

                    <textarea
                      className="field-textarea"
                      rows={3}
                      placeholder="把初答漏掉的采分环补进来，写出你的满分升格版答案……"
                      value={attempt.upgradedAnswer}
                      onChange={(e) => {
                        if (qUpgradeWarn) setUpgradeWarn((prev) => ({ ...prev, [q.id]: '' }));
                        updateAttempt(q.id, (cur) => ({ ...cur, upgradedAnswer: e.target.value }));
                      }}
                    />

                    {upgradeCliches.map((c, cIdx) => (
                      <div key={cIdx} className="cliche-alert">
                        <strong>升格雷达提醒（{c.label}）</strong>：{c.tip}
                      </div>
                    ))}

                    {qUpgradeWarn && (
                      <div className="cliche-alert" role="alert">
                        <strong>二次升格提示</strong>：{qUpgradeWarn}
                      </div>
                    )}

                    <div className="step-footer-row">
                      <button
                        type="button"
                        className="primary-btn"
                        disabled={!attempt.upgradedAnswer.trim()}
                        onClick={() => {
                          if (
                            hasMissedRubric &&
                            attempt.initialAnswer.trim() &&
                            attempt.upgradedAnswer.trim() === attempt.initialAnswer.trim()
                          ) {
                            setUpgradeWarn((prev) => ({
                              ...prev,
                              [q.id]:
                                '升格版与初答完全一致，且仍有未命中的采分缺口——请先针对上方未勾项做至少一处补写修改，再揭晓标杆对比！',
                            }));
                            return;
                          }
                          setUpgradeWarn((prev) => ({ ...prev, [q.id]: '' }));
                          updateAttempt(q.id, (cur) => ({ ...cur, upgradeCompleted: true }));
                        }}
                      >
                        <CheckCircle2 size={15} aria-hidden="true" />
                        <span>完成二次升格，揭晓三栏对比</span>
                      </button>

                      {attempt.upgradeCompleted && (
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() =>
                            updateAttempt(q.id, (cur) => ({
                              ...cur,
                              upgradeCompleted: false,
                            }))
                          }
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                          <span>收起标杆继续修改</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Final 3-Column Comparison */}
              {(attempt.upgradeCompleted || viewMode === 'guide') && (
                <div className="three-col-diff">
                  <div className="diff-col">
                    <div className="diff-col-header">
                      我的初答{hasRubric ? `（${earnedScore}/${q.score} 分）` : ''}
                    </div>
                    <div>{attempt.initialAnswer || '尚未填写初答'}</div>
                  </div>

                  <div className="diff-col upgraded">
                    <div className="diff-col-header">我的二次升格版</div>
                    <div>{attempt.upgradedAnswer || '家长导学预览中'}</div>
                  </div>

                  <div className="diff-col model">
                    <div className="diff-col-header">标杆满分答案（四段式采分拆解）</div>
                    <div>
                      {q.modelAnswerBreakdown && q.modelAnswerBreakdown.length > 0
                        ? q.modelAnswerBreakdown.map((seg, sIdx) => (
                            <span key={sIdx} className="breakdown-segment">
                              <span className="breakdown-tag">{seg.tag}</span>
                              <span>{seg.text}</span>
                            </span>
                          ))
                        : q.modelAnswer}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
