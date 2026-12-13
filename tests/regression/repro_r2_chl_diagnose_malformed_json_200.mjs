import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.YUWEN_DATA_DIR ? path.resolve(process.env.YUWEN_DATA_DIR) : path.join(ROOT_DIR, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

const PORT = 39113;
const MOCK_LLM_PORT = 39123;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const HEADERS = {
  'Content-Type': 'application/json',
  Host: `127.0.0.1:${PORT}`,
  Origin: `http://127.0.0.1:${PORT}`,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(timeoutMs = 12_000) {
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

async function writeFileWithRetry(filePath, data, retries = 8, delayMs = 80) {
  for (let i = 0; ; i++) {
    try {
      await fs.writeFile(filePath, data);
      return;
    } catch (err) {
      const code = err?.code;
      const retryable = code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';
      if (!retryable || i >= retries) throw err;
      await sleep(delayMs);
    }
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

  let nextMockContent = 'null';
  const upstream = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: nextMockContent } }],
        })
      );
    });
  });

  await new Promise((resolve) => upstream.listen(MOCK_LLM_PORT, '127.0.0.1', resolve));

  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let primaryErr = null;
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
    assert.equal(cfgResp.status, 200);

    const payload = {
      passageTitle: '测试篇目',
      initialAnswer: '作者用动作描写表现不舍。',
      question: {
        id: 'q1',
        type: 'appreciation',
        score: 2,
        stem: '赏析画线词。',
        rubricPoints: [{ id: 'r1', stepTag: 'step5', score: 2, criterionHint: '分析选词力度' }],
        modelAnswer: '参考答案',
      },
    };

    const malformedPayloads = [
      { label: 'JSON null', content: 'null' },
      { label: 'JSON array', content: '["r1"]' },
      { label: 'empty object {}', content: '{}' },
      { label: 'upstream error object', content: '{"error":"rate limit exceeded"}' },
    ];

    const failures = [];
    for (const tc of malformedPayloads) {
      nextMockContent = tc.content;
      const resp = await fetch(`${BASE_URL}/api/ai/diagnose-answer`, {
        method: 'POST',
        headers: HEADERS,
        body: JSON.stringify(payload),
      });
      const bodyText = await resp.text();
      if (resp.status === 200) {
        failures.push(
          `LLM content=${tc.label} (${tc.content}) silently returned HTTP 200 ${bodyText} instead of 502`
        );
      }
    }

    if (failures.length > 0) {
      for (const f of failures) console.error(`[FAIL] R2-CHL-03: ${f}`);
      process.exitCode = 1;
      return;
    }

    console.log('[PASS] Malformed non-diagnosis LLM JSON payloads rejected with 502.');
    process.exitCode = 0;
  } catch (err) {
    primaryErr = err;
    throw err;
  } finally {
    await stopChild(server);
    await new Promise((resolve) => upstream.close(resolve));
    try {
      if (configExisted) {
        await writeFileWithRetry(CONFIG_PATH, origConfigBytes);
      } else {
        await fs.rm(CONFIG_PATH, { force: true, maxRetries: 8, retryDelay: 80 });
      }
    } catch (err) {
      console.error('[CLEANUP ERROR]', `${CONFIG_PATH}: ${err instanceof Error ? err.message : String(err)}`);
      if (!primaryErr && !process.exitCode) process.exitCode = 1;
    }
  }
}

run().catch((err) => {
  console.error('[REPRO ERROR]', err);
  process.exit(2);
});
