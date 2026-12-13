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

const PORT = 39131;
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
  const passageId = `repro-r2-rev-e2e-${tag}`;
  const legacySessionFile = path.join(SESSIONS_DIR, `session-${passageId}.json`);

  // Seed a legacy session file without `rev` to verify smooth upgrade compatibility
  await fs.mkdir(SESSIONS_DIR, { recursive: true });
  await fs.writeFile(
    legacySessionFile,
    JSON.stringify(
      {
        id: `session-${passageId}`,
        passageId,
        updatedAt: new Date(Date.now() - 60_000).toISOString(),
        step1Slices: '历史无rev会话',
        step2SelectedIds: [],
      },
      null,
      2
    ),
    'utf-8'
  );

  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  server.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  let primaryErr = null;
  try {
    await waitForHealth();

    // 1. Create temporary passage
    const createResp = await fetch(`${BASE_URL}/api/passages`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        id: passageId,
        title: `Rev防旧覆盖E2E-${tag}`,
        gradeLevel: '6年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '测试原文段落。' }],
        questions: [],
      }),
    });
    assert.equal(createResp.status, 200, `POST /api/passages expected 200, got ${createResp.status}`);
    const savedPack = await createResp.json();
    const sessionUrl = `${BASE_URL}/api/sessions/${encodeURIComponent(savedPack.id)}`;

    // 2. Simulate flushed newer state (rev: 2) arriving first (and upgrading legacy session without rev)
    const putV2 = await fetch(sessionUrl, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({
        id: `session-${savedPack.id}`,
        passageId: savedPack.id,
        rev: 2,
        step1Slices: '最新v2切片',
        step2SelectedIds: ['A1'],
      }),
    });
    assert.equal(putV2.status, 200, `PUT rev=2 expected 200, got ${putV2.status}`);
    const bodyV2 = await putV2.json();
    assert.equal(bodyV2.rev, 2);
    assert.deepEqual(bodyV2.step2SelectedIds, ['A1']);

    // 3. Simulate delayed older state (rev: 1) arriving AFTER rev: 2 -> must NOT overwrite disk!
    const putV1 = await fetch(sessionUrl, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({
        id: `session-${savedPack.id}`,
        passageId: savedPack.id,
        rev: 1,
        step1Slices: '陈旧v1切片',
        step2SelectedIds: [],
      }),
    });
    assert.equal(putV1.status, 200, `Stale PUT rev=1 should return 200 without error, got ${putV1.status}`);
    const bodyV1 = await putV1.json();
    assert.equal(bodyV1.rev, 2, `Stale PUT rev=1 response should preserve rev=2, got ${bodyV1.rev}`);
    assert.deepEqual(bodyV1.step2SelectedIds, ['A1'], 'Stale PUT rev=1 must not overwrite step2SelectedIds');
    assert.equal(bodyV1.step1Slices, '最新v2切片');

    // 4. Simulate explicit rev: 0 arriving AFTER rev: 2 -> must NOT overwrite disk!
    const putV0 = await fetch(sessionUrl, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({
        id: `session-${savedPack.id}`,
        passageId: savedPack.id,
        rev: 0,
        step1Slices: 'rev0旧切片',
        step2SelectedIds: [],
      }),
    });
    assert.equal(putV0.status, 200);
    const bodyV0 = await putV0.json();
    assert.equal(bodyV0.rev, 2);
    assert.deepEqual(bodyV0.step2SelectedIds, ['A1']);

    // 5. Verify disk & bootstrap state remain at rev: 2
    const bootResp = await fetch(`${BASE_URL}/api/bootstrap`, { headers: HEADERS });
    assert.equal(bootResp.status, 200);
    const boot = await bootResp.json();
    const reloaded = boot.sessions.find((s) => s.passageId === savedPack.id);
    assert.ok(reloaded, 'Session should exist in bootstrap');
    assert.equal(reloaded.rev, 2);
    assert.deepEqual(reloaded.step2SelectedIds, ['A1']);
    assert.equal(reloaded.step1Slices, '最新v2切片');

    // 6. Verify higher rev: 3 advances normally
    const putV3 = await fetch(sessionUrl, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({
        id: `session-${savedPack.id}`,
        passageId: savedPack.id,
        rev: 3,
        step1Slices: '最新v3切片',
        step2SelectedIds: ['A1', 'A3'],
      }),
    });
    assert.equal(putV3.status, 200);
    const bodyV3 = await putV3.json();
    assert.equal(bodyV3.rev, 3);
    assert.deepEqual(bodyV3.step2SelectedIds, ['A1', 'A3']);

    console.log('[PASS] Real server monotonic rev guard rejected stale rev=1/rev=0 and preserved rev=2, then allowed rev=3.');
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
    if (stderr && process.exitCode !== 0) {
      console.error('Server stderr slice:', stderr.slice(0, 300));
    }
  }
}

run().catch((err) => {
  console.error('[REPRO ERROR]', err);
  process.exit(2);
});
