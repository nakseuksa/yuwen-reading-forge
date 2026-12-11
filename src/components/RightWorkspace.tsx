import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Lock,
  Check,
  Sparkles,
  Link2,
  Plus,
  Trash2,
  AlertTriangle,
  User,
  Feather,
  Zap,
} from 'lucide-react';
import type {
  ArchetypeItem,
  EmotionUmbrella,
  PassagePack,
  ScaffoldLevel,
  SelectedSubEmotion,
  SessionRecord,
  Step5ProbeRecord,
  ViewMode,
  WordLens,
} from '../types';
import { QuestionArena } from './QuestionArena';
import { makeUid, safeSliceUtf16 } from '../utils/schema';

interface RightWorkspaceProps {
  passage: PassagePack;
  archetypes: ArchetypeItem[];
  emotions: EmotionUmbrella[];
  session: SessionRecord;
  viewMode: ViewMode;
  scaffoldLevel: ScaffoldLevel;
  pickingEvidenceForWord: string | null;
  onStartPickEvidence: (word: string) => void;
  onHighlightParas: (indices: number[]) => void;
  onUpdateSession: (updater: (prev: SessionRecord) => SessionRecord) => void;
}

const LENS_LABELS: Record<WordLens, { title: string; hint: string }> = {
  'swap-compare': {
    title: '抓手 1 · 换词对比',
    hint: '换成普通大白话，原来的画面少了哪股劲儿？',
  },
  'daily-assoc': {
    title: '抓手 2 · 日常语境联想',
    hint: '这个词平时专门形容什么？借过来写出了什么特殊滋味？',
  },
  'contrast-tension': {
    title: '抓手 3 · 轻重/褒贬反差',
    hint: '心里明明翻江倒海，为何故意挑了极重或极轻/反语的词？',
  },
};

const lensLabel = (lens: WordLens) => LENS_LABELS[lens] ?? LENS_LABELS['swap-compare'];

export const RightWorkspace: React.FC<RightWorkspaceProps> = ({
  passage,
  archetypes,
  emotions,
  session,
  viewMode,
  scaffoldLevel,
  pickingEvidenceForWord,
  onStartPickEvidence,
  onHighlightParas,
  onUpdateSession,
}) => {
  const isPoetry = passage.genreLight === 'green-poetry';
  const [openStep, setOpenStep] = useState<number>(1);
  const [archetypeSide, setArchetypeSide] = useState<'A' | 'B'>(isPoetry ? 'B' : 'A');
  const [l2ShowArchetypes, setL2ShowArchetypes] = useState(false);
  const [l2ShowEmotions, setL2ShowEmotions] = useState(false);
  const [hoveredEmotionScene, setHoveredEmotionScene] = useState<string>('');
  const [newProbeWord, setNewProbeWord] = useState('');
  const arenaRef = useRef<HTMLDivElement>(null);

  // Red Light Non-literary Gate
  if (passage.genreLight === 'red-nonliterary') {
    return (
      <section className="right-pane" aria-label="非文学类文本工作台">
        <div className="right-pane-inner">
          <div className="step-card active danger-gate">
            <div className="step-body" style={{ borderTop: 'none' }}>
              <div className="pitfall-line" style={{ fontSize: 'var(--text-heading)', marginBottom: 10 }}>
                <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                <span>文体红灯拦截：说明文 / 议论文 / 非连续性文本</span>
              </div>
              <p style={{ fontSize: 'var(--text-body)', lineHeight: 1.7, margin: '0 0 14px' }}>
                <strong>严禁启动五步法的第 2 到 4 步（严禁共情人生境遇、严禁拆解细腻子情绪）</strong>，
                否则会把客观理性的说明或议论答成抒情散文而跑题。请切换为理性三步法：
              </p>
              <div className="guide-box" style={{ marginBottom: 0 }}>
                <ol className="guide-list">
                  <li>
                    <strong>精准定位区间</strong>：圈出题干关键词在左屏对应的原句，比对“范围、程度、时间、因果”是否被偷换。
                  </li>
                  <li>
                    <strong>提炼方法与主干</strong>：说明文抓“举例子/列数字/作比较 + 事物特征”；议论文抓“中心论点 + 论据证明角度”。
                  </li>
                  <li>
                    <strong>限制词能否删去（理性版 Step1 + Step5）</strong>：表态“不能删” → 释义该词限制了什么边界 → 若删去则变成绝对化表述与事实不符 → 体现语言准确性与严密性。
                  </li>
                </ol>
              </div>
            </div>
          </div>

          <QuestionArena
            passage={passage}
            session={session}
            viewMode={viewMode}
            scaffoldLevel={scaffoldLevel}
            unlocked={true}
            onHighlightParas={onHighlightParas}
            onUpdateSession={onUpdateSession}
          />
        </div>
      </section>
    );
  }

  const step2Unlocked = viewMode === 'guide' || session.step1UnlockedNext;
  const step34Unlocked = viewMode === 'guide' || session.step2UnlockedNext;
  const step5Unlocked = viewMode === 'guide' || session.step4UnlockedNext;
  const arenaUnlocked = viewMode === 'guide' || scaffoldLevel === 'L3' || session.step5UnlockedNext;

  // If leaving parent guide mode locks the currently open step, return focus to the active unlocked step.
  useEffect(() => {
    if (
      (openStep === 2 && !step2Unlocked) ||
      (openStep === 3 && !step34Unlocked) ||
      (openStep === 5 && !step5Unlocked)
    ) {
      setOpenStep(step5Unlocked ? 5 : step34Unlocked ? 3 : step2Unlocked ? 2 : 1);
    }
  }, [openStep, step2Unlocked, step34Unlocked, step5Unlocked]);

  const toggleArchetype = (id: string) => {
    onUpdateSession((prev) => {
      const exists = prev.step2SelectedIds.includes(id);
      const nextIds = exists
        ? prev.step2SelectedIds.filter((x) => x !== id)
        : [...prev.step2SelectedIds, id];
      return {
        ...prev,
        step2SelectedIds: nextIds,
        step2UnlockedNext: prev.step2UnlockedNext || nextIds.length > 0,
      };
    });
  };

  const toggleUmbrella = (id: string) => {
    onUpdateSession((prev) => {
      const exists = prev.step3SelectedUmbrellaIds.includes(id);
      const nextIds = exists
        ? prev.step3SelectedUmbrellaIds.filter((x) => x !== id)
        : [...prev.step3SelectedUmbrellaIds, id];
      return { ...prev, step3SelectedUmbrellaIds: nextIds };
    });
  };

  const toggleSubEmotion = (umbrellaId: string, word: string, perspective: 'character' | 'author') => {
    onUpdateSession((prev) => {
      const exists = prev.step4SelectedEmotions.some((e) => e.word === word);
      const nextList: SelectedSubEmotion[] = exists
        ? prev.step4SelectedEmotions.filter((e) => e.word !== word)
        : [...prev.step4SelectedEmotions, { word, umbrellaId, perspective }];
      return {
        ...prev,
        step4SelectedEmotions: nextList,
        step4UnlockedNext: prev.step4UnlockedNext || nextList.length > 0,
      };
    });
  };

  const insertCompositeTemplate = (tpl: string) => {
    onUpdateSession((prev) => ({
      ...prev,
      step4CompositeDraft: prev.step4CompositeDraft
        ? `${prev.step4CompositeDraft}\n${tpl}`
        : tpl,
    }));
  };

  const addManualProbe = () => {
    const w = newProbeWord.trim();
    if (!w) return;
    onUpdateSession((prev) => ({
      ...prev,
      step5Probes: [
        ...prev.step5Probes,
        { id: makeUid('probe'), word: w, lens: 'swap-compare', note: '' },
      ],
    }));
    setNewProbeWord('');
  };

  const updateProbe = (id: string, patch: Partial<Step5ProbeRecord>) => {
    onUpdateSession((prev) => ({
      ...prev,
      step5Probes: prev.step5Probes.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };

  const removeProbe = (id: string) => {
    onUpdateSession((prev) => ({
      ...prev,
      step5Probes: prev.step5Probes.filter((p) => p.id !== id),
    }));
  };

  const selectedUmbrellas = emotions.filter((u) =>
    session.step3SelectedUmbrellaIds.includes(u.id)
  );

  const railSteps = [
    { id: 1, num: '1', label: '事实取证', done: session.step1UnlockedNext, unlocked: true },
    { id: 2, num: '2', label: '人生母题', done: session.step2UnlockedNext, unlocked: step2Unlocked },
    { id: 3, num: '3·4', label: '情绪光谱', done: session.step4UnlockedNext, unlocked: step34Unlocked },
    { id: 5, num: '5', label: '抠词深意', done: session.step5UnlockedNext, unlocked: step5Unlocked },
    { id: 6, num: '练', label: '真题升格', done: false, unlocked: arenaUnlocked },
  ];

  return (
    <section className="right-pane" aria-label="五步精炼工作台">
      <div className="right-pane-inner">
        {/* Compact 5-Step Progress Rail (L1 / L2) */}
        {scaffoldLevel !== 'L3' && (
          <nav className="step-progress-rail" aria-label="五步学习进度">
            {railSteps.map((st) => {
              const isCurrent = st.id === 6 ? openStep === 0 && arenaUnlocked : openStep === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  disabled={!st.unlocked}
                  className={`rail-node ${isCurrent ? 'is-current' : ''} ${st.done ? 'is-done' : ''}`}
                  onClick={() => {
                    if (st.id === 6) {
                      setOpenStep(0);
                      arenaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    } else {
                      setOpenStep(st.id);
                    }
                  }}
                >
                  <span className="rail-dot" aria-hidden="true">
                    {st.done ? <Check size={12} /> : !st.unlocked ? <Lock size={11} /> : st.num}
                  </span>
                  <span>{st.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Parent Guide Socratic Overview Card */}
        {viewMode === 'guide' && (
          <div className="guide-box">
            <div className="guide-box-title">
              <Sparkles size={15} aria-hidden="true" />
              <span>家长 25 分钟带练底稿 · 四步阶梯口头追问话术</span>
            </div>
            {passage.parentGuide.pitfallAlert && (
              <div className="pitfall-line">
                <AlertTriangle size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
                <span>{passage.parentGuide.pitfallAlert}</span>
              </div>
            )}
            <ol className="guide-list">
              {passage.parentGuide.socraticPrompts.map((q, idx) => (
                <li key={idx}>{q}</li>
              ))}
            </ol>
          </div>
        )}

        {/* L3 Exam Fast Mode */}
        {scaffoldLevel === 'L3' ? (
          <div className="step-card active">
            <div className="step-body" style={{ borderTop: 'none' }}>
              <div className="step-title" style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 6 }}>
                <Zap size={17} aria-hidden="true" style={{ color: 'var(--accent-primary)' }} />
                <span>L3 考场实战模拟模式（前 4 步压缩为 3 分钟文末锚点速记）</span>
              </div>
              <p className="step-subtitle" style={{ margin: '0 0 12px' }}>
                请在左屏边读边完成圈画批注，并在下方用 15–25 字写下全文锚点公式（母题滋味 + 2个高颗粒度子情绪词），随后直接进入限时真题作答：
              </p>
              <input
                className="field-input"
                placeholder="例：迟懂父爱的亏欠 ｜ 前期嫌弃不耐 → 后期心疼与愧疚自责"
                value={session.examQuickAnchor}
                onChange={(e) =>
                  onUpdateSession((prev) => ({ ...prev, examQuickAnchor: e.target.value }))
                }
              />
            </div>
          </div>
        ) : (
          <>
            {/* STEP 1: Summarize Facts */}
            <div className={`step-card ${openStep === 1 ? 'active' : ''}`}>
              <button
                type="button"
                className="step-header"
                aria-expanded={openStep === 1}
                onClick={() => setOpenStep(openStep === 1 ? 0 : 1)}
              >
                <div className="step-header-left">
                  <span className={`step-badge ${session.step1UnlockedNext ? 'done' : ''}`}>
                    {session.step1UnlockedNext ? <Check size={14} /> : '1'}
                  </span>
                  <div>
                    <div className="step-title">第 1 步 · 事实取证还原（法庭取证官）</div>
                    <div className="step-subtitle">
                      只汇报摄像头拍到的客观事件与转折切片，零脑补、禁谈修辞
                    </div>
                  </div>
                </div>
                <span className="step-chevron" aria-hidden="true">
                  {openStep === 1 ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                </span>
              </button>

              {openStep === 1 && (
                <div className="step-body">
                  {viewMode === 'guide' && (
                    <div className="guide-box">
                      <div className="guide-box-title">标准事实切片核对单</div>
                      <ul className="guide-list">
                        {passage.parentGuide.step1Facts.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <textarea
                    className="field-textarea"
                    rows={3}
                    placeholder={
                      isPoetry
                        ? '可口头清点诗中拍到的意象镜头，或简记在此（如：青山行舟 → 潮平帆悬 → 残夜生海日 → 望归雁想寄信）……'
                        : '可亲子口头按“谁+处境+动作+结果（遇转折词切一刀）”过一遍，或在此简记事件脉络关键词……'
                    }
                    value={session.step1Slices}
                    onChange={(e) =>
                      onUpdateSession((prev) => ({ ...prev, step1Slices: e.target.value }))
                    }
                  />

                  <div className="step-footer-row">
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={session.step1VerifiedZeroHallucination}
                        onChange={(e) =>
                          onUpdateSession((prev) => ({
                            ...prev,
                            step1VerifiedZeroHallucination: e.target.checked,
                            step1UnlockedNext: e.target.checked || prev.step1UnlockedNext,
                          }))
                        }
                      />
                      <span>已核对：全部基于原文事实，未漏转折细节、未掺杂主观瞎猜</span>
                    </label>

                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => {
                        onUpdateSession((prev) => ({
                          ...prev,
                          step1VerifiedZeroHallucination: true,
                          step1UnlockedNext: true,
                        }));
                        setOpenStep(2);
                      }}
                    >
                      解锁第 2 步
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* STEP 2: Human Experience Archetype */}
            <div className={`step-card ${openStep === 2 ? 'active' : ''} ${!step2Unlocked ? 'locked' : ''}`}>
              <button
                type="button"
                className="step-header"
                disabled={!step2Unlocked}
                aria-expanded={openStep === 2 && step2Unlocked}
                onClick={() => step2Unlocked && setOpenStep(openStep === 2 ? 0 : 2)}
              >
                <div className="step-header-left">
                  <span className={`step-badge ${session.step2UnlockedNext ? 'done' : ''}`}>
                    {!step2Unlocked ? <Lock size={13} /> : session.step2UnlockedNext ? <Check size={14} /> : '2'}
                  </span>
                  <div>
                    <div className="step-title">第 2 步 · 锚定人生境遇母题（禁喊口号）</div>
                    <div className="step-subtitle">
                      {session.step2SelectedIds.length > 0
                        ? `已锚定母题：${session.step2SelectedIds.join(' + ')}`
                        : '换位追问：普通人一辈子在什么时刻也会泛起同款人生滋味？'}
                    </div>
                  </div>
                </div>
                <span className="step-chevron" aria-hidden="true">
                  {openStep === 2 && step2Unlocked ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                </span>
              </button>

              {openStep === 2 && step2Unlocked && (
                <div className="step-body">
                  {viewMode === 'guide' && (
                    <div className="guide-box">
                      <div className="guide-box-title">
                        导学命中母题：{passage.parentGuide.step2ArchetypeIds.join(' + ')}
                      </div>
                      <div>{passage.parentGuide.step2ExperienceNote}</div>
                    </div>
                  )}

                  {scaffoldLevel === 'L2' && !l2ShowArchetypes && (
                    <div style={{ marginBottom: 14 }}>
                      <label className="field-label">
                        L2 半脱拐训练：先不看母题卡，试着用一句“人在什么时候会有这种滋味”盲猜（严禁用“告诉我们要……”开头）
                      </label>
                      <div className="inline-input-row">
                        <input
                          className="field-input"
                          placeholder="先输入你的盲猜感悟……"
                          value={session.step2BlindGuess}
                          onChange={(e) =>
                            onUpdateSession((prev) => ({ ...prev, step2BlindGuess: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => setL2ShowArchetypes(true)}
                        >
                          翻开母题卡核对
                        </button>
                      </div>
                    </div>
                  )}

                  {(scaffoldLevel === 'L1' || l2ShowArchetypes || viewMode === 'guide') && (
                    <>
                      <div className="archetype-toolbar">
                        <div className="seg-group seg-group-light" role="tablist" aria-label="母题卡分类">
                          <button
                            type="button"
                            role="tab"
                            aria-selected={archetypeSide === 'A'}
                            className={`seg-btn ${archetypeSide === 'A' ? 'active' : ''}`}
                            onClick={() => setArchetypeSide('A')}
                          >
                            A面 · 现代文 9 大母题
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={archetypeSide === 'B'}
                            className={`seg-btn ${archetypeSide === 'B' ? 'active' : ''}`}
                            onClick={() => setArchetypeSide('B')}
                          >
                            B面 · 古诗词 6 大母题
                          </button>
                        </div>
                        <span className="muted-note">勾选 1–2 张最契合的母题卡</span>
                      </div>

                      <div className="archetype-grid">
                        {archetypes
                          .filter((a) => a.side === archetypeSide)
                          .map((item) => {
                            const selected = session.step2SelectedIds.includes(item.id);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                className={`archetype-card ${selected ? 'selected' : ''}`}
                                aria-pressed={selected}
                                onClick={() => toggleArchetype(item.id)}
                              >
                                <div className="archetype-id">
                                  {item.id} · {item.domain}
                                </div>
                                <div className="archetype-name">{item.title}</div>
                                <div className="archetype-desc">{item.humanExperience}</div>
                                <div className="archetype-trap">{item.sloganTrap}</div>
                              </button>
                            );
                          })}
                      </div>
                    </>
                  )}

                  <div className="inline-input-row" style={{ marginTop: 14 }}>
                    <input
                      className="field-input"
                      placeholder="可选补充：若遇跨界新题材，用一句话记下本文独特的人间滋味……"
                      value={session.step2CustomNote}
                      onChange={(e) =>
                        onUpdateSession((prev) => ({ ...prev, step2CustomNote: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={session.step2SelectedIds.length === 0 && !session.step2CustomNote.trim()}
                      onClick={() => {
                        onUpdateSession((prev) => ({ ...prev, step2UnlockedNext: true }));
                        setOpenStep(3);
                      }}
                    >
                      解锁第 3–4 步
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* STEP 3 & 4: 8 Umbrellas -> Dual-Perspective Sub-Emotions */}
            <div className={`step-card ${openStep === 3 ? 'active' : ''} ${!step34Unlocked ? 'locked' : ''}`}>
              <button
                type="button"
                className="step-header"
                disabled={!step34Unlocked}
                aria-expanded={openStep === 3 && step34Unlocked}
                onClick={() => step34Unlocked && setOpenStep(openStep === 3 ? 0 : 3)}
              >
                <div className="step-header-left">
                  <span className={`step-badge ${session.step4UnlockedNext ? 'done' : ''}`}>
                    {!step34Unlocked ? <Lock size={13} /> : session.step4UnlockedNext ? <Check size={14} /> : '3·4'}
                  </span>
                  <div>
                    <div className="step-title">第 3–4 步 · 定核心大伞 → 拆双视角高颗粒度子情绪</div>
                    <div className="step-subtitle">
                      {session.step4SelectedEmotions.length > 0
                        ? `已入篮子情绪：${session.step4SelectedEmotions.map((e) => e.word).join('、')}`
                        : '大伞词严禁单独交卷！先选 1–3 把大伞，再区分人物即时心理与作者情怀并绑定铁证'}
                    </div>
                  </div>
                </div>
                <span className="step-chevron" aria-hidden="true">
                  {openStep === 3 && step34Unlocked ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                </span>
              </button>

              {openStep === 3 && step34Unlocked && (
                <div className="step-body">
                  {viewMode === 'guide' && (
                    <div className="guide-box">
                      <div className="guide-box-title">
                        导学标准情绪链（大伞：{passage.parentGuide.step3UmbrellaIds.join(' → ')}）
                      </div>
                      <div className="capsule-wrap">
                        {passage.parentGuide.step4SubEmotions.map((se, i) => (
                          <button
                            key={i}
                            type="button"
                            className="mark-chip"
                            disabled={se.evidenceParaIndex <= 0}
                            style={{ cursor: se.evidenceParaIndex > 0 ? 'pointer' : 'default' }}
                            onClick={() => se.evidenceParaIndex > 0 && onHighlightParas([se.evidenceParaIndex])}
                          >
                            <strong>
                              {se.perspective === 'character' ? '【人】' : '【作】'}
                              {se.word}
                            </strong>
                            {se.evidenceParaIndex > 0 &&
                              `（第${se.evidenceParaIndex}段：“${safeSliceUtf16(se.evidenceQuote, 18)}${se.evidenceQuote.length > 18 ? '…' : ''}”）`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="field-label">
                    第 3 步：先凭直觉点选 1–3 把核心情绪大伞（支持欲扬先抑前后双伞）
                  </div>
                  <div className="umbrella-grid">
                    {emotions.map((u) => {
                      const selected = session.step3SelectedUmbrellaIds.includes(u.id);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          className={`umbrella-pill ${selected ? 'selected' : ''}`}
                          aria-pressed={selected}
                          onClick={() => toggleUmbrella(u.id)}
                        >
                          <div className="umbrella-name">{u.name}</div>
                          <div className="umbrella-sub">{u.subtitle}</div>
                        </button>
                      );
                    })}
                  </div>

                  {selectedUmbrellas.length > 0 && (
                    <div className="step-sub-section">
                      {scaffoldLevel === 'L2' && !l2ShowEmotions ? (
                        <div>
                          <label className="field-label">
                            L2 半脱拐：先自己盲想 2 个具体子情绪词，再展开光谱表对比
                          </label>
                          <div className="inline-input-row">
                            <input
                              className="field-input"
                              placeholder="例：愧疚自责、体谅心疼……"
                              value={session.step4BlindGuess}
                              onChange={(e) =>
                                onUpdateSession((prev) => ({ ...prev, step4BlindGuess: e.target.value }))
                              }
                            />
                            <button
                              type="button"
                              className="secondary-btn"
                              onClick={() => setL2ShowEmotions(true)}
                            >
                              展开光谱表核对
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="field-label">
                            第 4 步：从所选大伞下点选 2–4 个精准子情绪词（悬停可看生活场景释义）
                          </div>

                          <div className="perspective-columns">
                            <div className="perspective-box">
                              <div className="perspective-title">
                                <User size={14} aria-hidden="true" />
                                <span>【人】文中当事人即时心理</span>
                              </div>
                              <div className="capsule-wrap">
                                {selectedUmbrellas.flatMap((u) =>
                                  u.subEmotions
                                    .filter((s) => s.perspective === 'character')
                                    .map((s) => {
                                      const isChosen = session.step4SelectedEmotions.some(
                                        (e) => e.word === s.word
                                      );
                                      return (
                                        <button
                                          key={`${u.id}-${s.word}`}
                                          type="button"
                                          className={`emotion-capsule ${isChosen ? 'selected' : ''}`}
                                          aria-pressed={isChosen}
                                          onMouseEnter={() =>
                                            setHoveredEmotionScene(`「${s.word}」：${s.kidScene}`)
                                          }
                                          onFocus={() =>
                                            setHoveredEmotionScene(`「${s.word}」：${s.kidScene}`)
                                          }
                                          onClick={() => toggleSubEmotion(u.id, s.word, 'character')}
                                        >
                                          <span>{s.word}</span>
                                          <span className="intensity-dots" aria-hidden="true">
                                            {'•'.repeat(s.intensity)}
                                          </span>
                                        </button>
                                      );
                                    })
                                )}
                              </div>
                            </div>

                            <div className="perspective-box">
                              <div className="perspective-title">
                                <Feather size={14} aria-hidden="true" />
                                <span>【作】作者回望态度 / 古诗词情怀</span>
                              </div>
                              <div className="capsule-wrap">
                                {selectedUmbrellas.flatMap((u) =>
                                  u.subEmotions
                                    .filter((s) => s.perspective === 'author')
                                    .map((s) => {
                                      const isChosen = session.step4SelectedEmotions.some(
                                        (e) => e.word === s.word
                                      );
                                      return (
                                        <button
                                          key={`${u.id}-${s.word}`}
                                          type="button"
                                          className={`emotion-capsule ${isChosen ? 'selected' : ''}`}
                                          aria-pressed={isChosen}
                                          onMouseEnter={() =>
                                            setHoveredEmotionScene(`「${s.word}」：${s.kidScene}`)
                                          }
                                          onFocus={() =>
                                            setHoveredEmotionScene(`「${s.word}」：${s.kidScene}`)
                                          }
                                          onClick={() => toggleSubEmotion(u.id, s.word, 'author')}
                                        >
                                          <span>{s.word}</span>
                                          <span className="intensity-dots" aria-hidden="true">
                                            {'•'.repeat(s.intensity)}
                                          </span>
                                        </button>
                                      );
                                    })
                                )}
                              </div>
                            </div>
                          </div>

                          {hoveredEmotionScene && (
                            <div className="scene-preview-bar" role="status">
                              {hoveredEmotionScene}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Selected Sub-Emotion Basket + Evidence Binding */}
                  {session.step4SelectedEmotions.length > 0 && (
                    <div className="step-sub-section">
                      <div className="field-label">
                        已入篮高颗粒度情绪词（点击右侧按钮绑定左屏原文铁证，防主观臆断）
                      </div>
                      <div className="basket-list">
                        {session.step4SelectedEmotions.map((item) => (
                          <div key={item.word} className="basket-item">
                            <div>
                              <strong>
                                {item.perspective === 'character' ? '【人物心理】' : '【作者情怀】'}
                                {item.word}
                              </strong>
                              {item.evidenceParaIndex ? (
                                <button
                                  type="button"
                                  className="evidence-link-btn"
                                  onClick={() => onHighlightParas([item.evidenceParaIndex!])}
                                >
                                  第{item.evidenceParaIndex}段：“{item.evidenceQuote}”
                                </button>
                              ) : (
                                <span className="muted-note" style={{ marginLeft: 8 }}>
                                  尚未绑定原文证据
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              className={`secondary-btn compact-btn ${
                                pickingEvidenceForWord === item.word ? 'active' : ''
                              }`}
                              onClick={() => onStartPickEvidence(item.word)}
                            >
                              <Link2 size={13} aria-hidden="true" />
                              <span>
                                {pickingEvidenceForWord === item.word ? '请点左屏段落…' : '绑左屏铁证'}
                              </span>
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Composite Sentence Templates */}
                      <div style={{ marginTop: 14 }}>
                        <div className="muted-note" style={{ marginBottom: 8 }}>
                          考场复合组装快捷句式（点击填入下方草稿）：
                        </div>
                        <div className="capsule-wrap" style={{ marginBottom: 8 }}>
                          <button
                            type="button"
                            className="secondary-btn compact-btn"
                            onClick={() =>
                              insertCompositeTemplate('由起初对……的【 】，转为【 】，最终升华为【 】')
                            }
                          >
                            + 纵向转变链
                          </button>
                          <button
                            type="button"
                            className="secondary-btn compact-btn"
                            onClick={() =>
                              insertCompositeTemplate('既有对……的【 】，又夹杂着对……的【 】')
                            }
                          >
                            + 横向交织体
                          </button>
                          <button
                            type="button"
                            className="secondary-btn compact-btn"
                            onClick={() =>
                              insertCompositeTemplate('表面看似【 】，实则暗藏【 】')
                            }
                          >
                            + 冰山反差式
                          </button>
                        </div>
                        <textarea
                          className="field-textarea"
                          rows={2}
                          placeholder="可选：将所选子情绪词组装成一句完整的复合情感表述……"
                          value={session.step4CompositeDraft}
                          onChange={(e) =>
                            onUpdateSession((prev) => ({
                              ...prev,
                              step4CompositeDraft: e.target.value,
                            }))
                          }
                        />
                      </div>
                    </div>
                  )}

                  <div className="step-footer-end">
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={session.step4SelectedEmotions.length === 0}
                      onClick={() => {
                        onUpdateSession((prev) => ({ ...prev, step4UnlockedNext: true }));
                        setOpenStep(5);
                      }}
                    >
                      解锁第 5 步（抠词放大镜）
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* STEP 5: Why This Word? */}
            <div className={`step-card ${openStep === 5 ? 'active' : ''} ${!step5Unlocked ? 'locked' : ''}`}>
              <button
                type="button"
                className="step-header"
                disabled={!step5Unlocked}
                aria-expanded={openStep === 5 && step5Unlocked}
                onClick={() => step5Unlocked && setOpenStep(openStep === 5 ? 0 : 5)}
              >
                <div className="step-header-left">
                  <span className={`step-badge ${session.step5UnlockedNext ? 'done' : ''}`}>
                    {!step5Unlocked ? <Lock size={13} /> : session.step5UnlockedNext ? <Check size={14} /> : '5'}
                  </span>
                  <div>
                    <div className="step-title">第 5 步 · 追问“为什么偏选这个词？”</div>
                    <div className="step-subtitle">
                      在左屏划选好词点「★ 送第5步抠词」，用换词对比、日常联想或轻重反差打通高分内核
                    </div>
                  </div>
                </div>
                <span className="step-chevron" aria-hidden="true">
                  {openStep === 5 && step5Unlocked ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                </span>
              </button>

              {openStep === 5 && step5Unlocked && (
                <div className="step-body">
                  {viewMode === 'guide' && (
                    <div className="guide-box">
                      <div className="guide-box-title">导学关键选词深度剖析</div>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {passage.parentGuide.step5KeyWords.map((kw, i) => (
                          <div key={i}>
                            <button
                              type="button"
                              className="probe-word-trigger"
                              disabled={kw.paraIndex <= 0}
                              onClick={() => kw.paraIndex > 0 && onHighlightParas([kw.paraIndex])}
                            >
                              ★「{kw.word}」（{kw.paraIndex > 0 ? `第${kw.paraIndex}段 · ` : ''}
                              {lensLabel(kw.lens).title}）：
                            </button>
                            <span>{kw.analysis}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Add Probe Word Bar */}
                  <div className="inline-input-row">
                    <input
                      className="field-input"
                      placeholder="可在左屏划词点 ★ 自动送入，或在此手动输入待抠关键词（如：攀、缩、倾）……"
                      value={newProbeWord}
                      onChange={(e) => setNewProbeWord(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && addManualProbe()}
                    />
                    <button type="button" className="secondary-btn" onClick={addManualProbe}>
                      <Plus size={14} aria-hidden="true" />
                      <span>加入抠词卡</span>
                    </button>
                  </div>

                  {session.step5Probes.length === 0 ? (
                    <p className="muted-note" style={{ margin: '12px 0 0' }}>
                      试试在左屏划选一个传神动词或反常词，点击弹出的「★ 送第5步抠词」；也可以口头讨论后直接进入真题实战。
                    </p>
                  ) : (
                    <div className="probe-list">
                      {session.step5Probes.map((probe) => (
                        <div key={probe.id} className="probe-row">
                          <div className="probe-row-head">
                            <button
                              type="button"
                              className="probe-word-trigger"
                              disabled={!probe.paraIndex}
                              onClick={() => probe.paraIndex && onHighlightParas([probe.paraIndex])}
                            >
                              ★ 待抠词：「{probe.word}」{probe.paraIndex ? `（第${probe.paraIndex}段）` : ''}
                            </button>
                            <button
                              type="button"
                              className="secondary-btn compact-btn danger-text"
                              aria-label={`删除抠词 ${probe.word}`}
                              onClick={() => removeProbe(probe.id)}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          </div>

                          <div className="capsule-wrap">
                            {(Object.keys(LENS_LABELS) as WordLens[]).map((lensKey) => (
                              <button
                                key={lensKey}
                                type="button"
                                className={`emotion-capsule ${probe.lens === lensKey ? 'selected' : ''}`}
                                aria-pressed={probe.lens === lensKey}
                                onClick={() => updateProbe(probe.id, { lens: lensKey })}
                              >
                                {LENS_LABELS[lensKey].title}
                              </button>
                            ))}
                          </div>

                          <input
                            className="field-input"
                            placeholder={lensLabel(probe.lens).hint}
                            value={probe.note}
                            onChange={(e) => updateProbe(probe.id, { note: e.target.value })}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="step-footer-end">
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => {
                        onUpdateSession((prev) => ({ ...prev, step5UnlockedNext: true }));
                        setOpenStep(0);
                      }}
                    >
                      完成五步拆解，解锁真题二次升格区
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Lower Half: Exam Question Arena & 3-Column Anti-Copying Upgrade */}
        <div ref={arenaRef}>
          <QuestionArena
            passage={passage}
            session={session}
            viewMode={viewMode}
            scaffoldLevel={scaffoldLevel}
            unlocked={arenaUnlocked}
            onHighlightParas={onHighlightParas}
            onUpdateSession={onUpdateSession}
          />
        </div>
      </div>
    </section>
  );
};
