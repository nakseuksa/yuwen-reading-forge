import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PassagePack, TextAnnotationMark } from '../../src/types';
import { LeftReader } from '../../src/components/LeftReader';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

async function main() {
  const passage = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, 'data', 'passages', 'seed-01-beiying.json'), 'utf-8')
  ) as PassagePack;

  const p4 = passage.paragraphs.find((p) => p.index === 4);
  assert.ok(p4, 'seed-01-beiying paragraph 4 should exist');

  const factSentence = '他用两手攀着上面，两脚再向上缩';
  const keyWord = '攀';
  const factOffset = p4.text.indexOf(factSentence);
  const wordOffset = p4.text.indexOf(keyWord, factOffset);
  assert.ok(factOffset >= 0 && wordOffset > factOffset);

  const marks: TextAnnotationMark[] = [
    {
      id: 'm-word-1',
      paraIndex: 4,
      text: keyWord,
      markType: 'word',
      createdAt: '2026-11-28T00:00:00.000Z',
      startOffset: wordOffset,
    },
    {
      id: 'm-fact-1',
      paraIndex: 4,
      text: factSentence,
      markType: 'fact',
      createdAt: '2026-11-28T00:00:01.000Z',
      startOffset: factOffset,
    },
  ];

  const html = renderToStaticMarkup(
    React.createElement(LeftReader, {
      passage,
      marks,
      highlightedParaIndices: [],
      pickingEvidenceForWord: null,
      onCancelPickEvidence: () => {},
      onPickParagraphEvidence: () => {},
      onAddMark: () => {},
      onRemoveMark: () => {},
    })
  );

  const hasFactInline = html.includes('class="inline-mark-fact"');
  const hasWordInline = html.includes('class="inline-mark-word"');
  console.log('[repro] Inline marks rendered:', { hasFactInline, hasWordInline });

  assert.ok(hasFactInline, 'Fact sentence mark should render inline');
  assert.ok(
    hasWordInline,
    'Overlapping Step 5 ★ word mark ("攀") inside Step 1 fact sentence was completely dropped from paragraph inline rendering'
  );
}

main().catch((err) => {
  console.error('[REPRO FAILED AS EXPECTED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
