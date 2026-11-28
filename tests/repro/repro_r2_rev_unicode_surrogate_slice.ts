import assert from 'node:assert/strict';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { normalizeDiagnosis, normalizePassage } from '../../src/utils/schema';
import { LeftReader } from '../../src/components/LeftReader';

const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function setupDom() {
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
    constructor(tag: string) {
      super();
      this.tagName = tag.toUpperCase();
      this.nodeName = this.tagName;
    }
    setAttribute(k: string, v: string) {
      this.attributes.set(k, String(v));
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
  return { rootEl };
}

function findByClass(node: unknown, cls: string): { dispatchEvent: (e: Record<string, unknown>) => void } | null {
  const el = node as { getAttribute?: (k: string) => string | null; childNodes?: unknown[]; dispatchEvent?: (e: Record<string, unknown>) => void };
  if (el.getAttribute?.('class')?.includes(cls) && el.dispatchEvent) {
    return el as { dispatchEvent: (e: Record<string, unknown>) => void };
  }
  for (const c of el.childNodes ?? []) {
    const found = findByClass(c, cls);
    if (found) return found;
  }
  return null;
}

async function main() {
  const { rootEl } = setupDom();

  // 41 BMP chars + 1 astral character U+20BB7 ("𠮷", 2 UTF-16 code units at indices 41..42) + suffix
  const paraText = '字'.repeat(41) + '𠮷' + '后面继续的文字';
  assert.equal(paraText.codePointAt(41), 0x20bb7);

  const passageRes = normalizePassage(
    {
      id: 'repro-surrogate',
      title: '生僻字代理对截断测试',
      gradeLevel: '8年级',
      genreLight: 'green-prose',
      paragraphs: [{ index: 1, text: paraText }],
      questions: [],
    },
    'repro-surrogate'
  );
  assert.equal(passageRes.ok, true);
  if (!passageRes.ok) return;

  let pickedQuote = '';
  const root = createRoot(rootEl as unknown as Element);
  try {
    await React.act(async () => {
      root.render(
        React.createElement(LeftReader, {
          passage: passageRes.value,
          marks: [],
          highlightedParaIndices: [],
          pickingEvidenceForWord: '珍视感念',
          onCancelPickEvidence: () => {},
          onPickParagraphEvidence: (_paraIdx, quote) => {
            pickedQuote = quote;
          },
          onAddMark: () => {},
          onRemoveMark: () => {},
        })
      );
    });

    const paraBlock = findByClass(rootEl, 'para-block');
    assert.ok(paraBlock, 'para-block should be rendered');
    await React.act(async () => {
      paraBlock.dispatchEvent({ type: 'click', bubbles: true });
    });
  } finally {
    await React.act(async () => {
      root.unmount();
    });
  }

  assert.ok(pickedQuote.length > 0, 'onPickParagraphEvidence should have been invoked');

  // Also check schema.ts normalizeDiagnosis 400-char slice
  const longHint = '字'.repeat(399) + '𠮷' + '后续提示';
  const diag = normalizeDiagnosis({ hitRubricIds: [], socraticHint: longHint }, []);

  const quoteHasLoneSurrogate = LONE_SURROGATE_RE.test(pickedQuote);
  const hintHasLoneSurrogate = LONE_SURROGATE_RE.test(diag.socraticHint);
  console.log('[repro] pickedQuote charCodeAt(41) = 0x' + pickedQuote.charCodeAt(41).toString(16));
  console.log('[repro] quoteHasLoneSurrogate =', quoteHasLoneSurrogate, 'hintHasLoneSurrogate =', hintHasLoneSurrogate);

  assert.equal(
    quoteHasLoneSurrogate,
    false,
    'LeftReader para.text.slice(0, 42) split UTF-16 surrogate pair and produced lone surrogate in evidenceQuote'
  );
  assert.equal(
    hintHasLoneSurrogate,
    false,
    'normalizeDiagnosis socraticHint.slice(0, 400) split UTF-16 surrogate pair and produced lone surrogate'
  );
}

main().catch((err) => {
  console.error('[REPRO FAILED AS EXPECTED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
