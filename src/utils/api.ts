import type {
  AppConfig,
  BootstrapPayload,
  PassagePack,
  PassageQuestion,
  SessionRecord,
  ThemeConfig,
} from '../types';

export { createEmptySession, createDefaultAttempt } from './schema';

export class SessionConflictError extends Error {
  readonly status = 409;
  readonly serverSession: SessionRecord;
  constructor(message: string, serverSession: SessionRecord) {
    super(message);
    this.name = 'SessionConflictError';
    this.serverSession = serverSession;
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
    });
  } catch {
    throw new Error('无法连接本地数据服务，请确认后端已启动（npm start / start.bat）');
  }
  if (!resp.ok) {
    let errMsg = `请求失败 (${resp.status})`;
    let errObj: { error?: string; code?: string; serverSession?: SessionRecord } | null = null;
    try {
      errObj = (await resp.json()) as {
        error?: string;
        code?: string;
        serverSession?: SessionRecord;
      };
      if (errObj?.error) errMsg = errObj.error;
    } catch {
      // ignore json parse failure
    }
    if (resp.status === 409 && errObj?.serverSession) {
      throw new SessionConflictError(errMsg, errObj.serverSession);
    }
    throw new Error(errMsg);
  }
  return (await resp.json()) as T;
}

export const api = {
  bootstrap: () => requestJson<BootstrapPayload>('/api/bootstrap'),
  saveConfig: (partial: Partial<Omit<AppConfig, 'ai'>> & { ai?: Partial<AppConfig['ai']> }) =>
    requestJson<AppConfig>('/api/config', {
      method: 'PUT',
      body: JSON.stringify(partial),
    }),
  saveTheme: (theme: ThemeConfig) =>
    requestJson<ThemeConfig>('/api/themes', {
      method: 'POST',
      body: JSON.stringify(theme),
    }),
  deleteTheme: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/themes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  savePassage: (pack: unknown) =>
    requestJson<PassagePack>('/api/passages', {
      method: 'POST',
      body: JSON.stringify(pack),
    }),
  deletePassage: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/passages/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  /** keepalive lets the request survive page unload (used when flushing on tab close). */
  saveSession: (
    session: SessionRecord,
    opts: {
      keepalive?: boolean;
      clientId?: string;
      baseRev?: number;
      forceOverwrite?: boolean;
    } = {}
  ) => {
    const headers: Record<string, string> = {};
    if (opts.clientId) headers['X-Client-Id'] = opts.clientId;
    if (typeof opts.baseRev === 'number' && Number.isInteger(opts.baseRev) && opts.baseRev >= 0) {
      headers['X-Base-Rev'] = String(opts.baseRev);
    }
    if (opts.forceOverwrite) headers['X-Force-Overwrite'] = '1';
    return requestJson<SessionRecord>(`/api/sessions/${encodeURIComponent(session.passageId)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(session),
      keepalive: opts.keepalive,
    });
  },
  aiParsePassage: (payload: {
    title: string;
    author?: string;
    gradeLevel: PassagePack['gradeLevel'];
    genreLight: PassagePack['genreLight'];
    rawText: string;
    rawQuestions: string;
  }) =>
    requestJson<PassagePack>('/api/ai/parse-passage', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  aiDiagnoseAnswer: (payload: {
    passageTitle: string;
    gradeLevel?: PassagePack['gradeLevel'];
    step4AnchorSentence?: string;
    step5ProbesSummary?: string[];
    question: PassageQuestion;
    initialAnswer: string;
  }) =>
    requestJson<{ hitRubricIds: string[]; socraticHint: string }>('/api/ai/diagnose-answer', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const EMPTY_PRAISE_GROUP =
  '(?:生动形象|形象生动|具体形象|传神逼真|传神|活灵活现|栩栩如生|跃然纸上|淋漓尽致|画龙点睛|富有表现力|增强了感染力|很有画面感)';
const EMPTY_PRAISE_END_RE = new RegExp(
  `${EMPTY_PRAISE_GROUP}(?:地写出了|地表现了|地刻画了)?[。！；\\s]*$`
);
const EMPTY_PRAISE_ANY_RE = new RegExp(EMPTY_PRAISE_GROUP);
const CIRCULAR_SWAP_RE =
  /换(?:了|成其他词|成别的词)?就不(?:生动|形象|传神|准确|好了)|删(?:了|去)?就没(?:有)?这(?:种|个)?效果|不能(?:换|删)[，,]?因为原文更好|(?:显得|表达得)更(?:准确|贴切|生动)[。！；\s]*$/;

const CLICHE_PATTERNS: { label: string; regex: RegExp; tip: string }[] = [
  {
    label: '空壳评语收尾',
    regex: EMPTY_PRAISE_END_RE,
    tip: '检测到句尾停在“生动形象/传神/栩栩如生”等空壳评语——请追问第5步：这个词具体写出了哪股动作劲儿、画面质感或反差张力？',
  },
  {
    label: '循环论证空话',
    regex: CIRCULAR_SWAP_RE,
    tip: '“换了就不生动 / 更贴切”只是循环论证，不给分！请说出换/删之后，具体少了什么画面细节、心理分寸或情感力度。',
  },
  {
    label: '小学式喊口号',
    regex: /(告诉我们|教育我们)要/,
    tip: '触发喊口号预警！请用第2步“人间滋味”代替“教育我们要……”。',
  },
];

const PLAIN_EMOTION_GROUP =
  '(?:喜爱|赞美|感动|难过|伤心|高兴|开心|敬佩|悲伤|愤怒|思念|同情)';
const BARE_EMOTION_CLAUSE_RE = new RegExp(
  `(?:表达了|表现了|写出了|流露出)(?:作者|诗人|人物|“我”)?(?:深深的|强烈的|无限的|真挚的|无比的)?${PLAIN_EMOTION_GROUP}(?:(?:与|和|、)${PLAIN_EMOTION_GROUP})?(?:之情|的情感|的感情)?[。！；\\s]*$`
);
/** Evidence or specific-object grounding signals that make a plain emotion word completely valid. */
const GROUNDED_CONTEXT_RE = /[“”「」『』]|通过|因(?:为|此|其)|看到|面对|对[^，。！？]{4,}的/;

export function detectAnswerCliches(text: string): { label: string; tip: string }[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const warnings: { label: string; tip: string }[] = [];
  for (const item of CLICHE_PATTERNS) {
    if (item.regex.test(trimmed)) {
      warnings.push({ label: item.label, tip: item.tip });
    }
  }
  // Plain words (喜爱/赞美/感动/难过…) are allowed when anchored with concrete object & evidence;
  // only warn when they appear as a bare, ungrounded label without context.
  if (BARE_EMOTION_CLAUSE_RE.test(trimmed) && (trimmed.length < 36 || !GROUNDED_CONTEXT_RE.test(trimmed))) {
    warnings.push({
      label: '悬空裸标签',
      tip: '喜爱/赞美/感动/难过本身完全可用，但不能光秃秃收尾！请补出「对什么具体特质 + 原文哪处细节触发」，或按需换用更贴合程度/转变的精准词。',
    });
  }
  // Warn if empty praise words appear in a very short answer without unpacking the word craft
  if (
    EMPTY_PRAISE_ANY_RE.test(trimmed) &&
    trimmed.length < 40 &&
    !warnings.some((w) => w.label === '空壳评语收尾')
  ) {
    warnings.push({
      label: '空壳评语未展开',
      tip: '用了“生动形象/传神/栩栩如生”等评语但篇幅过短，别忘了补齐「具体字词的语境力度/画面（Step5）+ 对象与依据锚定的情感（Step4）」！',
    });
  }
  return warnings;
}
