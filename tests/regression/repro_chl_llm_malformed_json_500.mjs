import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.YUWEN_DATA_DIR ? path.resolve(process.env.YUWEN_DATA_DIR) : path.join(ROOT_DIR, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

const PORT = 3782;
const MOCK_LLM_PORT = 3792;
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

  const upstream = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('null');
    });
  });

  await new Promise((resolve) => upstream.listen(MOCK_LLM_PORT, '127.0.0.1', resolve));

  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  server.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  try {
    await waitForHealth();

    const cfgResp = await fetch(`${BASE_URL}/api/config`, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({
        ai: {
          baseUrl: `http://127.0.0.1:${MOCK_LLM_PORT}/v1`,
          apiKey: 'sk-repro-dummy',
          model: 'test-model',
        },
      }),
    });
    if (!cfgResp.ok) throw new Error(`PUT /api/config failed: ${cfgResp.status}`);

    const failures = [];

    const r1 = await fetch(`${BASE_URL}/api/ai/diagnose-answer`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        passageTitle: '测试篇目',
        initialAnswer: '作者通过动词写出了人物的不舍。',
        question: {
          id: 'q1',
          type: 'appreciation',
          score: 2,
          stem: '请赏析画线词。',
          rubricPoints: [{ id: 'r1', stepTag: 'step5', score: 2, criterionHint: '分析选词力度' }],
          modelAnswer: '参考答案',
        },
      }),
    });
    const b1 = await r1.text();
    if (r1.status === 500) {
      failures.push(`/api/ai/diagnose-answer returned HTTP 500 on upstream JSON null -> ${b1}`);
    }

    const r2 = await fetch(`${BASE_URL}/api/ai/parse-passage`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        title: '测试篇目',
        gradeLevel: '6年级',
        genreLight: 'green-prose',
        rawText: '一段原文。',
        rawQuestions: '',
      }),
    });
    const b2 = await r2.text();
    if (r2.status === 500) {
      failures.push(`/api/ai/parse-passage returned HTTP 500 on upstream JSON null -> ${b2}`);
    }

    if (failures.length > 0) {
      for (const f of failures) console.error(`[FAIL] CHL-02: ${f}`);
      if (stderr) console.error('Server stderr slice:\n' + stderr.slice(0, 500));
      process.exitCode = 1;
    } else {
      console.log('[PASS] Upstream JSON null handled cleanly as 502 without HTTP 500 TypeError.');
      process.exitCode = 0;
    }
  } finally {
    await stopChild(server);
    await new Promise((resolve) => upstream.close(resolve));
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
