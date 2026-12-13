import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.YUWEN_DATA_DIR ? path.resolve(process.env.YUWEN_DATA_DIR) : path.join(ROOT_DIR, 'data');
const PASSAGES_DIR = path.join(DATA_DIR, 'passages');
const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');

const PORT = 39112;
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

async function run() {
  const tag = Date.now().toString(36);
  const passageId = `repro-r2-qproto-${tag}`;

  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let primaryErr = null;
  try {
    await waitForHealth();

    // 1. Import passage whose questions use prototype-property ids "constructor" and "prototype"
    const createResp = await fetch(`${BASE_URL}/api/passages`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        id: passageId,
        title: `题目原型键名丢数据测试-${tag}`,
        gradeLevel: '6年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '测试原文。' }],
        questions: [
          {
            id: 'constructor',
            type: 'appreciation',
            score: 4,
            stem: '题目1（id=constructor）',
            targetParaIndices: [1],
            rubricPoints: [{ id: 'r1', stepTag: 'shell', score: 4, criterionHint: '点明手法' }],
            modelAnswer: '参考答案1',
          },
          {
            id: 'prototype',
            type: 'meaning',
            score: 4,
            stem: '题目2（id=prototype）',
            targetParaIndices: [1],
            rubricPoints: [{ id: 'r1', stepTag: 'step1', score: 4, criterionHint: '结合事实' }],
            modelAnswer: '参考答案2',
          },
        ],
      }),
    });
    assert.equal(createResp.status, 200);
    const savedPack = await createResp.json();
    const qIds = savedPack.questions.map((q) => q.id);

    // 2. Save student progress against the exact question ids returned by the server
    const attemptsPayload = {};
    for (const qid of qIds) {
      attemptsPayload[qid] = {
        questionId: qid,
        selectedForPractice: true,
        initialAnswer: `初答内容-${qid}`,
        initialSubmitted: true,
        hitRubricIds: ['r1'],
        upgradedAnswer: `升格答案-${qid}`,
        upgradeCompleted: true,
        needsReviewFlag: false,
      };
    }

    const putResp = await fetch(`${BASE_URL}/api/sessions/${encodeURIComponent(savedPack.id)}`, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({
        passageId: savedPack.id,
        questionAttempts: attemptsPayload,
      }),
    });
    assert.equal(putResp.status, 200);
    const savedSession = await putResp.json();

    // 3. Reload via bootstrap to verify persistence on disk
    const bootResp = await fetch(`${BASE_URL}/api/bootstrap`, { headers: HEADERS });
    assert.equal(bootResp.status, 200);
    const boot = await bootResp.json();
    const reloadedSession = boot.sessions.find((s) => s.passageId === savedPack.id);

    const missingInPut = qIds.filter((qid) => !Object.prototype.hasOwnProperty.call(savedSession.questionAttempts || {}, qid));
    const missingInBoot = qIds.filter(
      (qid) => !Object.prototype.hasOwnProperty.call(reloadedSession?.questionAttempts || {}, qid)
    );

    if (missingInPut.length > 0 || missingInBoot.length > 0) {
      console.error(
        `[FAIL] R2-CHL-02: POST /api/passages accepted question ids ${JSON.stringify(qIds)}, ` +
          `but PUT /api/sessions returned 200 while silently dropping attempts! ` +
          `missingInPut=${JSON.stringify(missingInPut)}, missingInBoot=${JSON.stringify(missingInBoot)}, ` +
          `savedSession.questionAttempts=${JSON.stringify(savedSession.questionAttempts)}`
      );
      process.exitCode = 1;
      return;
    }

    console.log('[PASS] All question ids persisted and reloaded cleanly in questionAttempts.');
    process.exitCode = 0;
  } catch (err) {
    primaryErr = err;
    throw err;
  } finally {
    await stopChild(server);
    const cleanupErrors = [];
    for (const dir of [PASSAGES_DIR, SESSIONS_DIR]) {
      let files = [];
      try {
        files = await fs.readdir(dir);
      } catch (err) {
        if (err.code !== 'ENOENT') {
          cleanupErrors.push(`readdir ${dir}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      for (const f of files) {
        if (f.includes(tag)) {
          const full = path.join(dir, f);
          try {
            await fs.rm(full, { force: true, maxRetries: 8, retryDelay: 80 });
          } catch (err) {
            cleanupErrors.push(`rm ${full}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    }
    if (cleanupErrors.length > 0) {
      console.error('[CLEANUP ERROR]', cleanupErrors.join('; '));
      if (!primaryErr && !process.exitCode) process.exitCode = 1;
    }
  }
}

run().catch((err) => {
  console.error('[REPRO ERROR]', err);
  process.exit(2);
});
