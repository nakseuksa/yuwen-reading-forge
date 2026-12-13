import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createDefaultAttempt, createEmptySession, normalizePassage } from '../../src/utils/schema';
import { QuestionArena } from '../../src/components/QuestionArena';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.YUWEN_DATA_DIR ? path.resolve(process.env.YUWEN_DATA_DIR) : path.join(ROOT_DIR, 'data');
const PASSAGES_DIR = path.join(DATA_DIR, 'passages');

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
  const runId = `repro-rev-norubric-${Date.now().toString(36)}`;

  let child: ChildProcess | null = null;
  let primaryErr: unknown = null;
  try {
    child = await startServer(port);

    // Step 1: Import passage where question has rubricPoints: []
    const packPayload = {
      id: runId,
      title: '无采分点题目契约不一致测试',
      gradeLevel: '6年级',
      genreLight: 'green-prose',
      paragraphs: [{ index: 1, text: '测试原文。' }],
      questions: [
        {
          id: 'q1',
          type: 'appreciation',
          score: 4,
          stem: '请赏析关键句。',
          targetParaIndices: [1],
          formulaHint: '手法+事实',
          rubricPoints: [],
          modelAnswer: '参考答案',
          modelAnswerBreakdown: [],
        },
      ],
    };

    const norm = normalizePassage(packPayload, runId);
    assert.equal(norm.ok, true, 'normalizePassage accepts passage with rubricPoints: []');

    const importResp = await fetch(`${baseUrl}/api/passages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(packPayload),
    });
    assert.equal(importResp.status, 200, 'POST /api/passages accepts question with rubricPoints: []');
    const saved = (await importResp.json()) as ReturnType<typeof normalizePassage> extends infer R
      ? R extends { ok: true; value: infer V }
        ? V
        : never
      : never;

    // Step 2: Render QuestionArena with an initialAnswer filled in
    const session = createEmptySession(saved.id);
    session.questionAttempts['q1'] = {
      ...createDefaultAttempt('q1'),
      initialAnswer: '作者通过动作描写展现了人物心理。',
    };

    const html = renderToStaticMarkup(
      React.createElement(QuestionArena, {
        passage: saved,
        session,
        viewMode: 'challenge',
        scaffoldLevel: 'L1',
        unlocked: true,
        onHighlightParas: () => {},
        onUpdateSession: () => {},
      })
    );

    // Extract each individual <button>...</button> and find the AI diagnose button
    const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
    const aiBtn = buttons.find((b) => b.includes('AI 智能判点与追问'));
    assert.ok(aiBtn, 'AI diagnose button should be rendered');
    const openTag = aiBtn.slice(0, aiBtn.indexOf('>') + 1);
    const buttonEnabled = !/\bdisabled(?:=|>|\s)/.test(openTag);

    // Step 3: Call POST /api/ai/diagnose-answer just as clicking that enabled button does
    const diagResp = await fetch(`${baseUrl}/api/ai/diagnose-answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passageTitle: saved.title,
        question: saved.questions[0],
        initialAnswer: '作者通过动作描写展现了人物心理。',
      }),
    });
    const diagBody = (await diagResp.json()) as { error?: string };

    if (buttonEnabled && diagResp.status === 400 && diagBody.error?.includes('缺少题干或采分点')) {
      assert.fail(
        `Contract mismatch: normalizePassage & POST /api/passages accepted question with empty rubricPoints, ` +
          `QuestionArena rendered "AI 智能判点与追问" ENABLED, yet POST /api/ai/diagnose-answer rejected it with ` +
          `HTTP ${diagResp.status} (${diagBody.error})`
      );
    }

    console.log(
      `[repro] PASS: buttonEnabled=${buttonEnabled}, openTag=${openTag}, diagnose status=${diagResp.status}`
    );
  } catch (err) {
    primaryErr = err;
    throw err;
  } finally {
    await stopChild(child);
    const cleanupErrors: string[] = [];
    let files: string[] = [];
    try {
      files = await fs.readdir(PASSAGES_DIR);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        cleanupErrors.push(`readdir ${PASSAGES_DIR}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    for (const f of files) {
      if (f.includes(runId)) {
        const target = path.join(PASSAGES_DIR, f);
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
