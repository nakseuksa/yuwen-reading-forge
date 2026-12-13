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
  const runTag = `repro-rev-long-${Date.now().toString(36)}-`;
  const longId = runTag + 'x'.repeat(80 - runTag.length);
  assert.equal(longId.length, 80);

  let child: ChildProcess | null = null;
  let primaryErr: unknown = null;
  try {
    child = await startServer(port);

    const makePayload = (title: string) => ({
      id: longId,
      title,
      gradeLevel: '6年级',
      genreLight: 'green-prose',
      paragraphs: [{ index: 1, text: '测试段落正文内容。' }],
      questions: [],
    });

    const r1 = await fetch(`${baseUrl}/api/passages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makePayload('长ID冲突测试篇1')),
    });
    assert.equal(r1.status, 200, `Expected 200 on first POST /api/passages, got ${r1.status}`);
    const saved1 = (await r1.json()) as { id: string };

    const r2 = await fetch(`${baseUrl}/api/passages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makePayload('长ID冲突测试篇2')),
    });
    assert.equal(r2.status, 200, `Expected 200 on second POST /api/passages, got ${r2.status}`);
    const saved2 = (await r2.json()) as { id: string };

    assert.notEqual(saved2.id, saved1.id, 'Collision should assign a distinct id');
    console.log(`[repro] saved1.id (${saved1.id.length} chars) = ${saved1.id}`);
    console.log(`[repro] saved2.id (${saved2.id.length} chars) = ${saved2.id}`);

    // Save session progress for the newly imported second passage (exact client flow)
    const putResp = await fetch(`${baseUrl}/api/sessions/${encodeURIComponent(saved2.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: `session-${saved2.id}`,
        passageId: saved2.id,
        step1Slices: '不可丢失的笔记内容',
      }),
    });
    const putBody = (await putResp.json()) as { error?: string };

    // Also inspect what bootstrap assigns to passage 2
    const bootResp = await fetch(`${baseUrl}/api/bootstrap`);
    assert.equal(bootResp.status, 200);
    const boot = (await bootResp.json()) as {
      passages: Array<{ id: string; title: string }>;
      sessions: Array<{ passageId: string; step1Slices: string }>;
    };
    const reloaded2 = boot.passages.find((p) => p.title === '长ID冲突测试篇2');
    console.log(`[repro] reloaded2.id (${reloaded2?.id.length ?? 0} chars) = ${reloaded2?.id}`);

    assert.equal(
      putResp.status,
      200,
      `Saving session immediately after POST /api/passages failed with HTTP ${putResp.status} (${putBody.error}); reloaded id became ${reloaded2?.id}`
    );

    assert.ok(reloaded2, 'Second passage should still exist after bootstrap');
    assert.equal(
      reloaded2.id,
      saved2.id,
      `Passage id mutated across reload: expected ${saved2.id}, got ${reloaded2.id}`
    );

    const reloadedSess = boot.sessions.find((s) => s.passageId === saved2.id);
    assert.ok(
      reloadedSess && reloadedSess.step1Slices === '不可丢失的笔记内容',
      `Saved session for ${saved2.id} was orphaned/lost on reload`
    );
  } catch (err) {
    primaryErr = err;
    throw err;
  } finally {
    await stopChild(child);
    const cleanupErrors: string[] = [];
    for (const dir of [PASSAGES_DIR, SESSIONS_DIR]) {
      let files: string[] = [];
      try {
        files = await fs.readdir(dir);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          cleanupErrors.push(`readdir ${dir}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      for (const f of files) {
        if (f.includes(runTag)) {
          const target = path.join(dir, f);
          try {
            await fs.rm(target, { force: true, maxRetries: 10, retryDelay: 80 });
          } catch (err) {
            cleanupErrors.push(`rm ${target}: ${err instanceof Error ? err.message : String(err)}`);
          }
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
