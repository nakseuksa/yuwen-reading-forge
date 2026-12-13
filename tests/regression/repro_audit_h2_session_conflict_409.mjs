import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.YUWEN_DATA_DIR
  ? path.resolve(process.env.YUWEN_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
const PASSAGES_DIR = path.join(DATA_DIR, 'passages');
const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');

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
  const baseUrl = `http://127.0.0.1:${port}`;
  const baseHeaders = {
    'Content-Type': 'application/json',
    Host: `127.0.0.1:${port}`,
    Origin: `http://127.0.0.1:${port}`,
  };
  const tag = Date.now().toString(36);
  const pid = `repro-h2-conflict-${tag}`;

  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth(baseUrl, port);

    const createResp = await fetch(`${baseUrl}/api/passages`, {
      method: 'POST',
      headers: baseHeaders,
      body: JSON.stringify({
        id: pid,
        title: '多标签页冲突测试篇',
        gradeLevel: '6年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '测试正文。' }],
        questions: [],
      }),
    });
    assert.equal(createResp.status, 200);
    const sessionUrl = `${baseUrl}/api/sessions/${encodeURIComponent(pid)}`;

    // 1. Tab A saves rev=1 then rev=5
    const rA1 = await fetch(sessionUrl, {
      method: 'PUT',
      headers: { ...baseHeaders, 'X-Client-Id': 'tab-A', 'X-Base-Rev': '0' },
      body: JSON.stringify({ passageId: pid, rev: 1, step1Slices: 'tabA-v1' }),
    });
    assert.equal(rA1.status, 200);

    const rA5 = await fetch(sessionUrl, {
      method: 'PUT',
      headers: { ...baseHeaders, 'X-Client-Id': 'tab-A', 'X-Base-Rev': '1' },
      body: JSON.stringify({ passageId: pid, rev: 5, step1Slices: 'tabA-v5' }),
    });
    assert.equal(rA5.status, 200);

    // 2. Tab B (stale baseRev=0) attempts to save lower rev=2 -> MUST return 409 with serverSession
    const rB2 = await fetch(sessionUrl, {
      method: 'PUT',
      headers: { ...baseHeaders, 'X-Client-Id': 'tab-B', 'X-Base-Rev': '0' },
      body: JSON.stringify({ passageId: pid, rev: 2, step1Slices: 'tabB-edits' }),
    });
    assert.equal(rB2.status, 409, 'Cross-tab stale lower rev must return 409');
    const b2Body = await rB2.json();
    assert.equal(b2Body.code, 'SESSION_CONFLICT');
    assert.equal(b2Body.serverSession?.rev, 5);
    assert.equal(b2Body.serverSession?.step1Slices, 'tabA-v5');

    // 3. Tab B (still stale baseRev=0) attempts to save higher rev=10 -> MUST ALSO return 409
    const rB10 = await fetch(sessionUrl, {
      method: 'PUT',
      headers: { ...baseHeaders, 'X-Client-Id': 'tab-B', 'X-Base-Rev': '0' },
      body: JSON.stringify({ passageId: pid, rev: 10, step1Slices: 'tabB-overwrite-attempt' }),
    });
    assert.equal(rB10.status, 409, 'Cross-tab higher rev from stale baseRev must also return 409');

    // 4. Delayed out-of-order save from SAME tab-A (rev=3 < 5) -> MUST return 200 preserving rev=5
    const rA3Delayed = await fetch(sessionUrl, {
      method: 'PUT',
      headers: { ...baseHeaders, 'X-Client-Id': 'tab-A', 'X-Base-Rev': '1' },
      body: JSON.stringify({ passageId: pid, rev: 3, step1Slices: 'tabA-delayed-v3' }),
    });
    assert.equal(rA3Delayed.status, 200, 'Same-tab delayed older save should not trigger 409');
    const a3Body = await rA3Delayed.json();
    assert.equal(a3Body.rev, 5);
    assert.equal(a3Body.step1Slices, 'tabA-v5');

    // 5. Tab B explicitly forces overwrite -> succeeds with rev >= 6
    const rBForce = await fetch(sessionUrl, {
      method: 'PUT',
      headers: {
        ...baseHeaders,
        'X-Client-Id': 'tab-B',
        'X-Base-Rev': '0',
        'X-Force-Overwrite': '1',
      },
      body: JSON.stringify({ passageId: pid, rev: 2, step1Slices: 'tabB-forced' }),
    });
    assert.equal(rBForce.status, 200);
    const bForceBody = await rBForce.json();
    assert.ok(bForceBody.rev >= 6, `Expected bumped rev >= 6, got ${bForceBody.rev}`);
    assert.equal(bForceBody.step1Slices, 'tabB-forced');

    // 6. Now Tab A saving with old baseRev=5 gets 409
    const rA6 = await fetch(sessionUrl, {
      method: 'PUT',
      headers: { ...baseHeaders, 'X-Client-Id': 'tab-A', 'X-Base-Rev': '5' },
      body: JSON.stringify({ passageId: pid, rev: 6, step1Slices: 'tabA-after-b-force' }),
    });
    assert.equal(rA6.status, 409, 'Tab A must detect conflict after Tab B forced overwrite');

    console.log('[PASS] H2: Cross-tab session conflicts return 409 while preserving same-tab out-of-order safety.');
  } finally {
    await stopChild(server);
    for (const dir of [PASSAGES_DIR, SESSIONS_DIR]) {
      const files = await fs.readdir(dir).catch(() => []);
      for (const f of files) {
        if (f.includes(tag)) {
          await fs.rm(path.join(dir, f), { force: true }).catch(() => undefined);
        }
      }
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
