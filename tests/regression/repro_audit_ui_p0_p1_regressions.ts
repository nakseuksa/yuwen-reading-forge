import assert from 'node:assert/strict';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import type { EmotionUmbrella, PassagePack, SessionRecord } from '../../src/types';
import {
  cleanIdChars,
  createDefaultAttempt,
  createEmptySession,
  normalizePassage,
  syncStep4DerivedFields,
} from '../../src/utils/schema';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';
import { RightWorkspace } from '../../src/components/RightWorkspace';
import { Step4EmotionAnchor } from '../../src/components/Step4EmotionAnchor';
import { Step5WordCraft } from '../../src/components/Step5WordCraft';
import { QuestionArena } from '../../src/components/QuestionArena';

function createDomShim() {
  type Listener = (ev: Record<string, unknown>) => void;
  class EventTargetMock {
    listeners = new Map<string, Set<Listener>>();
    parentNode: NodeMock | null = null;
    addEventListener(type: string, fn: Listener) {
      const set = this.listeners.get(type) ?? new Set<Listener>();
      set.add(fn);
      this.listeners.set(type, set);
    }
    removeEventListener(type: string, fn: Listener) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev: Record<string, unknown>) {
      if (!ev.target) ev.target = this;
      let stopped = false;
      ev.preventDefault = ev.preventDefault ?? (() => {});
      ev.stopPropagation = () => {
        stopped = true;
      };
      let cur: EventTargetMock | null = this;
      while (cur && !stopped) {
        ev.currentTarget = cur;
        for (const fn of [...(cur.listeners.get(String(ev.type)) ?? [])]) fn(ev);
        cur = cur.parentNode;
      }
      return true;
    }
  }
  const doc = new (class extends EventTargetMock {
    nodeType = 9;
    documentElement!: ElementMock;
    body!: ElementMock;
    activeElement: unknown = null;
    createElement(tag: string) {
      return new ElementMock(tag);
    }
    createElementNS(_ns: string, tag: string) {
      return new ElementMock(tag);
    }
    createTextNode(d: string) {
      return new TextMock(d);
    }
    createComment(d: string) {
      return new CommentMock(d);
    }
  })();
  class NodeMock extends EventTargetMock {
    childNodes: NodeMock[] = [];
    nodeType = 1;
    ownerDocument = doc;
    appendChild(c: NodeMock) {
      if (c.parentNode) c.parentNode.removeChild(c);
      c.parentNode = this;
      this.childNodes.push(c);
      return c;
    }
    insertBefore(c: NodeMock, ref: NodeMock | null) {
      if (!ref) return this.appendChild(c);
      if (c.parentNode) c.parentNode.removeChild(c);
      const i = this.childNodes.indexOf(ref);
      c.parentNode = this;
      if (i === -1) this.childNodes.push(c);
      else this.childNodes.splice(i, 0, c);
      return c;
    }
    removeChild(c: NodeMock) {
      const i = this.childNodes.indexOf(c);
      if (i !== -1) this.childNodes.splice(i, 1);
      c.parentNode = null;
      return c;
    }
    get firstChild() {
      return this.childNodes[0] ?? null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.childNodes.indexOf(this);
      return this.parentNode.childNodes[i + 1] ?? null;
    }
  }
  class TextMock extends NodeMock {
    nodeType = 3;
    _data: string;
    constructor(d: string) {
      super();
      this._data = String(d);
    }
    get nodeValue() {
      return this._data;
    }
    set nodeValue(v: string) {
      this._data = String(v);
    }
    get textContent() {
      return this._data;
    }
    set textContent(v: string) {
      this._data = String(v);
    }
  }
  class CommentMock extends NodeMock {
    nodeType = 8;
    nodeValue: string;
    constructor(d: string) {
      super();
      this.nodeValue = String(d);
    }
  }
  class ElementMock extends NodeMock {
    tagName: string;
    nodeName: string;
    attributes = new Map<string, string>();
    style = {};
    value = '';
    defaultValue = '';
    checked = false;
    disabled = false;
    selected = false;
    get options() {
      return this.childNodes.filter((c) => (c as ElementMock).tagName === 'OPTION');
    }
    constructor(tag: string) {
      super();
      this.tagName = tag.toUpperCase();
      this.nodeName = this.tagName;
    }
    setAttribute(k: string, v: string) {
      this.attributes.set(k, String(v));
      if (k === 'disabled') this.disabled = true;
    }
    removeAttribute(k: string) {
      this.attributes.delete(k);
      if (k === 'disabled') this.disabled = false;
    }
    getAttribute(k: string) {
      return this.attributes.get(k) ?? null;
    }
    set className(v: string) {
      this.setAttribute('class', v);
    }
    get className() {
      return this.getAttribute('class') ?? '';
    }
    get textContent(): string {
      return this.childNodes.map((c) => (c as ElementMock).textContent ?? '').join('');
    }
    set textContent(v: string) {
      this.childNodes = v === '' ? [] : [new TextMock(v)];
    }
    closest() {
      return null;
    }
    querySelector() {
      return null;
    }
    querySelectorAll() {
      return [];
    }
  }
  const rootEl = new ElementMock('div');
  const bodyEl = new ElementMock('body');
  rootEl.parentNode = bodyEl;
  bodyEl.parentNode = doc as unknown as NodeMock;
  doc.documentElement = new ElementMock('html');
  doc.body = bodyEl;

  const win = new EventTargetMock();
  Object.assign(win, {
    document: doc,
    confirm: () => true,
    alert: () => {},
    getSelection: () => null,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    HTMLIFrameElement: class {},
    Element: ElementMock,
    HTMLElement: ElementMock,
    Node: NodeMock,
    Text: TextMock,
  });

  Object.assign(globalThis, {
    window: win,
    document: doc,
    Element: ElementMock,
    HTMLElement: ElementMock,
    Node: NodeMock,
    Text: TextMock,
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return { rootEl, ElementMock };
}

function walkElements(node: unknown, out: Array<Record<string, unknown>> = []): Array<Record<string, unknown>> {
  const el = node as Record<string, unknown> & { childNodes?: unknown[] };
  if (el && el.nodeType === 1) out.push(el);
  for (const c of el?.childNodes ?? []) walkElements(c, out);
  return out;
}

const SAMPLE_EMOTIONS: EmotionUmbrella[] = [
  {
    id: 'U1',
    name: '伞1｜欣喜',
    subtitle: '欣喜',
    plutchikAxis: 'Joy',
    plainWords: ['高兴'],
    subEmotions: [
      { word: '欣慰喜悦', perspective: 'author', intensity: 2, category: 'emotion', kidScene: '开心' },
    ],
  },
  {
    id: 'U3',
    name: '伞3｜愧悔',
    subtitle: '悲伤',
    plutchikAxis: 'Sadness',
    plainWords: ['难过'],
    subEmotions: [
      { word: '愧疚自责', perspective: 'author', intensity: 3, category: 'emotion', kidScene: '内疚' },
    ],
  },
];

function makeSamplePassage(genreLight: PassagePack['genreLight'] = 'green-prose'): PassagePack {
  const res = normalizePassage(
    {
      id: 'audit-ui-p1',
      title: '回归测试篇',
      gradeLevel: '7年级',
      genreLight,
      paragraphs: [{ index: 1, text: '测试第一段原文。' }],
      questions: [
        {
          id: 'q1',
          type: 'appreciation',
          score: 4,
          stem: '请赏析动词。',
          targetParaIndices: [1],
          formulaHint: '手法+事实+情感',
          rubricPoints: [
            { id: 'r1', stepTag: 'shell', score: 2, criterionHint: '点明动作描写' },
            { id: 'r2', stepTag: 'step4', score: 2, criterionHint: '写出内心情感' },
          ],
          modelAnswer: '标杆满分答案',
          modelAnswerBreakdown: [],
        },
      ],
    },
    'audit-ui-p1'
  );
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error(res.error);
  return res.value;
}

async function main() {
  const { rootEl } = createDomShim();

  // 1. M1: RightWorkspace switching genreLight on SAME passage id must not throw Rules-of-Hooks error
  {
    const root = createRoot(rootEl as unknown as Element);
    const prose = makeSamplePassage('green-prose');
    const red = makeSamplePassage('red-nonliterary');
    const sess = createEmptySession(prose.id);
    try {
      await React.act(async () => {
        root.render(
          React.createElement(RightWorkspace, {
            passage: prose,
            archetypes: [],
            emotions: SAMPLE_EMOTIONS,
            session: sess,
            viewMode: 'challenge',
            scaffoldLevel: 'L1',
            pickingEvidenceClaimId: null,
            onStartPickEvidence: () => {},
            onHighlightParas: () => {},
            onUpdateSession: () => {},
            onRemoveStep5Probe: () => {},
          })
        );
      });
      await React.act(async () => {
        root.render(
          React.createElement(RightWorkspace, {
            passage: red,
            archetypes: [],
            emotions: SAMPLE_EMOTIONS,
            session: sess,
            viewMode: 'challenge',
            scaffoldLevel: 'L1',
            pickingEvidenceClaimId: null,
            onStartPickEvidence: () => {},
            onHighlightParas: () => {},
            onUpdateSession: () => {},
            onRemoveStep5Probe: () => {},
          })
        );
      });
      await React.act(async () => {
        root.render(
          React.createElement(RightWorkspace, {
            passage: prose,
            archetypes: [],
            emotions: SAMPLE_EMOTIONS,
            session: sess,
            viewMode: 'challenge',
            scaffoldLevel: 'L1',
            pickingEvidenceClaimId: null,
            onStartPickEvidence: () => {},
            onHighlightParas: () => {},
            onUpdateSession: () => {},
            onRemoveStep5Probe: () => {},
          })
        );
      });
    } finally {
      await React.act(async () => {
        root.unmount();
      });
    }
  }

  // 2. M4 + L7: Step4 pattern creation expands card 1, collapsing card 1 collapses all, collapsing card 2 does not re-open card 1
  {
    const root = createRoot(rootEl as unknown as Element);
    const passage = makeSamplePassage('green-prose');
    let sess: SessionRecord = createEmptySession(passage.id);
    const renderStep4 = async () => {
      await React.act(async () => {
        root.render(
          React.createElement(Step4EmotionAnchor, {
            passage,
            emotions: SAMPLE_EMOTIONS,
            session: sess,
            viewMode: 'challenge',
            scaffoldLevel: 'L1',
            pickingEvidenceClaimId: null,
            onStartPickEvidence: () => {},
            onHighlightParas: () => {},
            onUpdateSession: (updater) => {
              sess = updater(sess);
            },
            onUnlockNext: () => {},
          })
        );
      });
    };
    try {
      await renderStep4();
      const arcBtn = walkElements(rootEl).find(
        (el) => el.tagName === 'BUTTON' && String(el.textContent).includes('历时演变链')
      );
      assert.ok(arcBtn, 'arc-shift pattern button should render');
      await React.act(async () => {
        (arcBtn.dispatchEvent as (e: Record<string, unknown>) => void)({ type: 'click', bubbles: true });
      });
      await renderStep4();
      assert.equal(sess.step4Claims.length, 2, 'arc-shift should initialize 2 claims');

      const getToggles = () =>
        walkElements(rootEl).filter((el) => String(el.className).includes('claim-card-toggle'));
      assert.equal(getToggles()[0].getAttribute('aria-expanded'), 'true', 'First card starts expanded');
      assert.equal(getToggles()[1].getAttribute('aria-expanded'), 'false', 'Second card starts collapsed');

      // Collapse first card -> ALL cards should collapse
      await React.act(async () => {
        (getToggles()[0].dispatchEvent as (e: Record<string, unknown>) => void)({ type: 'click', bubbles: true });
      });
      assert.equal(getToggles()[0].getAttribute('aria-expanded'), 'false', 'M4: Card 1 must be collapsible');
      assert.equal(getToggles()[1].getAttribute('aria-expanded'), 'false', 'Card 2 remains collapsed');

      // Expand card 2, then collapse card 2 -> card 1 MUST NOT auto-expand
      await React.act(async () => {
        (getToggles()[1].dispatchEvent as (e: Record<string, unknown>) => void)({ type: 'click', bubbles: true });
      });
      assert.equal(getToggles()[1].getAttribute('aria-expanded'), 'true');
      await React.act(async () => {
        (getToggles()[1].dispatchEvent as (e: Record<string, unknown>) => void)({ type: 'click', bubbles: true });
      });
      assert.equal(getToggles()[0].getAttribute('aria-expanded'), 'false', 'M4: Card 1 must not reopen when collapsing Card 2');
      assert.equal(getToggles()[1].getAttribute('aria-expanded'), 'false');
    } finally {
      await React.act(async () => {
        root.unmount();
      });
    }
  }

  // 3. M6: Step4 word rename & delete syncs Step5 linkedEmotionWords and auto-resynthesizes unedited draft
  {
    let sess = createEmptySession('p1');
    sess.step4Pattern = 'single-focus';
    sess.step4Claims = [
      {
        id: 'c1',
        stageLabel: '核心',
        holderRole: 'author',
        target: '父亲背影',
        umbrellaId: 'U3',
        word: '难过',
        source: 'plain',
      },
    ];
    sess.step5Probes = [
      {
        id: 'pr1',
        word: '攀',
        lens: 'kinetic-precision',
        lever: 'swap',
        note: '写出爬月台的吃力感',
        shellTag: '动作描写（动词炼字）',
        linkedEmotionWords: ['难过'],
        outputMode: 'appreciation',
        examDraft: '运用动作描写（动词炼字），「攀」写出了写出爬月台的吃力感，传递出「难过」之情。',
        examDraftEdited: false,
      },
    ];

    // Rename "难过" -> "愧疚自责"
    sess.step4Claims[0] = { ...sess.step4Claims[0], word: '愧疚自责', source: 'dict' };
    const renamed = syncStep4DerivedFields(sess, { renamedWord: { from: '难过', to: '愧疚自责' } });
    assert.deepEqual(renamed.step5Probes[0].linkedEmotionWords, ['愧疚自责']);
    assert.ok(renamed.step5Probes[0].examDraft?.includes('愧疚自责'));
    assert.ok(!renamed.step5Probes[0].examDraft?.includes('难过'));

    // Delete claim -> stale linked emotion removed
    const cleared = syncStep4DerivedFields({ ...renamed, step4Claims: [] });
    assert.deepEqual(cleared.step5Probes[0].linkedEmotionWords, []);
    assert.ok(!cleared.step5Probes[0].examDraft?.includes('愧疚自责'));
  }

  // 4. M7 + L2 + L8 + M5(IME) on Step5WordCraft
  {
    const root = createRoot(rootEl as unknown as Element);
    const passage = makeSamplePassage('green-prose');
    let sess = createEmptySession(passage.id);
    sess.step5Probes = [
      {
        id: 'pr1',
        word: '攀',
        paraIndex: 1,
        lens: 'kinetic-precision',
        lever: 'swap',
        note: '',
        shellTag: '化静为动',
        linkedEmotionWords: ['历史旧词'],
        outputMode: 'appreciation',
        examDraft: '学生手改的珍贵草稿',
        examDraftEdited: true,
      },
    ];
    const renderStep5 = async () => {
      await React.act(async () => {
        root.render(
          React.createElement(Step5WordCraft, {
            passage,
            session: sess,
            viewMode: 'challenge',
            scaffoldLevel: 'L1',
            onHighlightParas: () => {},
            onUpdateSession: (updater) => {
              sess = updater(sess);
            },
            onRemoveProbe: () => {},
            onUnlockArena: () => {},
          })
        );
      });
    };
    try {
      await renderStep5();
      const els = walkElements(rootEl);

      // L2: Even with empty note, hand-edited examDraft textarea must remain visible
      const hasDraftVisible = els.some(
        (el) =>
          el.tagName === 'TEXTAREA' &&
          (el.value === '学生手改的珍贵草稿' ||
            el.defaultValue === '学生手改的珍贵草稿' ||
            String(el.textContent) === '学生手改的珍贵草稿')
      );
      assert.ok(hasDraftVisible, 'L2: Hand-edited examDraft must remain visible when note is cleared');

      // M6: Legacy stale linked emotion renders removable chip
      const staleChip = els.find(
        (el) => el.tagName === 'BUTTON' && String(el.textContent).includes('历史旧词')
      );
      assert.ok(staleChip, 'M6: Legacy stale linkedEmotionWord must render so user can remove it');

      // M7: Clicking ALREADY-SELECTED "常规赏析（正面直陈）" must NOT overwrite hand-edited examDraft
      const appBtn = els.find(
        (el) => el.tagName === 'BUTTON' && String(el.textContent).includes('常规赏析')
      );
      assert.ok(appBtn);
      await React.act(async () => {
        (appBtn.dispatchEvent as (e: Record<string, unknown>) => void)({ type: 'click', bubbles: true });
      });
      assert.equal(sess.step5Probes[0].examDraft, '学生手改的珍贵草稿', 'M7: Clicking active mode must not wipe edited draft');

      // L8: Clicking ALREADY-SELECTED lens must NOT reset shellTag ("化静为动")
      const lensBtn = els.find(
        (el) => el.tagName === 'BUTTON' && String(el.textContent).includes('精准炼字')
      );
      assert.ok(lensBtn);
      await React.act(async () => {
        (lensBtn.dispatchEvent as (e: Record<string, unknown>) => void)({ type: 'click', bubbles: true });
      });
      assert.equal(sess.step5Probes[0].shellTag, '化静为动', 'L8: Clicking active lens must not reset shellTag');

      // M5: Pressing Enter while IME composing (isComposing / keyCode 229) must NOT submit pinyin
      const addInput = els.find(
        (el) => el.tagName === 'INPUT' && String(el.getAttribute('placeholder')).includes('待抠词')
      );
      assert.ok(addInput);
      const beforeCount = sess.step5Probes.length;
      await React.act(async () => {
        addInput.value = 'xinteng';
        (addInput.dispatchEvent as (e: Record<string, unknown>) => void)({ type: 'input', bubbles: true });
        (addInput.dispatchEvent as (e: Record<string, unknown>) => void)({
          type: 'keydown',
          key: 'Enter',
          keyCode: 229,
          isComposing: true,
          bubbles: true,
        });
      });
      assert.equal(sess.step5Probes.length, beforeCount, 'M5: IME Enter must not submit composing text as a probe');
    } finally {
      await React.act(async () => {
        root.unmount();
      });
    }
  }

  // 5. L3: Poetry passage with non-author holderRole must show character roles after remount
  {
    const poetry = makeSamplePassage('green-poetry');
    const sess = createEmptySession(poetry.id);
    sess.step4Pattern = 'single-focus';
    sess.step4Claims = [
      {
        id: 'c-char',
        stageLabel: '核心',
        holderRole: 'character',
        target: '诗中人物',
        umbrellaId: 'U1',
        word: '高兴',
        source: 'plain',
      },
    ];
    const html = renderToStaticMarkup(
      React.createElement(Step4EmotionAnchor, {
        passage: poetry,
        emotions: SAMPLE_EMOTIONS,
        session: sess,
        viewMode: 'challenge',
        scaffoldLevel: 'L1',
        pickingEvidenceClaimId: null,
        onStartPickEvidence: () => {},
        onHighlightParas: () => {},
        onUpdateSession: () => {},
        onUnlockNext: () => {},
      })
    );
    assert.ok(html.includes('aria-pressed="true"') && html.includes('文中人物'), 'L3: Poetry card with character role must display character role selected');
  }

  // 6. M13: QuestionArena blocks completing upgrade when upgradedAnswer === initialAnswer and rubric points are missed
  {
    const root = createRoot(rootEl as unknown as Element);
    const passage = makeSamplePassage('green-prose');
    let sess = createEmptySession(passage.id);
    sess.questionAttempts['q1'] = {
      ...createDefaultAttempt('q1'),
      initialAnswer: '初答内容',
      initialSubmitted: true,
      hitRubricIds: ['r1'], // r2 still missed
      upgradedAnswer: '初答内容',
    };
    const renderArena = async () => {
      await React.act(async () => {
        root.render(
          React.createElement(QuestionArena, {
            passage,
            session: sess,
            viewMode: 'challenge',
            scaffoldLevel: 'L1',
            unlocked: true,
            onHighlightParas: () => {},
            onUpdateSession: (updater) => {
              sess = updater(sess);
            },
          })
        );
      });
    };
    try {
      await renderArena();
      const finishBtn = walkElements(rootEl).find(
        (el) => el.tagName === 'BUTTON' && String(el.textContent).includes('完成二次升格')
      );
      assert.ok(finishBtn);
      await React.act(async () => {
        (finishBtn.dispatchEvent as (e: Record<string, unknown>) => void)({ type: 'click', bubbles: true });
      });
      assert.equal(
        sess.questionAttempts['q1'].upgradeCompleted,
        false,
        'M13: Zero-edit copy of initialAnswer must not unlock model answer while rubric points remain missed'
      );

      // M9: In-flight AI diagnosis must not overwrite hitRubricIds if initialAnswer changed while waiting
      const origFetch = globalThis.fetch;
      let resolveDiag!: (resp: Response) => void;
      globalThis.fetch = (() =>
        new Promise<Response>((resolve) => {
          resolveDiag = resolve;
        })) as typeof fetch;
      try {
        const aiBtn = walkElements(rootEl).find(
          (el) => el.tagName === 'BUTTON' && String(el.textContent).includes('AI 智能判点')
        );
        assert.ok(aiBtn);
        await React.act(async () => {
          (aiBtn.dispatchEvent as (e: Record<string, unknown>) => void)({ type: 'click', bubbles: true });
        });
        // Student edits initialAnswer while AI diagnosis is in flight
        sess = {
          ...sess,
          questionAttempts: {
            ...sess.questionAttempts,
            q1: { ...sess.questionAttempts['q1'], initialAnswer: '修改后的全新初答内容' },
          },
        };
        await renderArena();
        // Now stale AI response arrives trying to replace hitRubricIds with ['r2']
        await React.act(async () => {
          resolveDiag(
            new Response(JSON.stringify({ hitRubricIds: ['r2'], socraticHint: '基于旧初答的提示' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          );
          await new Promise((r) => setTimeout(r, 20));
        });
        assert.deepEqual(
          sess.questionAttempts['q1'].hitRubricIds,
          ['r1'],
          'M9: Stale AI diagnosis must not overwrite rubric hits after initialAnswer changed'
        );
        assert.notEqual(
          sess.questionAttempts['q1'].aiSocraticHint,
          '基于旧初答的提示',
          'M9: Stale AI hint must not be applied to edited initialAnswer'
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    } finally {
      await React.act(async () => {
        root.unmount();
      });
    }
  }

  // 7. M8 shared ID sanitization consistency & L24 ErrorBoundary falsy / non-Error throw
  {
    assert.equal(cleanIdChars('my theme'), 'my-theme');
    assert.equal(cleanIdChars('hogwarts parchment'), 'hogwarts-parchment');

    const root = createRoot(rootEl as unknown as Element);
    let capturedMsg = '';
    const ThrowNull: React.FC = () => {
      throw null;
    };
    const origError = console.error;
    console.error = () => {};
    try {
      await React.act(async () => {
        root.render(
          React.createElement(
            ErrorBoundary,
            {
              fallback: (err) => {
                capturedMsg = err.message;
                return React.createElement('div', null, `CAUGHT:${err.message}`);
              },
            },
            React.createElement(ThrowNull)
          )
        );
      });
    } finally {
      console.error = origError;
      await React.act(async () => {
        root.unmount();
      });
    }
    assert.ok(capturedMsg.length > 0, 'L24: ErrorBoundary must catch falsy throw and provide non-empty Error.message');
  }

  console.log('[PASS] All P0/P1 UI & schema regression checks passed (M1/M4/M6/M7/M8/M13/L2/L3/L7/L8/L24).');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
