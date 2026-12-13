export type ScaffoldLevel = 'L1' | 'L2' | 'L3';
export type ViewMode = 'challenge' | 'guide';
export type GenreLight = 'green-prose' | 'green-poetry' | 'yellow-classical' | 'red-nonliterary';
export type QuestionType = 'summary' | 'appreciation' | 'meaning' | 'psychology' | 'character' | 'function';
export type WordLens =
  | 'kinetic-precision'
  | 'figurative-transfer'
  | 'contrast-irony'
  | 'function-rhythm'
  | 'detail-voice';
export type ThinkingLever = 'swap' | 'delete' | 'anomaly';
export type Step5OutputMode = 'appreciation' | 'delete-swap';
export type StepTag = 'shell' | 'step1' | 'step2' | 'step4' | 'step5';
export type EmotionCategory = 'emotion' | 'attitude' | 'mood';
export type EmotionRole = 'character' | 'author';
export type EmotionPattern = 'single-focus' | 'arc-shift' | 'coexist-tension' | 'dual-layer';
export type HolderRole = 'character' | 'narrator-then' | 'narrator-now' | 'author';

export interface ArchetypeItem {
  id: string;
  side: 'A' | 'B';
  domain: string;
  title: string;
  humanExperience: string;
  sloganTrap: string;
  textbookAnchors: string[];
  examWeightNote: string;
}

export interface SubEmotionItem {
  word: string;
  category?: EmotionCategory;
  applicableRoles?: EmotionRole[];
  perspective: EmotionRole;
  intensity: 1 | 2 | 3;
  ladder?: string;
  examPhrase?: string;
  kidScene: string;
  contrastNote?: string;
}

export interface EmotionUmbrella {
  id: string;
  name: string;
  subtitle: string;
  plutchikAxis: string;
  plainWords?: string[];
  subEmotions: SubEmotionItem[];
}

export interface ThemeConfig {
  id: string;
  name: string;
  description?: string;
  isBuiltIn?: boolean;
  fonts: {
    reading: string;
    ui: string;
    heading: string;
  };
  colors: {
    appBg: string;
    topBarBg: string;
    topBarText: string;
    leftPaperBg: string;
    leftPaperText: string;
    rightPanelBg: string;
    cardBg: string;
    cardBorder: string;
    textPrimary: string;
    textMuted: string;
    accentPrimary: string;
    accentGold: string;
    markFact: string;
    markTurn: string;
    markWord: string;
  };
  decorations: {
    paperVignette: boolean;
    cornerStyle: 'ornate-gold' | 'classic-line' | 'minimal-round';
    stepBadgeStyle: 'wax-seal' | 'ink-stamp' | 'modern-pill';
  };
}

export interface ParagraphAnnotation {
  word: string;
  note: string;
}

export interface PassageParagraph {
  index: number;
  text: string;
  annotations?: ParagraphAnnotation[];
}

export interface RubricPoint {
  id: string;
  stepTag: StepTag;
  score: number;
  criterionHint: string;
}

export interface PassageQuestion {
  id: string;
  type: QuestionType;
  score: number;
  stem: string;
  targetParaIndices: number[];
  formulaHint: string;
  rubricPoints: RubricPoint[];
  modelAnswer: string;
  modelAnswerBreakdown: {
    tag: string;
    stepTag: StepTag;
    text: string;
  }[];
}

export interface ParentGuideSubEmotion {
  word: string;
  perspective: EmotionRole;
  holderRole?: HolderRole;
  stageLabel?: string;
  target?: string;
  umbrellaId?: string;
  category?: EmotionCategory;
  evidenceParaIndex: number;
  evidenceQuote: string;
}

export interface ParentGuide {
  step1Facts: string[];
  pitfallAlert: string;
  step2ArchetypeIds: string[];
  step2ExperienceNote: string;
  step3UmbrellaIds: string[];
  step4Pattern?: EmotionPattern;
  step4SubEmotions: ParentGuideSubEmotion[];
  step5KeyWords: {
    word: string;
    paraIndex: number;
    lens: WordLens;
    matchTokens?: string[];
    analysis: string;
  }[];
  socraticPrompts: string[];
  classicalGlossary?: { word: string; meaning: string }[];
}

export interface PassagePack {
  id: string;
  title: string;
  author?: string;
  dynastyOrPeriod?: string;
  gradeLevel: '6年级' | '7年级' | '8年级' | '9年级';
  genreLight: GenreLight;
  genreLabel: string;
  isSeed?: boolean;
  createdAt?: string;
  paragraphs: PassageParagraph[];
  parentGuide: ParentGuide;
  questions: PassageQuestion[];
}

export interface TextAnnotationMark {
  id: string;
  paraIndex: number;
  text: string;
  markType: 'fact' | 'turn' | 'word';
  createdAt: string;
  /** Char offset of the marked text inside the paragraph's raw text (pins the exact occurrence). */
  startOffset?: number;
}

export interface SelectedSubEmotion {
  word: string;
  umbrellaId: string;
  perspective: EmotionRole;
  evidenceParaIndex?: number;
  evidenceQuote?: string;
}

export interface EmotionClaim {
  id: string;
  stageLabel: string;
  holderRole: HolderRole;
  target: string;
  evidenceParaIndex?: number;
  evidenceQuote?: string;
  umbrellaId: string;
  word: string;
  category?: EmotionCategory;
  source: 'dict' | 'plain' | 'custom';
}

export interface Step5ProbeRecord {
  id: string;
  word: string;
  paraIndex?: number;
  lens: WordLens;
  lever?: ThinkingLever;
  swapCandidate?: string;
  note: string;
  shellTag?: string;
  linkedEmotionWords?: string[];
  outputMode?: Step5OutputMode;
  examDraft?: string;
  examDraftEdited?: boolean;
  /** Mark that created this probe (★ 送第5步抠词), if any. */
  sourceMarkId?: string;
}

export interface QuestionAttempt {
  questionId: string;
  selectedForPractice: boolean;
  initialAnswer: string;
  initialSubmitted: boolean;
  hitRubricIds: string[];
  aiSocraticHint?: string;
  upgradedAnswer: string;
  upgradeCompleted: boolean;
  needsReviewFlag: boolean;
}

export interface SessionRecord {
  id: string;
  passageId: string;
  /** File name in data/passages/ bound to this session (guards against external ID collision). */
  passageFile?: string;
  updatedAt: string;
  /** Monotonic per-client revision number used by the server to reject stale out-of-order saves. */
  rev?: number;
  /** Identifier of the browser tab that last persisted this session (for cross-tab conflict detection). */
  lastClientId?: string;
  marks: TextAnnotationMark[];
  examQuickAnchor: string;
  examQuickWords?: string;
  step1Slices: string;
  step1VerifiedZeroHallucination: boolean;
  step1UnlockedNext: boolean;
  step2BlindGuess: string;
  step2SelectedIds: string[];
  step2CustomNote: string;
  step2UnlockedNext: boolean;
  step3SelectedUmbrellaIds: string[];
  step4Pattern?: EmotionPattern;
  step4Claims: EmotionClaim[];
  step4BlindGuess: string;
  step4SelectedEmotions: SelectedSubEmotion[];
  step4CompositeDraft: string;
  step4AnchorEdited?: boolean;
  step4UnlockedNext: boolean;
  step5Probes: Step5ProbeRecord[];
  step5UnlockedNext: boolean;
  questionAttempts: Record<string, QuestionAttempt>;
}

export interface AppConfig {
  activeThemeId: string;
  defaultScaffoldLevel: ScaffoldLevel;
  readingFontSize: number;
  leftPaneWidthPercent: number;
  ai: {
    baseUrl: string;
    apiKey: string;
    model: string;
    /** Returned by the server instead of the real key (the key itself is never sent to the browser). */
    hasApiKey?: boolean;
  };
}

export interface BootstrapPayload {
  config: AppConfig;
  archetypes: ArchetypeItem[];
  emotions: EmotionUmbrella[];
  themes: ThemeConfig[];
  passages: PassagePack[];
  sessions: SessionRecord[];
  warnings?: string[];
}
