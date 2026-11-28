import assert from 'node:assert/strict';
import { normalizeSession } from '../../src/utils/schema';

function main() {
  const sess = normalizeSession({
    passageId: 'seed-01-beiying',
    marks: [
      { id: 'm-legacy-1', paraIndex: 1, text: '父亲', markType: 'fact' },
      { paraIndex: 1, text: '背影', markType: 'word' }, // missing id -> falls back to m-legacy-1
    ],
    step5Probes: [
      { id: 'probe-legacy-1', word: '攀', paraIndex: 4, lens: 'swap-compare', note: 'n1' },
      { word: '缩', paraIndex: 4, lens: 'swap-compare', note: 'n2' }, // missing id -> falls back to probe-legacy-1
    ],
  });

  assert.ok(sess, 'normalizeSession should succeed');
  const markIds = sess.marks.map((m) => m.id);
  const probeIds = sess.step5Probes.map((p) => p.id);

  console.log('[repro] normalized markIds =', markIds);
  console.log('[repro] normalized probeIds =', probeIds);

  assert.equal(
    new Set(markIds).size,
    markIds.length,
    `Duplicate mark IDs produced by normalizeSession: ${JSON.stringify(markIds)}`
  );
  assert.equal(
    new Set(probeIds).size,
    probeIds.length,
    `Duplicate step5Probe IDs produced by normalizeSession: ${JSON.stringify(probeIds)}`
  );
}

try {
  main();
} catch (err) {
  console.error('[REPRO FAILED AS EXPECTED]', err instanceof Error ? err.message : err);
  process.exit(1);
}
