import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.YUWEN_DATA_DIR ? path.resolve(process.env.YUWEN_DATA_DIR) : path.join(ROOT_DIR, 'data');
const PASSAGES_DIR = path.join(DATA_DIR, 'passages');
const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');

const PORT = 3781;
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

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function run() {
  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  server.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const createdPassageFiles = new Set();
  const createdSessionFiles = new Set();

  try {
    await waitForHealth();

    let reproduced = false;
    const ROUNDS = 10;

    for (let i = 0; i < ROUNDS; i++) {
      const testId = `repro-chl-race-${Date.now().toString(36)}-${i}`;
      const passageFile = path.join(PASSAGES_DIR, `${testId}.json`);
      const sessionFile = path.join(SESSIONS_DIR, `session-${testId}.json`);
      createdPassageFiles.add(passageFile);
      createdSessionFiles.add(sessionFile);

      const createResp = await fetch(`${BASE_URL}/api/passages`, {
        method: 'POST',
        headers: HEADERS,
        body: JSON.stringify({
          id: testId,
          title: `竞态测试篇-${i}`,
          gradeLevel: '6年级',
          genreLight: 'green-prose',
          paragraphs: [{ index: 1, text: '一段测试正文。' }],
          questions: [],
        }),
      });
      if (!createResp.ok) {
        throw new Error(`POST /api/passages failed: ${createResp.status} ${await createResp.text()}`);
      }

      const bootResp = await fetch(`${BASE_URL}/api/bootstrap`, { headers: HEADERS });
      if (!bootResp.ok) throw new Error(`bootstrap failed: ${bootResp.status}`);

      const deleteReq = fetch(`${BASE_URL}/api/passages/${encodeURIComponent(testId)}`, {
        method: 'DELETE',
        headers: HEADERS,
      });
      const saveReq = fetch(`${BASE_URL}/api/sessions/${encodeURIComponent(testId)}`, {
        method: 'PUT',
        headers: HEADERS,
        body: JSON.stringify({
          passageId: testId,
          step1Slices: 'ZOMBIE_PROGRESS_'.repeat(20000),
        }),
      });

      const [delResp, putResp] = await Promise.all([deleteReq, saveReq]);
      const delStatus = delResp.status;
      const putStatus = putResp.status;
      await delResp.text();
      await putResp.text();

      const passageStillExists = await exists(passageFile);
      const orphanSessionExists = await exists(sessionFile);

      if (delStatus === 200 && !passageStillExists && orphanSessionExists) {
        const reimportResp = await fetch(`${BASE_URL}/api/passages`, {
          method: 'POST',
          headers: HEADERS,
          body: JSON.stringify({
            id: testId,
            title: `重导入测试篇-${i}`,
            gradeLevel: '6年级',
            genreLight: 'green-prose',
            paragraphs: [{ index: 1, text: '全新导入的正文。' }],
            questions: [],
          }),
        });
        if (!reimportResp.ok) throw new Error(`reimport failed: ${reimportResp.status}`);
        const bootAfter = await (await fetch(`${BASE_URL}/api/bootstrap`, { headers: HEADERS })).json();
        const resurrected = (bootAfter.sessions || []).find((s) => s.passageId === testId);

        console.error(
          `[FAIL] CHL-01 Reproduced on round ${i + 1}: ` +
            `DELETE /api/passages/${testId} -> ${delStatus}, ` +
            `PUT /api/sessions/${testId} -> ${putStatus}. ` +
            `Passage deleted (${passageFile} exists=${passageStillExists}), ` +
            `but orphan session survived on disk (${sessionFile} exists=${orphanSessionExists}) ` +
            `and resurrected on re-import (step1Slices prefix=${String(resurrected?.step1Slices).slice(0, 16)})!`
        );
        reproduced = true;
        break;
      }
    }

    if (!reproduced) {
      console.log(`[PASS] Concurrent DELETE passage & PUT session did not leave orphan sessions across ${ROUNDS} rounds.`);
      process.exitCode = 0;
    } else {
      process.exitCode = 1;
    }
  } finally {
    await stopChild(server);
    const cleanupErrors = [];
    for (const f of [...createdPassageFiles, ...createdSessionFiles]) {
      try {
        await fs.rm(f, { force: true, maxRetries: 10, retryDelay: 80 });
      } catch (err) {
        cleanupErrors.push(`${f}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (cleanupErrors.length > 0) {
      console.error('[CLEANUP ERROR]', cleanupErrors.join('; '));
      if (!process.exitCode) process.exitCode = 1;
    }
    if (stderr && process.exitCode !== 0) {
      console.error('Server stderr:', stderr.trim());
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(2);
});
