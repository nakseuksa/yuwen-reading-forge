import React, { useState } from 'react';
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
    title: '🔄 抓手① 换词对比',
    hint: '换成普通大白话，原来的画面少了哪股劲儿？',
  },
  'daily-assoc': {
    title: '🏠 抓手② 日常语境联想',
    hint: '这个词平时专门形容什么？借过来写出了什么特殊滋味？',
  },
  'contrast-tension': {
    title: '⚖️ 抓手③ 轻重/褒贬反差',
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
  // NOTE: the parent renders this component with key={passage.id}, so all local UI state
  // (open step, L2 reveal flags, archetype side…) resets automatically when switching passages.

  // Red Light Non-literary Gate
  if (passage.genreLight === 'red-nonliterary') {
    return (
      <div className="right-pane">
        <div className="step-card active" style={{ borderColor: '#DC2626' }}>
          <div className="step-body" style={{ paddingTop: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#B91C1C', fontWeight: 700, fontSize: 16, marginBottom: 10 }}>
              <AlertTriangle size={20} />
              <span>🔴 文体红灯拦截：说明文 / 议论文 / 非连续性文本</span>
            </div>
            <p style={{ fontSize: 13.5, lineHeight: 1.7, margin: '0 0 12px' }}>
              <strong>严禁启动五步法的第 2–4 步（严禁共情人生境遇、严禁拆解细腻子情绪）！</strong>
              否则会把客观理性的说明/议论答成抒情散文而严重跑题。请切换为以下<strong>理性三步法</strong>：
            </p>
            <div className="guide-box">
              <div><strong>① 精准定位区间</strong>：圈出题干关键词在左屏对应的原句，比对“范围、程度、时间、因果”是否被偷换。</div>
              <div><strong>② 提炼方法与主干</strong>：说明文抓“举例子/列数字/作比较 + 事物特征”；议论文抓“中心论点 + 论据证明角度”。</div>
              <div><strong>③ 限制词能否删去（理性版 Step1+Step5）</strong>：表态“不能删” → 释义该词限制了什么边界 → 若删去则变成绝对化表述与事实不符 → 体现语言准确性与严密性。</div>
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
    );
  }

  const step2Unlocked = viewMode === 'guide' || session.step1UnlockedNext;
  const step34Unlocked = viewMode === 'guide' || session.step2UnlockedNext;
  const step5Unlocked = viewMode === 'guide' || session.step4UnlockedNext;
  const arenaUnlocked = viewMode === 'guide' || scaffoldLevel === 'L3' || session.step5UnlockedNext;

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

  return (
    <div className="right-pane">
      {/* Parent Guide Socratic Overview Card */}
      {viewMode === 'guide' && (
        <div className="guide-box" style={{ marginBottom: 16 }}>
          <div className="guide-box-title">
            <Sparkles size={15} />
            <span>🕯️ 家长 25 分钟带练底稿 · 四步阶梯口头追问话术</span>
          </div>
          <div style={{ color: '#9B2C2C', fontWeight: 600, marginBottom: 6 }}>
            ⚠️ {passage.parentGuide.pitfallAlert}
          </div>
          <ol style={{ margin: '6px 0 0 18px', padding: 0 }}>
            {passage.parentGuide.socraticPrompts.map((q, idx) => (
              <li key={idx} style={{ marginBottom: 4 }}>
                {q}
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* L3 Exam Fast Mode */}
      {scaffoldLevel === 'L3' ? (
        <div className="step-card active">
          <div className="step-body" style={{ paddingTop: 14 }}>
            <div className="step-title" style={{ marginBottom: 6 }}>
              ⚡ L3 考场实战模拟模式（前 4 步压缩为 3 分钟文末锚点速记）
            </div>
            <p className="step-subtitle" style={{ margin: '0 0 10px' }}>
              请在左屏边读边完成圈画批注，并在下方用 15–25 字写下全文锚点公式（母题滋味 ＋ 2个高颗粒度子情绪词），随后直接进入限时真题作答：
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
            <div className="step-header" onClick={() => setOpenStep(openStep === 1 ? 0 : 1)}>
              <div className="step-header-left">
                <span className={`step-badge ${session.step1UnlockedNext ? 'done' : ''}`}>
                  {session.step1UnlockedNext ? <Check size={14} /> : '1'}
                </span>
                <div>
                  <div className="step-title">第 1 步｜事实取证还原（法庭取证官）</div>
                  <div className="step-subtitle">只汇报摄像头拍到的客观事件与转折切片，零脑补、禁谈修辞</div>
                </div>
              </div>
              {openStep === 1 ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </div>

            {openStep === 1 && (
              <div className="step-body">
                {viewMode === 'guide' && (
                  <div className="guide-box">
                    <div className="guide-box-title">📋 标准事实切片核对单</div>
                    <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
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

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, flexWrap: 'wrap', gap: 8 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, cursor: 'pointer', fontWeight: 600 }}>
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
                    <span>解锁第 2 步</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* STEP 2: Human Experience Archetype */}
          <div className={`step-card ${openStep === 2 ? 'active' : ''} ${!step2Unlocked ? 'locked' : ''}`}>
            <div
              className="step-header"
              onClick={() => step2Unlocked && setOpenStep(openStep === 2 ? 0 : 2)}
            >
              <div className="step-header-left">
                <span className={`step-badge ${session.step2UnlockedNext ? 'done' : ''}`}>
                  {!step2Unlocked ? <Lock size={13} /> : session.step2UnlockedNext ? <Check size={14} /> : '2'}
                </span>
                <div>
                  <div className="step-title">第 2 步｜锚定人生境遇母题（禁喊口号）</div>
                  <div className="step-subtitle">
                    {session.step2SelectedIds.length > 0
                      ? `已锚定母题：${session.step2SelectedIds.join(' + ')}`
                      : '换位追问：普通人一辈子在什么时刻也会泛起同款人生滋味？'}
                  </div>
                </div>
              </div>
              {openStep === 2 ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </div>

            {openStep === 2 && step2Unlocked && (
              <div className="step-body">
                {viewMode === 'guide' && (
                  <div className="guide-box">
                    <div className="guide-box-title">
                      🎯 导学命中母题：{passage.parentGuide.step2ArchetypeIds.join(' + ')}
                    </div>
                    <div>{passage.parentGuide.step2ExperienceNote}</div>
                  </div>
                )}

                {scaffoldLevel === 'L2' && !l2ShowArchetypes && (
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                      🧠 L2 半脱拐训练：先不看母题卡，试着用一句“人在什么时候会有这种滋味”盲猜（严禁用“告诉我们要……”开头）：
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        className="field-input"
                        placeholder="先输入你的盲猜感悟……"
                        value={session.step2BlindGuess}
                        onChange={(e) =>
                          onUpdateSession((prev) => ({ ...prev, step2BlindGuess: e.target.value }))
                        }
                      />
                      <button className="secondary-btn" onClick={() => setL2ShowArchetypes(true)}>
                        翻开母题卡核对
                      </button>
                    </div>
                  </div>
                )}

                {(scaffoldLevel === 'L1' || l2ShowArchetypes || viewMode === 'guide') && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                      <div className="seg-group" style={{ background: 'rgba(0,0,0,0.08)' }}>
                        <button
                          className={`seg-btn ${archetypeSide === 'A' ? 'active' : ''}`}
                          style={{ color: archetypeSide === 'A' ? '#fff' : 'var(--text-primary)' }}
                          onClick={() => setArchetypeSide('A')}
                        >
                          A面：现代文 9 大母题
                        </button>
                        <button
                          className={`seg-btn ${archetypeSide === 'B' ? 'active' : ''}`}
                          style={{ color: archetypeSide === 'B' ? '#fff' : 'var(--text-primary)' }}
                          onClick={() => setArchetypeSide('B')}
                        >
                          B面：古诗词 6 大母题
                        </button>
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        点击勾选 1–2 张最契合的母题卡
                      </span>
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

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, gap: 10 }}>
                  <input
                    className="field-input"
                    placeholder="可选补充：若遇跨界新题材，用一句话记下本文独特的人间滋味……"
                    value={session.step2CustomNote}
                    onChange={(e) =>
                      onUpdateSession((prev) => ({ ...prev, step2CustomNote: e.target.value }))
                    }
                  />
                  <button
                    className="primary-btn"
                    style={{ whiteSpace: 'nowrap' }}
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
            <div
              className="step-header"
              onClick={() => step34Unlocked && setOpenStep(openStep === 3 ? 0 : 3)}
            >
              <div className="step-header-left">
                <span className={`step-badge ${session.step4UnlockedNext ? 'done' : ''}`}>
                  {!step34Unlocked ? <Lock size={13} /> : session.step4UnlockedNext ? <Check size={14} /> : '3·4'}
                </span>
                <div>
                  <div className="step-title">第 3–4 步｜定核心大伞 → 拆双视角高颗粒度子情绪</div>
                  <div className="step-subtitle">
                    {session.step4SelectedEmotions.length > 0
                      ? `已入篮子情绪：${session.step4SelectedEmotions.map((e) => e.word).join('、')}`
                      : '大伞词严禁单独交卷！先选 1–3 把大伞，再区分【人物即时心理】与【作者情怀】选词绑铁证'}
                  </div>
                </div>
              </div>
              {openStep === 3 ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </div>

            {openStep === 3 && step34Unlocked && (
              <div className="step-body">
                {viewMode === 'guide' && (
                  <div className="guide-box">
                    <div className="guide-box-title">
                      🎭 导学标准情绪链（大伞：{passage.parentGuide.step3UmbrellaIds.join(' → ')}）
                    </div>
                    <div className="capsule-wrap">
                      {passage.parentGuide.step4SubEmotions.map((se, i) => (
                        <span
                          key={i}
                          className="mark-chip"
                          style={{ cursor: se.evidenceParaIndex > 0 ? 'pointer' : 'default' }}
                          onClick={() => se.evidenceParaIndex > 0 && onHighlightParas([se.evidenceParaIndex])}
                        >
                          <strong>{se.perspective === 'character' ? '【人】' : '【作】'}{se.word}</strong>
                          {se.evidenceParaIndex > 0 &&
                            `（第${se.evidenceParaIndex}段：“${safeSliceUtf16(se.evidenceQuote, 18)}${se.evidenceQuote.length > 18 ? '…' : ''}”）`}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 6 }}>
                  ① 第 3 步：先凭直觉点选 1–3 把核心情绪大伞（支持欲扬先抑前后双伞）：
                </div>
                <div className="umbrella-grid">
                  {emotions.map((u) => {
                    const selected = session.step3SelectedUmbrellaIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        className={`umbrella-pill ${selected ? 'selected' : ''}`}
                        onClick={() => toggleUmbrella(u.id)}
                      >
                        <div className="umbrella-name">{u.name}</div>
                        <div className="umbrella-sub">{u.subtitle}</div>
                      </button>
                    );
                  })}
                </div>

                {selectedUmbrellas.length > 0 && (
                  <>
                    {scaffoldLevel === 'L2' && !l2ShowEmotions ? (
                      <div style={{ margin: '10px 0' }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                          🧠 L2 半脱拐：先自己盲想 2 个具体子情绪词，再展开光谱表对比：
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <input
                            className="field-input"
                            placeholder="例：愧疚自责、体谅心疼……"
                            value={session.step4BlindGuess}
                            onChange={(e) =>
                              onUpdateSession((prev) => ({ ...prev, step4BlindGuess: e.target.value }))
                            }
                          />
                          <button className="secondary-btn" onClick={() => setL2ShowEmotions(true)}>
                            展开光谱表核对
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 8 }}>
                          ② 第 4 步：从所选大伞下点选 2–4 个精准子情绪词（鼠标悬停可看生活场景解释）：
                        </div>

                        <div className="perspective-columns">
                          <div className="perspective-box">
                            <div className="perspective-title">
                              👤 【人】文中当事人即时心理（随事件起伏）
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
                                        onMouseEnter={() =>
                                          setHoveredEmotionScene(`「${s.word}」：${s.kidScene}`)
                                        }
                                        onClick={() => toggleSubEmotion(u.id, s.word, 'character')}
                                      >
                                        {s.word}
                                        <span className="intensity-dots">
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
                              🪶 【作】作者回望审视态度 / 古诗词常考情怀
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
                                        onMouseEnter={() =>
                                          setHoveredEmotionScene(`「${s.word}」：${s.kidScene}`)
                                        }
                                        onClick={() => toggleSubEmotion(u.id, s.word, 'author')}
                                      >
                                        {s.word}
                                        <span className="intensity-dots">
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
                          <div style={{ fontSize: 12, color: 'var(--accent-primary)', marginTop: 7, padding: '5px 9px', background: 'color-mix(in srgb, var(--accent-gold) 12%, transparent)', borderRadius: 6 }}>
                            💬 {hoveredEmotionScene}
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}

                {/* Selected Sub-Emotion Basket + Evidence Binding */}
                {session.step4SelectedEmotions.length > 0 && (
                  <div style={{ marginTop: 12 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>
                      🧺 已入篮高颗粒度情绪词（建议点击右侧按钮绑定左屏原文铁证，防主观臆断）：
                    </div>
                    {session.step4SelectedEmotions.map((item) => (
                      <div key={item.word} className="basket-item">
                        <div>
                          <strong>
                            {item.perspective === 'character' ? '【人物心理】' : '【作者情怀】'}
                            {item.word}
                          </strong>
                          {item.evidenceParaIndex ? (
                            <span
                              style={{ marginLeft: 8, color: 'var(--mark-fact)', cursor: 'pointer', textDecoration: 'underline' }}
                              onClick={() => onHighlightParas([item.evidenceParaIndex!])}
                            >
                              📍 第{item.evidenceParaIndex}段：“{item.evidenceQuote}”
                            </span>
                          ) : (
                            <span style={{ marginLeft: 8, color: 'var(--text-muted)' }}>
                              （尚未绑定原文证据）
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="secondary-btn"
                            style={{ padding: '3px 8px', fontSize: 11.5 }}
                            onClick={() => onStartPickEvidence(item.word)}
                          >
                            <Link2 size={12} />
                            <span>
                              {pickingEvidenceForWord === item.word ? '请点左屏段落…' : '绑左屏铁证'}
                            </span>
                          </button>
                        </div>
                      </div>
                    ))}

                    {/* Composite Sentence Templates */}
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 5 }}>
                        ✨ 考场复合组装快捷句式（点击填入下方草稿）：
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                        <button
                          type="button"
                          className="secondary-btn"
                          style={{ fontSize: 11.5, padding: '3px 8px' }}
                          onClick={() =>
                            insertCompositeTemplate('由起初对……的【 】，转为【 】，最终升华为【 】')
                          }
                        >
                          + 纵向转变链
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          style={{ fontSize: 11.5, padding: '3px 8px' }}
                          onClick={() =>
                            insertCompositeTemplate('既有对……的【 】，又夹杂着对……的【 】')
                          }
                        >
                          + 横向交织体
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          style={{ fontSize: 11.5, padding: '3px 8px' }}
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

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
                  <button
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
            <div
              className="step-header"
              onClick={() => step5Unlocked && setOpenStep(openStep === 5 ? 0 : 5)}
            >
              <div className="step-header-left">
                <span className={`step-badge ${session.step5UnlockedNext ? 'done' : ''}`}>
                  {!step5Unlocked ? <Lock size={13} /> : session.step5UnlockedNext ? <Check size={14} /> : '5'}
                </span>
                <div>
                  <div className="step-title">第 5 步｜追问“为什么偏选这个词？”（三大抠词抓手）</div>
                  <div className="step-subtitle">
                    在左屏划选好词点「★ 送第5步抠词」，用换词对比/日常联想/轻重反差打通高分内核
                  </div>
                </div>
              </div>
              {openStep === 5 ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </div>

            {openStep === 5 && step5Unlocked && (
              <div className="step-body">
                {viewMode === 'guide' && (
                  <div className="guide-box">
                    <div className="guide-box-title">🔍 导学关键选词深度剖析</div>
                    {passage.parentGuide.step5KeyWords.map((kw, i) => (
                      <div key={i} style={{ marginBottom: 7 }}>
                        <strong
                          style={{ cursor: kw.paraIndex > 0 ? 'pointer' : 'default', color: 'var(--mark-word)' }}
                          onClick={() => kw.paraIndex > 0 && onHighlightParas([kw.paraIndex])}
                        >
                          ★「{kw.word}」（{kw.paraIndex > 0 ? `第${kw.paraIndex}段 · ` : ''}{lensLabel(kw.lens).title}）：
                        </strong>
                        <span>{kw.analysis}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Add Probe Word Bar */}
                <div style={{ display: 'flex', gap: 8, marginTop: 8, marginBottom: 10 }}>
                  <input
                    className="field-input"
                    placeholder="可在左屏划词点 ★ 自动送入，或在此手动输入待抠关键词（如：攀、缩、倾）……"
                    value={newProbeWord}
                    onChange={(e) => setNewProbeWord(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addManualProbe()}
                  />
                  <button className="secondary-btn" onClick={addManualProbe} style={{ whiteSpace: 'nowrap' }}>
                    <Plus size={14} />
                    <span>加入抠词卡</span>
                  </button>
                </div>

                {session.step5Probes.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '8px 2px' }}>
                    💡 提示：试试在左屏划选一个传神动词或反常词，点击弹出的紫色按钮 <strong>「★ 送第5步抠词」</strong>！也可以口头讨论后直接点击下方按钮进入真题实战。
                  </div>
                ) : (
                  session.step5Probes.map((probe) => (
                    <div
                      key={probe.id}
                      style={{
                        background: 'var(--surface-soft)',
                        border: '1px solid var(--border-card)',
                        borderRadius: 8,
                        padding: 10,
                        marginBottom: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <strong
                          style={{ color: 'var(--mark-word)', fontSize: 13.5, cursor: probe.paraIndex ? 'pointer' : 'default' }}
                          onClick={() => probe.paraIndex && onHighlightParas([probe.paraIndex])}
                        >
                          ★ 待抠词：「{probe.word}」{probe.paraIndex ? `（第${probe.paraIndex}段）` : ''}
                        </strong>
                        <button
                          className="secondary-btn"
                          style={{ padding: '2px 6px' }}
                          onClick={() => removeProbe(probe.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 7 }}>
                        {(Object.keys(LENS_LABELS) as WordLens[]).map((lensKey) => (
                          <button
                            key={lensKey}
                            type="button"
                            className={`emotion-capsule ${probe.lens === lensKey ? 'selected' : ''}`}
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
                  ))
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
                  <button
                    className="primary-btn"
                    onClick={() => {
                      onUpdateSession((prev) => ({ ...prev, step5UnlockedNext: true }));
                      setOpenStep(0);
                    }}
                  >
                    完成五步拆解，解锁真题二次升格区 🎯
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Lower Half: Exam Question Arena & 3-Column Anti-Copying Upgrade */}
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
  );
};
