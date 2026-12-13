import type {
  AppConfig,
  BootstrapPayload,
  PassagePack,
  PassageQuestion,
  SessionRecord,
  ThemeConfig,
} from '../types';

export { createEmptySession, createDefaultAttempt } from './schema';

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
    try {
      const errObj = (await resp.json()) as { error?: string };
      if (errObj.error) errMsg = errObj.error;
    } catch {
      // ignore json parse failure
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
  saveSession: (session: SessionRecord, opts: { keepalive?: boolean } = {}) =>
    requestJson<SessionRecord>(`/api/sessions/${encodeURIComponent(session.passageId)}`, {
      method: 'PUT',
      body: JSON.stringify(session),
      keepalive: opts.keepalive,
    }),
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

const CLICHE_PATTERNS: { label: string; regex: RegExp; tip: string }[] = [
  {
    label: '生动形象',
    regex: /生动形象(地写出了|地表现了)?[。！；\s]*$/,
    tip: '检测到句尾停在“生动形象”——请追问第5步：换成普通词少了哪股劲儿？',
  },
  {
    label: '传神逼真',
    regex: /传神(逼真)?(地写出了|地表现了)?[。！；\s]*$/,
    tip: '“传神”只是空壳评语，请补出具体字词在语境里的动作或反差细节。',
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
  // Also warn if "生动形象" appears in a very short answer without explanation
  if (trimmed.includes('生动形象') && trimmed.length < 42 && !warnings.some((w) => w.label === '生动形象')) {
    warnings.push({
      label: '套话未展开',
      tip: '写了“生动形象”但篇幅过短，别忘了补齐“为何偏选此词（Step5）+ 对象与原文依据锚定的精准情感（Step4）”！',
    });
  }
  return warnings;
}
