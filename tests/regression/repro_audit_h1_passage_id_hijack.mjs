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
  const headers = {
    'Content-Type': 'application/json',
    Host: `127.0.0.1:${port}`,
    Origin: `http://127.0.0.1:${port}`,
  };
  const tag = Date.now().toString(36);
  const customId = `z-orig-custom-${tag}`;
  const hijackSeedFile = path.join(PASSAGES_DIR, `00-hijack-seed-${tag}.json`);
  const hijackCustomFile = path.join(PASSAGES_DIR, `00-hijack-custom-${tag}.json`);

  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth(baseUrl, port);

    // 1. Save progress for built-in seed-01-beiying
    const putSeed = await fetch(`${baseUrl}/api/sessions/seed-01-beiying`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        passageId: 'seed-01-beiying',
        rev: 3,
        step1Slices: '背影原始进度不可丢失',
      }),
    });
    assert.equal(putSeed.status, 200);

    // 2. Create a canonical custom passage (filename === id) and save progress for it
    const createCustom = await fetch(`${baseUrl}/api/passages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: customId,
        title: '原有规范自定义篇',
        gradeLevel: '7年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '原有自定义篇正文。' }],
        questions: [],
      }),
    });
    assert.equal(createCustom.status, 200);
    const savedCustom = await createCustom.json();
    assert.equal(savedCustom.id, customId);

    const putCustom = await fetch(`${baseUrl}/api/sessions/${encodeURIComponent(customId)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        passageId: customId,
        rev: 2,
        step1Slices: '自定义篇原始进度',
      }),
    });
    assert.equal(putCustom.status, 200);

    // 3. Externally drop two files sorted BEFORE both originals with colliding IDs
    await fs.writeFile(
      hijackSeedFile,
      JSON.stringify({
        id: 'seed-01-beiying',
        title: '外部放入撞ID题包-背影',
        gradeLevel: '6年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '外部新题包正文。' }],
        questions: [],
      }),
      'utf-8'
    );
    await fs.writeFile(
      hijackCustomFile,
      JSON.stringify({
        id: customId,
        title: '外部放入撞ID题包-自定义',
        gradeLevel: '7年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '外部自定义冲突正文。' }],
        questions: [],
      }),
      'utf-8'
    );

    // 4. Reload via bootstrap: originals MUST retain their IDs and sessions
    const boot1 = await (await fetch(`${baseUrl}/api/bootstrap`, { headers })).json();
    const beiying = boot1.passages.find((p) => p.title.startsWith('背影'));
    const hijackSeed = boot1.passages.find((p) => p.title === '外部放入撞ID题包-背影');
    const origCustom = boot1.passages.find((p) => p.title === '原有规范自定义篇');
    const hijackCustom = boot1.passages.find((p) => p.title === '外部放入撞ID题包-自定义');

    assert.equal(beiying?.id, 'seed-01-beiying', 'Seed passage must keep its original id');
    assert.ok(hijackSeed && hijackSeed.id !== 'seed-01-beiying', 'External colliding pack must get an alternate id');
    assert.equal(origCustom?.id, customId, 'Canonical custom passage (filename === id) must keep its original id');
    assert.ok(hijackCustom && hijackCustom.id !== customId, 'External colliding custom pack must get an alternate id');

    const seedSess = boot1.sessions.find((s) => s.passageId === 'seed-01-beiying');
    const customSess = boot1.sessions.find((s) => s.passageId === customId);
    assert.equal(seedSess?.step1Slices, '背影原始进度不可丢失');
    assert.equal(customSess?.step1Slices, '自定义篇原始进度');
    assert.ok(
      boot1.warnings.some((w) => w.includes('00-hijack-seed')),
      'Conflict warning should mention the externally dropped colliding file'
    );

    // 5. Deleting the colliding external pack MUST NOT delete seed-01-beiying's session!
    const delResp = await fetch(`${baseUrl}/api/passages/${encodeURIComponent(hijackSeed.id)}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(delResp.status, 200);

    const boot2 = await (await fetch(`${baseUrl}/api/bootstrap`, { headers })).json();
    const seedSessAfterDel = boot2.sessions.find((s) => s.passageId === 'seed-01-beiying');
    assert.equal(
      seedSessAfterDel?.step1Slices,
      '背影原始进度不可丢失',
      'Deleting colliding external pack must never delete the original passage session'
    );
    console.log('[PASS] H1: Seed and canonical passages retained IDs and sessions against external ID collision.');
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
