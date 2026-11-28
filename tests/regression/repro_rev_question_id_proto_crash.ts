import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptySession, normalizePassage } from '../../src/utils/schema';
import { QuestionArena } from '../../src/components/QuestionArena';

function main() {
  const norm = normalizePassage(
    {
      id: 'repro-proto-q',
      title: '原型键名题号崩溃测试',
      gradeLevel: '6年级',
      genreLight: 'green-prose',
      paragraphs: [{ index: 1, text: '测试段落。' }],
      questions: [
        {
          id: 'toString',
          type: 'appreciation',
          score: 4,
          stem: '请赏析本段划线句。',
          targetParaIndices: [1],
          formulaHint: '手法 + 事实 + 选词 + 情绪',
          rubricPoints: [{ id: 'r1', stepTag: 'shell', score: 1, criterionHint: '点明手法' }],
          modelAnswer: '参考答案',
          modelAnswerBreakdown: [],
        },
      ],
    },
    'repro-proto-q'
  );

  assert.equal(norm.ok, true, 'Passage with q.id="toString" passes normalizePassage');
  if (!norm.ok) return;

  const session = createEmptySession(norm.value.id);

  // Real React render of QuestionArena using real project components & schema output
  let html = '';
  try {
    html = renderToStaticMarkup(
      React.createElement(QuestionArena, {
        passage: norm.value,
        session,
        viewMode: 'challenge',
        scaffoldLevel: 'L1',
        unlocked: true,
        onHighlightParas: () => {},
        onUpdateSession: () => {},
      })
    );
  } catch (err) {
    assert.fail(
      `QuestionArena crashed when rendering normalized passage with q.id="toString": ${
        err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      }`
    );
  }

  assert.ok(html.includes('请赏析本段划线句。'), 'Rendered HTML should contain question stem');
}

try {
  main();
} catch (err) {
  console.error('[REPRO FAILED AS EXPECTED]', err instanceof Error ? err.message : err);
  process.exit(1);
}
