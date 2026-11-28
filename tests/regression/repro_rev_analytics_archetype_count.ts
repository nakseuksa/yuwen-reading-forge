import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ArchetypeItem, EmotionUmbrella } from '../../src/types';
import { normalizePassage, normalizeSession } from '../../src/utils/schema';
import { AnalyticsModal } from '../../src/components/Modals';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

async function main() {
  const archetypes = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, 'data', 'dictionaries', 'archetypes_9plus6.json'), 'utf-8')
  ) as ArchetypeItem[];
  const emotions = JSON.parse(
    await fs.readFile(path.join(ROOT_DIR, 'data', 'dictionaries', 'emotions_8umbrellas.json'), 'utf-8')
  ) as EmotionUmbrella[];

  const passageRes = normalizePassage(
    {
      id: 'repro-analytics-p1',
      title: '档案统计测试篇',
      gradeLevel: '6年级',
      genreLight: 'green-prose',
      paragraphs: [{ index: 1, text: '测试正文。' }],
      questions: [],
    },
    'repro-analytics-p1'
  );
  assert.equal(passageRes.ok, true);
  if (!passageRes.ok) return;

  // Normalized session containing all valid archetype IDs plus an unknown/custom ID
  const sess = normalizeSession({
    passageId: passageRes.value.id,
    step2SelectedIds: [...archetypes.map((a) => a.id), 'unknown-legacy-id'],
  });
  assert.ok(sess, 'normalizeSession should accept session');

  const html = renderToStaticMarkup(
    React.createElement(AnalyticsModal, {
      passages: [passageRes.value],
      sessions: [sess],
      archetypes,
      emotions,
      onJumpToPassage: () => {},
      onClose: () => {},
    })
  );

  const match = html.match(/已点亮\s*(\d+)\s*\/\s*(\d+)/);
  assert.ok(match, 'AnalyticsModal should render "已点亮 X / Y"');
  const litShown = Number(match[1]);
  const totalShown = Number(match[2]);
  const litCardsInGrid = (html.match(/✨ /g) || []).length;

  console.log(`[repro] Rendered counter: 已点亮 ${litShown} / ${totalShown}, actual lit cards in map = ${litCardsInGrid}`);

  assert.ok(
    litShown <= totalShown,
    `Lit archetype count (${litShown}) exceeds total archetypes (${totalShown})`
  );
  assert.equal(
    litShown,
    litCardsInGrid,
    `Displayed lit count (${litShown}) mismatches actual lit cards in map (${litCardsInGrid})`
  );
}

main().catch((err) => {
  console.error('[REPRO FAILED AS EXPECTED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
