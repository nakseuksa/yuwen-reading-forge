import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.YUWEN_DATA_DIR ? path.resolve(process.env.YUWEN_DATA_DIR) : path.join(ROOT_DIR, 'data');
const PASSAGES_DIR = path.join(DATA_DIR, 'passages');
const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');

const PORT = 3784;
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
  const tag = Date.now().toString(36);
  const idUpper = `ReproCasePack-${tag}`;
  const idLower = `reprocasepack-${tag}`;

  const droppedFile = path.join(PASSAGES_DIR, `repro-chl-dropped-${tag}.json`);
  const cleanupFiles = new Set([
    droppedFile,
    path.join(PASSAGES_DIR, `${idLower}.json`),
    path.join(SESSIONS_DIR, `session-${idUpper}.json`),
    path.join(SESSIONS_DIR, `session-${idLower}.json`),
  ]);

  // Simulate an external/Antigravity-authored pack whose filename differs from its JSON id
  await fs.writeFile(
    droppedFile,
    JSON.stringify(
      {
        id: idUpper,
        title: '大小写冲突篇A',
        gradeLevel: '6年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '第一篇正文。' }],
        questions: [],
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

  try {
    await waitForHealth();

    // Import second passage via API whose ID differs only in ASCII case
    const postResp = await fetch(`${BASE_URL}/api/passages`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        id: idLower,
        title: '大小写冲突篇B',
        gradeLevel: '6年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '第二篇正文。' }],
        questions: [],
      }),
    });
    if (!postResp.ok) throw new Error(`POST /api/passages failed: ${postResp.status}`);
    const savedB = await postResp.json();
    cleanupFiles.add(path.join(PASSAGES_DIR, `${savedB.id}.json`));
    cleanupFiles.add(path.join(SESSIONS_DIR, `session-${savedB.id}.json`));

    // Verify both passages exist simultaneously
    const boot1 = await (await fetch(`${BASE_URL}/api/bootstrap`, { headers: HEADERS })).json();
    const hasA = boot1.passages.some((p) => p.id === idUpper);
    const hasB = boot1.passages.some((p) => p.id === savedB.id);
    if (!hasA || !hasB) {
      throw new Error(`Expected both passages loaded, got hasA=${hasA}, hasB=${hasB}`);
    }

    // Save progress for Passage A
    const putA = await fetch(`${BASE_URL}/api/sessions/${encodeURIComponent(idUpper)}`, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({ passageId: idUpper, step1Slices: 'PROGRESS_FOR_PASSAGE_A' }),
    });
    if (!putA.ok) throw new Error(`PUT session A failed: ${putA.status}`);

    // Save progress for Passage B
    const putB = await fetch(`${BASE_URL}/api/sessions/${encodeURIComponent(savedB.id)}`, {
      method: 'PUT',
      headers: HEADERS,
      body: JSON.stringify({ passageId: savedB.id, step1Slices: 'PROGRESS_FOR_PASSAGE_B' }),
    });
    if (!putB.ok) throw new Error(`PUT session B failed: ${putB.status}`);

    // Re-read via bootstrap: both sessions MUST survive independently
    const boot2 = await (await fetch(`${BASE_URL}/api/bootstrap`, { headers: HEADERS })).json();
    const sessA = boot2.sessions.find((s) => s.passageId === idUpper);
    const sessB = boot2.sessions.find((s) => s.passageId === savedB.id);

    if (!sessA || sessA.step1Slices !== 'PROGRESS_FOR_PASSAGE_A' || !sessB || sessB.step1Slices !== 'PROGRESS_FOR_PASSAGE_B') {
      console.error(
        `[FAIL] CHL-04: Case-insensitive session file collision destroyed saved progress! ` +
          `Passage A (${idUpper}) session=${JSON.stringify(sessA ?? null)}, ` +
          `Passage B (${savedB.id}) session=${JSON.stringify(sessB ? { passageId: sessB.passageId, step1Slices: sessB.step1Slices } : null)}`
      );
      process.exitCode = 1;
    } else {
      console.log('[PASS] Both sessions preserved independently without case-collision overwrite.');
      process.exitCode = 0;
    }
  } finally {
    await stopChild(server);
    const cleanupErrors = [];
    for (const f of cleanupFiles) {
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
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(2);
});
