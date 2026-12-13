import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Feather,
  Info,
  Link2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import type {
  EmotionClaim,
  EmotionPattern,
  EmotionUmbrella,
  HolderRole,
  PassagePack,
  ScaffoldLevel,
  SessionRecord,
  SubEmotionItem,
  ViewMode,
} from '../types';
import {
  CATEGORY_LABELS,
  EMOTION_PATTERNS,
  HOLDER_ROLE_LABELS,
  PATTERN_META,
  holderToEmotionRole,
  makeUid,
  safeSliceUtf16,
  syncStep4DerivedFields,
  synthesizeStep4Anchor,
} from '../utils/schema';

interface Step4EmotionAnchorProps {
  passage: PassagePack;
  emotions: EmotionUmbrella[];
  session: SessionRecord;
  viewMode: ViewMode;
  scaffoldLevel: ScaffoldLevel;
  pickingEvidenceClaimId: string | null;
  onStartPickEvidence: (claimId: string, label: string) => void;
  onCancelPickEvidence?: () => void;
  onHighlightParas: (indices: number[]) => void;
  onUpdateSession: (updater: (prev: SessionRecord) => SessionRecord) => void;
  onUnlockNext: () => void;
}

const ALL_HOLDER_ROLES: readonly HolderRole[] = [
  'character',
  'narrator-then',
  'narrator-now',
  'author',
];

const INTENSITY_LABELS: Record<1 | 2 | 3, { label: string; dots: string }> = {
  1: { label: '轻', dots: '•' },
  2: { label: '中', dots: '••' },
  3: { label: '强', dots: '•••' },
};

const ALL_DEFAULT_STAGES = new Set(
  Object.values(PATTERN_META).flatMap((m) => m.defaultStages)
);

function findPlainWordMatch(
  word: string,
  emotions: EmotionUmbrella[],
  preferredUmbrellaId?: string
): { umbrella: EmotionUmbrella; isPlain: boolean } | null {
  const w = word.trim();
  if (!w) return null;
  if (preferredUmbrellaId) {
    const pref = emotions.find((u) => u.id === preferredUmbrellaId);
    if (pref?.plainWords?.includes(w)) return { umbrella: pref, isPlain: true };
  }
  for (const u of emotions) {
    if (u.plainWords?.includes(w)) return { umbrella: u, isPlain: true };
  }
  return null;
}

export const Step4EmotionAnchor: React.FC<Step4EmotionAnchorProps> = ({
  passage,
  emotions,
  session,
  viewMode,
  scaffoldLevel,
  pickingEvidenceClaimId,
  onStartPickEvidence,
  onCancelPickEvidence,
  onHighlightParas,
  onUpdateSession,
  onUnlockNext,
}) => {
  const isPoetry = passage.genreLight === 'green-poetry';
  const isAuthorFocusedGenre = isPoetry || passage.genreLabel.includes('咏物');
  const defaultRole: HolderRole = isAuthorFocusedGenre ? 'author' : 'character';

  const [expandedClaimId, setExpandedClaimId] = useState<string | null>(
    () => session.step4Claims[0]?.id ?? null
  );
  const [showAllRolesByClaim, setShowAllRolesByClaim] = useState<Record<string, boolean>>({});
  const [l2RevealedByClaim, setL2RevealedByClaim] = useState<Record<string, boolean>>({});
  const [customWordByClaim, setCustomWordByClaim] = useState<Record<string, string>>({});
  const [showCharacterRolesInPoetry, setShowCharacterRolesInPoetry] = useState(
    () => session.step4Claims.some((c) => c.holderRole !== 'author')
  );

  const pattern = session.step4Pattern;
  const claims = session.step4Claims;
  const readyClaims = useMemo(() => claims.filter((c) => c.word.trim()), [claims]);

  // null means user explicitly collapsed all cards; fall back to claims[0] only when the
  // previously expanded card was deleted.
  const effectiveExpandedId =
    expandedClaimId === null
      ? null
      : claims.some((c) => c.id === expandedClaimId)
        ? expandedClaimId
        : (claims[0]?.id ?? null);

  const commitSession = (
    updater: (prev: SessionRecord) => SessionRecord,
    renamedWord?: { from: string; to: string }
  ) => {
    onUpdateSession((prev) => syncStep4DerivedFields(updater(prev), { isPoetry, renamedWord }));
  };

  const handleSelectPattern = (nextPattern: EmotionPattern) => {
    const stages = PATTERN_META[nextPattern].defaultStages;
    // Generate candidate claims outside the setState updater so the updater stays pure
    // under React StrictMode and automatic batching.
    const preCreated: EmotionClaim[] = stages.map((stageLabel, idx) => ({
      id: makeUid('claim'),
      stageLabel,
      holderRole:
        nextPattern === 'dual-layer' && idx === 1 && !isAuthorFocusedGenre
          ? 'narrator-now'
          : defaultRole,
      target: '',
      umbrellaId: '',
      word: '',
      source: 'dict',
    }));

    const wasEmpty = claims.length === 0;
    commitSession((prev) => {
      if (prev.step4Claims.length === 0) {
        return { ...prev, step4Pattern: nextPattern, step4Claims: preCreated };
      }

      // Preserve existing work; gently update untouched default stage labels to match the new pattern.
      const relabeled = prev.step4Claims.map((c, idx) => {
        const isGeneric = !c.stageLabel || ALL_DEFAULT_STAGES.has(c.stageLabel) || /^锚点\s*\d+$/.test(c.stageLabel);
        return isGeneric && stages[idx] ? { ...c, stageLabel: stages[idx] } : c;
      });
      return { ...prev, step4Pattern: nextPattern, step4Claims: relabeled };
    });

    if (wasEmpty && preCreated[0]) setExpandedClaimId(preCreated[0].id);
  };

  const handleAddClaim = () => {
    const newId = makeUid('claim');
    const idx = claims.length;
    const defaultLabel =
      pattern === 'arc-shift'
        ? idx === 1
          ? '转折后'
          : idx === 2
            ? '最终落点'
            : `节点 ${idx + 1}`
        : pattern === 'coexist-tension'
          ? `维度${idx === 1 ? '二' : idx + 1}`
          : pattern === 'dual-layer'
            ? idx === 1
              ? '实则 / 回望'
              : `深层 ${idx + 1}`
            : '补充意境/层次';

    commitSession((prev) => ({
      ...prev,
      step4Claims: [
        ...prev.step4Claims,
        {
          id: newId,
          stageLabel: defaultLabel,
          holderRole: defaultRole,
          target: '',
          umbrellaId: '',
          word: '',
          source: 'dict',
        },
      ],
    }));
    setExpandedClaimId(newId);
  };

  const handleRemoveClaim = (claim: EmotionClaim) => {
    const hasContent = Boolean(
      claim.word.trim() || claim.target.trim() || claim.evidenceParaIndex
    );
    if (
      hasContent &&
      !window.confirm(
        `确定删除锚点卡「${claim.stageLabel || claim.word || '未命名'}」吗？已填写的对象、铁证和落词将被移除。`
      )
    ) {
      return;
    }
    if (pickingEvidenceClaimId === claim.id) {
      onCancelPickEvidence?.();
    }
    commitSession((prev) => ({
      ...prev,
      step4Claims: prev.step4Claims.filter((c) => c.id !== claim.id),
    }));
  };

  const updateClaim = (
    claimId: string,
    patch: Partial<EmotionClaim>,
    renamedWord?: { from: string; to: string }
  ) => {
    commitSession(
      (prev) => ({
        ...prev,
        step4Claims: prev.step4Claims.map((c) => (c.id === claimId ? { ...c, ...patch } : c)),
      }),
      renamedWord
    );
  };

  const handleSelectUmbrella = (claim: EmotionClaim, nextUmbrella: EmotionUmbrella) => {
    if (claim.umbrellaId === nextUmbrella.id) return;
    const prevWord = claim.word.trim();
    if (prevWord && claim.source === 'dict') {
      const stillInNext = nextUmbrella.subEmotions.some((s) => s.word === prevWord);
      if (!stillInNext) {
        updateClaim(claim.id, {
          umbrellaId: nextUmbrella.id,
          word: '',
          category: undefined,
          source: 'dict',
        });
        return;
      }
    }
    if (prevWord && claim.source === 'plain') {
      const inNextPlain = Boolean(nextUmbrella.plainWords?.includes(prevWord));
      updateClaim(claim.id, {
        umbrellaId: nextUmbrella.id,
        source: inNextPlain ? 'plain' : 'custom',
        ...(inNextPlain ? {} : { category: undefined }),
      });
      return;
    }
    updateClaim(claim.id, { umbrellaId: nextUmbrella.id });
  };

  const handlePickDictWord = (claim: EmotionClaim, umbrellaId: string, item: SubEmotionItem) => {
    const renamed =
      claim.word.trim() && claim.word.trim() !== item.word
        ? { from: claim.word.trim(), to: item.word }
        : undefined;
    updateClaim(
      claim.id,
      {
        umbrellaId,
        word: item.word,
        category: item.category ?? 'emotion',
        source: 'dict',
      },
      renamed
    );
  };

  const handlePickPlainWord = (claim: EmotionClaim, umbrellaId: string, plainWord: string) => {
    const renamed =
      claim.word.trim() && claim.word.trim() !== plainWord
        ? { from: claim.word.trim(), to: plainWord }
        : undefined;
    updateClaim(
      claim.id,
      {
        umbrellaId,
        word: plainWord,
        category: 'emotion',
        source: 'plain',
      },
      renamed
    );
  };

  const handleApplyCustomWord = (claim: EmotionClaim, rawWord: string) => {
    const w = rawWord.trim();
    if (!w) return;
    // Check if it matches an existing dictionary word or plain word
    for (const u of emotions) {
      const dictMatch = u.subEmotions.find((s) => s.word === w);
      if (dictMatch) {
        handlePickDictWord(claim, u.id, dictMatch);
        setCustomWordByClaim((prev) => ({ ...prev, [claim.id]: '' }));
        return;
      }
    }
    const renamed =
      claim.word.trim() && claim.word.trim() !== w
        ? { from: claim.word.trim(), to: w }
        : undefined;
    const plainMatch = findPlainWordMatch(w, emotions, claim.umbrellaId);
    if (plainMatch) {
      updateClaim(
        claim.id,
        {
          umbrellaId: claim.umbrellaId || plainMatch.umbrella.id,
          word: w,
          category: 'emotion',
          source: 'plain',
        },
        renamed
      );
    } else {
      updateClaim(
        claim.id,
        {
          word: w,
          category: undefined,
          source: 'custom',
        },
        renamed
      );
    }
    setCustomWordByClaim((prev) => ({ ...prev, [claim.id]: '' }));
  };

  // Gentle anti-stacking checks
  const sameUmbrellaSingleFocusWarning =
    pattern === 'single-focus' &&
    readyClaims.length >= 2 &&
    new Set(readyClaims.map((c) => c.umbrellaId).filter(Boolean)).size < readyClaims.length;

  const sameUmbrellaCoexistWarning =
    pattern === 'coexist-tension' &&
    readyClaims.length >= 2 &&
    readyClaims.every((c) => c.umbrellaId) &&
    new Set(readyClaims.map((c) => c.umbrellaId)).size === 1;

  const unboundReadyCount = readyClaims.filter((c) => !c.evidenceParaIndex).length;
  const needsSecondLayerNudge =
    pattern && pattern !== 'single-focus' && readyClaims.length === 1;

  const guidePattern = passage.parentGuide.step4Pattern;

  return (
    <div className="step-body">
      {/* Parent Guide Preview */}
      {viewMode === 'guide' && (
        <div className="guide-box">
          <div className="guide-box-title">
            <span>
              导学参考格局：
              {guidePattern ? `【${PATTERN_META[guidePattern].name}】` : '（未预设格局）'}
              {passage.parentGuide.step3UmbrellaIds.length > 0 &&
                ` · 涉及大伞 ${passage.parentGuide.step3UmbrellaIds.join(' / ')}`}
            </span>
          </div>
          <div className="guide-claim-list">
            {passage.parentGuide.step4SubEmotions.map((se, i) => (
              <div key={i} className="guide-claim-row">
                <span className="guide-claim-stage">
                  {se.stageLabel || (se.perspective === 'character' ? '人物心理' : '作者情怀')}
                </span>
                <strong>
                  「{se.word}」
                  {se.category && (
                    <span className="cat-mini-tag">{CATEGORY_LABELS[se.category]}</span>
                  )}
                </strong>
                {se.target && <span className="muted-note">→ 对象：{se.target}</span>}
                {se.evidenceParaIndex > 0 && (
                  <button
                    type="button"
                    className="evidence-link-btn"
                    onClick={() => onHighlightParas([se.evidenceParaIndex])}
                  >
                    第{se.evidenceParaIndex}段：“{safeSliceUtf16(se.evidenceQuote, 22)}
                    {se.evidenceQuote.length > 22 ? '…' : ''}”
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4a. Pattern Selection */}
      <div className="field-label">
        第一步 · 先判全文情感格局（格局决定拆几层，宁精勿凑）
      </div>
      <div className="pattern-grid" role="radiogroup" aria-label="情感格局选择">
        {EMOTION_PATTERNS.map((pKey) => {
          const meta = PATTERN_META[pKey];
          const selected = pattern === pKey;
          return (
            <button
              key={pKey}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`pattern-card ${selected ? 'selected' : ''}`}
              onClick={() => handleSelectPattern(pKey)}
            >
              <div className="pattern-card-head">
                <span className="pattern-card-name">{meta.name}</span>
                <span className="pattern-card-tag">{meta.shortTag}</span>
              </div>
              <div className="pattern-card-hint">{meta.ruleHint}</div>
              <div className="pattern-card-ex">{meta.example}</div>
            </button>
          );
        })}
      </div>

      {/* 4b. Evidence-First Anchor Claim Cards */}
      {pattern && (
        <div className="step-sub-section">
          <div className="anchor-list-head">
            <div className="field-label" style={{ marginBottom: 0 }}>
              第二步 · 逐卡完成「绑原文铁证 → 写对象 → 选大伞与强度阶梯词」
            </div>
            <button
              type="button"
              className="secondary-btn compact-btn"
              onClick={handleAddClaim}
            >
              <Plus size={13} aria-hidden="true" />
              <span>
                {pattern === 'single-focus'
                  ? '可选补充意境/层次'
                  : pattern === 'arc-shift'
                    ? '增加演变节点'
                    : '补充一层'}
              </span>
            </button>
          </div>

          <div className="claim-card-list">
            {claims.map((claim, idx) => {
              const isExpanded = claim.id === effectiveExpandedId;
              const isPickingThis = pickingEvidenceClaimId === claim.id;
              const selectedUmbrella = emotions.find((u) => u.id === claim.umbrellaId) ?? null;
              const effectiveRole = holderToEmotionRole(claim.holderRole);
              const showAllRoles = Boolean(showAllRolesByClaim[claim.id]);
              const l2Revealed = Boolean(l2RevealedByClaim[claim.id]) || Boolean(claim.word);

              const filteredSubEmotions = selectedUmbrella
                ? selectedUmbrella.subEmotions.filter(
                    (s) =>
                      showAllRoles ||
                      (s.applicableRoles
                        ? s.applicableRoles.includes(effectiveRole)
                        : s.perspective === effectiveRole)
                  )
                : [];

              const activeDictItem = selectedUmbrella?.subEmotions.find(
                (s) => s.word === claim.word
              );
              const plainInfo = findPlainWordMatch(claim.word, emotions, claim.umbrellaId);
              const isPlainChosen =
                Boolean(claim.word) && (claim.source === 'plain' || Boolean(plainInfo?.isPlain));
              const plainAnchoredReady =
                isPlainChosen && Boolean(claim.evidenceParaIndex) && Boolean(claim.target.trim());

              const upgradeSuggestions =
                isPlainChosen && selectedUmbrella
                  ? selectedUmbrella.subEmotions
                      .filter((s) =>
                        s.applicableRoles
                          ? s.applicableRoles.includes(effectiveRole)
                          : s.perspective === effectiveRole
                      )
                      .slice(0, 4)
                  : [];

              return (
                <div
                  key={claim.id}
                  className={`claim-card ${isExpanded ? 'is-expanded' : ''}`}
                >
                  {/* Card Header */}
                  <div className="claim-card-header">
                    <button
                      type="button"
                      className="claim-card-toggle"
                      aria-expanded={isExpanded}
                      onClick={() =>
                        setExpandedClaimId(isExpanded ? null : claim.id)
                      }
                    >
                      {isExpanded ? (
                        <ChevronDown size={15} aria-hidden="true" />
                      ) : (
                        <ChevronRight size={15} aria-hidden="true" />
                      )}
                      <span className="claim-stage-badge">
                        {claim.stageLabel || `锚点 ${idx + 1}`}
                      </span>
                      <span className="claim-summary-pills">
                        <span className="claim-mini-pill">
                          {HOLDER_ROLE_LABELS[claim.holderRole]}
                        </span>
                        {claim.evidenceParaIndex ? (
                          <span className="claim-mini-pill is-ok">
                            第{claim.evidenceParaIndex}段铁证 ✓
                          </span>
                        ) : (
                          <span className="claim-mini-pill is-pending">待绑铁证</span>
                        )}
                        {claim.word ? (
                          <span className="claim-mini-pill is-word">
                            【{claim.word}】
                          </span>
                        ) : (
                          <span className="claim-mini-pill is-pending">待落词</span>
                        )}
                      </span>
                    </button>

                    {claims.length > 1 && (
                      <button
                        type="button"
                        className="secondary-btn compact-btn danger-text"
                        aria-label={`删除锚点卡 ${claim.stageLabel || idx + 1}`}
                        onClick={() => handleRemoveClaim(claim)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {/* Expanded Card Body */}
                  {isExpanded && (
                    <div className="claim-card-body">
                      {/* Stage + Perspective Row */}
                      <div className="claim-meta-row">
                        <div className="claim-stage-edit">
                          <label className="claim-sub-label" htmlFor={`stage-${claim.id}`}>
                            节点标签
                          </label>
                          <input
                            id={`stage-${claim.id}`}
                            className="field-input compact-input"
                            value={claim.stageLabel}
                            placeholder="如：起初 / 转折 / 核心"
                            onChange={(e) =>
                              updateClaim(claim.id, { stageLabel: e.target.value })
                            }
                          />
                        </div>

                        <div className="claim-role-group">
                          <span className="claim-sub-label">主体视角</span>
                          <div className="capsule-wrap">
                            {isAuthorFocusedGenre &&
                            !showCharacterRolesInPoetry &&
                            claim.holderRole === 'author' ? (
                              <>
                                <span className="emotion-capsule selected" style={{ cursor: 'default' }}>
                                  <Feather size={12} aria-hidden="true" />
                                  <span>作者/诗人</span>
                                </span>
                                <button
                                  type="button"
                                  className="secondary-btn compact-btn"
                                  onClick={() => setShowCharacterRolesInPoetry(true)}
                                >
                                  含人物视角？
                                </button>
                              </>
                            ) : (
                              ALL_HOLDER_ROLES.map((r) => (
                                <button
                                  key={r}
                                  type="button"
                                  className={`emotion-capsule ${claim.holderRole === r ? 'selected' : ''}`}
                                  aria-pressed={claim.holderRole === r}
                                  onClick={() => updateClaim(claim.id, { holderRole: r })}
                                >
                                  {r === 'character' || r === 'narrator-then' ? (
                                    <User size={12} aria-hidden="true" />
                                  ) : (
                                    <Feather size={12} aria-hidden="true" />
                                  )}
                                  <span>{HOLDER_ROLE_LABELS[r]}</span>
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Micro-step ①: Bind Textual Evidence First */}
                      <div className="claim-micro-step">
                        <div className="claim-micro-head">
                          <span className="claim-step-num">①</span>
                          <span className="claim-micro-title">先绑左屏原文铁证（有据才落词）</span>
                          <button
                            type="button"
                            className={`secondary-btn compact-btn ${isPickingThis ? 'active' : ''}`}
                            onClick={() =>
                              onStartPickEvidence(
                                claim.id,
                                claim.stageLabel || `锚点 ${idx + 1}`
                              )
                            }
                          >
                            <Link2 size={13} aria-hidden="true" />
                            <span>
                              {isPickingThis
                                ? '请点左屏段落（可先划句）…'
                                : claim.evidenceParaIndex
                                  ? '重选左屏铁证'
                                  : '去左屏绑定铁证'}
                            </span>
                          </button>
                        </div>
                        {claim.evidenceParaIndex ? (
                          <button
                            type="button"
                            className="evidence-quote-box"
                            onClick={() => onHighlightParas([claim.evidenceParaIndex!])}
                          >
                            <strong>第 {claim.evidenceParaIndex} 段铁证：</strong>“
                            {claim.evidenceQuote}”
                          </button>
                        ) : (
                          <div className="muted-note" style={{ marginTop: 4 }}>
                            先点右上角按钮，再点击左屏对应段落（支持先划选关键原句再点击）。
                          </div>
                        )}
                      </div>

                      {/* Micro-step ②: Anchor Target / Object */}
                      <div className="claim-micro-step">
                        <label className="claim-micro-head" htmlFor={`target-${claim.id}`}>
                          <span className="claim-step-num">②</span>
                          <span className="claim-micro-title">
                            锁定指向对象与具体特质（防悬空贴标签）
                          </span>
                        </label>
                        <input
                          id={`target-${claim.id}`}
                          className="field-input"
                          placeholder="对谁 / 对什么特质？（例：因常见而被忽略的白鹭寻常之美 / 艰难爬月台买橘的父亲）"
                          value={claim.target}
                          onChange={(e) => updateClaim(claim.id, { target: e.target.value })}
                        />
                      </div>

                      {/* Micro-step ③: Pick 1 Umbrella for THIS Card */}
                      <div className="claim-micro-step">
                        <div className="claim-micro-head">
                          <span className="claim-step-num">③</span>
                          <span className="claim-micro-title">
                            为本卡选 1 把方向大伞（3 秒缩小选词范围）
                          </span>
                        </div>
                        <div className="umbrella-compact-grid">
                          {emotions.map((u) => {
                            const isPicked = claim.umbrellaId === u.id;
                            return (
                              <button
                                key={u.id}
                                type="button"
                                className={`umbrella-chip ${isPicked ? 'selected' : ''}`}
                                aria-pressed={isPicked}
                                onClick={() => handleSelectUmbrella(claim, u)}
                              >
                                <span className="umbrella-chip-name">{u.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Micro-step ④: Intensity Ladder + L2 Blind Guess + Plain Word Allowlist */}
                      <div className="claim-micro-step">
                        <div className="claim-micro-head">
                          <span className="claim-step-num">④</span>
                          <span className="claim-micro-title">
                            按强度阶梯精准落词（允许朴素词锚定直用或自拟词）
                          </span>
                          {selectedUmbrella && l2Revealed && (
                            <button
                              type="button"
                              className="secondary-btn compact-btn"
                              onClick={() =>
                                setShowAllRolesByClaim((prev) => ({
                                  ...prev,
                                  [claim.id]: !showAllRoles,
                                }))
                              }
                            >
                              {showAllRoles ? '仅看当前视角词' : '显示全部视角词'}
                            </button>
                          )}
                        </div>

                        {/* L2 Blind-Guess Gate per Card */}
                        {scaffoldLevel === 'L2' && !l2Revealed ? (
                          <div className="l2-blind-box">
                            <div className="muted-note" style={{ marginBottom: 6 }}>
                              L2 半脱拐：结合上方铁证，先自己写出 1 个最贴切的词（朴素词或书面词皆可），再决定是否展开阶梯核对：
                            </div>
                            <div className="inline-input-row">
                              <input
                                className="field-input"
                                placeholder="例：心疼、愧疚自责、珍视、喜爱……"
                                value={customWordByClaim[claim.id] ?? ''}
                                onChange={(e) =>
                                  setCustomWordByClaim((prev) => ({
                                    ...prev,
                                    [claim.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                  if (e.key === 'Enter') {
                                    handleApplyCustomWord(claim, customWordByClaim[claim.id] ?? '');
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className="primary-btn compact-btn"
                                disabled={!(customWordByClaim[claim.id] ?? '').trim()}
                                onClick={() =>
                                  handleApplyCustomWord(claim, customWordByClaim[claim.id] ?? '')
                                }
                              >
                                直接采纳
                              </button>
                              <button
                                type="button"
                                className="secondary-btn compact-btn"
                                onClick={() =>
                                  setL2RevealedByClaim((prev) => ({ ...prev, [claim.id]: true }))
                                }
                              >
                                展开阶梯核对
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {selectedUmbrella ? (
                              <div className="ladder-panel">
                                {([1, 2, 3] as const).map((lvl) => {
                                  const tierItems = filteredSubEmotions.filter(
                                    (s) => s.intensity === lvl
                                  );
                                  if (tierItems.length === 0) return null;
                                  return (
                                    <div key={lvl} className="ladder-row">
                                      <span className="ladder-tier-tag" title={`程度：${INTENSITY_LABELS[lvl].label}`}>
                                        {INTENSITY_LABELS[lvl].label} {INTENSITY_LABELS[lvl].dots}
                                      </span>
                                      <div className="capsule-wrap">
                                        {tierItems.map((s) => {
                                          const isChosen = claim.word === s.word;
                                          const cat = s.category ?? 'emotion';
                                          return (
                                            <button
                                              key={s.word}
                                              type="button"
                                              className={`emotion-capsule ${isChosen ? 'selected' : ''}`}
                                              aria-pressed={isChosen}
                                              onClick={() =>
                                                handlePickDictWord(claim, selectedUmbrella.id, s)
                                              }
                                            >
                                              <span>{s.word}</span>
                                              <span className={`cat-mini-tag cat-${cat}`}>
                                                {CATEGORY_LABELS[cat]}
                                              </span>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  );
                                })}

                                {/* Inline Touch-Friendly Scene & Contrast Inspector */}
                                {activeDictItem && (
                                  <div className="inline-contrast-box" role="status">
                                    <div>
                                      <strong>「{activeDictItem.word}」场景释义：</strong>
                                      {activeDictItem.kidScene}
                                    </div>
                                    {activeDictItem.contrastNote && (
                                      <div className="contrast-note-line">
                                        <Info size={13} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                                        <span>
                                          <strong>易混辨析：</strong>
                                          {activeDictItem.contrastNote}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* Plain-Word Quick Bar (Allowlist Strategy) */}
                                {selectedUmbrella.plainWords &&
                                  selectedUmbrella.plainWords.length > 0 && (
                                    <div className="plain-word-bar">
                                      <span className="plain-word-label">
                                        朴素词直用（有铁证+对象即放行）：
                                      </span>
                                      <div className="capsule-wrap">
                                        {selectedUmbrella.plainWords.map((pw) => {
                                          const isChosen = claim.word === pw;
                                          return (
                                            <button
                                              key={pw}
                                              type="button"
                                              className={`plain-word-chip ${isChosen ? 'selected' : ''}`}
                                              aria-pressed={isChosen}
                                              onClick={() =>
                                                handlePickPlainWord(claim, selectedUmbrella.id, pw)
                                              }
                                            >
                                              {pw}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                              </div>
                            ) : (
                              <div className="muted-note" style={{ marginTop: 4 }}>
                                请先在上方第 ③ 步点选 1 把方向大伞，即可展开 3–6 个精准强度阶梯词；也可直接在下方输入自拟词。
                              </div>
                            )}

                            {/* Custom / Plain Word Direct Entry */}
                            <div className="inline-input-row" style={{ marginTop: 8 }}>
                              <input
                                className="field-input compact-input"
                                placeholder="也可直接输入朴素词或自拟精准词（如：喜爱、心酸、敬意）……"
                                value={customWordByClaim[claim.id] ?? ''}
                                onChange={(e) =>
                                  setCustomWordByClaim((prev) => ({
                                    ...prev,
                                    [claim.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                  if (e.key === 'Enter') {
                                    handleApplyCustomWord(claim, customWordByClaim[claim.id] ?? '');
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className="secondary-btn compact-btn"
                                disabled={!(customWordByClaim[claim.id] ?? '').trim()}
                                onClick={() =>
                                  handleApplyCustomWord(claim, customWordByClaim[claim.id] ?? '')
                                }
                              >
                                采纳此词
                              </button>
                            </div>

                            {/* Plain-Word Allowlist Confirmation & Optional Upgrade Suggestions */}
                            {isPlainChosen && (
                              <div
                                className={`plain-allow-banner ${plainAnchoredReady ? 'is-ready' : ''}`}
                                role="status"
                              >
                                {plainAnchoredReady ? (
                                  <div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                      <Check size={14} aria-hidden="true" />
                                      <strong>
                                        朴素词「{claim.word}」已锚定原文铁证与具体对象，完全合规可用！
                                      </strong>
                                    </div>
                                    {upgradeSuggestions.length > 0 && (
                                      <div className="plain-upgrade-row">
                                        <span className="muted-note">
                                          <Sparkles size={12} aria-hidden="true" /> 若想更有层次，可按需任选进阶词（不强制）：
                                        </span>
                                        {upgradeSuggestions.map((sug) => (
                                          <button
                                            key={sug.word}
                                            type="button"
                                            className="secondary-btn compact-btn"
                                            onClick={() =>
                                              handlePickDictWord(
                                                claim,
                                                selectedUmbrella!.id,
                                                sug
                                              )
                                            }
                                          >
                                            换为「{sug.word}」
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div>
                                    <strong>朴素词「{claim.word}」本身完全可用</strong>
                                    ——只要补齐上方的
                                    {!claim.evidenceParaIndex ? '「① 原文铁证」' : ''}
                                    {!claim.evidenceParaIndex && !claim.target.trim() ? '与' : ''}
                                    {!claim.target.trim() ? '「② 指向对象」' : ''}
                                    ，就能告别空洞套话！
                                  </div>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Gentle Anti-Stacking Diagnostics */}
          {sameUmbrellaSingleFocusWarning && (
            <div className="gentle-nudge-bar" role="status">
              💡 <strong>单核深掘提示</strong>：当前两张卡在同一把大伞下，确认它们不是近义重复哦——单核题往往把 1 个精准词写透对象与铁证就够了！
            </div>
          )}
          {sameUmbrellaCoexistWarning && (
            <div className="gentle-nudge-bar" role="status">
              💡 <strong>共时交织提示</strong>：共时交织通常呈现不同方向或效价的张力（如乡愁 vs 昂扬），检查一下两张卡是否属于不同维度？
            </div>
          )}
        </div>
      )}

      {/* 4c. Auto-Synthesized Emotion Anchor Sentence */}
      {(readyClaims.length > 0 || session.step4CompositeDraft.trim().length > 0) && (
        <div className="step-sub-section">
          <div className="anchor-list-head" style={{ marginBottom: 6 }}>
            <label className="field-label" htmlFor="step4-anchor-draft" style={{ marginBottom: 0 }}>
              第三步 · 全文情感锚定句（自动拼装，将同步带入下半场真题区作参考）
            </label>
            <button
              type="button"
              className="secondary-btn compact-btn"
              onClick={() => {
                const synthesized = synthesizeStep4Anchor(session.step4Pattern, session.step4Claims);
                if (
                  session.step4AnchorEdited &&
                  session.step4CompositeDraft.trim() &&
                  session.step4CompositeDraft.trim() !== synthesized.trim() &&
                  !window.confirm('当前情感锚定句已手动修改，确定按锚点卡重新生成并覆盖吗？')
                ) {
                  return;
                }
                onUpdateSession((prev) => ({
                  ...prev,
                  step4AnchorEdited: false,
                  step4CompositeDraft: synthesizeStep4Anchor(prev.step4Pattern, prev.step4Claims),
                }));
              }}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>按锚点卡重新生成</span>
            </button>
          </div>
          <textarea
            id="step4-anchor-draft"
            className="field-textarea"
            rows={2}
            placeholder="系统已根据你的格局与锚点卡自动拼出情感锚定句，你也可以按自己的语感微调……"
            value={session.step4CompositeDraft}
            onChange={(e) =>
              onUpdateSession((prev) => ({
                ...prev,
                step4AnchorEdited: true,
                step4CompositeDraft: e.target.value,
              }))
            }
          />
        </div>
      )}

      {/* Unlock Step 5 Footer */}
      <div className="step-footer-row" style={{ marginTop: 14 }}>
        <span className="muted-note">
          {readyClaims.length === 0
            ? '先选定情感格局并完成至少 1 张锚点卡落词即可解锁第 5 步'
            : unboundReadyCount > 0
              ? `提示：还有 ${unboundReadyCount} 张锚点卡未绑定左屏原文铁证（建议绑证后再进第 5 步）`
              : needsSecondLayerNudge
                ? `提示：当前为「${PATTERN_META[pattern!].name}」，建议补齐第 2 层节点/对比，也可先进入第 5 步`
                : '已完成格局判定与原文铁证锚定 ✓'}
        </span>
        <button
          type="button"
          className="primary-btn"
          disabled={readyClaims.length === 0}
          onClick={onUnlockNext}
        >
          解锁第 5 步（抠词放大镜）
        </button>
      </div>
    </div>
  );
};
