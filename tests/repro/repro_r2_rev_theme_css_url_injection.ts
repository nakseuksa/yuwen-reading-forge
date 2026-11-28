import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeTheme } from '../../src/utils/schema';
import { applyThemeToDom } from '../../src/utils/themeEngine';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

async function main() {
  const css = await fs.readFile(path.join(ROOT_DIR, 'src', 'styles', 'global.css'), 'utf-8');
  assert.ok(
    /\.left-pane\s*\{[\s\S]*?background:\s*var\(--bg-left-paper\)/.test(css),
    'global.css evaluates --bg-left-paper inside CSS background shorthand'
  );

  const maliciousTheme = {
    id: 'repro-css-url-theme',
    name: '恶意背景外链主题',
    colors: {
      appBg: 'url(https://attacker.example/beacon-app)',
      leftPaperBg: 'url(https://attacker.example/beacon-paper)',
    },
    fonts: {
      reading: 'serif',
    },
  };

  const res = normalizeTheme(maliciousTheme);
  console.log('[repro] normalizeTheme result ok =', res.ok);

  if (res.ok) {
    const props = new Map<string, string>();
    (globalThis as unknown as { document: unknown }).document = {
      documentElement: {
        style: {
          setProperty: (k: string, v: string) => props.set(k, v),
        },
        dataset: {},
      },
    };
    applyThemeToDom(res.value, 19);
    console.log('[repro] Applied --bg-left-paper =', props.get('--bg-left-paper'));
    assert.fail(
      `normalizeTheme accepted CSS url(...) payload and applyThemeToDom injected --bg-left-paper=${props.get('--bg-left-paper')} into background shorthand`
    );
  }
}

main().catch((err) => {
  console.error('[REPRO FAILED AS EXPECTED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
