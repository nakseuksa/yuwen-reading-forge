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

const PORT = 39111;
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

function hasLoneSurrogate(s) {
  return /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/.test(s);
}

async function run() {
  const tag = Date.now().toString(36);
  const prefixA = `repro-surr-${tag}-`;
  const prefixB = `repro-dup-${tag}-`;
  const prefixC = `repro-disk-surr-${tag}-`;

  // Case A: 79 ASCII chars + astral CJK Ext-B char "𠮷" (U+20BB7, 2 UTF-16 code units).
  // cleanIdChars(..., 80) slices at UTF-16 index 80, splitting "𠮷" into a lone high surrogate \uD842!
  const idA = prefixA + 'a'.repeat(79 - prefixA.length) + '𠮷';
  assert.equal(idA.length, 81);

  // Case B: 63 ASCII chars + "𠮷" + tail (<= 80 UTF-16 code units total).
  // Second import triggers PASSAGE_CONFLICT_PREFIX_MAX=64, slicing at index 64 and splitting "𠮷" into lone \uD842!
  const idB = prefixB + 'b'.repeat(63 - prefixB.length) + '𠮷-tail';
  assert.ok(idB.length <= 80);

  // Case C: External file in data/passages/ with 119 ASCII chars + "𠮷" (121 UTF-16 code units).
  // loadPassageIndex uses PASSAGE_LOAD_MAX=120, returning lone \uD842 in JSON ("\\ud842").
  const idC = prefixC + 'c'.repeat(119 - prefixC.length) + '𠮷';
  const diskFileC = path.join(PASSAGES_DIR, `${prefixC}file.json`);
  await fs.writeFile(
    diskFileC,
    JSON.stringify(
      {
        id: idC,
        title: `盘内代理对测试-${tag}`,
        gradeLevel: '6年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '测试正文。' }],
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

  let stderr = '';
  server.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  let primaryErr = null;
  try {
    await waitForHealth();

    const failures = [];

    // --- Verify Case A: POST /api/passages (maxLen=80) ---
    const postAResp = await fetch(`${BASE_URL}/api/passages`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({
        id: idA,
        title: `代理对截断测试A-${tag}`,
        gradeLevel: '6年级',
        genreLight: 'green-prose',
        paragraphs: [{ index: 1, text: '测试正文A。' }],
        questions: [],
      }),
    });
    assert.equal(postAResp.status, 200);
    const savedA = await postAResp.json();

    if (hasLoneSurrogate(savedA.id)) {
      failures.push(`Case A (POST maxLen=80): returned lone surrogate id ${JSON.stringify(savedA.id)}`);
    }
    try {
      // Exact client call in src/utils/api.ts:62 & 57
      const encoded = encodeURIComponent(savedA.id);
      const putAResp = await fetch(`${BASE_URL}/api/sessions/${encoded}`, {
        method: 'PUT',
        headers: HEADERS,
        body: JSON.stringify({ passageId: savedA.id, step1Slices: '笔记A' }),
      });
      if (putAResp.status !== 200) {
        failures.push(`Case A: PUT /api/sessions failed with HTTP ${putAResp.status}: ${await putAResp.text()}`);
      }
    } catch (err) {
      failures.push(
        `Case A: encodeURIComponent(savedA.id) threw ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`
      );
    }

    // Also inspect bootstrap reload for Case A (UTF-8 write converted \uD842 -> \uFFFD on disk, which cleanIdChars stripped!)
    const bootAResp = await fetch(`${BASE_URL}/api/bootstrap`, { headers: HEADERS });
    const bootA = await bootAResp.json();
    const reloadedA = bootA.passages.find((p) => p.title === `代理对截断测试A-${tag}`);
    if (reloadedA && reloadedA.id !== savedA.id) {
      failures.push(
        `Case A: id mutated after disk write & reload: POST returned ${JSON.stringify(savedA.id)} (len=${savedA.id.length}) vs bootstrap ${JSON.stringify(reloadedA.id)} (len=${reloadedA.id.length})`
      );
    }

    // --- Verify Case B: Duplicate import hitting PASSAGE_CONFLICT_PREFIX_MAX=64 ---
    const makePayloadB = (suffix) => ({
      id: idB,
      title: `代理对冲突截断B-${suffix}-${tag}`,
      gradeLevel: '6年级',
      genreLight: 'green-prose',
      paragraphs: [{ index: 1, text: '测试正文B。' }],
      questions: [],
    });
    const postB1 = await fetch(`${BASE_URL}/api/passages`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(makePayloadB('1')),
    });
    assert.equal(postB1.status, 200);
    await postB1.json();

    const postB2 = await fetch(`${BASE_URL}/api/passages`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(makePayloadB('2')),
    });
    assert.equal(postB2.status, 200);
    const savedB2 = await postB2.json();

    if (hasLoneSurrogate(savedB2.id)) {
      failures.push(`Case B (conflict prefix=64): returned lone surrogate id ${JSON.stringify(savedB2.id)}`);
    }
    try {
      const encodedB2 = encodeURIComponent(savedB2.id);
      const putB2 = await fetch(`${BASE_URL}/api/sessions/${encodedB2}`, {
        method: 'PUT',
        headers: HEADERS,
        body: JSON.stringify({ passageId: savedB2.id, step1Slices: '笔记B2' }),
      });
      if (putB2.status !== 200) {
        failures.push(`Case B: PUT /api/sessions failed with HTTP ${putB2.status}: ${await putB2.text()}`);
      }
    } catch (err) {
      failures.push(
        `Case B: encodeURIComponent(savedB2.id) threw ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`
      );
    }

    // --- Verify Case C: loadPassageIndex maxLen=120 with astral char at index 119..120 ---
    const loadedC = bootA.passages.find((p) => p.title === `盘内代理对测试-${tag}`);
    assert.ok(loadedC, 'External passage C should be present in bootstrap');
    if (hasLoneSurrogate(loadedC.id)) {
      failures.push(`Case C (loadPassageIndex maxLen=120): bootstrap returned lone surrogate id ${JSON.stringify(loadedC.id)}`);
    }
    try {
      const encodedC = encodeURIComponent(loadedC.id);
      const putC = await fetch(`${BASE_URL}/api/sessions/${encodedC}`, {
        method: 'PUT',
        headers: HEADERS,
        body: JSON.stringify({ passageId: loadedC.id, step1Slices: '笔记C' }),
      });
      if (putC.status !== 200) {
        failures.push(`Case C: PUT /api/sessions failed with HTTP ${putC.status}: ${await putC.text()}`);
      }
    } catch (err) {
      failures.push(
        `Case C: encodeURIComponent(loadedC.id) threw ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`
      );
    }

    if (failures.length > 0) {
      for (const f of failures) console.error(`[FAIL] R2-CHL-01: ${f}`);
      process.exitCode = 1;
      return;
    }

    console.log('[PASS] Surrogate-pair boundary IDs preserved cleanly without lone surrogates or URIError/404.');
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
