import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createDefaultAttempt,
  createEmptySession,
  normalizePassage,
  normalizeSession,
  ownGet,
} from '../../src/utils/schema';
import { QuestionArena } from '../../src/components/QuestionArena';

function main() {
  const norm = normalizePassage(
    {
      id: 'repro-r2-proto-keys',
      title: '原型链保留键题号丢数据测试',
      gradeLevel: '6年级',
      genreLight: 'green-prose',
      paragraphs: [{ index: 1, text: '测试原文段落。' }],
      questions: [
        {
          id: 'constructor',
          type: 'appreciation',
          score: 4,
          stem: '第1题（id=constructor）：请赏析句子。',
          targetParaIndices: [1],
          formulaHint: '手法+事实',
          rubricPoints: [{ id: 'r1', stepTag: 'shell', score: 1, criterionHint: '点明手法' }],
          modelAnswer: '参考答案1',
          modelAnswerBreakdown: [],
        },
        {
          id: 'prototype',
          type: 'meaning',
          score: 4,
          stem: '第2题（id=prototype）：请理解深层含义。',
          targetParaIndices: [1],
          formulaHint: '表层+深层',
          rubricPoints: [{ id: 'r2', stepTag: 'step4', score: 1, criterionHint: '写出情感' }],
          modelAnswer: '参考答案2',
          modelAnswerBreakdown: [],
        },
      ],
    },
    'repro-r2-proto-keys'
  );

  assert.equal(norm.ok, true, 'normalizePassage must accept or rewrite the passage');
  if (!norm.ok) return;

  const q1 = norm.value.questions[0];
  const q2 = norm.value.questions[1];
  console.log('[repro] Normalized question ids:', [q1.id, q2.id]);

  // Simulate QuestionArena recording student answers under the normalized question IDs
  const session = createEmptySession(norm.value.id);
  session.step5UnlockedNext = true;
  session.questionAttempts[q1.id] = {
    ...createDefaultAttempt(q1.id),
    initialAnswer: '学生针对 constructor 题的初答内容',
    initialSubmitted: true,
    hitRubricIds: ['r1'],
    upgradedAnswer: '学生二次升格后的答案1',
    upgradeCompleted: true,
    needsReviewFlag: true,
  };
  session.questionAttempts[q2.id] = {
    ...createDefaultAttempt(q2.id),
    initialAnswer: '学生针对 prototype 题的初答内容',
    initialSubmitted: true,
    hitRubricIds: ['r2'],
    upgradedAnswer: '学生二次升格后的答案2',
    upgradeCompleted: true,
    needsReviewFlag: true,
  };

  // Verify QuestionArena renders these recorded answers before persistence
  const htmlBeforeSave = renderToStaticMarkup(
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
  assert.ok(
    htmlBeforeSave.includes('学生针对 constructor 题的初答内容') &&
      htmlBeforeSave.includes('学生针对 prototype 题的初答内容'),
    'QuestionArena displays student answers before save/reload'
  );

  // Now simulate server PUT /api/sessions/:passageId + GET /api/bootstrap round-trip:
  // JSON.parse preserves own keys ("constructor", "prototype"), then normalizeSession runs.
  const serialized = JSON.stringify(session);
  const reloaded = normalizeSession(JSON.parse(serialized), norm.value.id);
  assert.ok(reloaded, 'normalizeSession should return a SessionRecord');

  const reloadedQ1 = ownGet(reloaded.questionAttempts, q1.id);
  const reloadedQ2 = ownGet(reloaded.questionAttempts, q2.id);

  console.log('[repro] After normalizeSession round-trip:', {
    q1Id: q1.id,
    q1Saved: reloadedQ1?.initialAnswer ?? null,
    q2Id: q2.id,
    q2Saved: reloadedQ2?.initialAnswer ?? null,
  });

  assert.equal(
    reloadedQ1?.initialAnswer,
    '学生针对 constructor 题的初答内容',
    `Student answer for normalized question id "${q1.id}" was silently dropped by normalizeSession`
  );
  assert.equal(
    reloadedQ2?.initialAnswer,
    '学生针对 prototype 题的初答内容',
    `Student answer for normalized question id "${q2.id}" was silently dropped by normalizeSession`
  );
}

try {
  main();
} catch (err) {
  console.error('[REPRO FAILED AS EXPECTED]', err instanceof Error ? err.message : err);
  process.exit(1);
}
