/**
 * Shared runtime normalization / validation for every persisted data shape.
 * Used by the server (on every read & write) and by the client (defensive).
 * Pure TypeScript: no DOM or Node APIs.
 */
import type {
  AppConfig,
  EmotionCategory,
  EmotionClaim,
  EmotionPattern,
  EmotionRole,
  GenreLight,
  HolderRole,
  ParentGuide,
  PassagePack,
  PassageParagraph,
  PassageQuestion,
  QuestionAttempt,
  QuestionType,
  RubricPoint,
  ScaffoldLevel,
  SelectedSubEmotion,
  SessionRecord,
  Step5OutputMode,
  Step5ProbeRecord,
  StepTag,
  TextAnnotationMark,
  ThemeConfig,
  ThinkingLever,
  WordLens,
} from '../types';

export const GENRE_LIGHTS: readonly GenreLight[] = ['green-prose', 'green-poetry', 'yellow-classical', 'red-nonliterary'];
export const GRADE_LEVELS: readonly PassagePack['gradeLevel'][] = ['6年级', '7年级', '8年级', '9年级'];
export const QUESTION_TYPES: readonly QuestionType[] = ['summary', 'appreciation', 'meaning', 'psychology', 'character', 'function'];
export const WORD_LENSES: readonly WordLens[] = [
  'kinetic-precision',
  'figurative-transfer',
  'contrast-irony',
  'function-rhythm',
  'detail-voice',
];
export const THINKING_LEVERS: readonly ThinkingLever[] = ['swap', 'delete', 'anomaly'];
export const STEP5_OUTPUT_MODES: readonly Step5OutputMode[] = ['appreciation', 'delete-swap'];
export const STEP_TAGS: readonly StepTag[] = ['shell', 'step1', 'step2', 'step4', 'step5'];
export const SCAFFOLD_LEVELS: readonly ScaffoldLevel[] = ['L1', 'L2', 'L3'];
export const EMOTION_PATTERNS: readonly EmotionPattern[] = ['single-focus', 'arc-shift', 'coexist-tension', 'dual-layer'];
export const EMOTION_CATEGORIES: readonly EmotionCategory[] = ['emotion', 'attitude', 'mood'];
export const HOLDER_ROLES: readonly HolderRole[] = ['character', 'narrator-then', 'narrator-now', 'author'];
const CLAIM_SOURCES = ['dict', 'plain', 'custom'] as const;
const PERSPECTIVES: readonly EmotionRole[] = ['character', 'author'];
const MARK_TYPES = ['fact', 'turn', 'word'] as const;
const CORNER_STYLES = ['ornate-gold', 'classic-line', 'minimal-round'] as const;
const BADGE_STYLES = ['wax-seal', 'ink-stamp', 'modern-pill'] as const;

export const PATTERN_META: Record<
  EmotionPattern,
  {
    name: string;
    shortTag: string;
    ruleHint: string;
    example: string;
    defaultStages: string[];
  }
> = {
  'single-focus': {
    name: '单核深掘',
    shortTag: '单核',
    ruleHint: '聚焦 1 个核心体验或意境，写透「对象特质 + 铁证 + 程度」，宁精勿凑',
    example: '如《白鹭》：对寻常自然之美的珍视与热爱',
    defaultStages: ['核心落点'],
  },
  'arc-shift': {
    name: '历时演变链',
    shortTag: '演变',
    ruleHint: '随事件/转折发生方向变化，按节点拆出 2–4 个阶段（起初 → 转折 → 后来）',
    example: '如《背影》《阿长与〈山海经〉》《紫藤萝瀑布》',
    defaultStages: ['起初', '转折后'],
  },
  'coexist-tension': {
    name: '共时交织体',
    shortTag: '交织',
    ruleHint: '同一时刻并存 2 种不同维度或拉锯感（既有……又有……），忌同伞近义凑对',
    example: '如《次北固山下》：羁旅乡愁 + 新生昂扬',
    defaultStages: ['维度一', '维度二'],
  },
  'dual-layer': {
    name: '双层·表里反差',
    shortTag: '表里',
    ruleHint: '表面看似 vs 实则暗藏，或当年体验之我 vs 成年回望之我',
    example: '如反语“太聪明了”、讽刺或克制白描',
    defaultStages: ['表面 / 当年', '实则 / 回望'],
  },
};

export const HOLDER_ROLE_LABELS: Record<HolderRole, string> = {
  character: '文中人物',
  'narrator-then': '当年之我',
  'narrator-now': '成年回望',
  author: '作者/诗人',
};

export const CATEGORY_LABELS: Record<EmotionCategory, string> = {
  emotion: '情',
  attitude: '态',
  mood: '境',
};

export const THINKING_LEVER_META: Record<
  ThinkingLever,
  { title: string; candidateLabel: string; candidatePlaceholder: string; notePlaceholder: string }
> = {
  swap: {
    title: '换一换',
    candidateLabel: '换成普通词（草稿）',
    candidatePlaceholder: '如：把“攀/缩”换成“抓/抬”，或把“嵌”换成“放”',
    notePlaceholder: '换完对比：原词到底写出了哪股动作吃力感、画面精巧度或特殊神韵？',
  },
  delete: {
    title: '删一删',
    candidateLabel: '删去/去掉该词或标点后',
    candidatePlaceholder: '如：删掉“似的”变成真的轻松 / 删掉破折号没了转折停顿',
    notePlaceholder: '删后对比：原词/标点保留了什么细微分寸、音韵节奏或内心保留？',
  },
  anomaly: {
    title: '问反常',
    candidateLabel: '按常理本来会怎么说/做',
    candidatePlaceholder: '如：按理该骂自己“太糊涂” / 常见鸟不会称为“恩惠” / 应读“山海经”',
    notePlaceholder: '反常深意：作者为何偏偏反着写/夸大/保留错称？凸显了什么内心张力？',
  },
};

export const WORD_LENS_META: Record<
  WordLens,
  {
    title: string;
    shortTitle: string;
    hint: string;
    defaultLever: ThinkingLever;
    shells: string[];
  }
> = {
  'kinetic-precision': {
    title: '精准炼字 · 动作/画面',
    shortTitle: '精准炼字',
    hint: '动词、形容词或古诗炼字，精准定格动作吃力感、空间姿态或清透画面',
    defaultLever: 'swap',
    shells: ['动作描写（动词炼字）', '形容词炼字', '化静为动', '画面/意境营造'],
  },
  'figurative-transfer': {
    title: '跨界借用 · 修辞/感官',
    shortTitle: '跨界修辞',
    hint: '把平时形容别处的词借过来，形成比喻、拟人、通感或大词小用',
    defaultLever: 'swap',
    shells: ['比喻修辞', '拟人修辞', '通感/多感官', '跨界借用（大词小用）'],
  },
  'contrast-irony': {
    title: '轻重反差 · 反语/反衬',
    shortTitle: '反差张力',
    hint: '正话反说（褒词贬用）、大词小用夸张，或以响亮/宏大反向衬托静美/渺小',
    defaultLever: 'anomaly',
    shells: ['反语（褒词贬用）', '夸张（大词小用）', '对比反衬', '贬词褒用'],
  },
  'function-rhythm': {
    title: '虚词分寸 · 叠词/标点',
    shortTitle: '虚词节奏',
    hint: '看似可有可无的副词/虚词（似的/竟/才）、叠词音韵、反复呼应或破折号/省略号留白',
    defaultLever: 'delete',
    shells: ['副词/虚词分寸', '叠词音韵节奏', '反复强调', '标点留白/转折'],
  },
  'detail-voice': {
    title: '人物声口 · 细节潜台词',
    shortTitle: '声口细节',
    hint: '原生态口语/误读（如“三哼经”）或反常神态动作白描，不动声色折射身份与内心',
    defaultLever: 'anomaly',
    shells: ['语言描写（人物声口）', '神态/动作细节白描', '侧面烘托', '以小见大'],
  },
};

/** Backwards-compatible mapping from legacy 3-lens ids to the 5 orthogonal mechanisms. */
export function normalizeWordLens(v: unknown): WordLens {
  if ((WORD_LENSES as readonly unknown[]).includes(v)) return v as WordLens;
  if (v === 'swap-compare') return 'kinetic-precision';
  if (v === 'daily-assoc') return 'figurative-transfer';
  if (v === 'contrast-tension') return 'contrast-irony';
  return 'kinetic-precision';
}

const LEGACY_ANALYSIS_PREFIX_RE = /^(?:换词对比|换词\/删词对比|日常语境联想|日常语境观察|轻重\/褒贬反差(?:（[^）]*）)?)[：:]\s*/;

export function stripLegacyLensPrefix(text: string): string {
  return text.replace(LEGACY_ANALYSIS_PREFIX_RE, '').trim();
}

/**
 * Converts Step 5 thinking-lever notes into an exam-ready phrasing in dual tracks:
 * - appreciation: direct affirmative effect (常规赏析/炼字，不硬写冗长“如果换成”)
 * - delete-swap: explicit comparative elimination (能否删去/替换专项，必带反面假设)
 */
export function synthesizeStep5Draft(probe: Step5ProbeRecord, isPoetry = false): string {
  const w = probe.word.trim();
  const note = probe.note.trim().replace(/[。！；]+$/, '');
  if (!w || !note) return '';

  const shell = probe.shellTag?.trim() || WORD_LENS_META[probe.lens].shells[0];
  const emotions = (probe.linkedEmotionWords ?? []).map((e) => e.trim()).filter(Boolean);
  const emotionClause = emotions.length > 0 ? `，传递出${emotions.map((e) => `「${e}」`).join('与')}之情` : '';

  if (probe.outputMode === 'delete-swap') {
    const isDelete = probe.lever === 'delete';
    const actionLabel = isDelete ? '删去' : '替换';
    const altClause = isDelete
      ? '若删去'
      : probe.swapCandidate?.trim()
        ? `若换成「${probe.swapCandidate.trim()}」`
        : '若换成普通词语';
    return `不能${actionLabel}。「${w}」（${shell}）${note}；${altClause}，就会失去原文精准的语境力度与表现力${emotionClause}。`;
  }

  // Default: affirmative direct appreciation (for regular appreciation/meaning/poetry lianzi)
  const sceneVerb = isPoetry ? '勾勒出' : '写出了';
  return `运用${shell}，「${w}」${sceneVerb}${note}${emotionClause}。`;
}

export function holderToEmotionRole(role: HolderRole): EmotionRole {
  return role === 'character' || role === 'narrator-then' ? 'character' : 'author';
}

/** Synthesizes a clean exam-ready emotion anchor sentence from pattern + anchored claims. */
export function synthesizeStep4Anchor(
  pattern: EmotionPattern | undefined,
  claims: EmotionClaim[]
): string {
  const ready = claims.filter((c) => c.word.trim());
  if (ready.length === 0) return '';

  const formatTarget = (c: EmotionClaim) => (c.target.trim() ? `对「${c.target.trim()}」的` : '');
  const formatEvidence = (c: EmotionClaim) =>
    c.evidenceParaIndex ? `（第${c.evidenceParaIndex}段）` : '';
  const formatHolder = (c: EmotionClaim) => HOLDER_ROLE_LABELS[c.holderRole] ?? '作者';

  if (pattern === 'single-focus' || ready.length === 1) {
    const c = ready[0];
    const parts = ready.map((item) => `【${item.word.trim()}】`).join('与');
    return `${formatHolder(c)}${formatEvidence(c)}流露出${formatTarget(c)}${parts}。`;
  }

  if (pattern === 'coexist-tension') {
    const [first, second, ...rest] = ready;
    const base = `既有${formatTarget(first)}【${first.word.trim()}】${formatEvidence(first)}，又交织着${formatTarget(second)}【${second.word.trim()}】${formatEvidence(second)}`;
    const extra = rest
      .map((c) => `，同时蕴含${formatTarget(c)}【${c.word.trim()}】${formatEvidence(c)}`)
      .join('');
    return `${base}${extra}。`;
  }

  if (pattern === 'dual-layer') {
    const [first, second, ...rest] = ready;
    const base = `${first.stageLabel || '表面'}看似${formatTarget(first)}【${first.word.trim()}】${formatEvidence(first)}，${second.stageLabel || '实则'}暗藏${formatTarget(second)}【${second.word.trim()}】${formatEvidence(second)}`;
    const extra = rest
      .map((c) => `，更深一层是${formatTarget(c)}【${c.word.trim()}】${formatEvidence(c)}`)
      .join('');
    return `${base}${extra}。`;
  }

  // arc-shift (default multi-node)
  return (
    ready
      .map((c, idx) => {
        const prefix =
          c.stageLabel.trim() ||
          (idx === 0 ? '起初' : idx === ready.length - 1 ? '最终' : '随后');
        const actor = idx === 0 ? `${formatHolder(c)}` : c.holderRole !== ready[idx - 1].holderRole ? `${formatHolder(c)}` : '';
        return `${prefix}${actor}${formatTarget(c)}【${c.word.trim()}】${formatEvidence(c)}`;
      })
      .join(' → ') + '。'
  );
}

/** Keeps legacy derived fields (`step4SelectedEmotions`, `step3SelectedUmbrellaIds`) and Step 5 linked emotions aligned with `step4Claims`. */
export function syncStep4DerivedFields(
  session: SessionRecord,
  opts: { isPoetry?: boolean; renamedWord?: { from: string; to: string } } = {}
): SessionRecord {
  const ready = session.step4Claims.filter((c) => c.word.trim());
  const validWords = new Set(ready.map((c) => c.word.trim()));
  const step4SelectedEmotions: SelectedSubEmotion[] = ready.map((c) => ({
    word: c.word.trim(),
    umbrellaId: c.umbrellaId,
    perspective: holderToEmotionRole(c.holderRole),
    ...(c.evidenceParaIndex ? { evidenceParaIndex: c.evidenceParaIndex } : {}),
    ...(c.evidenceQuote ? { evidenceQuote: c.evidenceQuote } : {}),
  }));
  const step3SelectedUmbrellaIds = [
    ...new Set(session.step4Claims.map((c) => c.umbrellaId).filter(Boolean)),
  ];
  const nextDraft = session.step4AnchorEdited
    ? session.step4CompositeDraft
    : synthesizeStep4Anchor(session.step4Pattern, session.step4Claims);

  const renameFrom = opts.renamedWord?.from.trim() || '';
  const renameTo = opts.renamedWord?.to.trim() || '';
  let probesChanged = false;
  const nextStep5Probes = session.step5Probes.map((probe) => {
    const prevLinked = probe.linkedEmotionWords ?? [];
    if (prevLinked.length === 0) return probe;
    const mapped = prevLinked
      .map((w) => (renameFrom && w === renameFrom ? renameTo : w))
      .filter((w) => Boolean(w) && validWords.has(w));
    const deduped = [...new Set(mapped)];
    const same =
      deduped.length === prevLinked.length && deduped.every((w, i) => w === prevLinked[i]);
    if (same) return probe;
    probesChanged = true;
    const updated: Step5ProbeRecord = {
      ...probe,
      linkedEmotionWords: deduped,
    };
    if (!updated.examDraftEdited) {
      updated.examDraft = synthesizeStep5Draft(updated, Boolean(opts.isPoetry));
    }
    return updated;
  });

  return {
    ...session,
    step3SelectedUmbrellaIds,
    step4SelectedEmotions,
    step4CompositeDraft: nextDraft,
    ...(probesChanged ? { step5Probes: nextStep5Probes } : {}),
  };
}

export const FONT_SIZE_RANGE = { min: 15, max: 26 } as const;
export const LEFT_PANE_RANGE = { min: 30, max: 68 } as const;

export const DEFAULT_CONFIG: AppConfig = {
  activeThemeId: 'hogwarts-parchment',
  defaultScaffoldLevel: 'L1',
  readingFontSize: 19,
  leftPaneWidthPercent: 46,
  ai: {
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: '',
    model: 'deepseek/deepseek-chat',
  },
};

export const DEFAULT_THEME_FONTS: ThemeConfig['fonts'] = {
  reading: "'Noto Serif SC', 'Songti SC', 'STSong', 'SimSun', Georgia, serif",
  ui: "'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif",
  heading: "Georgia, 'Noto Serif SC', 'Songti SC', serif",
};

export const DEFAULT_THEME_COLORS: ThemeConfig['colors'] = {
  appBg: '#14110F',
  topBarBg: '#1A1613',
  topBarText: '#F3EADB',
  leftPaperBg: '#FAF6EE',
  leftPaperText: '#2B2420',
  rightPanelBg: '#F3EEE5',
  cardBg: '#FFFDF8',
  cardBorder: '#E6DCCB',
  textPrimary: '#2B2420',
  textMuted: '#7A6C5D',
  accentPrimary: '#9A1F2B',
  accentGold: '#C29A4B',
  markFact: '#2A5C8A',
  markTurn: '#C8641E',
  markWord: '#7B2D6B',
};

/* ------------------------------ primitives ------------------------------ */

export type NormalizeResult<T> = { ok: true; value: T; warnings: string[] } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fb = ''): string =>
  typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : fb;
const num = (v: unknown, fb: number): number => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : fb;
};
const posInt = (v: unknown): number | undefined => {
  const n = num(v, NaN);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};
const nonNegInt = (v: unknown, fb = 0): number => {
  const n = num(v, NaN);
  return Number.isInteger(n) && n >= 0 ? n : fb;
};
const bool = (v: unknown, fb = false): boolean => (typeof v === 'boolean' ? v : fb);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fb: T): T =>
  (list as readonly unknown[]).includes(v) ? (v as T) : fb;
const strArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => str(x).trim()).filter(Boolean) : [];
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function uniqueId(base: string, used: Set<string>): string {
  let id = base;
  let n = 2;
  while (used.has(id)) id = `${base}-${n++}`;
  used.add(id);
  return id;
}

/** Safe own-property lookup; prevents prototype keys like "toString" or "constructor" from resolving. */
export function ownGet<T>(rec: Record<string, T> | null | undefined, key: string): T | undefined {
  if (!rec || !Object.prototype.hasOwnProperty.call(rec, key)) return undefined;
  return rec[key];
}

const FORBIDDEN_RECORD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Slices a string so its UTF-16 length is at most `maxCodeUnits` without
 * splitting UTF-16 surrogate pairs or emitting lone surrogates.
 */
export function safeSliceUtf16(input: string, maxCodeUnits: number): string {
  if (!input || !Number.isFinite(maxCodeUnits) || maxCodeUnits <= 0) return '';
  const limit = Math.floor(maxCodeUnits);
  if (input.length <= limit && !/[\uD800-\uDFFF]/.test(input)) return input;

  let out = '';
  let outLen = 0;
  for (let i = 0; i < input.length; ) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        if (outLen + 2 > limit) break;
        out += input.slice(i, i + 2);
        outLen += 2;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      i += 1;
      continue;
    }
    if (outLen + 1 > limit) break;
    out += input[i];
    outLen += 1;
    i += 1;
  }
  return out;
}

let uidCounter = 0;
export function makeUid(prefix: string): string {
  uidCounter = (uidCounter + 1) % 1_000_000;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const WINDOWS_RESERVED_ID = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Pure deterministic file-name / id character sanitization (returns '' when no valid chars remain). */
export function cleanIdChars(raw: unknown, maxLen = 80): string {
  const cleaned = String(raw ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}_-]/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  const s = safeSliceUtf16(cleaned, maxLen).replace(/-+$/g, '');
  if (!s) return '';
  return WINDOWS_RESERVED_ID.test(s) ? `_${s}` : s;
}

/** Safe file-name id. Keeps CJK / unicode letters so Chinese ids no longer collapse into "---". */
export function sanitizeId(raw: unknown, fallbackPrefix = 'item', maxLen = 80): string {
  return cleanIdChars(raw, maxLen) || `${fallbackPrefix}-${Date.now().toString(36)}`;
}

export function defaultGenreLabel(light: GenreLight): string {
  switch (light) {
    case 'green-poetry':
      return '古诗词鉴赏';
    case 'yellow-classical':
      return '文言文阅读';
    case 'red-nonliterary':
      return '非文学实用文本';
    default:
      return '现代文文学类';
  }
}

export function normalizeStepTag(v: unknown): StepTag {
  if ((STEP_TAGS as readonly unknown[]).includes(v)) return v as StepTag;
  if (v === 'step3') return 'step4'; // step 3/4 share one card
  return 'shell';
}

/* ------------------------------ passages ------------------------------ */

export function normalizeQuestion(
  raw: unknown,
  index: number,
  paraIndexSet: Set<number> | null,
  usedIds: Set<string>
): PassageQuestion | null {
  if (!isObj(raw)) return null;
  const stem = str(raw.stem).trim();
  if (!stem) return null;

  const usedRubric = new Set<string>();
  const rubricPoints: RubricPoint[] = arr(raw.rubricPoints)
    .filter(isObj)
    .filter((r) => str(r.criterionHint).trim())
    .map((r, j) => ({
      id: uniqueId(str(r.id).trim() || `r${j + 1}`, usedRubric),
      stepTag: normalizeStepTag(r.stepTag),
      score: Math.max(0, num(r.score, 1)),
      criterionHint: str(r.criterionHint).trim(),
    }));
  const rubricSum = rubricPoints.reduce((s, r) => s + r.score, 0);

  const targets = arr(raw.targetParaIndices)
    .map(posInt)
    .filter((n): n is number => n !== undefined && (!paraIndexSet || paraIndexSet.has(n)));

  const rawId = str(raw.id).trim();
  return {
    // Prototype-chain keys are rejected: question ids are used as keys of session.questionAttempts.
    id: uniqueId((rawId && !FORBIDDEN_RECORD_KEYS.has(rawId) ? rawId : '') || `q${index + 1}`, usedIds),
    type: oneOf(raw.type, QUESTION_TYPES, 'appreciation'),
    score: Math.max(0, num(raw.score, rubricSum)),
    stem,
    targetParaIndices: [...new Set(targets)],
    formulaHint: str(raw.formulaHint),
    rubricPoints,
    modelAnswer: str(raw.modelAnswer),
    modelAnswerBreakdown: arr(raw.modelAnswerBreakdown)
      .filter(isObj)
      .map((b) => ({ tag: str(b.tag), stepTag: normalizeStepTag(b.stepTag), text: str(b.text) }))
      .filter((b) => b.text.trim()),
  };
}

export function normalizePassage(raw: unknown, fallbackId: string): NormalizeResult<PassagePack> {
  if (!isObj(raw)) return { ok: false, error: '题包不是合法的 JSON 对象' };
  const warnings: string[] = [];

  const title = str(raw.title).trim();
  if (!title) return { ok: false, error: '题包缺少标题 title' };

  const rawParas = arr(raw.paragraphs)
    .map((p) => (typeof p === 'string' ? { text: p } : p))
    .filter(isObj)
    .filter((p) => str(p.text).trim());
  if (rawParas.length === 0) return { ok: false, error: '题包段落 paragraphs 为空或格式错误（需为 {index, text} 数组）' };

  const declared = rawParas.map((p) => posInt(p.index));
  const indicesValid =
    declared.every((n) => n !== undefined) && new Set(declared).size === declared.length;
  if (!indicesValid) warnings.push(`《${title}》段落序号缺失或重复，已按顺序重新编号`);

  const paragraphs: PassageParagraph[] = rawParas.map((p, i) => {
    const annotations = arr(p.annotations)
      .filter(isObj)
      .map((a) => ({ word: str(a.word).trim(), note: str(a.note) }))
      .filter((a) => a.word);
    return {
      index: indicesValid ? (declared[i] as number) : i + 1,
      text: str(p.text),
      ...(annotations.length > 0 ? { annotations } : {}),
    };
  });
  const paraSet = new Set(paragraphs.map((p) => p.index));
  const paraOrZero = (v: unknown) => {
    const n = posInt(v);
    return n !== undefined && paraSet.has(n) ? n : 0;
  };

  const genreLight = oneOf(raw.genreLight, GENRE_LIGHTS, 'green-prose');
  const pg = isObj(raw.parentGuide) ? raw.parentGuide : {};
  const glossary = Array.isArray(pg.classicalGlossary)
    ? pg.classicalGlossary
        .filter(isObj)
        .map((g) => ({ word: str(g.word).trim(), meaning: str(g.meaning) }))
        .filter((g) => g.word)
    : undefined;

  const rawStep4Pattern = (EMOTION_PATTERNS as readonly unknown[]).includes(pg.step4Pattern)
    ? (pg.step4Pattern as EmotionPattern)
    : undefined;

  const parentGuide: ParentGuide = {
    step1Facts: strArr(pg.step1Facts),
    pitfallAlert: str(pg.pitfallAlert),
    step2ArchetypeIds: strArr(pg.step2ArchetypeIds),
    step2ExperienceNote: str(pg.step2ExperienceNote),
    step3UmbrellaIds: strArr(pg.step3UmbrellaIds),
    ...(rawStep4Pattern ? { step4Pattern: rawStep4Pattern } : {}),
    step4SubEmotions: arr(pg.step4SubEmotions)
      .filter(isObj)
      .map((s) => {
        const perspective = oneOf(s.perspective, PERSPECTIVES, 'character');
        const holderRole = (HOLDER_ROLES as readonly unknown[]).includes(s.holderRole)
          ? (s.holderRole as HolderRole)
          : undefined;
        const category = (EMOTION_CATEGORIES as readonly unknown[]).includes(s.category)
          ? (s.category as EmotionCategory)
          : undefined;
        const stageLabel = str(s.stageLabel).trim();
        const target = str(s.target).trim();
        const umbrellaId = str(s.umbrellaId).trim();
        return {
          word: str(s.word).trim(),
          perspective,
          ...(holderRole ? { holderRole } : {}),
          ...(stageLabel ? { stageLabel } : {}),
          ...(target ? { target } : {}),
          ...(umbrellaId ? { umbrellaId } : {}),
          ...(category ? { category } : {}),
          evidenceParaIndex: paraOrZero(s.evidenceParaIndex),
          evidenceQuote: str(s.evidenceQuote),
        };
      })
      .filter((s) => s.word),
    step5KeyWords: arr(pg.step5KeyWords)
      .filter(isObj)
      .map((k) => {
        const matchTokens = strArr(k.matchTokens);
        return {
          word: str(k.word).trim(),
          paraIndex: paraOrZero(k.paraIndex),
          lens: normalizeWordLens(k.lens),
          ...(matchTokens.length > 0 ? { matchTokens } : {}),
          analysis: stripLegacyLensPrefix(str(k.analysis)),
        };
      })
      .filter((k) => k.word),
    socraticPrompts: strArr(pg.socraticPrompts),
    ...(glossary && glossary.length > 0 ? { classicalGlossary: glossary } : {}),
  };

  const usedQ = new Set<string>();
  const rawQuestions = arr(raw.questions);
  const questions = rawQuestions
    .map((q, i) => normalizeQuestion(q, i, paraSet, usedQ))
    .filter((q): q is PassageQuestion => q !== null);
  if (questions.length < rawQuestions.length) {
    warnings.push(`《${title}》有 ${rawQuestions.length - questions.length} 道题缺少题干，已忽略`);
  }

  const value: PassagePack = {
    id: str(raw.id).trim() || fallbackId,
    title,
    author: str(raw.author).trim() || undefined,
    dynastyOrPeriod: str(raw.dynastyOrPeriod).trim() || undefined,
    gradeLevel: oneOf(raw.gradeLevel, GRADE_LEVELS, '6年级'),
    genreLight,
    genreLabel: str(raw.genreLabel).trim() || defaultGenreLabel(genreLight),
    isSeed: raw.isSeed === true ? true : undefined,
    createdAt: str(raw.createdAt) || undefined,
    paragraphs,
    parentGuide,
    questions,
  };
  return { ok: true, value, warnings };
}

/* ------------------------------ sessions ------------------------------ */

export function createEmptySession(passageId: string): SessionRecord {
  return {
    id: `session-${passageId}`,
    passageId,
    updatedAt: new Date().toISOString(),
    rev: 0,
    marks: [],
    examQuickAnchor: '',
    examQuickWords: '',
    step1Slices: '',
    step1VerifiedZeroHallucination: false,
    step1UnlockedNext: false,
    step2BlindGuess: '',
    step2SelectedIds: [],
    step2CustomNote: '',
    step2UnlockedNext: false,
    step3SelectedUmbrellaIds: [],
    step4Pattern: undefined,
    step4Claims: [],
    step4BlindGuess: '',
    step4SelectedEmotions: [],
    step4CompositeDraft: '',
    step4AnchorEdited: false,
    step4UnlockedNext: false,
    step5Probes: [],
    step5UnlockedNext: false,
    questionAttempts: {},
  };
}

export function createDefaultAttempt(questionId: string): QuestionAttempt {
  return {
    questionId,
    selectedForPractice: true,
    initialAnswer: '',
    initialSubmitted: false,
    hitRubricIds: [],
    upgradedAnswer: '',
    upgradeCompleted: false,
    needsReviewFlag: false,
  };
}

function normalizeAttempt(questionId: string, raw: unknown): QuestionAttempt {
  const base = createDefaultAttempt(questionId);
  if (!isObj(raw)) return base;
  const hint = str(raw.aiSocraticHint);
  return {
    questionId,
    selectedForPractice: bool(raw.selectedForPractice, true),
    initialAnswer: str(raw.initialAnswer),
    initialSubmitted: bool(raw.initialSubmitted),
    hitRubricIds: [...new Set(strArr(raw.hitRubricIds))],
    ...(hint ? { aiSocraticHint: hint } : {}),
    upgradedAnswer: str(raw.upgradedAnswer),
    upgradeCompleted: bool(raw.upgradeCompleted),
    needsReviewFlag: bool(raw.needsReviewFlag),
  };
}

export function normalizeSession(raw: unknown, passageIdOverride?: string): SessionRecord | null {
  if (!isObj(raw)) return null;
  const passageId = passageIdOverride || str(raw.passageId).trim();
  if (!passageId) return null;
  const base = createEmptySession(passageId);

  const usedMarks = new Set<string>();
  const marks: TextAnnotationMark[] = arr(raw.marks)
    .filter(isObj)
    .filter((m) => str(m.text).trim())
    .map((m, i) => {
      const off = num(m.startOffset, NaN);
      return {
        id: uniqueId(str(m.id).trim() || `m-legacy-${i}`, usedMarks),
        paraIndex: num(m.paraIndex, 0),
        text: str(m.text),
        markType: oneOf(m.markType, MARK_TYPES, 'fact'),
        createdAt: str(m.createdAt) || base.updatedAt,
        ...(Number.isInteger(off) && off >= 0 ? { startOffset: off } : {}),
      };
    });

  const step4SelectedEmotions: SelectedSubEmotion[] = arr(raw.step4SelectedEmotions)
    .filter(isObj)
    .map((e) => {
      const idx = posInt(e.evidenceParaIndex);
      const quote = str(e.evidenceQuote);
      return {
        word: str(e.word).trim(),
        umbrellaId: str(e.umbrellaId),
        perspective: oneOf(e.perspective, PERSPECTIVES, 'character'),
        ...(idx !== undefined ? { evidenceParaIndex: idx } : {}),
        ...(quote ? { evidenceQuote: quote } : {}),
      };
    })
    .filter((e) => e.word);

  const usedClaims = new Set<string>();
  const rawClaims = arr(raw.step4Claims);
  let step4Claims: EmotionClaim[] = rawClaims
    .filter(isObj)
    .map((c, i) => {
      const idx = posInt(c.evidenceParaIndex);
      const quote = str(c.evidenceQuote);
      const category = (EMOTION_CATEGORIES as readonly unknown[]).includes(c.category)
        ? (c.category as EmotionCategory)
        : undefined;
      return {
        id: uniqueId(str(c.id).trim() || `claim-legacy-${i}`, usedClaims),
        stageLabel: str(c.stageLabel).trim(),
        holderRole: oneOf(c.holderRole, HOLDER_ROLES, 'character'),
        target: str(c.target),
        ...(idx !== undefined ? { evidenceParaIndex: idx } : {}),
        ...(quote ? { evidenceQuote: quote } : {}),
        umbrellaId: str(c.umbrellaId).trim(),
        word: str(c.word).trim(),
        ...(category ? { category } : {}),
        source: oneOf(c.source, CLAIM_SOURCES, 'dict'),
      };
    });

  // Backwards-compatible migration: lift legacy step4SelectedEmotions into step4Claims on first load.
  if (step4Claims.length === 0 && step4SelectedEmotions.length > 0) {
    step4Claims = step4SelectedEmotions.map((e, i) => ({
      id: uniqueId(`claim-migrated-${i}`, usedClaims),
      stageLabel: step4SelectedEmotions.length === 1 ? '核心落点' : `锚点 ${i + 1}`,
      holderRole: e.perspective === 'author' ? 'author' : 'character',
      target: '',
      ...(e.evidenceParaIndex !== undefined ? { evidenceParaIndex: e.evidenceParaIndex } : {}),
      ...(e.evidenceQuote ? { evidenceQuote: e.evidenceQuote } : {}),
      umbrellaId: e.umbrellaId,
      word: e.word,
      source: 'dict' as const,
    }));
  }

  const rawPattern = (EMOTION_PATTERNS as readonly unknown[]).includes(raw.step4Pattern)
    ? (raw.step4Pattern as EmotionPattern)
    : step4Claims.length === 1
      ? ('single-focus' as const)
      : step4Claims.length > 1
        ? ('arc-shift' as const)
        : undefined;

  const usedProbes = new Set<string>();
  const step5Probes: Step5ProbeRecord[] = arr(raw.step5Probes)
    .filter(isObj)
    .filter((p) => str(p.word).trim())
    .map((p, i) => {
      const idx = posInt(p.paraIndex);
      const src = str(p.sourceMarkId);
      const lens = normalizeWordLens(p.lens);
      const lever = (THINKING_LEVERS as readonly unknown[]).includes(p.lever)
        ? (p.lever as ThinkingLever)
        : WORD_LENS_META[lens].defaultLever;
      const swapCandidate = str(p.swapCandidate);
      const shellTag = str(p.shellTag).trim();
      const linkedEmotionWords = [...new Set(strArr(p.linkedEmotionWords))];
      const outputMode = (STEP5_OUTPUT_MODES as readonly unknown[]).includes(p.outputMode)
        ? (p.outputMode as Step5OutputMode)
        : 'appreciation';
      const examDraft = str(p.examDraft);
      return {
        id: uniqueId(str(p.id).trim() || `probe-legacy-${i}`, usedProbes),
        word: str(p.word).trim(),
        ...(idx !== undefined ? { paraIndex: idx } : {}),
        lens,
        lever,
        ...(swapCandidate ? { swapCandidate } : {}),
        note: str(p.note),
        ...(shellTag ? { shellTag } : {}),
        ...(linkedEmotionWords.length > 0 ? { linkedEmotionWords } : {}),
        outputMode,
        ...(examDraft ? { examDraft } : {}),
        ...(typeof p.examDraftEdited === 'boolean' ? { examDraftEdited: p.examDraftEdited } : {}),
        ...(src ? { sourceMarkId: src } : {}),
      };
    });

  const questionAttempts: Record<string, QuestionAttempt> = {};
  if (isObj(raw.questionAttempts)) {
    for (const [qid, att] of Object.entries(raw.questionAttempts)) {
      // JSON.parse keeps "__proto__" as an own key; also guard constructor/prototype keys.
      if (FORBIDDEN_RECORD_KEYS.has(qid)) continue;
      questionAttempts[qid] = normalizeAttempt(qid, att);
    }
  }

  const passageFile = str(raw.passageFile).trim();
  const lastClientId = str(raw.lastClientId).trim();

  return {
    ...base,
    ...(passageFile ? { passageFile } : {}),
    updatedAt: str(raw.updatedAt) || base.updatedAt,
    rev: nonNegInt(raw.rev, 0),
    ...(lastClientId ? { lastClientId } : {}),
    marks,
    examQuickAnchor: str(raw.examQuickAnchor),
    examQuickWords: str(raw.examQuickWords),
    step1Slices: str(raw.step1Slices),
    step1VerifiedZeroHallucination: bool(raw.step1VerifiedZeroHallucination),
    step1UnlockedNext: bool(raw.step1UnlockedNext),
    step2BlindGuess: str(raw.step2BlindGuess),
    step2SelectedIds: [...new Set(strArr(raw.step2SelectedIds))],
    step2CustomNote: str(raw.step2CustomNote),
    step2UnlockedNext: bool(raw.step2UnlockedNext),
    step3SelectedUmbrellaIds: [...new Set(strArr(raw.step3SelectedUmbrellaIds))],
    ...(rawPattern ? { step4Pattern: rawPattern } : {}),
    step4Claims,
    step4BlindGuess: str(raw.step4BlindGuess),
    step4SelectedEmotions,
    step4CompositeDraft: str(raw.step4CompositeDraft),
    step4AnchorEdited: bool(raw.step4AnchorEdited),
    step4UnlockedNext: bool(raw.step4UnlockedNext),
    step5Probes,
    step5UnlockedNext: bool(raw.step5UnlockedNext),
    questionAttempts,
  };
}

/* ------------------------------ themes ------------------------------ */

const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SAFE_RGB_COLOR_RE =
  /^rgba?\(\s*[+-]?(?:\d+\.?\d*|\.\d+)%?(?:\s*,\s*|\s+)[+-]?(?:\d+\.?\d*|\.\d+)%?(?:\s*,\s*|\s+)[+-]?(?:\d+\.?\d*|\.\d+)%?(?:\s*[,/]\s*[+-]?(?:\d+\.?\d*|\.\d+)%?)?\s*\)$/i;
const SAFE_HSL_COLOR_RE =
  /^hsla?\(\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:deg|rad|grad|turn)?(?:\s*,\s*|\s+)[+-]?(?:\d+\.?\d*|\.\d+)%(?:\s*,\s*|\s+)[+-]?(?:\d+\.?\d*|\.\d+)%(?:\s*[,/]\s*[+-]?(?:\d+\.?\d*|\.\d+)%?)?\s*\)$/i;
const SAFE_NAMED_COLOR_RE = /^[a-zA-Z]{1,30}$/;
const UNSAFE_CSS_TOKEN_RE = /[;{}"'\\<>]|(?:url|expression|var)\s*\(/i;
const UNSAFE_CSS_FONT_RE = /[;{}<>\\()\u0000-\u001f\u007f]|\/\*|\*\/|(?:url|expression|var)\s*\(/i;

function isSafeCssColor(v: string): boolean {
  if (UNSAFE_CSS_TOKEN_RE.test(v)) return false;
  return (
    SAFE_HEX_COLOR_RE.test(v) ||
    SAFE_RGB_COLOR_RE.test(v) ||
    SAFE_HSL_COLOR_RE.test(v) ||
    SAFE_NAMED_COLOR_RE.test(v)
  );
}

function isSafeCssFont(v: string): boolean {
  return !UNSAFE_CSS_FONT_RE.test(v);
}

export function normalizeTheme(raw: unknown): NormalizeResult<ThemeConfig> {
  if (!isObj(raw)) return { ok: false, error: '主题不是合法的 JSON 对象' };
  const id = str(raw.id).trim();
  const name = str(raw.name).trim();
  if (!id || !name) return { ok: false, error: '缺少主题 ID 或名称' };
  const fonts = isObj(raw.fonts) ? raw.fonts : {};
  const colors = isObj(raw.colors) ? raw.colors : {};
  const deco = isObj(raw.decorations) ? raw.decorations : {};

  const mergedColors = { ...DEFAULT_THEME_COLORS };
  for (const key of Object.keys(DEFAULT_THEME_COLORS) as (keyof ThemeConfig['colors'])[]) {
    const v = str(colors[key]).trim();
    if (!v) continue;
    if (!isSafeCssColor(v)) {
      return { ok: false, error: `主题颜色「${key}」包含不安全的 CSS 值` };
    }
    mergedColors[key] = v;
  }

  const normalizedFonts = { ...DEFAULT_THEME_FONTS };
  for (const key of Object.keys(DEFAULT_THEME_FONTS) as (keyof ThemeConfig['fonts'])[]) {
    const v = str(fonts[key]).trim();
    if (!v) continue;
    if (!isSafeCssFont(v)) {
      return { ok: false, error: `主题字体「${key}」包含不安全的 CSS 值` };
    }
    normalizedFonts[key] = v;
  }

  return {
    ok: true,
    warnings: [],
    value: {
      id,
      name,
      description: str(raw.description) || undefined,
      isBuiltIn: raw.isBuiltIn === true ? true : undefined,
      fonts: normalizedFonts,
      colors: mergedColors,
      decorations: {
        paperVignette: bool(deco.paperVignette, true),
        cornerStyle: oneOf(deco.cornerStyle, CORNER_STYLES, 'ornate-gold'),
        stepBadgeStyle: oneOf(deco.stepBadgeStyle, BADGE_STYLES, 'wax-seal'),
      },
    },
  };
}

/* ------------------------------ config ------------------------------ */

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** Extracts the URL origin (scheme + host + port), or null if invalid/opaque. */
export function getUrlOrigin(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return u.origin === 'null' ? null : u.origin;
  } catch {
    return null;
  }
}

/**
 * Validates AI base URL: allows https:// anywhere, allows http:// ONLY for local loopback
 * hosts (127.0.0.1 / localhost / [::1]) so local Ollama/LM Studio still works.
 */
export function validateAiBaseUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: '大模型 Base URL 不能为空' };
  }
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return { ok: false, error: '大模型 Base URL 格式不合法，请输入完整的 http(s):// 地址' };
  }
  if (u.protocol === 'https:') {
    return { ok: true, url: trimmed.replace(/\/+$/, '') };
  }
  if (u.protocol === 'http:') {
    const host = u.hostname.toLowerCase();
    if (LOOPBACK_HOSTS.has(host)) {
      return { ok: true, url: trimmed.replace(/\/+$/, '') };
    }
    return {
      ok: false,
      error: '安全限制：非本机地址仅允许使用 https:// 协议，http:// 仅限本机回环地址（127.0.0.1 / localhost / [::1]）',
    };
  }
  return { ok: false, error: '大模型 Base URL 仅支持 https:// 或本机 http:// 协议' };
}

/** Normalizes a full config (missing fields fall back to defaults). */
export function normalizeConfig(raw: unknown): AppConfig {
  const src = isObj(raw) ? raw : {};
  const ai = isObj(src.ai) ? src.ai : {};
  return {
    activeThemeId: str(src.activeThemeId).trim() || DEFAULT_CONFIG.activeThemeId,
    defaultScaffoldLevel: oneOf(src.defaultScaffoldLevel, SCAFFOLD_LEVELS, DEFAULT_CONFIG.defaultScaffoldLevel),
    readingFontSize: Math.round(
      clamp(num(src.readingFontSize, DEFAULT_CONFIG.readingFontSize), FONT_SIZE_RANGE.min, FONT_SIZE_RANGE.max)
    ),
    leftPaneWidthPercent:
      Math.round(
        clamp(num(src.leftPaneWidthPercent, DEFAULT_CONFIG.leftPaneWidthPercent), LEFT_PANE_RANGE.min, LEFT_PANE_RANGE.max) * 10
      ) / 10,
    ai: {
      baseUrl: str(ai.baseUrl, DEFAULT_CONFIG.ai.baseUrl).trim(),
      apiKey: str(ai.apiKey).trim(),
      model: str(ai.model, DEFAULT_CONFIG.ai.model).trim(),
    },
  };
}

/** Applies a partial patch (only whitelisted fields) on top of a full config. */
export function applyConfigPatch(current: AppConfig, patch: unknown): AppConfig {
  if (!isObj(patch)) return current;
  const next: Record<string, unknown> = { ...current, ai: { ...current.ai } };
  for (const key of ['activeThemeId', 'defaultScaffoldLevel', 'readingFontSize', 'leftPaneWidthPercent'] as const) {
    if (key in patch) next[key] = patch[key];
  }
  if (isObj(patch.ai)) {
    const ai = next.ai as Record<string, unknown>;
    for (const key of ['baseUrl', 'apiKey', 'model'] as const) {
      if (typeof patch.ai[key] === 'string') ai[key] = patch.ai[key];
    }
    // Prevent exfiltrating a saved API key when switching baseUrl to a different origin without a new key.
    if (
      typeof patch.ai.baseUrl === 'string' &&
      typeof patch.ai.apiKey !== 'string' &&
      getUrlOrigin(current.ai.baseUrl) !== getUrlOrigin(patch.ai.baseUrl)
    ) {
      ai.apiKey = '';
    }
  }
  return normalizeConfig(next);
}

/** Validates an LLM rubric diagnosis reply against the question's rubric ids. */
export function normalizeDiagnosis(raw: unknown, validRubricIds: string[]): { hitRubricIds: string[]; socraticHint: string } {
  const src = isObj(raw) ? raw : {};
  const valid = new Set(validRubricIds);
  const hits = Array.isArray(src.hitRubricIds) ? src.hitRubricIds : [];
  return {
    hitRubricIds: [...new Set(hits.filter((x): x is string => typeof x === 'string' && valid.has(x)))],
    socraticHint: safeSliceUtf16(str(src.socraticHint).trim(), 400),
  };
}
