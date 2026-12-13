import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.YUWEN_DATA_DIR
  ? path.resolve(process.env.YUWEN_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
const EMOTIONS_DICT_PATH = path.join(DATA_DIR, 'dictionaries', 'emotions_8umbrellas.json');

async function getFreePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

async function waitForHealth(baseUrl, port, timeoutMs = 12_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`${baseUrl}/api/health`, {
        headers: { Host: `127.0.0.1:${port}` },
      });
      if (resp.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('Server failed to start');
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const closed = new Promise((resolve) => child.once('close', resolve));
  child.kill('SIGTERM');
  await Promise.race([closed, new Promise((r) => setTimeout(r, 2000))]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await Promise.race([closed, new Promise((r) => setTimeout(r, 2000))]);
  }
}

async function run() {
  const port = await getFreePort();
  const mockLlmPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const headers = {
    'Content-Type': 'application/json',
    Host: `127.0.0.1:${port}`,
    Origin: `http://127.0.0.1:${port}`,
  };

  let origDict = null;
  try {
    origDict = await fs.readFile(EMOTIONS_DICT_PATH);
  } catch {
    origDict = null;
  }

  const mockLlm = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const pack = {
        id: 'mock-ai-pack',
        title: '损坏词典兜底测试',
        gradeLevel: '6年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '测试原文。' }],
        parentGuide: { step1Facts: ['事实'], socraticPrompts: ['追问'] },
        questions: [
          {
            id: 'q1',
            type: 'appreciation',
            score: 4,
            stem: '请赏析句子。',
            targetParaIndices: [1],
            formulaHint: '手法+情感',
            rubricPoints: [{ id: 'r1', stepTag: 'step4', score: 4, criterionHint: '写出情感' }],
            modelAnswer: '标杆答案',
            modelAnswerBreakdown: [],
          },
        ],
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(pack) } }] }));
    });
  });

  await new Promise((resolve) => mockLlm.listen(mockLlmPort, '127.0.0.1', resolve));

  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth(baseUrl, port);

    const cfgResp = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        ai: {
          baseUrl: `http://127.0.0.1:${mockLlmPort}/v1`,
          apiKey: 'sk-test-local',
          model: 'mock-model',
        },
      }),
    });
    assert.equal(cfgResp.status, 200);

    // Case 1: Invalid JSON in emotions_8umbrellas.json
    await fs.writeFile(EMOTIONS_DICT_PATH, '{ not valid json', 'utf-8');
    const r1 = await fetch(`${baseUrl}/api/ai/parse-passage`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: '测试1', rawText: '一段测试原文。', rawQuestions: '' }),
    });
    assert.equal(r1.status, 200, `Expected 200 with fallback catalog on bad JSON, got ${r1.status}`);

    // Case 2: Structurally malformed entries (missing name & subEmotions)
    await fs.writeFile(EMOTIONS_DICT_PATH, JSON.stringify([null, { id: 'U1' }]), 'utf-8');
    const r2 = await fetch(`${baseUrl}/api/ai/parse-passage`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: '测试2', rawText: '另一段测试原文。', rawQuestions: '' }),
    });
    assert.equal(r2.status, 200, `Expected 200 with fallback catalog on malformed dict, got ${r2.status}`);

    console.log('[PASS] M12: /api/ai/parse-passage falls back cleanly when emotions dictionary is corrupt or malformed.');
  } finally {
    await stopChild(server);
    mockLlm.close();
    if (origDict !== null) {
      await fs.writeFile(EMOTIONS_DICT_PATH, origDict).catch(() => undefined);
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
