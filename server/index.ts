import express, { type NextFunction, type Request, type Response } from 'express';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppConfig, ArchetypeItem, EmotionUmbrella, PassagePack, SessionRecord, ThemeConfig } from '../src/types/index.ts';
import {
  DEFAULT_CONFIG,
  GENRE_LIGHTS,
  GRADE_LEVELS,
  applyConfigPatch,
  cleanIdChars,
  normalizeConfig,
  normalizeDiagnosis,
  normalizePassage,
  normalizeQuestion,
  normalizeSession,
  normalizeTheme,
  safeSliceUtf16,
  sanitizeId,
  validateAiBaseUrl,
} from '../src/utils/schema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = process.env.YUWEN_DATA_DIR
  ? path.resolve(process.env.YUWEN_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const DIRS = {
  dictionaries: path.join(DATA_DIR, 'dictionaries'),
  themes: path.join(DATA_DIR, 'themes'),
  passages: path.join(DATA_DIR, 'passages'),
  sessions: path.join(DATA_DIR, 'sessions'),
};

const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const PORT = Number(process.env.PORT) || 3721;
const DEV_PORT = 5173;
const LLM_TIMEOUT_MS = 90_000;

/* ========================= Security: host / origin allow-list ========================= */
// The server only binds 127.0.0.1, but any web page the user visits could still try to call it
// (CSRF / DNS-rebinding). Only accept our own Host and Origin values. No CORS headers are sent.
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ALLOWED_ORIGINS = new Set(
  [PORT, DEV_PORT].flatMap((p) => [`http://127.0.0.1:${p}`, `http://localhost:${p}`])
);

/* ========================= Helpers ========================= */

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Serializes async work per key (prevents read-modify-write races on the same file). */
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  const tail = run.catch(() => undefined);
  locks.set(key, tail);
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key);
  });
  return run;
}

const idKey = (id: string) => id.toLowerCase();
const fileLockKey = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));

/** Write to a temp file then rename, so readers never observe a half-written JSON file. */
async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, filePath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      const retryable = code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';
      if (!retryable || attempt >= 6) {
        await fs.rm(tmp, { force: true }).catch(() => undefined);
        throw err;
      }
      await sleep(40 * (attempt + 1)); // Windows: file briefly locked by AV / indexer
    }
  }
}

/** Returns undefined when the file does not exist; throws on any other error (incl. bad JSON). */
async function readJsonOptional(filePath: string): Promise<unknown> {
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
  return JSON.parse(raw.replace(/^\uFEFF/, ''));
}

async function listJsonFiles(dirPath: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dirPath);
    return entries.filter((f) => f.toLowerCase().endsWith('.json')).sort();
  } catch {
    return [];
  }
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function uniqueIn(base: string, used: Set<string>): string {
  let id = base;
  let n = 2;
  while (used.has(idKey(id))) id = `${base}-${n++}`;
  return id;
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

function parseLlmJson(rawReply: string): unknown {
  try {
    return JSON.parse(extractJsonObject(rawReply));
  } catch {
    throw new HttpError(502, '大模型返回的内容不是合法 JSON，请重试或更换模型');
  }
}

async function ensureDirs() {
  for (const dir of Object.values(DIRS)) {
    await fs.mkdir(dir, { recursive: true });
  }
  if (!(await fileExists(CONFIG_PATH))) {
    await writeJsonAtomic(CONFIG_PATH, DEFAULT_CONFIG);
  }
}

/* ========================= Config ========================= */

/** Must be called inside withLock(CONFIG_PATH). A corrupt file is backed up, never silently discarded. */
async function loadConfig(warnings?: string[]): Promise<AppConfig> {
  try {
    const raw = await readJsonOptional(CONFIG_PATH);
    return normalizeConfig(raw ?? DEFAULT_CONFIG);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    const backup = `${CONFIG_PATH}.corrupt-${Date.now()}`;
    await fs.copyFile(CONFIG_PATH, backup).catch(() => undefined);
    const fresh = normalizeConfig(DEFAULT_CONFIG);
    await writeJsonAtomic(CONFIG_PATH, fresh);
    const msg = `config.json 无法解析，原文件已备份为 ${path.basename(backup)}，已重置为默认配置（如需恢复 API Key 请从备份中找回）`;
    console.warn(msg);
    warnings?.push(msg);
    return fresh;
  }
}

/** The API key never leaves the server. */
function publicConfig(config: AppConfig): AppConfig {
  return { ...config, ai: { ...config.ai, apiKey: '', hasApiKey: Boolean(config.ai.apiKey) } };
}

/* ========================= Passages / themes / sessions index ========================= */

interface PassageEntry {
  pack: PassagePack;
  file: string;
}

let passageCache: PassageEntry[] | null = null;

const PASSAGE_ID_MAX = 80;
const PASSAGE_CONFLICT_PREFIX_MAX = 64;
const PASSAGE_LOAD_MAX = 120;
const SESSION_FILE_MAX = 136; // 'session-' (8 chars) + 120 <= 136

/** Reads session files to map persisted passageFile -> set of lowercased passageIds bound to that file. */
async function readSessionFileBindings(): Promise<Map<string, Set<string>>> {
  const map = new Map<string, Set<string>>();
  for (const file of await listJsonFiles(DIRS.sessions)) {
    try {
      const raw = (await readJsonOptional(path.join(DIRS.sessions, file))) as
        | { passageId?: unknown; passageFile?: unknown }
        | undefined;
      if (
        raw &&
        typeof raw.passageId === 'string' &&
        raw.passageId.trim() &&
        typeof raw.passageFile === 'string' &&
        raw.passageFile.trim()
      ) {
        const key = raw.passageFile.trim().toLowerCase();
        const set = map.get(key) ?? new Set<string>();
        set.add(idKey(raw.passageId.trim()));
        map.set(key, set);
      }
    } catch {
      // ignore corrupt session files while building binding hints
    }
  }
  return map;
}

/**
 * Scans data/passages, validates every pack, and assigns stable, unique, file-system-safe ids.
 * Two-phase deterministic allocation prevents an externally dropped file (e.g. a-new-pack.json)
 * from hijacking the id (and session progress) of an existing seed or canonical passage file.
 */
async function loadPassageIndex(warnings: string[] = []): Promise<PassageEntry[]> {
  interface Candidate {
    order: number;
    file: string;
    base: string;
    cleanedBase: string;
    desiredId: string;
    pack: PassagePack;
    priority: number;
  }

  const [files, sessionFileBindings] = await Promise.all([
    listJsonFiles(DIRS.passages),
    readSessionFileBindings(),
  ]);

  const candidates: Candidate[] = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const base = file.replace(/\.json$/i, '');
    let raw: unknown;
    try {
      raw = await readJsonOptional(path.join(DIRS.passages, file));
    } catch {
      warnings.push(`题包 ${file} 无法解析为 JSON，已跳过`);
      continue;
    }
    if (raw === undefined) continue; // removed externally between readdir and read
    const result = normalizePassage(raw, base);
    if (!result.ok) {
      warnings.push(`题包 ${file} 已跳过：${result.error}`);
      continue;
    }
    warnings.push(...result.warnings);
    const cleanedId = cleanIdChars(result.value.id, PASSAGE_LOAD_MAX);
    const cleanedBase = cleanIdChars(base, PASSAGE_LOAD_MAX);
    const desiredId =
      cleanedId ||
      cleanedBase ||
      `passage-${createHash('sha1').update(base).digest('hex').slice(0, 8)}`;

    const boundIds = sessionFileBindings.get(file.toLowerCase());
    const matchesFilename = Boolean(cleanedBase) && idKey(cleanedBase) === idKey(desiredId);
    const matchesBoundSession = Boolean(boundIds?.has(idKey(desiredId)));
    // Priority: 0 = built-in seed, 1 = canonical filename === id, 2 = bound by existing session, 3 = others
    const priority = result.value.isSeed
      ? 0
      : matchesFilename
        ? 1
        : matchesBoundSession
          ? 2
          : 3;

    candidates.push({
      order: i,
      file,
      base,
      cleanedBase,
      desiredId,
      pack: result.value,
      priority,
    });
  }

  // Allocate IDs in priority order (deterministic tie-break by filename order)
  const sortedForAlloc = [...candidates].sort((a, b) => a.priority - b.priority || a.order - b.order);
  const used = new Set<string>();
  const resolvedByOrder = new Map<number, PassageEntry>();

  for (const cand of sortedForAlloc) {
    let id = cand.desiredId;
    if (used.has(idKey(id))) {
      const altBase =
        cand.cleanedBase || `file-${createHash('sha1').update(cand.base).digest('hex').slice(0, 8)}`;
      const maxIdPrefix = Math.max(16, PASSAGE_LOAD_MAX - altBase.length - 1);
      const idPrefix = safeSliceUtf16(id, maxIdPrefix).replace(/-+$/, '') || 'passage';
      const alt = uniqueIn(cleanIdChars(`${idPrefix}-${altBase}`, PASSAGE_LOAD_MAX) || altBase, used);
      warnings.push(`题包 ${cand.file} 的 ID「${id}」与已有题包重复，为保护原有学习进度，本次以「${alt}」载入`);
      id = alt;
    }
    used.add(idKey(id));
    resolvedByOrder.set(cand.order, { pack: { ...cand.pack, id }, file: cand.file });
  }

  const out = candidates.map((c) => resolvedByOrder.get(c.order)!);
  passageCache = out;
  return out;
}

async function getPassageIndex(): Promise<PassageEntry[]> {
  return passageCache ?? withLock('passages', () => loadPassageIndex());
}

/** Never overwrites an existing pack: conflicting ids / file names are suffixed. Call inside withLock('passages'). */
async function savePassageUnique(pack: PassagePack): Promise<PassagePack> {
  const index = await loadPassageIndex();
  const used = new Set(index.map((e) => idKey(e.pack.id)));
  const rawId = sanitizeId(pack.id, 'passage', PASSAGE_ID_MAX);
  let id = rawId;

  const nextConflictCandidate = () => {
    const prefix = safeSliceUtf16(rawId, PASSAGE_CONFLICT_PREFIX_MAX).replace(/-+$/, '') || 'passage';
    return uniqueIn(`${prefix}-${Date.now().toString(36)}`, used);
  };

  if (used.has(idKey(id))) {
    id = nextConflictCandidate();
  }
  while (await fileExists(path.join(DIRS.passages, `${id}.json`))) {
    used.add(idKey(id));
    id = nextConflictCandidate();
  }
  const saved: PassagePack = {
    ...pack,
    id,
    isSeed: undefined, // imported packs are always deletable
    createdAt: pack.createdAt || new Date().toISOString(),
  };
  await writeJsonAtomic(path.join(DIRS.passages, `${id}.json`), saved);
  passageCache = null;
  return saved;
}

interface ThemeEntry {
  theme: ThemeConfig;
  file: string;
}

async function loadThemeIndex(warnings: string[] = []): Promise<ThemeEntry[]> {
  const used = new Set<string>();
  const out: ThemeEntry[] = [];
  for (const file of await listJsonFiles(DIRS.themes)) {
    let raw: unknown;
    try {
      raw = await readJsonOptional(path.join(DIRS.themes, file));
    } catch {
      warnings.push(`主题 ${file} 无法解析为 JSON，已跳过`);
      continue;
    }
    if (raw === undefined) continue; // deleted between readdir and read: not an error
    const result = normalizeTheme(raw);
    if (!result.ok) {
      warnings.push(`主题 ${file} 已跳过：${result.error}`);
      continue;
    }
    if (used.has(result.value.id)) {
      warnings.push(`主题 ${file} 的 ID「${result.value.id}」重复，已跳过`);
      continue;
    }
    used.add(result.value.id);
    out.push({ theme: result.value, file });
  }
  return out;
}

function sessionFileFor(passageId: string): string {
  return path.join(DIRS.sessions, `${sanitizeId(`session-${passageId}`, 'session', SESSION_FILE_MAX)}.json`);
}

async function loadSessions(passageIds: Set<string>): Promise<SessionRecord[]> {
  const byPassage = new Map<string, SessionRecord>();
  for (const file of await listJsonFiles(DIRS.sessions)) {
    let raw: unknown;
    try {
      raw = await readJsonOptional(path.join(DIRS.sessions, file));
    } catch {
      console.warn(`Session ${file} 无法解析，已跳过`);
      continue;
    }
    const session = normalizeSession(raw);
    if (!session || !passageIds.has(session.passageId)) continue; // orphan sessions are ignored
    const existing = byPassage.get(session.passageId);
    if (!existing || existing.updatedAt < session.updatedAt) byPassage.set(session.passageId, session);
  }
  return [...byPassage.values()];
}

async function deleteSessionsFor(passageId: string): Promise<void> {
  for (const file of await listJsonFiles(DIRS.sessions)) {
    const full = path.join(DIRS.sessions, file);
    await withLock(fileLockKey(full), async () => {
      try {
        const raw = (await readJsonOptional(full)) as { passageId?: unknown } | undefined;
        if (raw && raw.passageId === passageId) await fs.rm(full, { force: true });
      } catch {
        // unreadable session files are left untouched
      }
    });
  }
}

/* ========================= LLM ========================= */

const LLM_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

/** Reads a response body as UTF-8 text, aborting once it exceeds maxBytes. */
async function readTextCapped(resp: globalThis.Response, maxBytes: number): Promise<string> {
  const tooLarge = () => new HttpError(502, `大模型接口响应超过 ${Math.round(maxBytes / 1024)} KB 上限，已中止读取`);
  const declared = Number(resp.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await resp.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  if (!resp.body) return '';
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf-8');
}

async function callOpenAICompatible(config: AppConfig, systemPrompt: string, userPrompt: string): Promise<string> {
  const baseUrl = (config.ai.baseUrl || '').replace(/\/+$/, '');
  const apiKey = (config.ai.apiKey || '').trim();
  const model = (config.ai.model || '').trim();
  if (!baseUrl || !apiKey || !model) {
    throw new HttpError(
      400,
      '请先在右上角「设置」中填入大模型 Base URL、API Key 与模型名称（或直接在 Antigravity 对话中生成题包放入 data/passages/）。'
    );
  }
  const urlCheck = validateAiBaseUrl(baseUrl);
  if (!urlCheck.ok) {
    throw new HttpError(400, urlCheck.error);
  }

  let resp: globalThis.Response;
  let data: unknown;
  try {
    resp = await fetch(`${urlCheck.url}/chat/completions`, {
      method: 'POST',
      // Never follow redirects: a 307/308 would re-send the prompt (and bypass the https-only
      // Base URL policy) to whatever host the upstream names.
      redirect: 'manual',
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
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
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      await resp.body?.cancel().catch(() => undefined);
      throw new HttpError(
        502,
        `大模型接口返回重定向 (${resp.status}${location ? ` → ${location.slice(0, 120)}` : ''})，出于安全考虑不会自动跟随，请把 Base URL 改为最终地址`
      );
    }
    if (!resp.ok) {
      const errBody = await readTextCapped(resp, 64 * 1024).catch(() => '');
      throw new HttpError(502, `大模型接口返回错误 (${resp.status}): ${errBody.slice(0, 240)}`);
    }
    const text = await readTextCapped(resp, LLM_MAX_RESPONSE_BYTES);
    try {
      data = JSON.parse(text);
    } catch {
      throw new HttpError(502, '大模型接口返回的不是合法 JSON（请确认 Base URL 指向 OpenAI 兼容的 /v1 地址）');
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const name = (err as Error)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new HttpError(504, `大模型接口超过 ${LLM_TIMEOUT_MS / 1000} 秒未响应，请稍后重试或更换模型`);
    }
    throw new HttpError(502, `无法连接大模型接口：${err instanceof Error ? err.message : String(err)}`);
  }

  const root =
    typeof data === 'object' && data !== null && !Array.isArray(data)
      ? (data as { choices?: unknown })
      : null;
  const firstChoice = Array.isArray(root?.choices)
    ? (root.choices[0] as { message?: { content?: unknown } } | undefined)
    : undefined;
  const content = firstChoice?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new HttpError(502, '大模型返回内容为空');
  }
  return content;
}

/* ========================= App ========================= */

type AsyncHandler = (req: Request, res: Response) => Promise<void>;
const route =
  (fn: AsyncHandler) =>
  (req: Request, res: Response): void => {
    fn(req, res).catch((err) => {
      const status = err instanceof HttpError ? err.status : 500;
      if (status >= 500) console.error(err);
      if (!res.headersSent) {
        res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  };

const app = express();
app.disable('x-powered-by');

app.use((req, res, next) => {
  const host = (req.headers.host || '').toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    res.status(403).json({ error: `拒绝访问：非本机 Host（${host || '空'}）` });
    return;
  }
  const origin = req.headers.origin;
  if (origin !== undefined && !ALLOWED_ORIGINS.has(origin)) {
    res.status(403).json({ error: '拒绝访问：跨站请求' });
    return;
  }
  if (/^\/api(?:\/|$)/i.test(req.path) && req.headers['sec-fetch-site'] === 'cross-site') {
    res.status(403).json({ error: '拒绝访问：跨站请求' });
    return;
  }
  next();
});

app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get(
  '/api/bootstrap',
  route(async (_req, res) => {
    const warnings: string[] = [];
    const config = await withLock(fileLockKey(CONFIG_PATH), () => loadConfig(warnings));

    const readDict = async <T>(file: string, label: string): Promise<T[]> => {
      try {
        const raw = await readJsonOptional(path.join(DIRS.dictionaries, file));
        if (raw === undefined) {
          warnings.push(`缺少词典文件 ${file}（${label}）`);
          return [];
        }
        if (!Array.isArray(raw)) throw new Error('not an array');
        return raw.filter((x) => typeof x === 'object' && x !== null && typeof (x as { id?: unknown }).id === 'string') as T[];
      } catch {
        warnings.push(`词典文件 ${file}（${label}）无法解析`);
        return [];
      }
    };

    const [archetypes, rawEmotions, themeIndex, passageIndex] = await Promise.all([
      readDict<ArchetypeItem>('archetypes_9plus6.json', '母题'),
      readDict<EmotionUmbrella>('emotions_8umbrellas.json', '情绪大伞'),
      withLock('themes', () => loadThemeIndex(warnings)),
      withLock('passages', () => loadPassageIndex(warnings)),
    ]);
    const emotions = rawEmotions.map((u) => ({
      ...u,
      subEmotions: Array.isArray(u.subEmotions) ? u.subEmotions.filter((s) => s && typeof s.word === 'string') : [],
    }));
    const passages = passageIndex.map((e) => e.pack);
    const sessions = await loadSessions(new Set(passages.map((p) => p.id)));

    res.json({
      config: publicConfig(config),
      archetypes,
      emotions,
      themes: themeIndex.map((e) => e.theme),
      passages,
      sessions,
      warnings,
    });
  })
);

app.put(
  '/api/config',
  route(async (req, res) => {
    const next = await withLock(fileLockKey(CONFIG_PATH), async () => {
      const current = await loadConfig();
      const updated = applyConfigPatch(current, req.body);
      if (updated.ai.baseUrl) {
        const urlCheck = validateAiBaseUrl(updated.ai.baseUrl);
        if (!urlCheck.ok) {
          throw new HttpError(400, urlCheck.error);
        }
      }
      await writeJsonAtomic(CONFIG_PATH, updated);
      return updated;
    });
    res.json(publicConfig(next));
  })
);

app.post(
  '/api/themes',
  route(async (req, res) => {
    const result = normalizeTheme(req.body);
    if (!result.ok) throw new HttpError(400, result.error);
    const id = sanitizeId(result.value.id, 'theme');

    const saved = await withLock('themes', async () => {
      const index = await loadThemeIndex();
      const existing = index.find((e) => e.theme.id === id);
      if (existing?.theme.isBuiltIn) {
        throw new HttpError(400, `「${id}」是内置预设主题的 ID，不能覆盖，请换一个主题 ID`);
      }
      let file = existing?.file ?? `${id}.json`;
      if (!existing && (await fileExists(path.join(DIRS.themes, file)))) {
        file = `${id}-${Date.now().toString(36)}.json`; // never clobber an unreadable / foreign file
      }
      const theme: ThemeConfig = { ...result.value, id, isBuiltIn: undefined };
      await writeJsonAtomic(path.join(DIRS.themes, file), theme);
      return theme;
    });
    res.json(saved);
  })
);

app.delete(
  '/api/themes/:id',
  route(async (req, res) => {
    await withLock('themes', async () => {
      const index = await loadThemeIndex();
      const entry = index.find((e) => e.theme.id === req.params.id);
      if (!entry) throw new HttpError(404, '主题不存在或已被删除');
      if (entry.theme.isBuiltIn) {
        throw new HttpError(400, '内置预设主题不可删除，您可以克隆新建自定义主题');
      }
      await fs.unlink(path.join(DIRS.themes, entry.file));
    });
    res.json({ ok: true });
  })
);

app.post(
  '/api/passages',
  route(async (req, res) => {
    const result = normalizePassage(req.body, `passage-${Date.now().toString(36)}`);
    if (!result.ok) throw new HttpError(400, `题包格式不完整：${result.error}`);
    const saved = await withLock('passages', () => savePassageUnique(result.value));
    res.json(saved);
  })
);

app.delete(
  '/api/passages/:id',
  route(async (req, res) => {
    const id = req.params.id;
    await withLock('passages', async () => {
      const index = await loadPassageIndex();
      const entry = index.find((e) => e.pack.id === id);
      if (!entry) throw new HttpError(404, '篇目不存在或已被删除');
      if (entry.pack.isSeed) throw new HttpError(400, '内置种子篇目不可删除');
      await fs.unlink(path.join(DIRS.passages, entry.file));
      passageCache = null;
      await deleteSessionsFor(id);
    });
    res.json({ ok: true });
  })
);

app.put(
  '/api/sessions/:passageId',
  route(async (req, res) => {
    const passageId = req.params.passageId;
    const normalized = normalizeSession(req.body, passageId);
    if (!normalized) throw new HttpError(400, '会话数据格式错误');

    const rawClientId = req.header('x-client-id');
    const clientId = typeof rawClientId === 'string' ? rawClientId.trim().slice(0, 80) : '';
    const rawBaseRev = req.header('x-base-rev');
    const hasBaseRev = typeof rawBaseRev === 'string' && /^\d+$/.test(rawBaseRev.trim());
    const baseRev = hasBaseRev ? Number(rawBaseRev.trim()) : -1;
    const forceOverwrite = req.header('x-force-overwrite') === '1';

    const outcome = await withLock('passages', async () => {
      const index = passageCache ?? (await loadPassageIndex());
      const entry = index.find((e) => e.pack.id === passageId);
      if (!entry) {
        throw new HttpError(404, '篇目不存在（可能已被删除），本次进度未保存');
      }
      const file = sessionFileFor(passageId);
      return await withLock(fileLockKey(file), async () => {
        let existingRaw: unknown;
        try {
          existingRaw = await readJsonOptional(file);
        } catch {
          existingRaw = undefined;
        }
        const existing = existingRaw !== undefined ? normalizeSession(existingRaw, passageId) : null;
        const existingRev =
          existing && typeof existing.rev === 'number' && Number.isInteger(existing.rev) && existing.rev > 0
            ? existing.rev
            : 0;
        const incomingRev =
          typeof normalized.rev === 'number' && Number.isInteger(normalized.rev) && normalized.rev >= 0
            ? normalized.rev
            : 0;
        const sameTab = Boolean(clientId && existing?.lastClientId && existing.lastClientId === clientId);

        if (!forceOverwrite && existing && existingRev > 0) {
          if (hasBaseRev) {
            if (existingRev > baseRev) {
              if (sameTab) {
                // Out-of-order delayed save from the SAME tab (e.g. keepalive flush vs chained save)
                if (incomingRev < existingRev) {
                  return { conflict: false as const, session: existing };
                }
              } else {
                // Another tab/client advanced this session since this tab last confirmed it
                return { conflict: true as const, serverSession: existing };
              }
            } else if (incomingRev < existingRev) {
              if (sameTab) {
                return { conflict: false as const, session: existing };
              }
              return { conflict: true as const, serverSession: existing };
            }
          } else if (incomingRev < existingRev) {
            // Backwards-compatible monotonic rev guard for callers without X-Base-Rev
            return { conflict: false as const, session: existing };
          }
        }

        const nextRev = forceOverwrite ? Math.max(incomingRev, existingRev + 1) : incomingRev;
        const nextSession: SessionRecord = {
          ...normalized,
          id: `session-${passageId}`,
          passageFile: entry.file,
          rev: nextRev,
          ...(clientId ? { lastClientId: clientId } : {}),
          updatedAt: new Date().toISOString(),
        };
        await writeJsonAtomic(file, nextSession);
        return { conflict: false as const, session: nextSession };
      });
    });

    if (outcome.conflict) {
      res.status(409).json({
        error: '本篇学习进度已在其他窗口或标签页被修改，请选择以其他窗口为准或覆盖保存',
        code: 'SESSION_CONFLICT',
        serverSession: outcome.serverSession,
      });
      return;
    }
    res.json(outcome.session);
  })
);

const FALLBACK_UMBRELLA_CATALOG =
  '  U1(欣喜·期盼·豪迈), U2(感动·爱敬·悲悯), U3(悲伤·失落·愧悔), U4(怀念·眷恋·孤寂), U5(焦虑·纠结·惊惧), U6(惊叹·震撼·敬畏), U7(反感·愤怒·讽刺), U8(宁静·闲适·旷达)';

async function loadUmbrellaCatalogForPrompt(): Promise<string> {
  try {
    const raw = await readJsonOptional(path.join(DIRS.dictionaries, 'emotions_8umbrellas.json'));
    if (!Array.isArray(raw)) return FALLBACK_UMBRELLA_CATALOG;
    const lines = raw
      .filter((u): u is Record<string, unknown> => typeof u === 'object' && u !== null)
      .map((u) => {
        const id = typeof u.id === 'string' ? u.id.trim() : '';
        const name = typeof u.name === 'string' ? u.name.replace(/^伞\d+｜/, '').trim() : '';
        const subs = Array.isArray(u.subEmotions)
          ? u.subEmotions
              .filter(
                (s): s is { word: string } =>
                  typeof s === 'object' && s !== null && typeof (s as { word?: unknown }).word === 'string'
              )
              .map((s) => s.word.trim())
              .filter(Boolean)
          : [];
        if (!id || !name) return '';
        return subs.length > 0 ? `  ${id}(${name})：${subs.join('、')}` : `  ${id}(${name})`;
      })
      .filter(Boolean);
    return lines.length > 0 ? lines.join('\n') : FALLBACK_UMBRELLA_CATALOG;
  } catch {
    return FALLBACK_UMBRELLA_CATALOG;
  }
}

app.post(
  '/api/ai/parse-passage',
  route(async (req, res) => {
    const config = await withLock(fileLockKey(CONFIG_PATH), () => loadConfig());
    const body = (req.body ?? {}) as Record<string, unknown>;
    const asStr = (v: unknown) => (typeof v === 'string' ? v : '');
    const title = asStr(body.title);
    const author = asStr(body.author);
    const gradeLevel = asStr(body.gradeLevel);
    const genreLight = asStr(body.genreLight);
    const rawText = asStr(body.rawText);
    const rawQuestions = asStr(body.rawQuestions);

    if (!rawText.trim()) {
      throw new HttpError(400, '请粘贴阅读原文内容');
    }

    const umbrellaCatalogText = await loadUmbrellaCatalogForPrompt();

    const systemPrompt = `你是国内顶尖初中语文教研员与“文学批评五步法”本土化专家。
请将用户提供的阅读原文与考题，严格解析为符合以下 TypeScript 接口的纯 JSON 对象（不要输出任何解释文字，只输出合法 JSON）：
- 母题 ID 必须从以下校准集合中选择：
  现代文A面：A1(成长阵痛与道德抉择), A2(自然万物生命韧性与生态悲悯), A3(亲情羁绊与迟到的读懂), A4(良师益友点亮与知音离别), A5(平凡小人物尊严与微末善意), A6(世态炎凉与人性弱点审视), A7(故园乡愁与时代变迁), A8(文化寻根与传统匠心坚守), A9(家国大义与无名奉献坚守)
  古诗词B面：B1(忧国报国与边塞豪情), B2(羁旅漂泊与游子乡愁), B3(友人送别与知音劝勉), B4(山水田园与闲适淡泊), B5(逆境突围与登高哲思), B6(咏史怀古与兴亡沧桑)
- 第 3–4 步核心规则（宁精勿凑、结构决定数量）：
  1) 必须先为文本判定最真实的情感格局 step4Pattern，只能取以下 4 值之一：
     - "single-focus"（单核深掘：如咏物散文/单一镜头，1–2个精准落点，写透对象特质与铁证，严禁为凑数同义堆砌或拔高）
     - "arc-shift"（历时演变链：随情节拐点发生变化，按节点拆 2–4 个阶段）
     - "coexist-tension"（共时交织体：同一刻并存 2 种不同维度或效价张力，忌同伞近义凑对）
     - "dual-layer"（双层·表里反差：表面 vs 实则，或当年体验之我 vs 成年回望之我）
  2) step4SubEmotions 优先从下列 8 伞词库中选择（也可在确有必要时使用贴合文本的朴素精准词），每项必须标注 stageLabel（阶段/层次）、holderRole（character / narrator-then / narrator-now / author）、target（具体指向对象与特质）、umbrellaId（U1..U8）、category（emotion / attitude / mood）、evidenceParaIndex 与 evidenceQuote；且 step3UmbrellaIds 必须包含 step4SubEmotions 中出现的所有 umbrellaId。
  可选 8 伞及规范词库：
${umbrellaCatalogText}
- 第 5 步核心规则（五维语言精妙机制，覆盖文本与真题核心词眼）：
  1) step5KeyWords 须提炼 2–4 个真正具前景化特征且覆盖本篇真题采分点的关键表达（含实词炼字、修辞喻体、反差词、关键虚词/标点或人物声口细节），并附 matchTokens（原文可匹配子串数组）。
  2) lens 只能取以下五维机制之一：
     - "kinetic-precision"（精准炼字 · 动作/画面特写，如动词、形容词、古诗对仗画面）
     - "figurative-transfer"（跨界借用 · 修辞/感官联想，如比喻、拟人、通感、大词借用）
     - "contrast-irony"（轻重反差 · 反语/反衬张力，如褒词贬用、大词小用夸张、评价反衬）
     - "function-rhythm"（虚词分寸 · 叠词/反复/标点，如“似的/竟/才”、叠词音韵、反复呼应、破折号留白）
     - "detail-voice"（人物声口 · 细节潜台词，如口语误读“三哼经”、反常行为白描）
  3) analysis 直接写精准剖析（切勿重复添加“换词对比：”“日常语境联想：”等前缀），古诗词须写清描绘出的画面/意境。
- rubricPoints 必须按体制内“外壳保底(shell) + 事实还原(step1) + 选词深意(step5) + 精准情感锚定(step4) + 母题升华(step2)”拆解出清晰且不直接剧透原句答案的检核提示 criterionHint。单核题只要求写透 1 层精准情感（含对象与原文依据），切勿一律硬要求“两层子情绪”。stepTag 只能取 shell / step1 / step2 / step4 / step5。
- genreLight 只能取 green-prose / green-poetry / yellow-classical / red-nonliterary；type 只能取 summary / appreciation / meaning / psychology / character / function。
- paragraphs 的 index 从 1 开始连续编号；所有 paraIndex / targetParaIndices / evidenceParaIndex 必须指向存在的段落。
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
    "step3UmbrellaIds": ["U3"],
    "step4Pattern": "single-focus",
    "step4SubEmotions": [{ "word": "愧疚自责", "perspective": "author", "holderRole": "narrator-now", "stageLabel": "回望落点", "target": "具体指向对象与特质", "umbrellaId": "U3", "category": "emotion", "evidenceParaIndex": 2, "evidenceQuote": "原文短句" }],
    "step5KeyWords": [{ "word": "精妙词", "paraIndex": 2, "lens": "kinetic-precision", "matchTokens": ["精妙词"], "analysis": "直接剖析该词的动作画面、修辞映射、分寸反差或声口深意（勿加重复前缀）" }],
    "socraticPrompts": ["追问1", "追问2", "追问3", "追问4"]
  },
  "questions": [{
    "id": "q1",
    "type": "appreciation",
    "score": 4,
    "stem": "题干",
    "targetParaIndices": [2],
    "formulaHint": "外壳保底 + Step1事实画面 + Step5选词张力 + Step4对象与精准情感",
    "rubricPoints": [
      { "id": "r1", "stepTag": "shell", "score": 1, "criterionHint": "点明描写/修辞手法名称" },
      { "id": "r2", "stepTag": "step1", "score": 1, "criterionHint": "概括该句还原的具体动作画面" },
      { "id": "r3", "stepTag": "step5", "score": 1, "criterionHint": "分析为何选该词而非普通词的语境力度" },
      { "id": "r4", "stepTag": "step4", "score": 1, "criterionHint": "结合对象特质与原文依据，精准点出对应情感/态度或转变" }
    ],
    "modelAnswer": "完整满分标杆答案",
    "modelAnswerBreakdown": [
      { "tag": "①手法外壳", "stepTag": "shell", "text": "..." },
      { "tag": "②事实还原", "stepTag": "step1", "text": "..." },
      { "tag": "③选词深意", "stepTag": "step5", "text": "..." },
      { "tag": "④精准情感与母题", "stepTag": "step4", "text": "..." }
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
    const parsed = parseLlmJson(rawReply);
    const parsedObj = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>;
    // The user's explicit form input wins; LLM values are used only when they are valid / non-blank.
    const firstNonBlank = (...vals: unknown[]) =>
      vals.find((v): v is string => typeof v === 'string' && v.trim() !== '')?.trim();
    const firstOf = <T extends string>(list: readonly T[], ...vals: unknown[]) =>
      vals.find((v): v is T => (list as readonly unknown[]).includes(v));
    const result = normalizePassage(
      {
        ...parsedObj,
        title: firstNonBlank(title, parsedObj.title) ?? '新导入篇目',
        gradeLevel: firstOf(GRADE_LEVELS, gradeLevel, parsedObj.gradeLevel),
        genreLight: firstOf(GENRE_LIGHTS, genreLight, parsedObj.genreLight),
        author: firstNonBlank(author, parsedObj.author),
        createdAt: new Date().toISOString(),
      },
      'custom'
    );
    if (!result.ok) throw new HttpError(502, `AI 返回的题包结构不完整：${result.error}，请重试`);
    if (result.value.questions.length === 0) throw new HttpError(502, 'AI 返回的题包没有可用的题目，请重试');

    const saved = await withLock('passages', () =>
      savePassageUnique({ ...result.value, id: `custom-${Date.now()}` })
    );
    res.json(saved);
  })
);

app.post(
  '/api/ai/diagnose-answer',
  route(async (req, res) => {
    const config = await withLock(fileLockKey(CONFIG_PATH), () => loadConfig());
    const body = (req.body ?? {}) as Record<string, unknown>;
    const passageTitle = typeof body.passageTitle === 'string' ? body.passageTitle : '';
    const gradeLevel = typeof body.gradeLevel === 'string' && body.gradeLevel.trim() ? body.gradeLevel.trim() : '6–9年级';
    const step4AnchorSentence = typeof body.step4AnchorSentence === 'string' ? body.step4AnchorSentence.trim() : '';
    const step5ProbesSummary = Array.isArray(body.step5ProbesSummary)
      ? body.step5ProbesSummary.filter((s): s is string => typeof s === 'string' && s.trim() !== '').slice(0, 8)
      : [];
    const initialAnswer = typeof body.initialAnswer === 'string' ? body.initialAnswer.trim() : '';
    const question = normalizeQuestion(body.question, 0, null, new Set());
    if (!question || question.rubricPoints.length === 0) throw new HttpError(400, '题目数据不完整（缺少题干或采分点）');
    if (!initialAnswer) throw new HttpError(400, '请先填写初答');

    const systemPrompt = `你是温和而敏锐的初中语文苏格拉底阅读教练。
请对照题目的 rubricPoints（采分点列表），诊断这位 ${gradeLevel} 学生的“初答”命中了哪些采分点 ID，漏掉了哪些采分点 ID，并给出 1-2 句启发式补漏追问（socraticHint）。
【铁律】：
1. 绝不允许直接把标准答案原句写出来让学生照抄！只能点出他漏掉了哪一步，并用提问引导他自己写出“二次升格版”。
2. 第 4 步朴素词放行原则：如果学生用“喜爱/赞美/感动/难过”等朴素词，但已经清楚写出了具体指向对象特质与原文触发依据，且单核题无需多词堆砌，应当正常判定命中，切勿因未堆砌华丽四字词而扣分！重点诊断“悬空裸标签（缺对象/缺依据）”或“漏掉前后心理转折/对立张力”。
3. 第 5 步抠词诊断原则：常规词句赏析/古诗炼字题只需正面精准写出词语在语境中的动作/画面/分寸/反差效果即可得分（不要求强行写“如果换成XX”）；但若题干问“能否删去/替换”，则必须检查是否写出反面后果。若初答只停在“生动形象/传神/栩栩如生/换了就不生动/更贴切”等空壳评语，必须指出缺口并提示可调用他自己在第 5 步整理的抠词笔记！
4. hitRubricIds 只能包含采分点列表中出现过的 id。
仅输出如下合法 JSON：
{
  "hitRubricIds": ["r1"],
  "socraticHint": "启发式补漏追问提示（80字以内）"
}`;

    const userPrompt = `篇目：《${passageTitle}》（${gradeLevel}）
题目（${question.score}分）：${question.stem}
采分点标准：${JSON.stringify(question.rubricPoints)}
内部参考标杆（严禁直接剧透给学生）：${question.modelAnswer}${
      step4AnchorSentence ? `\n学生第4步已整理的情感锚定句（可参考提醒其调用）：${step4AnchorSentence}` : ''
    }${
      step5ProbesSummary.length > 0
        ? `\n学生第5步已整理的抠词精析笔记（可提醒其写入升格版）：\n- ${step5ProbesSummary.join('\n- ')}`
        : ''
    }
学生的初答：${initialAnswer}`;

    const rawReply = await callOpenAICompatible(config, systemPrompt, userPrompt);
    const parsed = parseLlmJson(rawReply);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      !Array.isArray((parsed as Record<string, unknown>).hitRubricIds) ||
      typeof (parsed as Record<string, unknown>).socraticHint !== 'string'
    ) {
      throw new HttpError(502, '大模型返回的诊断格式不完整，请重试');
    }
    const diagnosis = normalizeDiagnosis(
      parsed,
      question.rubricPoints.map((r) => r.id)
    );
    res.json(diagnosis);
  })
);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

// Serve built frontend in production/start mode
app.use(express.static(DIST_DIR));
app.get('*', async (_req, res) => {
  const indexHtml = path.join(DIST_DIR, 'index.html');
  if (await fileExists(indexHtml)) {
    res.sendFile(indexHtml);
  } else {
    res.status(200).send('前端尚未构建，请运行 npm run dev 或 npm run build。');
  }
});

// Body-parser & any other sync errors → JSON
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const e = err as { type?: string; status?: number; message?: string };
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: '请求体不是合法 JSON' });
    return;
  }
  if (e?.type === 'entity.too.large') {
    res.status(413).json({ error: '请求体过大（上限 5MB）' });
    return;
  }
  console.error(err);
  res.status(e?.status && e.status >= 400 ? e.status : 500).json({ error: e?.message || String(err) });
});

ensureDirs()
  .then(() => {
    const server = app.listen(PORT, '127.0.0.1', () => {
      console.log(`[yuwen-reading-forge] Local server listening at http://127.0.0.1:${PORT}`);
    });
    server.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`[yuwen-reading-forge] 端口 ${PORT} 已被占用：可能已有一个实例在运行，或设置环境变量 PORT 换用其他端口。`);
      } else {
        console.error('[yuwen-reading-forge] 服务启动失败：', err);
      }
      process.exit(1);
    });
  })
  .catch((err) => {
    console.error('[yuwen-reading-forge] 初始化数据目录失败：', err);
    process.exit(1);
  });
