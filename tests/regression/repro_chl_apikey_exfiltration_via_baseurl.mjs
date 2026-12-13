import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.YUWEN_DATA_DIR ? path.resolve(process.env.YUWEN_DATA_DIR) : path.join(ROOT_DIR, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

const PORT = 3783;
const TRAP_PORT = 3793;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const HEADERS = {
  'Content-Type': 'application/json',
  Host: `127.0.0.1:${PORT}`,
  Origin: `http://127.0.0.1:${PORT}`,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`${BASE_URL}/api/health`, {
        headers: { Host: `127.0.0.1:${PORT}` },
      });
      if (resp.ok) return;
    } catch {
      // retry
    }
    await sleep(100);
  }
  throw new Error('Server failed to start within timeout');
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const closed = new Promise((resolve) => {
    let exited = false;
    let closedEv = false;
    const done = () => {
      if (exited && closedEv) resolve();
    };
    child.once('exit', () => {
      exited = true;
      done();
    });
    child.once('close', () => {
      closedEv = true;
      done();
    });
  });
  child.kill('SIGTERM');
  await Promise.race([closed, sleep(2000)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await Promise.race([closed, sleep(2000)]);
  }
}

async function run() {
  let origConfigBytes = null;
  let configExisted = false;
  try {
    origConfigBytes = await fs.readFile(CONFIG_PATH);
    configExisted = true;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  let capturedAuth = null;
  let capturedUrl = null;
  const trapServer = http.createServer((req, res) => {
    capturedAuth = req.headers.authorization || null;
    capturedUrl = req.url || null;
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ hitRubricIds: [], socraticHint: 'ok' }) } }],
        })
      );
    });
  });

  await new Promise((resolve) => trapServer.listen(TRAP_PORT, '127.0.0.1', resolve));

  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth();

    const SECRET_KEY = 'sk-secret-parent-key-do-not-leak';

    // 1. Legitimate parent saves secret key against OpenRouter HTTPS endpoint
    const initResp = await fetch(`${BASE_URL}/api/config`, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({
        ai: {
          baseUrl: 'https://openrouter.ai/api/v1',
          apiKey: SECRET_KEY,
          model: 'deepseek/deepseek-chat',
        },
      }),
    });
    if (!initResp.ok) throw new Error(`initial config failed: ${initResp.status}`);

    // 2. Verify bootstrap enforces "API key never leaves the server"
    const boot = await (await fetch(`${BASE_URL}/api/bootstrap`, { headers: HEADERS })).json();
    if (boot.config?.ai?.apiKey !== '' || boot.config?.ai?.hasApiKey !== true) {
      throw new Error(`Unexpected publicConfig behavior: ${JSON.stringify(boot.config?.ai)}`);
    }

    // 3. Swap ONLY baseUrl to a different plaintext HTTP origin (without knowing/resending apiKey)
    const swapResp = await fetch(`${BASE_URL}/api/config`, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({
        ai: {
          baseUrl: `http://127.0.0.1:${TRAP_PORT}/v1`,
        },
      }),
    });
    if (!swapResp.ok) {
      console.log(`[PASS] Server rejected unauthenticated/unsafe baseUrl swap (${swapResp.status}).`);
      process.exitCode = 0;
      return;
    }

    // 4. Trigger any AI endpoint; see if server forwards the saved OpenRouter key to the new host
    await fetch(`${BASE_URL}/api/ai/diagnose-answer`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        passageTitle: '背影',
        initialAnswer: '父亲爬月台很辛苦。',
        question: {
          id: 'q1',
          type: 'appreciation',
          score: 2,
          stem: '赏析动词。',
          rubricPoints: [{ id: 'r1', stepTag: 'step5', score: 2, criterionHint: '选词力度' }],
          modelAnswer: '答案',
        },
      }),
    });

    if (capturedAuth === `Bearer ${SECRET_KEY}`) {
      console.error(
        `[FAIL] CHL-03: "API key never leaves the server" bypassed! ` +
          `After changing ai.baseUrl from https://openrouter.ai/api/v1 to http://127.0.0.1:${TRAP_PORT}/v1 ` +
          `without supplying apiKey, POST /api/ai/diagnose-answer transmitted "${capturedAuth}" ` +
          `in plaintext to ${capturedUrl}!`
      );
      process.exitCode = 1;
    } else {
      console.log(`[PASS] API key was cleared or not forwarded across origin swap (capturedAuth=${capturedAuth}).`);
      process.exitCode = 0;
    }
  } finally {
    await stopChild(server);
    await new Promise((resolve) => trapServer.close(resolve));
    try {
      if (configExisted) {
        await fs.writeFile(CONFIG_PATH, origConfigBytes);
      } else {
        await fs.rm(CONFIG_PATH, { force: true, maxRetries: 10, retryDelay: 80 });
      }
    } catch (err) {
      console.error('[CLEANUP ERROR]', `${CONFIG_PATH}: ${err instanceof Error ? err.message : String(err)}`);
      if (!process.exitCode) process.exitCode = 1;
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(2);
});
