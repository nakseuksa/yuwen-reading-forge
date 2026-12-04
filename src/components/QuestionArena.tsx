import React, { useState } from 'react';
import {
  MapPin,
  Sparkles,
  Copy,
  Bookmark,
  RotateCcw,
  Lock,
  CheckCircle2,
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
import { ownGet } from '../utils/schema';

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
  summary: '① 情节/事件概括题',
  appreciation: '② 炼字/词句赏析题',
  meaning: '③ 深层含义理解题',
  psychology: '④ 心理/情感变化题',
  character: '⑤ 人物形象分析题',
  function: '⑥ 段落/环境/标题作用题',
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
    setDiagnosingIds((prev) => new Set(prev).add(q.id));
    setAiError((prev) => ({ ...prev, [q.id]: '' }));
    try {
      const res = await api.aiDiagnoseAnswer({
        passageTitle: passage.title,
        question: q,
        initialAnswer,
      });
      const validIds = new Set(q.rubricPoints.map((r) => r.id));
      const hits = Array.isArray(res.hitRubricIds)
        ? res.hitRubricIds.filter((id): id is string => typeof id === 'string' && validIds.has(id))
        : [];
      updateAttempt(q.id, (cur) => ({
        ...cur,
        initialSubmitted: true,
        hitRubricIds: [...new Set(hits)],
        aiSocraticHint: typeof res.socraticHint === 'string' ? res.socraticHint : '',
      }));
    } catch (err) {
      setAiError((prev) => ({
        ...prev,
        [q.id]: errorMessage(err),
      }));
    } finally {
      setDiagnosingIds((prev) => {
        const next = new Set(prev);
        next.delete(q.id);
        return next;
      });
    }
  };

  if (!unlocked) {
    return (
      <div className="step-card locked" style={{ marginTop: 18 }}>
        <div className="step-header">
          <div className="step-header-left">
            <span className="step-badge">
              <Lock size={13} />
            </span>
            <div>
              <div className="step-title">🎯 真题精练与防照抄二次升格区（待解锁）</div>
              <div className="step-subtitle">
                请先按顺序完成上方五步拆解（或切换至顶栏「L3 考场速记」档位）后自动开启
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <h3 style={{ margin: 0, fontSize: 15.5, fontFamily: 'var(--font-heading)', color: 'var(--accent-primary)' }}>
          🎯 真题精练与二次升格重写（共 {passage.questions.length} 题 · 建议每次挑 1–2 题吃透）
        </h3>
      </div>

      {passage.questions.map((q, idx) => {
        const attempt = ownGet(session.questionAttempts, q.id) || getDefaultAttempt(q.id);
        const qAiError = ownGet(aiError, q.id);
        const hasRubric = q.rubricPoints.length > 0;
        const cliches = detectAnswerCliches(attempt.initialAnswer);
        const earnedScore = q.rubricPoints
          .filter((r) => attempt.hitRubricIds.includes(r.id))
          .reduce((sum, r) => sum + r.score, 0);

        return (
          <div key={q.id} className="step-card active" style={{ marginBottom: 16 }}>
            <div className="step-body" style={{ paddingTop: 14 }}>
              {/* Question Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="mark-chip word" style={{ fontSize: 12 }}>
                    {QUESTION_TYPE_LABELS[q.type]} · {q.score}分
                  </span>
                  {q.targetParaIndices.length > 0 && (
                    <button
                      type="button"
                      className="secondary-btn"
                      style={{ padding: '2px 8px', fontSize: 11.5 }}
                      onClick={() => onHighlightParas(q.targetParaIndices)}
                    >
                      <MapPin size={12} />
                      <span>定位左屏第 {q.targetParaIndices.join('、')} 段</span>
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className={`secondary-btn ${attempt.needsReviewFlag ? 'active' : ''}`}
                    style={{
                      padding: '3px 8px',
                      fontSize: 11.5,
                      background: attempt.needsReviewFlag ? 'var(--accent-primary)' : undefined,
                      color: attempt.needsReviewFlag ? '#fff' : undefined,
                    }}
                    onClick={() =>
                      updateAttempt(q.id, (cur) => ({
                        ...cur,
                        needsReviewFlag: !cur.needsReviewFlag,
                      }))
                    }
                  >
                    <Bookmark size={12} />
                    <span>{attempt.needsReviewFlag ? '已收进回炉错题本' : '加入回炉错题本'}</span>
                  </button>
                </div>
              </div>

              {/* Question Stem */}
              <div style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.65, margin: '10px 0 8px' }}>
                第 {idx + 1} 题：{q.stem}
              </div>

              {/* Formula Hint in L1/L2 */}
              {scaffoldLevel !== 'L3' && (
                <div style={{ fontSize: 12, color: 'var(--accent-primary)', background: 'color-mix(in srgb, var(--accent-gold) 12%, transparent)', padding: '5px 10px', borderRadius: 6, marginBottom: 10 }}>
                  🧭 <strong>满分调用链提示</strong>：{q.formulaHint}
                </div>
              )}

              {/* STAGE 1: Initial Answer */}
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 5 }}>
                  第一轮：独立键盘初答
                </div>
                <textarea
                  className="field-textarea"
                  rows={3}
                  placeholder="请结合刚才梳理的五步线索，尝试按采分点分条写出你的初答……"
                  value={attempt.initialAnswer}
                  onChange={(e) =>
                    updateAttempt(q.id, (cur) => ({ ...cur, initialAnswer: e.target.value }))
                  }
                />

                {/* Live Cliché Radar */}
                {cliches.map((c, cIdx) => (
                  <div key={cIdx} className="cliche-alert">
                    📡 <strong>套话雷达提醒（{c.label}）</strong>：{c.tip}
                  </div>
                ))}

                <div style={{ display: 'flex', gap: 8, marginTop: 9, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={!attempt.initialAnswer.trim()}
                    onClick={() =>
                      updateAttempt(q.id, (cur) => ({ ...cur, initialSubmitted: true }))
                    }
                  >
                    提交初答，展开采分缺口检核（防照抄不漏题底）
                  </button>

                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={!attempt.initialAnswer.trim() || diagnosingIds.has(q.id) || !hasRubric}
                    title={!hasRubric ? '本题未预设细化采分点，暂不支持 AI 自动判点' : undefined}
                    onClick={() => runAiDiagnose(q, attempt.initialAnswer)}
                  >
                    <Sparkles size={13} />
                    <span>{diagnosingIds.has(q.id) ? 'AI 正在判点…' : 'AI 智能判点与追问'}</span>
                  </button>
                </div>

                {qAiError && (
                  <div style={{ color: '#B91C1C', fontSize: 12, marginTop: 6 }}>
                    ⚠️ {qAiError}
                  </div>
                )}
              </div>

              {/* STAGE 2: Anti-Copying Rubric Gap Checklist */}
              {(attempt.initialSubmitted || viewMode === 'guide') && (
                <div className="rubric-checklist">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <strong style={{ fontSize: 13, color: 'var(--accent-primary)' }}>
                      {hasRubric
                        ? `第二轮：四段式采分缺口定损（初答命中：${earnedScore} / ${q.score} 分）`
                        : `第二轮：对照参考标杆检核（满分 ${q.score} 分）`}
                    </strong>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {hasRubric
                        ? '勾选初答已命中的采分项，未勾项即为升格突破口'
                        : '本题未预设细化采分点，可直接对照参考答案完成二次升格'}
                    </span>
                  </div>

                  {attempt.aiSocraticHint && (
                    <div className="guide-box" style={{ margin: '6px 0 10px' }}>
                      <strong>🧙 苏格拉底教练补漏提示</strong>：{attempt.aiSocraticHint}
                    </div>
                  )}

                  {!hasRubric ? (
                    <div className="guide-box" style={{ margin: '6px 0 8px' }}>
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
                              updateAttempt(q.id, (cur) => ({
                                ...cur,
                                hitRubricIds: checked
                                  ? [...cur.hitRubricIds, rp.id]
                                  : cur.hitRubricIds.filter((x) => x !== rp.id),
                              }));
                            }}
                          />
                          <span>
                            <strong style={{ color: hit ? '#2E6F40' : 'var(--accent-primary)' }}>
                              [{rp.stepTag.toUpperCase()} · {rp.score}分]
                            </strong>{' '}
                            {rp.criterionHint}
                          </span>
                        </label>
                      );
                    })
                  )}

                  {/* STAGE 3: Second-Pass Upgrade Input */}
                  <div style={{ marginTop: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                      <strong style={{ fontSize: 12.5 }}>
                        第三轮：针对上方未勾缺口，亲手完成「二次升格重写」
                      </strong>
                      <button
                        type="button"
                        className="secondary-btn"
                        style={{ padding: '2px 8px', fontSize: 11.5 }}
                        onClick={() =>
                          updateAttempt(q.id, (cur) => ({
                            ...cur,
                            upgradedAnswer: cur.upgradedAnswer || cur.initialAnswer,
                          }))
                        }
                      >
                        <Copy size={11} />
                        <span>复制初答作底稿增补</span>
                      </button>
                    </div>

                    <textarea
                      className="field-textarea"
                      rows={3}
                      placeholder="把初答漏掉的采分环补进来，写出你的满分升格版答案……"
                      value={attempt.upgradedAnswer}
                      onChange={(e) =>
                        updateAttempt(q.id, (cur) => ({ ...cur, upgradedAnswer: e.target.value }))
                      }
                    />

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                      <button
                        type="button"
                        className="primary-btn"
                        disabled={!attempt.upgradedAnswer.trim()}
                        onClick={() =>
                          updateAttempt(q.id, (cur) => ({ ...cur, upgradeCompleted: true }))
                        }
                      >
                        <CheckCircle2 size={14} />
                        <span>完成二次升格，揭晓三栏终极对比</span>
                      </button>

                      {attempt.upgradeCompleted && (
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() =>
                            // Keep the upgraded answer so the child can keep polishing it (no data loss).
                            updateAttempt(q.id, (cur) => ({
                              ...cur,
                              upgradeCompleted: false,
                            }))
                          }
                        >
                          <RotateCcw size={12} />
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
                      📝 ① 我的初答{hasRubric ? `（${earnedScore}/${q.score}分）` : ''}
                    </div>
                    <div>{attempt.initialAnswer || '（尚未填写初答）'}</div>
                  </div>

                  <div className="diff-col upgraded">
                    <div className="diff-col-header" style={{ color: 'var(--accent-gold)' }}>
                      🚀 ② 我的二次升格版
                    </div>
                    <div>{attempt.upgradedAnswer || '（家长导学预览中）'}</div>
                  </div>

                  <div className="diff-col model">
                    <div className="diff-col-header" style={{ color: '#2E6F40' }}>
                      🏆 ③ 标杆满分答案（四段式采分拆解）
                    </div>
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
