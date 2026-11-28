import type {
  AppConfig,
  BootstrapPayload,
  PassagePack,
  PassageQuestion,
  SessionRecord,
  ThemeConfig,
} from '../types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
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
  saveConfig: (partial: Partial<AppConfig>) =>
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
  savePassage: (pack: PassagePack) =>
    requestJson<PassagePack>('/api/passages', {
      method: 'POST',
      body: JSON.stringify(pack),
    }),
  deletePassage: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/passages/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  saveSession: (session: SessionRecord) =>
    requestJson<SessionRecord>(`/api/sessions/${encodeURIComponent(session.id)}`, {
      method: 'PUT',
      body: JSON.stringify(session),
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
    question: PassageQuestion;
    initialAnswer: string;
  }) =>
    requestJson<{ hitRubricIds: string[]; socraticHint: string }>('/api/ai/diagnose-answer', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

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
    label: '笼统喜爱/赞美',
    regex: /表达了(作者|诗人)?(深深的|强烈的|无限的)?(喜爱|赞美|难过|伤心|高兴)(之情)?[。！\s]*$/,
    tip: '触发大伞词预警！请翻看第4步情绪光谱表，把笼统的“喜爱/赞美/难过”换成2个高颗粒度子情绪词。',
  },
  {
    label: '小学式喊口号',
    regex: /(告诉我们|教育我们)要/,
    tip: '触发喊口号预警！请用第2步“人间滋味”代替“教育我们要……”。',
  },
];

export function detectAnswerCliches(text: string): { label: string; tip: string }[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const warnings: { label: string; tip: string }[] = [];
  for (const item of CLICHE_PATTERNS) {
    if (item.regex.test(trimmed)) {
      warnings.push({ label: item.label, tip: item.tip });
    }
  }
  // Also warn if "生动形象" appears in a very short answer without explanation
  if (trimmed.includes('生动形象') && trimmed.length < 42 && !warnings.some((w) => w.label === '生动形象')) {
    warnings.push({
      label: '套话未展开',
      tip: '写了“生动形象”但篇幅过短，别忘了补齐“为何偏选此词（Step5）+ 细腻子情绪（Step4）”！',
    });
  }
  return warnings;
}

export function createEmptySession(passageId: string): SessionRecord {
  return {
    id: `session-${passageId}`,
    passageId,
    updatedAt: new Date().toISOString(),
    marks: [],
    examQuickAnchor: '',
    step1Slices: '',
    step1VerifiedZeroHallucination: false,
    step1UnlockedNext: false,
    step2BlindGuess: '',
    step2SelectedIds: [],
    step2CustomNote: '',
    step2UnlockedNext: false,
    step3SelectedUmbrellaIds: [],
    step4BlindGuess: '',
    step4SelectedEmotions: [],
    step4CompositeDraft: '',
    step4UnlockedNext: false,
    step5Probes: [],
    step5UnlockedNext: false,
    questionAttempts: {},
  };
}
