import express from 'express';
import cors from 'cors';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppConfig, ArchetypeItem, EmotionUmbrella, PassagePack, PassageQuestion, SessionRecord, ThemeConfig } from '../src/types/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const DIRS = {
  dictionaries: path.join(DATA_DIR, 'dictionaries'),
  themes: path.join(DATA_DIR, 'themes'),
  passages: path.join(DATA_DIR, 'passages'),
  sessions: path.join(DATA_DIR, 'sessions'),
};

const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

const DEFAULT_CONFIG: AppConfig = {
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

async function ensureDirs() {
  for (const dir of Object.values(DIRS)) {
    await fs.mkdir(dir, { recursive: true });
  }
  try {
    await fs.access(CONFIG_PATH);
  } catch {
    await fs.writeFile(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf-8');
  }
}

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function readJsonDir<T>(dirPath: string): Promise<T[]> {
  try {
    const entries = await fs.readdir(dirPath);
    const jsonFiles = entries.filter((f) => f.endsWith('.json')).sort();
    const results: T[] = [];
    for (const file of jsonFiles) {
      try {
        const content = await fs.readFile(path.join(dirPath, file), 'utf-8');
        results.push(JSON.parse(content) as T);
      } catch (err) {
        console.warn(`Failed reading ${file}:`, err);
      }
    }
    return results;
  } catch {
    return [];
  }
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80) || `item-${Date.now()}`;
}

function extractJsonObject(rawText: string): string {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) return fenceMatch[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

async function callOpenAICompatible(config: AppConfig, systemPrompt: string, userPrompt: string): Promise<string> {
  const baseUrl = (config.ai.baseUrl || '').replace(/\/+$/, '');
  const apiKey = (config.ai.apiKey || '').trim();
  const model = (config.ai.model || '').trim();
  if (!baseUrl || !apiKey || !model) {
    throw new Error('请先在右上角「设置」中填入大模型 Base URL、API Key 与模型名称（或直接在 Antigravity 对话中生成题包放入 data/passages/）。');
  }

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.25,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!resp.ok) {
    const errBody = await resp.text();
    throw new Error(`大模型接口返回错误 (${resp.status}): ${errBody.slice(0, 240)}`);
  }

  const data = (await resp.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('大模型返回内容为空');
  }
  return content;
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

app.get('/api/bootstrap', async (_req, res) => {
  try {
    await ensureDirs();
    const [config, archetypes, emotions, themes, passages, sessions] = await Promise.all([
      readJsonFile<AppConfig>(CONFIG_PATH, DEFAULT_CONFIG),
      readJsonFile<ArchetypeItem[]>(path.join(DIRS.dictionaries, 'archetypes_9plus6.json'), []),
      readJsonFile<EmotionUmbrella[]>(path.join(DIRS.dictionaries, 'emotions_8umbrellas.json'), []),
      readJsonDir<ThemeConfig>(DIRS.themes),
      readJsonDir<PassagePack>(DIRS.passages),
      readJsonDir<SessionRecord>(DIRS.sessions),
    ]);
    res.json({ config: { ...DEFAULT_CONFIG, ...config }, archetypes, emotions, themes, passages, sessions });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.put('/api/config', async (req, res) => {
  try {
    await ensureDirs();
    const current = await readJsonFile<AppConfig>(CONFIG_PATH, DEFAULT_CONFIG);
    const next: AppConfig = {
      ...current,
      ...req.body,
      ai: {
        ...current.ai,
        ...(req.body.ai || {}),
      },
    };
    await fs.writeFile(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf-8');
    res.json(next);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post('/api/themes', async (req, res) => {
  try {
    await ensureDirs();
    const theme = req.body as ThemeConfig;
    if (!theme?.id || !theme?.name) {
      res.status(400).json({ error: '缺少主题 ID 或名称' });
      return;
    }
    const safeId = sanitizeId(theme.id);
    const saved: ThemeConfig = { ...theme, id: safeId };
    await fs.writeFile(path.join(DIRS.themes, `${safeId}.json`), JSON.stringify(saved, null, 2), 'utf-8');
    res.json(saved);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.delete('/api/themes/:id', async (req, res) => {
  try {
    const safeId = sanitizeId(req.params.id);
    const targetPath = path.join(DIRS.themes, `${safeId}.json`);
    const existing = await readJsonFile<ThemeConfig | null>(targetPath, null);
    if (existing?.isBuiltIn) {
      res.status(400).json({ error: '内置预设主题不可删除，您可以克隆新建自定义主题' });
      return;
    }
    await fs.unlink(targetPath);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post('/api/passages', async (req, res) => {
  try {
    await ensureDirs();
    const pack = req.body as PassagePack;
    if (!pack?.title || !Array.isArray(pack?.paragraphs)) {
      res.status(400).json({ error: '题包格式不完整，需包含标题与段落列表' });
      return;
    }
    const safeId = sanitizeId(pack.id || `passage-${Date.now()}`);
    const saved: PassagePack = {
      ...pack,
      id: safeId,
      createdAt: pack.createdAt || new Date().toISOString(),
    };
    await fs.writeFile(path.join(DIRS.passages, `${safeId}.json`), JSON.stringify(saved, null, 2), 'utf-8');
    res.json(saved);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.delete('/api/passages/:id', async (req, res) => {
  try {
    const safeId = sanitizeId(req.params.id);
    const targetPath = path.join(DIRS.passages, `${safeId}.json`);
    await fs.unlink(targetPath);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.put('/api/sessions/:id', async (req, res) => {
  try {
    await ensureDirs();
    const safeId = sanitizeId(req.params.id);
    const session: SessionRecord = {
      ...(req.body as SessionRecord),
      id: safeId,
      updatedAt: new Date().toISOString(),
    };
    await fs.writeFile(path.join(DIRS.sessions, `${safeId}.json`), JSON.stringify(session, null, 2), 'utf-8');
    res.json(session);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post('/api/ai/parse-passage', async (req, res) => {
  try {
    await ensureDirs();
    const config = await readJsonFile<AppConfig>(CONFIG_PATH, DEFAULT_CONFIG);
    const { title, author, gradeLevel, genreLight, rawText, rawQuestions } = req.body as {
      title: string;
      author?: string;
      gradeLevel: PassagePack['gradeLevel'];
      genreLight: PassagePack['genreLight'];
      rawText: string;
      rawQuestions: string;
    };

    if (!rawText?.trim()) {
      res.status(400).json({ error: '请粘贴阅读原文内容' });
      return;
    }

    const systemPrompt = `你是国内顶尖初中语文教研员与“文学批评五步法”本土化专家。
请将用户提供的阅读原文与考题，严格解析为符合以下 TypeScript 接口的纯 JSON 对象（不要输出任何解释文字，只输出合法 JSON）：
- 母题 ID 必须从以下校准集合中选择：
  现代文A面：A1(成长阵痛与道德抉择), A2(自然万物生命韧性与生态悲悯), A3(亲情羁绊与迟到的读懂), A4(良师益友点亮与知音离别), A5(平凡小人物尊严与微末善意), A6(世态炎凉与人性弱点审视), A7(故园乡愁与时代变迁), A8(文化寻根与传统匠心坚守), A9(家国大义与无名奉献坚守)
  古诗词B面：B1(忧国报国与边塞豪情), B2(羁旅漂泊与游子乡愁), B3(友人送别与知音劝勉), B4(山水田园与闲适淡泊), B5(逆境突围与登高哲思), B6(咏史怀古与兴亡沧桑)
- 核心情绪大伞 ID 必须从 U1..U8 中选择：
  U1(欣喜·期盼·豪迈), U2(感动·爱敬·悲悯), U3(悲伤·失落·愧悔), U4(怀念·眷恋·孤寂), U5(焦虑·纠结·惊惧), U6(惊叹·震撼·敬畏), U7(反感·愤怒·讽刺), U8(宁静·闲适·旷达)
- rubricPoints 必须按体制内“外壳保底(shell) + 事实还原(step1) + 选词深意(step5) + 细分情绪(step4) + 母题升华(step2)”拆解出清晰且不直接剧透原句答案的检核提示 criterionHint。
- 如果用户未提供题目，请根据中考命题规范自动命制 2 道高质量核心主观题（如词句赏析题 + 深层含义/情感探究题）。

JSON 结构模板：
{
  "id": "custom-xxx",
  "title": "标题",
  "author": "作者",
  "gradeLevel": "6年级",
  "genreLight": "green-prose",
  "genreLabel": "写人记事散文",
  "paragraphs": [{ "index": 1, "text": "段落原文", "annotations": [{ "word": "难词", "note": "注释" }] }],
  "parentGuide": {
    "step1Facts": ["切片1", "切片2"],
    "pitfallAlert": "孩子最易漏读或瞎脑补的提醒",
    "step2ArchetypeIds": ["A3"],
    "step2ExperienceNote": "普通人在什么时刻会有同款人生滋味",
    "step3UmbrellaIds": ["U7", "U2"],
    "step4SubEmotions": [{ "word": "愧疚自责", "perspective": "character", "evidenceParaIndex": 2, "evidenceQuote": "原文短句" }],
    "step5KeyWords": [{ "word": "精妙词", "paraIndex": 2, "lens": "swap-compare", "analysis": "换词/联想/反差深度剖析" }],
    "socraticPrompts": ["追问1", "追问2", "追问3", "追问4"]
  },
  "questions": [{
    "id": "q1",
    "type": "appreciation",
    "score": 4,
    "stem": "题干",
    "targetParaIndices": [2],
    "formulaHint": "外壳保底 + Step1事实画面 + Step5选词张力 + Step4细腻子情绪",
    "rubricPoints": [
      { "id": "r1", "stepTag": "shell", "score": 1, "criterionHint": "点明描写/修辞手法名称" },
      { "id": "r2", "stepTag": "step1", "score": 1, "criterionHint": "概括该句还原的具体动作画面" },
      { "id": "r3", "stepTag": "step5", "score": 1, "criterionHint": "分析为何选该词而非普通词的语境力度" },
      { "id": "r4", "stepTag": "step4", "score": 1, "criterionHint": "点出人物内心两层具体子情绪" }
    ],
    "modelAnswer": "完整满分标杆答案",
    "modelAnswerBreakdown": [
      { "tag": "①手法外壳", "stepTag": "shell", "text": "..." },
      { "tag": "②事实还原", "stepTag": "step1", "text": "..." },
      { "tag": "③选词深意", "stepTag": "step5", "text": "..." },
      { "tag": "④子情绪与母题", "stepTag": "step4", "text": "..." }
    ]
  }]
}`;

    const userPrompt = `标题：${title || '未命名阅读篇目'}
作者：${author || '佚名'}
适用年级：${gradeLevel || '6年级'}
文体红绿灯：${genreLight || 'green-prose'}

【阅读原文】：
${rawText}

【附带考题（若为空请自动命制2道高质量主观题）】：
${rawQuestions || '（请自动命制2道核心主观题）'}`;

    const rawReply = await callOpenAICompatible(config, systemPrompt, userPrompt);
    const parsed = JSON.parse(extractJsonObject(rawReply)) as PassagePack;
    const safeId = sanitizeId(`custom-${Date.now()}`);
    const saved: PassagePack = {
      ...parsed,
      id: safeId,
      title: parsed.title || title || '新导入篇目',
      gradeLevel: parsed.gradeLevel || gradeLevel || '6年级',
      genreLight: parsed.genreLight || genreLight || 'green-prose',
      createdAt: new Date().toISOString(),
    };

    await fs.writeFile(path.join(DIRS.passages, `${safeId}.json`), JSON.stringify(saved, null, 2), 'utf-8');
    res.json(saved);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/ai/diagnose-answer', async (req, res) => {
  try {
    const config = await readJsonFile<AppConfig>(CONFIG_PATH, DEFAULT_CONFIG);
    const { passageTitle, question, initialAnswer } = req.body as {
      passageTitle: string;
      question: PassageQuestion;
      initialAnswer: string;
    };

    const systemPrompt = `你是温和而敏锐的初中语文苏格拉底阅读教练。
请对照题目的 rubricPoints（采分点列表），诊断六年级学生的“初答”命中了哪些采分点 ID，漏掉了哪些采分点 ID，并给出 1-2 句启发式补漏追问（socraticHint）。
【铁律】：绝不允许直接把标准答案原句写出来让学生照抄！只能点出他漏掉了哪一步（如漏了手法外壳、把情绪只写成了笼统的难过/喜爱、用了“生动形象”套话却没解释选词原因），并用提问引导他自己写出“二次升格版”。
仅输出如下合法 JSON：
{
  "hitRubricIds": ["r1"],
  "socraticHint": "启发式补漏追问提示（80字以内）"
}`;

    const userPrompt = `篇目：《${passageTitle}》
题目（${question.score}分）：${question.stem}
采分点标准：${JSON.stringify(question.rubricPoints)}
内部参考标杆（严禁直接剧透给学生）：${question.modelAnswer}
学生的初答：${initialAnswer}`;

    const rawReply = await callOpenAICompatible(config, systemPrompt, userPrompt);
    const parsed = JSON.parse(extractJsonObject(rawReply)) as {
      hitRubricIds: string[];
      socraticHint: string;
    };
    res.json(parsed);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Serve built frontend in production/start mode
app.use(express.static(DIST_DIR));
app.get('*', async (req, res, next) => {
  if (req.path.startsWith('/api')) {
    next();
    return;
  }
  try {
    const indexHtml = path.join(DIST_DIR, 'index.html');
    await fs.access(indexHtml);
    res.sendFile(indexHtml);
  } catch {
    res.status(200).send('前端尚未构建，请运行 npm run dev 或 npm run build。');
  }
});

const PORT = Number(process.env.PORT) || 3721;
ensureDirs().then(() => {
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`[yuwen-reading-forge] Local server listening at http://127.0.0.1:${PORT}`);
  });
});
