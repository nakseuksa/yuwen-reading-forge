import React, { useState } from 'react';
import { X, Plus, Sparkles, Trash2, Check } from 'lucide-react';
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
import { defaultGenreLabel, getUrlOrigin, ownGet, validateAiBaseUrl } from '../utils/schema';

const newCustomThemeId = () => `custom-${Date.now().toString(36)}`;
/** <input type="color"> only accepts #rrggbb. */
function toColorInputValue(value: string): string {
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  const short = v.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  return '#000000';
}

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
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const finishImport = (saved: PassagePack, requestedId?: string) => {
    onPassageAdded(saved);
    onSelectPassage(saved.id);
    if (requestedId && requestedId !== saved.id) {
      window.alert(`题包 ID「${requestedId}」已存在或不合法，已另存为「${saved.id}」，原有题包未被覆盖。`);
    }
    onClose();
  };

  const handleDelete = async (p: PassagePack) => {
    if (!window.confirm(`确定删除《${p.title}》吗？该篇的学习进度也会一并删除，且不可恢复。`)) return;
    setDeletingId(p.id);
    setError('');
    onPassageDeleteStart?.(p.id);
    try {
      await api.deletePassage(p.id);
      onPassageDeleted(p.id);
    } catch (err) {
      onPassageDeleteFailed?.(p.id);
      setError(`删除失败：${errorMessage(err)}`);
    } finally {
      setDeletingId(null);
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
      setError(errorMessage(err));
    } finally {
      setLoading(false);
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
      setError(errorMessage(err));
    } finally {
      setLoading(false);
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
            '翻开8把情绪大伞，拆出2-3个精准子情绪词并绑定左屏原句！',
            '挑出最传神的字词，试试换词对比或日常语境联想！',
          ],
        },
        questions: (qLines.length > 0 ? qLines : ['请结合全文赏析关键句段并分析作者情感。']).map(
          (stem, idx) => ({
            id: `mq-${idx + 1}`,
            type: 'appreciation',
            score: 4,
            stem,
            // No fixed paragraph: the "定位左屏" button is hidden for manually created questions.
            targetParaIndices: [],
            formulaHint: '①手法/角度外壳 + ②事实还原(Step1) + ③选词深意(Step5) + ④细腻子情绪与母题(Step4+Step2)',
            rubricPoints: [
              { id: 'r1', stepTag: 'shell', score: 1, criterionHint: '点明修辞/描写角度或结构位置（外壳保底）' },
              { id: 'r2', stepTag: 'step1', score: 1, criterionHint: '准确概括表层事实画面（无漏点无脑补）' },
              { id: 'r3', stepTag: 'step5', score: 1, criterionHint: '分析具体选词的力度、联想或反差深意（忌空写生动形象）' },
              { id: 'r4', stepTag: 'step4', score: 1, criterionHint: '精准写出高颗粒度子情绪及人生母题共鸣' },
            ],
            modelAnswer: '（手动快速建题模式：可结合课堂参考答案对照上方四段式采分点复盘）',
            modelAnswerBreakdown: [],
          })
        ),
      };
      const saved = await api.savePassage(pack);
      finishImport(saved);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const switchTab = (next: typeof tab) => {
    setTab(next);
    setError('');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <strong>📚 阅读题库书架与纯文本导题台</strong>
          <button className="icon-top-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <button
              className={tab === 'list' ? 'primary-btn' : 'secondary-btn'}
              onClick={() => switchTab('list')}
            >
              已存篇目 ({passages.length})
            </button>
            <button
              className={tab === 'ai-import' ? 'primary-btn' : 'secondary-btn'}
              onClick={() => switchTab('ai-import')}
            >
              <Plus size={14} /> 粘贴纯文本建题（支持 AI 拆解 / 离线直建）
            </button>
            <button
              className={tab === 'json-import' ? 'primary-btn' : 'secondary-btn'}
              onClick={() => switchTab('json-import')}
            >
              粘贴标准 JSON 题包
            </button>
          </div>

          {tab === 'list' && (
            <div style={{ display: 'grid', gap: 10 }}>
              {error && <div style={{ color: '#B91C1C', fontSize: 12.5 }}>⚠️ {error}</div>}
              {passages.map((p) => {
                const sess = sessions.find((s) => s.passageId === p.id);
                const upgradedCount = sess
                  ? Object.values(sess.questionAttempts).filter((a) => a.upgradeCompleted).length
                  : 0;
                return (
                  <div
                    key={p.id}
                    className="basket-item"
                    style={{
                      padding: '12px 14px',
                      border: p.id === activePassageId ? '2px solid var(--accent-primary)' : undefined,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>
                        《{p.title}》{' '}
                        <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)' }}>
                          {p.author} · {p.gradeLevel} · {p.genreLabel}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                        共 {p.questions.length} 道精练题 · 已完成二次升格：{upgradedCount} 题
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        className="primary-btn"
                        onClick={() => {
                          onSelectPassage(p.id);
                          onClose();
                        }}
                      >
                        <Check size={14} />
                        <span>{p.id === activePassageId ? '当前正在精练' : '进入精练'}</span>
                      </button>
                      {!p.isSeed && (
                        <button
                          className="secondary-btn"
                          disabled={deletingId === p.id}
                          onClick={() => handleDelete(p)}
                          title="删除此篇目"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                💡 零成本产题提示：直接把错题发给 Antigravity，让其按项目根目录 <code>PROMPT_SPEC.md</code> 将题包写入 <code>data/passages/</code>，重新打开本书架窗口即自动扫描加载（无需刷新页面）！
              </div>
            </div>
          )}

          {tab === 'ai-import' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1.5fr', gap: 8 }}>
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
                >
                  <option value="green-prose">🟢 现代文文学类</option>
                  <option value="green-poetry">🟢 古诗词鉴赏</option>
                  <option value="yellow-classical">🟡 文言文（先译后调）</option>
                  <option value="red-nonliterary">🔴 说明/议论/非连（红灯）</option>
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
                placeholder="在此粘贴随文主观题题干（每行一题；若使用 AI 拆解且留空，AI 将自动命制 2 道核心题）……"
                value={rawQuestions}
                onChange={(e) => setRawQuestions(e.target.value)}
              />

              {error && <div style={{ color: '#B91C1C', fontSize: 12.5 }}>⚠️ {error}</div>}

              <div style={{ display: 'flex', gap: 10 }}>
                <button className="primary-btn" disabled={loading} onClick={handleAiImport}>
                  <Sparkles size={14} />
                  <span>{loading ? '正在生成五步导学题包…' : '调用在线 AI 自动生成完整五步题包'}</span>
                </button>
                <button className="secondary-btn" disabled={loading} onClick={handleQuickPlainCreate}>
                  离线快速直建（无需 API Key，直接进入五步闯关）
                </button>
              </div>
            </div>
          )}

          {tab === 'json-import' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <textarea
                className="field-textarea"
                rows={11}
                placeholder="粘贴符合 PassagePack 协议的完整 JSON 内容……"
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
              />
              {error && <div style={{ color: '#B91C1C', fontSize: 12.5 }}>⚠️ {error}</div>}
              <div>
                <button className="primary-btn" disabled={loading} onClick={handleJsonImport}>
                  保存题包入库并开始精练
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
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
  shell: '① 手法/结构保底外壳',
  step1: '② 第1步：客观事实还原',
  step2: '③ 第2步：人生境遇母题',
  step4: '④ 第4步：高颗粒度子情绪',
  step5: '⑤ 第5步：选词深意抠析',
};

export const AnalyticsModal: React.FC<AnalyticsModalProps> = ({
  passages,
  sessions,
  archetypes,
  onJumpToPassage,
  onClose,
}) => {
  // Compute hit rates per StepTag across all submitted questions
  const tagTotals: Record<StepTag, { total: number; hit: number }> = {
    shell: { total: 0, hit: 0 },
    step1: { total: 0, hit: 0 },
    step2: { total: 0, hit: 0 },
    step4: { total: 0, hit: 0 },
    step5: { total: 0, hit: 0 },
  };

  const validArchetypeIds = new Set(archetypes.map((a) => a.id));
  const practicedArchetypes = new Set<string>();
  const collectedWords = new Set<string>();
  const reviewItems: { passage: PassagePack; questionStem: string }[] = [];

  for (const sess of sessions) {
    const p = passages.find((x) => x.id === sess.passageId);
    if (!p) continue;

    for (const id of sess.step2SelectedIds) {
      if (validArchetypeIds.has(id)) practicedArchetypes.add(id);
    }
    sess.step4SelectedEmotions.forEach((e) => collectedWords.add(e.word));

    for (const q of p.questions) {
      const att = ownGet(sess.questionAttempts, q.id);
      if (!att) continue;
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

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <strong>📊 6–9 年级阅读成长档案库（五步短板诊断 · 母题图鉴 · 回炉本）</strong>
          <button className="icon-top-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gap: 20 }}>
          {/* Section 1: 5-Step Hit Rate Funnel */}
          <div>
            <h4 style={{ margin: '0 0 10px', color: 'var(--accent-primary)' }}>
              1. 初答五步采分命中率诊断（定位最近常漏哪一环）
            </h4>
            <div style={{ display: 'grid', gap: 9 }}>
              {(Object.keys(STEP_TAG_NAMES) as StepTag[]).map((tag) => {
                const stat = tagTotals[tag];
                const pct = stat.total > 0 ? Math.round((stat.hit / stat.total) * 100) : 0;
                return (
                  <div key={tag} style={{ fontSize: 13 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <strong>{STEP_TAG_NAMES[tag]}</strong>
                      <span>
                        {stat.total > 0 ? `${stat.hit}/${stat.total} 次命中 (${pct}%)` : '暂无已交初答数据'}
                      </span>
                    </div>
                    <div className="stat-bar-track">
                      <div className="stat-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 2: 9+6 Archetype Coverage Map */}
          <div>
            <h4 style={{ margin: '0 0 8px', color: 'var(--accent-primary)' }}>
              2. 「9+6」人生境遇母题点亮地图（已点亮 {practicedArchetypes.size} / {archetypes.length}）
            </h4>
            <div className="capsule-wrap">
              {archetypes.map((a) => {
                const lit = practicedArchetypes.has(a.id);
                return (
                  <span
                    key={a.id}
                    className="mark-chip"
                    style={{
                      background: lit ? 'var(--accent-gold)' : 'rgba(0,0,0,0.05)',
                      color: lit ? '#fff' : 'var(--text-muted)',
                      fontWeight: lit ? 700 : 400,
                    }}
                  >
                    {lit ? '✨ ' : '○ '}
                    {a.id} {a.title}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Section 3: Collected High-Granularity Emotion Words */}
          <div>
            <h4 style={{ margin: '0 0 8px', color: 'var(--accent-primary)' }}>
              3. 已解锁实战高颗粒度情绪词库（共 {collectedWords.size} 词）
            </h4>
            {collectedWords.size === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                在第 4 步点选入篮的高颗粒度子情绪词会自动收录在此。
              </div>
            ) : (
              <div className="capsule-wrap">
                {Array.from(collectedWords).map((w) => (
                  <span key={w} className="mark-chip word">
                    {w}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Section 4: Error Review Book */}
          <div>
            <h4 style={{ margin: '0 0 8px', color: 'var(--accent-primary)' }}>
              4. 升格错题回炉本（共 {reviewItems.length} 题）
            </h4>
            {reviewItems.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                做题时点击题目右上角「加入回炉错题本」，周末即可在此集中遮答案重测。
              </div>
            ) : (
              reviewItems.map((item, i) => (
                <div key={i} className="basket-item">
                  <div>
                    <strong>《{item.passage.title}》</strong>：{item.questionStem}
                  </div>
                  <button
                    className="secondary-btn"
                    onClick={() => {
                      onJumpToPassage(item.passage.id);
                      onClose();
                    }}
                  >
                    跳转重练
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ================= 3. CUSTOM THEME STUDIO MODAL ================= */
interface ThemeStudioModalProps {
  themes: ThemeConfig[];
  activeTheme: ThemeConfig;
  onThemeSaved: (theme: ThemeConfig) => void;
  onThemeDeleted: (id: string) => void;
  onClose: () => void;
}

export const ThemeStudioModal: React.FC<ThemeStudioModalProps> = ({
  themes,
  activeTheme,
  onThemeSaved,
  onThemeDeleted,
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const updateColor = (key: keyof ThemeConfig['colors'], val: string) => {
    setDraft((prev) => ({
      ...prev,
      colors: { ...prev.colors, [key]: val },
    }));
  };

  const builtInIds = new Set(themes.filter((t) => t.isBuiltIn).map((t) => t.id));
  const draftId = draft.id.trim();
  // The delete button targets the theme being edited (draft), and only if it is an existing custom theme.
  const deletableTarget = themes.find((t) => t.id === draftId && !t.isBuiltIn) ?? null;

  const handleSave = async () => {
    if (!draft.name.trim() || !draftId) {
      setError('请填写主题名称和主题文件 ID');
      return;
    }
    if (builtInIds.has(draftId)) {
      setError(`「${draftId}」是内置预设主题的 ID，不能覆盖，请换一个 ID`);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await api.saveTheme({ ...draft, id: draftId, name: draft.name.trim() });
      onThemeSaved(saved);
      onClose();
    } catch (err) {
      setError(`保存失败：${errorMessage(err)}`);
    } finally {
      setSaving(false);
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
      onClose();
    } catch (err) {
      setError(`删除失败：${errorMessage(err)}`);
    } finally {
      setSaving(false);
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
    { key: 'accentPrimary', label: '主徽章/强调色' },
    { key: 'accentGold', label: '描边/鎏金辅助色' },
    { key: 'markFact', label: '划词笔：事实线' },
    { key: 'markTurn', label: '划词笔：转折标' },
    { key: 'markWord', label: '划词笔：抠词高亮' },
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <strong>🎨 自定义主题工坊（支持无限扩展 `data/themes/*.json`）</strong>
          <button className="icon-top-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>以现有主题为模板克隆：</span>
            {themes.map((t) => (
              <button
                key={t.id}
                className="secondary-btn"
                style={{ fontSize: 12, padding: '4px 9px' }}
                onClick={() =>
                  setDraft({
                    ...t,
                    id: t.isBuiltIn ? newCustomThemeId() : t.id,
                    name: t.isBuiltIn ? `${t.name.split('（')[0]} · DIY` : t.name,
                    isBuiltIn: false,
                  })
                }
              >
                {t.name}
              </button>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>自定义主题名称</label>
              <input
                className="field-input"
                value={draft.name}
                onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>主题文件 ID（英文/数字）</label>
              <input
                className="field-input"
                value={draft.id}
                onChange={(e) => setDraft((p) => ({ ...p, id: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(165px, 1fr))', gap: 10 }}>
            {colorFields.map((f) => (
              <label
                key={f.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  background: 'rgba(255,255,255,0.6)',
                  border: '1px solid var(--border-card)',
                  borderRadius: 6,
                  fontSize: 12.5,
                }}
              >
                <span>{f.label}</span>
                <input
                  type="color"
                  value={toColorInputValue(draft.colors[f.key])}
                  onChange={(e) => updateColor(f.key, e.target.value)}
                  style={{ border: 'none', width: 28, height: 24, cursor: 'pointer', background: 'none' }}
                />
              </label>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>步骤徽章样式</label>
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
              <label style={{ fontSize: 12, fontWeight: 600 }}>卡片边框装饰</label>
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
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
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
                <span>开启左屏复古羊皮纸柔和暗角</span>
              </label>
            </div>
          </div>

          {error && <div style={{ color: '#B91C1C', fontSize: 12.5 }}>⚠️ {error}</div>}

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
            <div>
              {deletableTarget && (
                <button
                  className="secondary-btn"
                  style={{ color: '#B91C1C' }}
                  disabled={saving}
                  onClick={handleDelete}
                >
                  <Trash2 size={13} /> 删除自定义主题「{deletableTarget.name}」
                </button>
              )}
            </div>
            <button className="primary-btn" disabled={saving} onClick={handleSave}>
              保存并立即启用此主题
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ================= 4. AI SETTINGS MODAL ================= */
interface SettingsModalProps {
  config: AppConfigView;
  onSaveConfig: (next: ConfigPatch) => Promise<boolean>;
  onClose: () => void;
}

type AppConfigView = { ai: { baseUrl?: string; model?: string; hasApiKey?: boolean } };

export const SettingsModal: React.FC<SettingsModalProps> = ({ config, onSaveConfig, onClose }) => {
  const [baseUrl, setBaseUrl] = useState(config.ai.baseUrl ?? '');
  // The real key never reaches the browser: empty input means "keep the saved key".
  const [apiKey, setApiKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [model, setModel] = useState(config.ai.model ?? '');
  const [savedTip, setSavedTip] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const hasSavedKey = Boolean(config.ai.hasApiKey);
  const originChanged = getUrlOrigin(baseUrl) !== getUrlOrigin(config.ai.baseUrl ?? '');
  const willClearKeyOnOriginChange = hasSavedKey && originChanged && !apiKey.trim() && !clearKey;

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
    setSaving(false);
    if (!ok) {
      setError('保存失败，请检查配置或本地服务是否在运行');
      return;
    }
    setSavedTip(true);
    window.setTimeout(onClose, 600);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <strong>⚙️ 在线大模型接口设置（可选双通道之一）</strong>
          <button className="icon-top-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gap: 12 }}>
          <div className="guide-box" style={{ margin: 0 }}>
            <strong>💡 双通道说明</strong>：不配置此项也可 100% 正常使用全部五步精练、采分检核与本地存档（新题可直接在 Antigravity 中零成本生成落盘至 <code>data/passages/</code>）。配置后即可在网页内一键拆解生文章、一键对孩子初答做智能判点追问。
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="secondary-btn"
              style={{ fontSize: 11.5 }}
              onClick={() => {
                setBaseUrl('https://openrouter.ai/api/v1');
                setModel('deepseek/deepseek-chat');
              }}
            >
              填入 OpenRouter 预设
            </button>
            <button
              type="button"
              className="secondary-btn"
              style={{ fontSize: 11.5 }}
              onClick={() => {
                setBaseUrl('https://api.deepseek.com/v1');
                setModel('deepseek-chat');
              }}
            >
              填入 DeepSeek 官方预设
            </button>
            <button
              type="button"
              className="secondary-btn"
              style={{ fontSize: 11.5 }}
              onClick={() => {
                setBaseUrl('https://generativelanguage.googleapis.com/v1beta/openai');
                setModel('gemini-2.5-flash');
              }}
            >
              填入 Gemini 兼容端预设
            </button>
          </div>

          <div>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>OpenAI 兼容 Base URL</label>
            <input
              className="field-input"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </div>

          <div>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              API Key（仅保存在本地 data/config.json，不会回传到浏览器）
              {hasSavedKey && !clearKey && !originChanged && (
                <span style={{ color: '#2E6F40', marginLeft: 6 }}>✅ 已配置</span>
              )}
            </label>
            <input
              className="field-input"
              type="password"
              autoComplete="off"
              placeholder={hasSavedKey && !originChanged ? '已保存（留空则保持不变，输入新值可替换）' : 'sk-...'}
              value={apiKey}
              disabled={clearKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
            {willClearKeyOnOriginChange && (
              <div style={{ color: '#9A3412', fontSize: 12, marginTop: 5 }}>
                ⚠️ 检测到接口地址已切换服务商，保存后将自动清空原 API Key，请重新填写新服务商密钥。
              </div>
            )}
            {hasSavedKey && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 5, cursor: 'pointer' }}>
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
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>Model 模型名称</label>
            <input
              className="field-input"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
          </div>

          {error && <div style={{ color: '#B91C1C', fontSize: 12.5 }}>⚠️ {error}</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
            <button className="primary-btn" disabled={saving || savedTip} onClick={handleSave}>
              {savedTip ? '✅ 已保存！' : saving ? '保存中…' : '保存配置'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
