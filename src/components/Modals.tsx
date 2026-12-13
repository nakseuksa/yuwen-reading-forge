import React, { useEffect, useId, useRef, useState } from 'react';
import { X, Plus, Sparkles, Trash2, Check, AlertTriangle } from 'lucide-react';
import type {
  ArchetypeItem,
  EmotionUmbrella,
  GenreLight,
  PassagePack,
  SessionRecord,
  StepTag,
  ThemeConfig,
} from '../types';
import type { ConfigPatch } from '../App';
import { api, errorMessage } from '../utils/api';
import {
  EMOTION_PATTERNS,
  PATTERN_META,
  WORD_LENSES,
  WORD_LENS_META,
  cleanIdChars,
  defaultGenreLabel,
  getUrlOrigin,
  ownGet,
  validateAiBaseUrl,
} from '../utils/schema';

const newCustomThemeId = () => `custom-${Date.now().toString(36)}`;
/** <input type="color"> only accepts #rrggbb. */
function toColorInputValue(value: string): string {
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  const short = v.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  return '#000000';
}

/* ================= SHARED NATIVE <dialog> SHELL ================= */
interface ModalDialogProps {
  title: string;
  compact?: boolean;
  confirmBeforeClose?: () => boolean;
  onClose: () => void;
  children: React.ReactNode;
}

const ModalDialog: React.FC<ModalDialogProps> = ({
  title,
  compact,
  confirmBeforeClose,
  onClose,
  children,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const confirmRef = useRef(confirmBeforeClose);
  confirmRef.current = confirmBeforeClose;
  const hasGuard = Boolean(confirmBeforeClose);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const prevActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }

    const handleCancel = (e: Event) => {
      if (confirmRef.current && !confirmRef.current()) {
        e.preventDefault();
      }
    };

    const handleClose = () => {
      // Ignore stale queued 'close' events fired after React StrictMode re-opens the same <dialog>.
      if (!dialog.open) onCloseRef.current();
    };
    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);

    // Handle light-dismiss on backdrop click consistently across browsers and with dirty-form guards.
    const supportsClosedBy =
      typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
    const usePointerBackdropDismiss = !supportsClosedBy || hasGuard;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        if (confirmRef.current && !confirmRef.current()) {
          pressedOutside = false;
          return;
        }
        if (typeof dialog.close === 'function') dialog.close();
        else onCloseRef.current();
      }
      pressedOutside = false;
    };

    if (usePointerBackdropDismiss) {
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
      if (usePointerBackdropDismiss) {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      }
      if (dialog.open && typeof dialog.close === 'function') {
        dialog.close();
      }
      if (
        prevActive &&
        prevActive.isConnected &&
        (document.activeElement === document.body || !document.activeElement)
      ) {
        prevActive.focus();
      }
    };
  }, [hasGuard]);

  const requestClose = () => {
    if (confirmRef.current && !confirmRef.current()) return;
    const dialog = dialogRef.current;
    if (dialog && dialog.open && typeof dialog.close === 'function') {
      dialog.close();
    } else {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={`modal-dialog ${compact ? 'modal-compact' : ''}`}
      aria-labelledby={titleId}
      {...({ closedby: hasGuard ? 'closerequest' : 'any' } as Record<string, string>)}
    >
      <div className="modal-header">
        <h1 id={titleId} className="modal-title">
          {title}
        </h1>
        <button
          type="button"
          className="icon-top-btn"
          onClick={requestClose}
          aria-label="关闭窗口"
          title="关闭窗口"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
};

/* ================= 1. LIBRARY & IMPORT MODAL ================= */
interface LibraryModalProps {
  passages: PassagePack[];
  sessions: SessionRecord[];
  activePassageId: string;
  onSelectPassage: (id: string) => void;
  onPassageAdded: (pack: PassagePack) => void;
  onPassageDeleteStart?: (id: string) => void;
  onPassageDeleteFailed?: (id: string) => void;
  onPassageDeleted: (id: string) => void;
  onNotify?: (text: string, kind?: 'error' | 'info') => void;
  onClose: () => void;
}

export const LibraryModal: React.FC<LibraryModalProps> = ({
  passages,
  sessions,
  activePassageId,
  onSelectPassage,
  onPassageAdded,
  onPassageDeleteStart,
  onPassageDeleteFailed,
  onPassageDeleted,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<'list' | 'ai-import' | 'json-import'>('list');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [gradeLevel, setGradeLevel] = useState<PassagePack['gradeLevel']>('6年级');
  const [genreLight, setGenreLight] = useState<GenreLight>('green-prose');
  const [rawText, setRawText] = useState('');
  const [rawQuestions, setRawQuestions] = useState('');
  const [jsonInput, setJsonInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [deletingIds, setDeletingIds] = useState<Set<string>>(() => new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hasUnsavedImportDraft = Boolean(
    title.trim() || author.trim() || rawText.trim() || rawQuestions.trim() || jsonInput.trim()
  );

  const confirmCloseLibrary = () => {
    if (loading) {
      return window.confirm('正在处理导题请求，关闭窗口后请求会在后台继续并弹出结果通知。确定关闭吗？');
    }
    if (hasUnsavedImportDraft) {
      return window.confirm('当前填写的导题内容尚未入库，关闭窗口将清空已输入文本。确定关闭吗？');
    }
    return true;
  };

  const finishImport = (saved: PassagePack, requestedId?: string) => {
    onPassageAdded(saved);
    if (!mountedRef.current) {
      const renameNote =
        requestedId && requestedId !== saved.id ? `（ID 已另存为 ${saved.id}）` : '';
      onNotify?.(`新篇《${saved.title}》已导入题库${renameNote}，可在「题库书架」中打开`, 'info');
      return;
    }
    onSelectPassage(saved.id);
    if (requestedId && requestedId !== saved.id) {
      window.alert(`题包 ID「${requestedId}」已存在或不合法，已另存为「${saved.id}」，原有题包未被覆盖。`);
    }
    onClose();
  };

  const handleDelete = async (p: PassagePack) => {
    if (deletingIds.has(p.id)) return;
    if (!window.confirm(`确定删除《${p.title}》吗？该篇的学习进度也会一并删除，且不可恢复。`)) return;
    setDeletingIds((prev) => new Set(prev).add(p.id));
    setError('');
    onPassageDeleteStart?.(p.id);
    try {
      await api.deletePassage(p.id);
      onPassageDeleted(p.id);
    } catch (err) {
      onPassageDeleteFailed?.(p.id);
      const msg = `删除《${p.title}》失败：${errorMessage(err)}`;
      if (mountedRef.current) setError(msg);
      else onNotify?.(msg, 'error');
    } finally {
      if (mountedRef.current) {
        setDeletingIds((prev) => {
          const next = new Set(prev);
          next.delete(p.id);
          return next;
        });
      }
    }
  };

  const handleAiImport = async () => {
    if (!rawText.trim()) {
      setError('请先粘贴阅读原文');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const created = await api.aiParsePassage({
        title,
        author,
        gradeLevel,
        genreLight,
        rawText,
        rawQuestions,
      });
      finishImport(created);
    } catch (err) {
      const msg = errorMessage(err);
      if (mountedRef.current) setError(msg);
      else onNotify?.(`AI 导题失败：${msg}`, 'error');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  const handleJsonImport = async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonInput);
    } catch {
      setError('JSON 格式解析失败，请检查括号与引号');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const saved = await api.savePassage(parsed);
      const requestedId =
        typeof parsed === 'object' && parsed !== null && typeof (parsed as { id?: unknown }).id === 'string'
          ? (parsed as { id: string }).id
          : undefined;
      finishImport(saved, requestedId);
    } catch (err) {
      const msg = errorMessage(err);
      if (mountedRef.current) setError(msg);
      else onNotify?.(`JSON 题包导入失败：${msg}`, 'error');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  const handleQuickPlainCreate = async () => {
    if (!title.trim() || !rawText.trim()) {
      setError('请至少填写标题和阅读原文');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const qLines = rawQuestions
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      const pack: PassagePack = {
        id: `manual-${Date.now()}`,
        title: title.trim(),
        author: author.trim() || '佚名',
        gradeLevel,
        genreLight,
        genreLabel: defaultGenreLabel(genreLight),
        paragraphs: lines.map((text, idx) => ({ index: idx + 1, text })),
        parentGuide: {
          step1Facts: ['请亲子共读梳理客观事件切片'],
          pitfallAlert: '注意严格依据原文事实，不主观脑补',
          step2ArchetypeIds: [],
          step2ExperienceNote: '',
          step3UmbrellaIds: [],
          step4SubEmotions: [],
          step5KeyWords: [],
          socraticPrompts: [
            '先用法庭取证原则说说原文实际发生了哪几件事？',
            '普通人什么时候也会有同款人生滋味？对应哪张母题卡？',
            '先判断这篇文章的情感格局（单核深掘 / 历时演变 / 共时交织 / 双层反差），再按原文铁证填清「对象 + 精准定性词」！',
            '用找词 4 路标挑出最发光的词/虚词/细节，过一遍“换/删/问”试金石，再选五维机制与外壳！',
          ],
        },
        questions: (qLines.length > 0 ? qLines : ['请结合全文赏析关键句段并分析作者情感。']).map(
          (stem, idx) => ({
            id: `mq-${idx + 1}`,
            type: 'appreciation',
            score: 4,
            stem,
            targetParaIndices: [],
            formulaHint: '①手法/角度外壳 + ②事实还原(Step1) + ③选词深意(Step5) + ④对象与精准情感锚定(Step4+Step2)',
            rubricPoints: [
              { id: 'r1', stepTag: 'shell', score: 1, criterionHint: '点明修辞/描写角度或结构位置（外壳保底）' },
              { id: 'r2', stepTag: 'step1', score: 1, criterionHint: '准确概括表层事实画面（无漏点无脑补）' },
              { id: 'r3', stepTag: 'step5', score: 1, criterionHint: '分析具体选词的力度、联想或反差深意（忌空写生动形象）' },
              { id: 'r4', stepTag: 'step4', score: 1, criterionHint: '结合指向对象与原文铁证，精准写出对应情感/态度或层次变化' },
            ],
            modelAnswer: '（手动快速建题模式：可结合课堂参考答案对照上方四段式采分点复盘）',
            modelAnswerBreakdown: [],
          })
        ),
      };
      const saved = await api.savePassage(pack);
      finishImport(saved);
    } catch (err) {
      const msg = errorMessage(err);
      if (mountedRef.current) setError(msg);
      else onNotify?.(`离线建题失败：${msg}`, 'error');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  const switchTab = (next: typeof tab) => {
    setTab(next);
    setError('');
  };

  return (
    <ModalDialog
      title="阅读题库书架与导题台"
      confirmBeforeClose={loading || hasUnsavedImportDraft ? confirmCloseLibrary : undefined}
      onClose={onClose}
    >
      <div className="seg-group seg-group-light" role="tablist" aria-label="题库操作切换" style={{ justifySelf: 'start' }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'list'}
          className={`seg-btn ${tab === 'list' ? 'active' : ''}`}
          onClick={() => switchTab('list')}
        >
          <span className="tnum">已存篇目 ({passages.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'ai-import'}
          className={`seg-btn ${tab === 'ai-import' ? 'active' : ''}`}
          onClick={() => switchTab('ai-import')}
        >
          <Plus size={14} aria-hidden="true" />
          <span>纯文本建题（AI / 离线）</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'json-import'}
          className={`seg-btn ${tab === 'json-import' ? 'active' : ''}`}
          onClick={() => switchTab('json-import')}
        >
          标准 JSON 题包
        </button>
      </div>

      {tab === 'list' && (
        <div style={{ display: 'grid', gap: 12 }}>
          {error && (
            <div className="error-note" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <div className="catalog-list">
            {passages.map((p) => {
              const sess = sessions.find((s) => s.passageId === p.id);
              const upgradedCount = sess
                ? Object.values(sess.questionAttempts).filter((a) => a.upgradeCompleted).length
                : 0;
              const isCurrent = p.id === activePassageId;
              const isDeleting = deletingIds.has(p.id);
              return (
                <div
                  key={p.id}
                  className={`catalog-row ${isCurrent ? 'is-active' : ''}`}
                  style={isDeleting ? { opacity: 0.55, pointerEvents: 'none' } : undefined}
                  onClick={() => {
                    if (isDeleting) return;
                    onSelectPassage(p.id);
                    onClose();
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className="catalog-title">《{p.title}》</div>
                    <div className="catalog-meta">
                      {p.author || '佚名'} · {p.gradeLevel} · {p.genreLabel} · 共 {p.questions.length} 题（已升格 {upgradedCount} 题）
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <button
                      type="button"
                      className={isCurrent ? 'secondary-btn' : 'primary-btn'}
                      disabled={isDeleting}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isDeleting) return;
                        onSelectPassage(p.id);
                        onClose();
                      }}
                    >
                      {isCurrent && <Check size={14} aria-hidden="true" />}
                      <span>{isDeleting ? '删除中…' : isCurrent ? '当前正在精练' : '进入精练'}</span>
                    </button>
                    {!p.isSeed && (
                      <button
                        type="button"
                        className="secondary-btn danger-text"
                        disabled={isDeleting}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(p);
                        }}
                        title="删除此篇目"
                        aria-label={`删除《${p.title}》`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="muted-note" style={{ margin: 0 }}>
            提示：可直接按项目根目录 <code>PROMPT_SPEC.md</code> 将题包写入 <code>data/passages/</code>，重新打开书架即自动扫描载入，无需刷新页面。
          </p>
        </div>
      )}

      {tab === 'ai-import' && (
        <div style={{ display: 'grid', gap: 12 }}>
          <div className="import-meta-grid">
            <input
              className="field-input"
              placeholder="文章标题（必填）"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <input
              className="field-input"
              placeholder="作者（选填）"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
            />
            <select
              className="field-input"
              value={gradeLevel}
              onChange={(e) => setGradeLevel(e.target.value as PassagePack['gradeLevel'])}
              aria-label="适用年级"
            >
              <option value="6年级">6年级</option>
              <option value="7年级">7年级</option>
              <option value="8年级">8年级</option>
              <option value="9年级">9年级</option>
            </select>
            <select
              className="field-input"
              value={genreLight}
              onChange={(e) => setGenreLight(e.target.value as GenreLight)}
              aria-label="文体红绿灯"
            >
              <option value="green-prose">绿灯 · 现代文文学类</option>
              <option value="green-poetry">绿灯 · 古诗词鉴赏</option>
              <option value="yellow-classical">黄灯 · 文言文（先译后调）</option>
              <option value="red-nonliterary">红灯 · 说明/议论/非连</option>
            </select>
          </div>

          <textarea
            className="field-textarea"
            rows={7}
            placeholder="在此粘贴阅读原文纯文本（每段换一行）……"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
          />

          <textarea
            className="field-textarea"
            rows={3}
            placeholder="在此粘贴随文主观题题干（每行一题；若使用 AI 拆解且留空，将自动命制 2 道核心题）……"
            value={rawQuestions}
            onChange={(e) => setRawQuestions(e.target.value)}
          />

          {error && (
            <div className="error-note" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="primary-btn" disabled={loading} onClick={handleAiImport}>
              <Sparkles size={14} aria-hidden="true" />
              <span>{loading ? '正在生成五步导学题包…' : '调用在线 AI 生成完整五步题包'}</span>
            </button>
            <button type="button" className="secondary-btn" disabled={loading} onClick={handleQuickPlainCreate}>
              离线快速直建（无需 API Key）
            </button>
          </div>
        </div>
      )}

      {tab === 'json-import' && (
        <div style={{ display: 'grid', gap: 12 }}>
          <textarea
            className="field-textarea"
            rows={11}
            placeholder="粘贴符合 PassagePack 协议的完整 JSON 内容……"
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
          />
          {error && (
            <div className="error-note" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <div>
            <button type="button" className="primary-btn" disabled={loading} onClick={handleJsonImport}>
              保存题包入库并开始精练
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
};

/* ================= 2. ANALYTICS & ERROR BOOK MODAL ================= */
interface AnalyticsModalProps {
  passages: PassagePack[];
  sessions: SessionRecord[];
  archetypes: ArchetypeItem[];
  emotions: EmotionUmbrella[];
  onJumpToPassage: (passageId: string) => void;
  onClose: () => void;
}

const STEP_TAG_NAMES: Record<StepTag, string> = {
  shell: '手法/结构保底外壳',
  step1: '第1步 · 客观事实还原',
  step2: '第2步 · 人生境遇母题',
  step4: '第4步 · 情感格局与精准锚定',
  step5: '第5步 · 选词深意抠析',
};

export const AnalyticsModal: React.FC<AnalyticsModalProps> = ({
  passages,
  sessions,
  archetypes,
  onJumpToPassage,
  onClose,
}) => {
  const tagTotals: Record<StepTag, { total: number; hit: number }> = {
    shell: { total: 0, hit: 0 },
    step1: { total: 0, hit: 0 },
    step2: { total: 0, hit: 0 },
    step4: { total: 0, hit: 0 },
    step5: { total: 0, hit: 0 },
  };

  const validArchetypeIds = new Set(archetypes.map((a) => a.id));
  const practicedArchetypes = new Set<string>();
  const practicedPatterns = new Set<string>();
  const practicedLenses = new Set<string>();
  const collectedWords = new Set<string>();
  let totalClaimsWithWord = 0;
  let groundedClaimsCount = 0;
  const reviewItems: { passage: PassagePack; questionStem: string }[] = [];
  let completedUpgradeTotal = 0;

  for (const sess of sessions) {
    const p = passages.find((x) => x.id === sess.passageId);
    if (!p) continue;

    for (const id of sess.step2SelectedIds) {
      if (validArchetypeIds.has(id)) practicedArchetypes.add(id);
    }
    if (sess.step4Pattern && sess.step4Claims.some((c) => c.word.trim())) {
      practicedPatterns.add(sess.step4Pattern);
    }
    for (const probe of sess.step5Probes) {
      if (probe.note.trim()) practicedLenses.add(probe.lens);
    }
    for (const claim of sess.step4Claims) {
      if (!claim.word.trim()) continue;
      collectedWords.add(claim.word.trim());
      totalClaimsWithWord += 1;
      if (claim.evidenceParaIndex && claim.evidenceParaIndex > 0) {
        groundedClaimsCount += 1;
      }
    }

    for (const q of p.questions) {
      const att = ownGet(sess.questionAttempts, q.id);
      if (!att) continue;
      if (att.upgradeCompleted) completedUpgradeTotal += 1;
      if (att.needsReviewFlag) {
        reviewItems.push({ passage: p, questionStem: q.stem });
      }
      if (att.initialSubmitted) {
        for (const rp of q.rubricPoints) {
          const bucket = tagTotals[rp.stepTag];
          if (!bucket) continue;
          bucket.total += 1;
          if (att.hitRubricIds.includes(rp.id)) {
            bucket.hit += 1;
          }
        }
      }
    }
  }

  const evidenceBindRate =
    totalClaimsWithWord > 0 ? Math.round((groundedClaimsCount / totalClaimsWithWord) * 100) : 0;

  return (
    <ModalDialog title="6–9 年级阅读成长档案库" onClose={onClose}>
      {/* Compact Overview Metrics */}
      <div className="analytics-summary-grid">
        <div className="analytics-kpi">
          <div className="analytics-kpi-val">{completedUpgradeTotal}</div>
          <div className="analytics-kpi-label">完成二次升格题数</div>
        </div>
        <div className="analytics-kpi">
          <div className="analytics-kpi-val">
            {practicedArchetypes.size} / {archetypes.length}
          </div>
          <div className="analytics-kpi-label">人生母题点亮进度</div>
        </div>
        <div className="analytics-kpi">
          <div className="analytics-kpi-val">
            {totalClaimsWithWord > 0 ? `${evidenceBindRate}%` : '—'}
          </div>
          <div className="analytics-kpi-label">情感锚点铁证绑定率</div>
        </div>
        <div className="analytics-kpi">
          <div className="analytics-kpi-val">{reviewItems.length}</div>
          <div className="analytics-kpi-label">待回炉错题</div>
        </div>
      </div>

      {/* Section 1: 5-Step Hit Rate Funnel */}
      <section>
        <h2 className="modal-section-heading">初答五步采分命中率诊断</h2>
        <div style={{ display: 'grid', gap: 11 }}>
          {(Object.keys(STEP_TAG_NAMES) as StepTag[]).map((tag) => {
            const stat = tagTotals[tag];
            const pct = stat.total > 0 ? Math.round((stat.hit / stat.total) * 100) : 0;
            return (
              <div key={tag} style={{ fontSize: 'var(--text-sm)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong>{STEP_TAG_NAMES[tag]}</strong>
                  <span className="muted-note tnum">
                    {stat.total > 0 ? `${stat.hit}/${stat.total} 次命中 (${pct}%)` : '暂无已交初答数据'}
                  </span>
                </div>
                <div className="stat-bar-track">
                  <div className="stat-bar-fill" style={{ inlineSize: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: 9+6 Archetype Coverage Map */}
      <section className="step-sub-section" style={{ marginTop: 0 }}>
        <h2 className="modal-section-heading tnum">
          「9+6」人生境遇母题点亮地图（已点亮 {practicedArchetypes.size} / {archetypes.length}）
        </h2>
        <div className="capsule-wrap">
          {archetypes.map((a) => {
            const lit = practicedArchetypes.has(a.id);
            return (
              <span
                key={a.id}
                className={`archetype-map-item ${lit ? 'is-lit' : ''}`}
              >
                {lit ? '✨ ' : '○ '}
                {a.id} {a.title}
              </span>
            );
          })}
        </div>
      </section>

      {/* Section 3: Four Emotion Patterns + Five Word-Craft Lenses + Anchored Vocabulary */}
      <section className="step-sub-section" style={{ marginTop: 0 }}>
        <h2 className="modal-section-heading tnum">
          四大情感格局（{practicedPatterns.size}/{EMOTION_PATTERNS.length}）· 五维抠词机制（{practicedLenses.size}/{WORD_LENSES.length}）· 实战锚定词（{collectedWords.size} 词）
        </h2>
        <div className="capsule-wrap" style={{ marginBottom: 8 }}>
          {EMOTION_PATTERNS.map((pk) => {
            const lit = practicedPatterns.has(pk);
            return (
              <span key={pk} className={`archetype-map-item ${lit ? 'is-lit' : ''}`}>
                {lit ? '✨ ' : '○ '}
                {PATTERN_META[pk].name}
              </span>
            );
          })}
        </div>
        <div className="capsule-wrap" style={{ marginBottom: 10 }}>
          {WORD_LENSES.map((lk) => {
            const lit = practicedLenses.has(lk);
            return (
              <span key={lk} className={`archetype-map-item ${lit ? 'is-lit' : ''}`}>
                {lit ? '★ ' : '○ '}
                {WORD_LENS_META[lk].shortTitle}
              </span>
            );
          })}
        </div>
        {collectedWords.size === 0 ? (
          <p className="muted-note" style={{ margin: 0 }}>
            在第 4 步完成原文铁证绑定与精准落词后，常用情感/态度/意境词会自动沉淀在此。
          </p>
        ) : (
          <div className="capsule-wrap">
            {Array.from(collectedWords).map((w) => (
              <span key={w} className="mark-chip word">
                {w}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Section 4: Error Review Book */}
      <section className="step-sub-section" style={{ marginTop: 0 }}>
        <h2 className="modal-section-heading tnum">
          升格错题回炉本（共 {reviewItems.length} 题）
        </h2>
        {reviewItems.length === 0 ? (
          <p className="muted-note" style={{ margin: 0 }}>
            做题时点击题目右上角「加入回炉错题本」，周末即可在此集中遮答案重测。
          </p>
        ) : (
          <div className="basket-list">
            {reviewItems.map((item, i) => (
              <div key={i} className="basket-item">
                <div>
                  <strong>《{item.passage.title}》</strong>：{item.questionStem}
                </div>
                <button
                  type="button"
                  className="secondary-btn compact-btn"
                  onClick={() => {
                    onJumpToPassage(item.passage.id);
                    onClose();
                  }}
                >
                  跳转重练
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </ModalDialog>
  );
};

/* ================= 3. CUSTOM THEME STUDIO MODAL ================= */
interface ThemeStudioModalProps {
  themes: ThemeConfig[];
  activeTheme: ThemeConfig;
  onThemeSaved: (theme: ThemeConfig) => void;
  onThemeDeleted: (id: string) => void;
  onNotify?: (text: string, kind?: 'error' | 'info') => void;
  onClose: () => void;
}

export const ThemeStudioModal: React.FC<ThemeStudioModalProps> = ({
  themes,
  activeTheme,
  onThemeSaved,
  onThemeDeleted,
  onNotify,
  onClose,
}) => {
  const [draft, setDraft] = useState<ThemeConfig>(() =>
    activeTheme.isBuiltIn
      ? {
          ...activeTheme,
          id: newCustomThemeId(),
          name: `${activeTheme.name.split('（')[0]} · 自定义版`,
          isBuiltIn: false,
        }
      : { ...activeTheme }
  );
  // Tracks which custom theme is being edited in-place (null when creating/cloning a new theme).
  const [editingOriginalId, setEditingOriginalId] = useState<string | null>(() =>
    activeTheme.isBuiltIn ? null : activeTheme.id
  );
  const initialDraftSnapshotRef = useRef<string>(JSON.stringify(draft));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isDirty = JSON.stringify(draft) !== initialDraftSnapshotRef.current;

  const confirmCloseTheme = () => {
    if (saving) {
      return window.confirm('主题正在保存或删除中，确定关闭窗口吗？');
    }
    if (isDirty) {
      return window.confirm('自定义主题的修改尚未保存，关闭将丢失当前草稿。确定关闭吗？');
    }
    return true;
  };

  const updateColor = (key: keyof ThemeConfig['colors'], val: string) => {
    setDraft((prev) => ({
      ...prev,
      colors: { ...prev.colors, [key]: val },
    }));
  };

  const builtInIds = new Set(themes.filter((t) => t.isBuiltIn).map((t) => t.id.toLowerCase()));
  const customThemes = themes.filter((t) => !t.isBuiltIn);
  const draftId = draft.id.trim();
  const normalizedDraftId = cleanIdChars(draftId);
  const deletableTarget =
    (editingOriginalId
      ? themes.find((t) => t.id === editingOriginalId && !t.isBuiltIn)
      : themes.find((t) => t.id.toLowerCase() === normalizedDraftId.toLowerCase() && !t.isBuiltIn)) ?? null;

  const handleSave = async () => {
    if (!draft.name.trim() || !draftId) {
      setError('请填写主题名称和主题文件 ID');
      return;
    }
    if (!normalizedDraftId) {
      setError('主题文件 ID 需至少包含字母、数字或汉字');
      return;
    }
    if (builtInIds.has(normalizedDraftId.toLowerCase())) {
      setError(`「${normalizedDraftId}」是内置预设主题的 ID，不能覆盖，请换一个 ID`);
      return;
    }
    const existingCustom = themes.find(
      (t) => !t.isBuiltIn && t.id.toLowerCase() === normalizedDraftId.toLowerCase()
    );
    if (existingCustom && existingCustom.id !== editingOriginalId) {
      if (
        !window.confirm(
          `已存在 ID 为「${existingCustom.id}」的自定义主题「${existingCustom.name}」，继续保存将覆盖它，确定覆盖吗？`
        )
      ) {
        return;
      }
    }
    setSaving(true);
    setError('');
    try {
      const saved = await api.saveTheme({
        ...draft,
        id: normalizedDraftId,
        name: draft.name.trim(),
      });
      onThemeSaved(saved);
      if (mountedRef.current) {
        onClose();
      } else {
        onNotify?.(`自定义主题「${saved.name}」已保存并启用`, 'info');
      }
    } catch (err) {
      const msg = `保存主题失败：${errorMessage(err)}`;
      if (mountedRef.current) setError(msg);
      else onNotify?.(msg, 'error');
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deletableTarget) return;
    if (!window.confirm(`确定删除自定义主题「${deletableTarget.name}」吗？`)) return;
    setSaving(true);
    setError('');
    try {
      await api.deleteTheme(deletableTarget.id);
      onThemeDeleted(deletableTarget.id);
      if (mountedRef.current) {
        onClose();
      } else {
        onNotify?.(`已删除自定义主题「${deletableTarget.name}」`, 'info');
      }
    } catch (err) {
      const msg = `删除主题失败：${errorMessage(err)}`;
      if (mountedRef.current) setError(msg);
      else onNotify?.(msg, 'error');
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const colorFields: { key: keyof ThemeConfig['colors']; label: string }[] = [
    { key: 'appBg', label: '应用外框底色' },
    { key: 'topBarBg', label: '顶栏背景色' },
    { key: 'topBarText', label: '顶栏文字色' },
    { key: 'leftPaperBg', label: '左屏书页底色' },
    { key: 'leftPaperText', label: '左屏正文墨色' },
    { key: 'rightPanelBg', label: '右屏工作台底色' },
    { key: 'cardBg', label: '步骤卡片底色' },
    { key: 'cardBorder', label: '卡片描边色' },
    { key: 'textPrimary', label: '主文字色' },
    { key: 'textMuted', label: '次要文字色' },
    { key: 'accentPrimary', label: '主徽章强调色' },
    { key: 'accentGold', label: '描边鎏金辅色' },
    { key: 'markFact', label: '划词笔 · 事实线' },
    { key: 'markTurn', label: '划词笔 · 转折标' },
    { key: 'markWord', label: '划词笔 · 抠词高亮' },
  ];

  const badgeBg =
    draft.decorations.stepBadgeStyle === 'ink-stamp'
      ? draft.colors.accentGold
      : draft.colors.accentPrimary;

  return (
    <ModalDialog
      title="自定义主题工坊"
      confirmBeforeClose={saving || isDirty ? confirmCloseTheme : undefined}
      onClose={onClose}
    >
      {/* Live Mini Preview */}
      <div className="theme-live-preview" aria-label="主题实时预览">
        <div
          className="theme-preview-bar"
          style={{
            backgroundColor: draft.colors.topBarBg,
            color: draft.colors.topBarText,
            borderBottom: `1px solid ${draft.colors.accentGold}`,
          }}
        >
          <span>冥想盆书院 · {draft.name || '未命名主题'}</span>
          <span style={{ color: draft.colors.accentGold }}>实时效果预览</span>
        </div>
        <div className="theme-preview-split">
          <div
            className="theme-preview-paper"
            style={{
              backgroundColor: draft.colors.leftPaperBg,
              color: draft.colors.leftPaperText,
            }}
          >
            他用两手
            <span style={{ color: draft.colors.markWord, fontWeight: 700 }}>★攀</span>
            着上面，
            <span style={{ textDecoration: `underline solid ${draft.colors.markFact}` }}>
              两脚再向上缩
            </span>
            ；<span style={{ color: draft.colors.markTurn, fontWeight: 600 }}>△可是</span>
            爬上月台就不容易了。
          </div>
          <div className="theme-preview-work" style={{ backgroundColor: draft.colors.rightPanelBg }}>
            <div
              className="theme-preview-card"
              style={{
                backgroundColor: draft.colors.cardBg,
                borderColor: draft.colors.cardBorder,
                color: draft.colors.textPrimary,
              }}
            >
              <span
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: draft.decorations.stepBadgeStyle === 'ink-stamp' ? 6 : '50%',
                  backgroundColor: badgeBg,
                  color: '#fff',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                1
              </span>
              <div>
                <div style={{ fontWeight: 700 }}>第 1 步 · 事实取证还原</div>
                <div style={{ color: draft.colors.textMuted }}>只汇报摄像头拍到的客观事件</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Edit Existing Custom Theme vs Clone as New Theme */}
      {customThemes.length > 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="field-label" style={{ marginBottom: 0 }}>
            编辑已有自定义主题：
          </span>
          {customThemes.map((t) => (
            <button
              key={`edit-${t.id}`}
              type="button"
              className={`secondary-btn compact-btn ${editingOriginalId === t.id ? 'active' : ''}`}
              onClick={() => {
                const next = { ...t, isBuiltIn: false };
                setDraft(next);
                setEditingOriginalId(t.id);
                initialDraftSnapshotRef.current = JSON.stringify(next);
                setError('');
              }}
            >
              {t.name}
            </button>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="field-label" style={{ marginBottom: 0 }}>
          基于现有主题克隆新建：
        </span>
        {themes.map((t) => (
          <button
            key={t.id}
            type="button"
            className="secondary-btn compact-btn"
            onClick={() => {
              const next: ThemeConfig = {
                ...t,
                id: newCustomThemeId(),
                name: `${t.name.split('（')[0]} · 副本`,
                isBuiltIn: false,
              };
              setDraft(next);
              setEditingOriginalId(null);
              setError('');
            }}
          >
            {t.name}
          </button>
        ))}
      </div>

      <div className="two-col-fields">
        <div>
          <label className="field-label">自定义主题名称</label>
          <input
            className="field-input"
            value={draft.name}
            onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
          />
        </div>
        <div>
          <label className="field-label">主题文件 ID（英文/数字）</label>
          <input
            className="field-input"
            value={draft.id}
            onChange={(e) => setDraft((p) => ({ ...p, id: e.target.value }))}
          />
        </div>
      </div>

      <div className="color-swatch-grid">
        {colorFields.map((f) => (
          <label key={f.key} className="color-swatch-item">
            <span>{f.label}</span>
            <input
              type="color"
              value={toColorInputValue(draft.colors[f.key])}
              onChange={(e) => updateColor(f.key, e.target.value)}
            />
          </label>
        ))}
      </div>

      <div className="three-col-fields">
        <div>
          <label className="field-label">步骤徽章样式</label>
          <select
            className="field-input"
            value={draft.decorations.stepBadgeStyle}
            onChange={(e) =>
              setDraft((p) => ({
                ...p,
                decorations: {
                  ...p.decorations,
                  stepBadgeStyle: e.target.value as ThemeConfig['decorations']['stepBadgeStyle'],
                },
              }))
            }
          >
            <option value="wax-seal">火漆印章（魔法学院风）</option>
            <option value="ink-stamp">朱砂方印（中式书卷风）</option>
            <option value="modern-pill">极简圆章（现代清爽风）</option>
          </select>
        </div>

        <div>
          <label className="field-label">卡片边框装饰</label>
          <select
            className="field-input"
            value={draft.decorations.cornerStyle}
            onChange={(e) =>
              setDraft((p) => ({
                ...p,
                decorations: {
                  ...p.decorations,
                  cornerStyle: e.target.value as ThemeConfig['decorations']['cornerStyle'],
                },
              }))
            }
          >
            <option value="ornate-gold">复古双线鎏金框</option>
            <option value="classic-line">素雅单线书房框</option>
            <option value="minimal-round">现代圆角无框感</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 8 }}>
          <label className="check-row">
            <input
              type="checkbox"
              checked={draft.decorations.paperVignette}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  decorations: { ...p.decorations, paperVignette: e.target.checked },
                }))
              }
            />
            <span>开启书页柔光层次</span>
          </label>
        </div>
      </div>

      {error && (
        <div className="error-note" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="step-footer-row" style={{ marginTop: 4 }}>
        <div>
          {deletableTarget && (
            <button
              type="button"
              className="secondary-btn danger-text"
              disabled={saving}
              onClick={handleDelete}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>删除自定义主题「{deletableTarget.name}」</span>
            </button>
          )}
        </div>
        <button type="button" className="primary-btn" disabled={saving} onClick={handleSave}>
          保存并立即启用此主题
        </button>
      </div>
    </ModalDialog>
  );
};

/* ================= 4. AI SETTINGS MODAL ================= */
interface SettingsModalProps {
  config: AppConfigView;
  onSaveConfig: (next: ConfigPatch) => Promise<boolean>;
  onNotify?: (text: string, kind?: 'error' | 'info') => void;
  onClose: () => void;
}

type AppConfigView = { ai: { baseUrl?: string; model?: string; hasApiKey?: boolean } };

export const SettingsModal: React.FC<SettingsModalProps> = ({
  config,
  onSaveConfig,
  onNotify,
  onClose,
}) => {
  const initialBaseUrl = config.ai.baseUrl ?? '';
  const initialModel = config.ai.model ?? '';
  const [baseUrl, setBaseUrl] = useState(initialBaseUrl);
  const [apiKey, setApiKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [model, setModel] = useState(initialModel);
  const [savedTip, setSavedTip] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  const hasSavedKey = Boolean(config.ai.hasApiKey);
  const originChanged = getUrlOrigin(baseUrl) !== getUrlOrigin(config.ai.baseUrl ?? '');
  const willClearKeyOnOriginChange = hasSavedKey && originChanged && !apiKey.trim() && !clearKey;
  const isDirty =
    !savedTip &&
    (baseUrl.trim() !== initialBaseUrl.trim() ||
      model.trim() !== initialModel.trim() ||
      apiKey.trim() !== '' ||
      clearKey);

  const confirmCloseSettings = () => {
    if (saving) return window.confirm('配置正在保存中，确定关闭窗口吗？');
    if (isDirty) return window.confirm('接口配置尚未保存，关闭将丢失未保存的修改。确定关闭吗？');
    return true;
  };

  const handleSave = async () => {
    setError('');
    const trimmedBaseUrl = baseUrl.trim();
    if (trimmedBaseUrl) {
      const urlCheck = validateAiBaseUrl(trimmedBaseUrl);
      if (!urlCheck.ok) {
        setError(urlCheck.error);
        return;
      }
    }
    setSaving(true);
    const ai: ConfigPatch['ai'] = { baseUrl: trimmedBaseUrl, model: model.trim() };
    if (clearKey) ai.apiKey = '';
    else if (apiKey.trim()) ai.apiKey = apiKey.trim();
    const ok = await onSaveConfig({ ai });
    if (!mountedRef.current) {
      if (ok) onNotify?.('大模型接口配置已保存', 'info');
      return;
    }
    setSaving(false);
    if (!ok) {
      setError('保存失败，请检查配置或本地服务是否在运行');
      return;
    }
    setSavedTip(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (mountedRef.current) onClose();
    }, 600);
  };

  return (
    <ModalDialog
      title="在线大模型接口设置"
      compact
      confirmBeforeClose={saving || isDirty ? confirmCloseSettings : undefined}
      onClose={onClose}
    >
      <div className="guide-box" style={{ margin: 0 }}>
        <strong>双通道说明</strong>：不配置此项也可完整使用全部五步精练、采分检核与本地存档。配置后可在网页内一键拆解生文章并对初答做智能判点追问。
      </div>

      <div>
        <div className="field-label">常用兼容端快捷预设</div>
        <div className="capsule-wrap">
          <button
            type="button"
            className="secondary-btn compact-btn"
            onClick={() => {
              setBaseUrl('https://openrouter.ai/api/v1');
              setModel('deepseek/deepseek-chat');
            }}
          >
            OpenRouter 预设
          </button>
          <button
            type="button"
            className="secondary-btn compact-btn"
            onClick={() => {
              setBaseUrl('https://api.deepseek.com/v1');
              setModel('deepseek-chat');
            }}
          >
            DeepSeek 官方预设
          </button>
          <button
            type="button"
            className="secondary-btn compact-btn"
            onClick={() => {
              setBaseUrl('https://generativelanguage.googleapis.com/v1beta/openai');
              setModel('gemini-2.5-flash');
            }}
          >
            Gemini 兼容端预设
          </button>
        </div>
      </div>

      <div>
        <label className="field-label">OpenAI 兼容 Base URL</label>
        <input
          className="field-input"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
        />
      </div>

      <div>
        <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>API Key（仅保存在本地 data/config.json）</span>
          {hasSavedKey && !clearKey && !originChanged && (
            <span style={{ color: 'var(--success)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Check size={14} aria-hidden="true" />
              已配置
            </span>
          )}
        </label>
        <input
          className="field-input"
          type="password"
          autoComplete="new-password"
          placeholder={hasSavedKey && !originChanged ? '已保存（留空保持不变，输入新值可替换）' : 'sk-...'}
          value={apiKey}
          disabled={clearKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
        {willClearKeyOnOriginChange && (
          <div className="cliche-alert" style={{ marginTop: 8 }}>
            检测到接口地址已切换服务商，保存后将自动清空原 API Key，请重新填写新服务商密钥。
          </div>
        )}
        {hasSavedKey && (
          <label className="check-row" style={{ marginTop: 8 }}>
            <input
              type="checkbox"
              checked={clearKey}
              onChange={(e) => setClearKey(e.target.checked)}
            />
            <span>清除已保存的 API Key</span>
          </label>
        )}
      </div>

      <div>
        <label className="field-label">Model 模型名称</label>
        <input
          className="field-input"
          value={model}
          onChange={(e) => setModel(e.target.value)}
        />
      </div>

      {error && (
        <div className="error-note" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="step-footer-end" style={{ marginTop: 4 }}>
        <button type="button" className="primary-btn" disabled={saving || savedTip} onClick={handleSave}>
          {savedTip ? (
            <>
              <Check size={14} aria-hidden="true" />
              <span>已保存</span>
            </>
          ) : saving ? (
            '保存中…'
          ) : (
            '保存配置'
          )}
        </button>
      </div>
    </ModalDialog>
  );
};
