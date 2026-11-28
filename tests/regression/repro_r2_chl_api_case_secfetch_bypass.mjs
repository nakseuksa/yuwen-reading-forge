import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

const PORT = 39114;
const BASE_URL = `http://127.0.0.1:${PORT}`;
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

// Use raw node:http because undici fetch forbids setting Sec-Fetch-* forbidden headers
function rawRequest(reqPath, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: PORT,
        method: 'GET',
        path: reqPath,
        headers,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf-8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode, body });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function run() {
  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: ROOT_DIR,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth();

    const lowercase = await rawRequest('/api/bootstrap', {
      Host: `127.0.0.1:${PORT}`,
      'Sec-Fetch-Site': 'cross-site',
    });
    assert.equal(lowercase.status, 403, `Expected /api/bootstrap with cross-site to be 403, got ${lowercase.status}`);

    const uppercase = await rawRequest('/API/bootstrap', {
      Host: `127.0.0.1:${PORT}`,
      'Sec-Fetch-Site': 'cross-site',
    });

    if (uppercase.status !== 403) {
      console.error(
        `[FAIL] R2-CHL-04: Cross-site guard bypassed via uppercase path! ` +
          `GET /api/bootstrap (Sec-Fetch-Site: cross-site) -> ${lowercase.status}, ` +
          `but GET /API/bootstrap (Sec-Fetch-Site: cross-site) -> ${uppercase.status} ` +
          `(body slice=${uppercase.body.slice(0, 120)})`
      );
      process.exitCode = 1;
      return;
    }

    console.log('[PASS] Case-insensitive /API paths blocked with 403 on Sec-Fetch-Site: cross-site.');
    process.exitCode = 0;
  } finally {
    await stopChild(server);
  }
}

run().catch((err) => {
  console.error('[REPRO ERROR]', err);
  process.exit(2);
});
