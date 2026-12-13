import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.YUWEN_DATA_DIR ? path.resolve(process.env.YUWEN_DATA_DIR) : path.join(ROOT_DIR, 'data');
const PASSAGES_DIR = path.join(DATA_DIR, 'passages');
const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to get free port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function startServer(port: number): Promise<ChildProcess> {
  const tsxCli = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const child = spawn(process.execPath, [tsxCli, 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout?.on('data', (d) => {
    logs += d.toString();
  });
  child.stderr?.on('data', (d) => {
    logs += d.toString();
  });

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited prematurely (${child.exitCode}):\n${logs}`);
    }
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (resp.ok) return child;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  await stopChild(child);
  throw new Error(`Server timed out waiting for /api/health:\n${logs}`);
}

async function stopChild(child: ChildProcess | null): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const closed = new Promise<void>((resolve) => {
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
  await Promise.race([closed, new Promise((r) => setTimeout(r, 2000))]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await Promise.race([closed, new Promise((r) => setTimeout(r, 2000))]);
  }
}

async function main() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const fileBase = `_repro_rev_symid_${Date.now().toString(36)}`;
  const passagePath = path.join(PASSAGES_DIR, `${fileBase}.json`);
  const uniqueTitle = `符号ID测试篇-${fileBase}`;

  let child: ChildProcess | null = null;
  let primaryErr: unknown = null;
  try {
    // Valid JSON passage placed in data/passages/ whose id is symbol-only ("---")
    await fs.writeFile(
      passagePath,
      JSON.stringify(
        {
          id: '---',
          title: uniqueTitle,
          gradeLevel: '6年级',
          genreLight: 'green-prose',
          paragraphs: [{ index: 1, text: '测试正文内容。' }],
          questions: [],
        },
        null,
        2
      ),
      'utf-8'
    );

    child = await startServer(port);

    const b1Resp = await fetch(`${baseUrl}/api/bootstrap`);
    assert.equal(b1Resp.status, 200);
    const b1 = (await b1Resp.json()) as {
      passages: Array<{ id: string; title: string }>;
    };
    const p1 = b1.passages.find((p) => p.title === uniqueTitle);
    assert.ok(p1, 'Temp passage should load in bootstrap #1');

    // Save session under p1.id
    const putResp = await fetch(`${baseUrl}/api/sessions/${encodeURIComponent(p1.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: `session-${p1.id}`,
        passageId: p1.id,
        step1Slices: '保存的事实切片',
      }),
    });
    assert.equal(putResp.status, 200, `Expected 200 saving session for ${p1.id}`);

    // Wait a few milliseconds so Date.now().toString(36) ticks, then trigger reload via bootstrap #2
    await new Promise((r) => setTimeout(r, 15));
    const b2Resp = await fetch(`${baseUrl}/api/bootstrap`);
    assert.equal(b2Resp.status, 200);
    const b2 = (await b2Resp.json()) as {
      passages: Array<{ id: string; title: string }>;
      sessions: Array<{ passageId: string; step1Slices: string }>;
    };
    const p2 = b2.passages.find((p) => p.title === uniqueTitle);
    assert.ok(p2, 'Temp passage should load in bootstrap #2');

    console.log(`[repro] bootstrap #1 id = ${p1.id}`);
    console.log(`[repro] bootstrap #2 id = ${p2.id}`);

    assert.equal(
      p2.id,
      p1.id,
      `loadPassageIndex is non-deterministic: assigned ${p1.id} then ${p2.id}`
    );

    const sess2 = b2.sessions.find((s) => s.passageId === p1.id);
    assert.ok(sess2, `Session for ${p1.id} was orphaned on second bootstrap`);
  } catch (err) {
    primaryErr = err;
    throw err;
  } finally {
    await stopChild(child);
    const cleanupErrors: string[] = [];
    try {
      await fs.rm(passagePath, { force: true, maxRetries: 10, retryDelay: 80 });
    } catch (err) {
      cleanupErrors.push(`rm ${passagePath}: ${err instanceof Error ? err.message : String(err)}`);
    }
    let sessionFiles: string[] = [];
    try {
      sessionFiles = await fs.readdir(SESSIONS_DIR);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        cleanupErrors.push(`readdir ${SESSIONS_DIR}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    for (const f of sessionFiles) {
      if (f.includes(fileBase)) {
        const target = path.join(SESSIONS_DIR, f);
        try {
          await fs.rm(target, { force: true, maxRetries: 10, retryDelay: 80 });
        } catch (err) {
          cleanupErrors.push(`rm ${target}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    if (cleanupErrors.length > 0) {
      console.error('[CLEANUP ERROR]', cleanupErrors.join('; '));
      if (!primaryErr) throw new Error(`Cleanup failed: ${cleanupErrors.join('; ')}`);
    }
  }
}

main().catch((err) => {
  console.error('[REPRO FAILED AS EXPECTED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
