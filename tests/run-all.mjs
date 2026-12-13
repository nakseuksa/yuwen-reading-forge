import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const REGRESSION_DIR = path.join(__dirname, 'regression');
const SOURCE_DATA_DIR = path.join(ROOT_DIR, 'data');
const TSX_CLI = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');

async function createIsolatedDataDir() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuwen-test-data-'));
  await fs.mkdir(path.join(tmpDir, 'passages'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'sessions'), { recursive: true });
  await fs.cp(path.join(SOURCE_DATA_DIR, 'dictionaries'), path.join(tmpDir, 'dictionaries'), {
    recursive: true,
  });
  await fs.cp(path.join(SOURCE_DATA_DIR, 'themes'), path.join(tmpDir, 'themes'), {
    recursive: true,
  });
  // Copy built-in seed passages only so tests have realistic fixtures without touching user data
  const passageFiles = await fs.readdir(path.join(SOURCE_DATA_DIR, 'passages'));
  for (const f of passageFiles) {
    if (f.startsWith('seed-') && f.endsWith('.json')) {
      await fs.copyFile(
        path.join(SOURCE_DATA_DIR, 'passages', f),
        path.join(tmpDir, 'passages', f)
      );
    }
  }
  return tmpDir;
}

function runTestFile(filePath, dataDir) {
  return new Promise((resolve) => {
    const isTs = filePath.endsWith('.ts');
    const args = isTs ? [TSX_CLI, filePath] : [filePath];
    const started = Date.now();
    const child = spawn(process.execPath, args, {
      cwd: ROOT_DIR,
      env: { ...process.env, YUWEN_DATA_DIR: dataDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (d) => {
      output += d.toString();
    });
    child.stderr.on('data', (d) => {
      output += d.toString();
    });
    child.on('close', (code) => {
      resolve({
        ok: code === 0,
        code: code ?? 1,
        ms: Date.now() - started,
        output,
      });
    });
  });
}

async function main() {
  const filter = process.argv[2]?.trim() || '';
  const entries = (await fs.readdir(REGRESSION_DIR))
    .filter((f) => /\.(?:ts|mjs)$/.test(f))
    .filter((f) => !filter || f.includes(filter))
    .sort();

  let passed = 0;
  let failed = 0;

  console.log(`Running ${entries.length} regression test(s) with isolated temp YUWEN_DATA_DIR...\n`);

  for (const name of entries) {
    const full = path.join(REGRESSION_DIR, name);
    const tmpDataDir = await createIsolatedDataDir();
    try {
      const res = await runTestFile(full, tmpDataDir);
      if (res.ok) {
        passed += 1;
        console.log(`  PASS  ${name} (${res.ms}ms)`);
      } else {
        failed += 1;
        console.error(`  FAIL  ${name} (exit ${res.code}, ${res.ms}ms)`);
        if (res.output.trim()) {
          console.error(
            res.output
              .trim()
              .split('\n')
              .map((l) => `        ${l}`)
              .join('\n')
          );
        }
      }
    } finally {
      await fs.rm(tmpDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${entries.length}).`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
