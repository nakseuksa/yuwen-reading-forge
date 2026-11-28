import assert from 'node:assert/strict';

type Listener = (ev: Record<string, unknown>) => void;

function createDomShim() {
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
        for (const fn of [...(cur.listeners.get(String(ev.type)) ?? [])]) {
          fn(ev);
        }
        cur = cur.parentNode;
      }
      return true;
    }
  }

  class DocMock extends EventTargetMock {
    nodeType = 9;
    visibilityState = 'visible';
    documentElement!: ElementMock;
    body!: ElementMock;
    activeElement!: ElementMock;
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
    getElementById() {
      return rootEl;
    }
  }

  const doc = new DocMock();

  class NodeMock extends EventTargetMock {
    childNodes: NodeMock[] = [];
    nodeType = 1;
    ownerDocument = doc;
    appendChild(child: NodeMock) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    insertBefore(child: NodeMock, ref: NodeMock | null) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode) child.parentNode.removeChild(child);
      const idx = this.childNodes.indexOf(ref);
      child.parentNode = this;
      if (idx === -1) this.childNodes.push(child);
      else this.childNodes.splice(idx, 0, child);
      return child;
    }
    removeChild(child: NodeMock) {
      const idx = this.childNodes.indexOf(child);
      if (idx !== -1) this.childNodes.splice(idx, 1);
      child.parentNode = null;
      return child;
    }
    get firstChild() {
      return this.childNodes[0] ?? null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.childNodes.indexOf(this);
      return this.parentNode.childNodes[i + 1] ?? null;
    }
    contains(other: NodeMock | null) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
  }

  class TextMock extends NodeMock {
    nodeType = 3;
    _data: string;
    constructor(data: string) {
      super();
      this._data = String(data);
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

  class StyleMock {
    props: Record<string, string> = {};
    setProperty(k: string, v: string) {
      this.props[k] = v;
    }
    removeProperty(k: string) {
      delete this.props[k];
    }
  }

  class ClassListMock {
    set = new Set<string>();
    add(...c: string[]) {
      c.forEach((x) => this.set.add(x));
    }
    remove(...c: string[]) {
      c.forEach((x) => this.set.delete(x));
    }
  }

  class ElementMock extends NodeMock {
    tagName: string;
    nodeName: string;
    attributes = new Map<string, string>();
    style = new StyleMock();
    dataset: Record<string, string> = {};
    classList = new ClassListMock();
    value = '';
    checked = false;
    disabled = false;
    selected = false;
    constructor(tag: string) {
      super();
      this.tagName = String(tag).toUpperCase();
      this.nodeName = this.tagName;
      if (this.tagName === 'SELECT') {
        return new Proxy(this, {
          get(target, prop, receiver) {
            if (prop === 'length') return target.childNodes.filter((c) => (c as ElementMock).tagName === 'OPTION').length;
            if (typeof prop === 'string' && /^\d+$/.test(prop)) {
              return target.childNodes.filter((c) => (c as ElementMock).tagName === 'OPTION')[Number(prop)];
            }
            return Reflect.get(target, prop, receiver);
          },
        });
      }
    }
    get options() {
      return this.childNodes.filter((c) => (c as ElementMock).tagName === 'OPTION');
    }
    setAttribute(k: string, v: string) {
      this.attributes.set(k, String(v));
      if (k === 'value') this.value = String(v);
    }
    getAttribute(k: string) {
      return this.attributes.get(k) ?? null;
    }
    removeAttribute(k: string) {
      this.attributes.delete(k);
    }
    get textContent(): string {
      return this.childNodes.map((c) => (c as ElementMock).textContent ?? '').join('');
    }
    set textContent(v: string) {
      this.childNodes = v === '' ? [] : [new TextMock(v)];
    }
    set className(v: string) {
      this.setAttribute('class', v);
    }
    get className() {
      return this.getAttribute('class') ?? '';
    }
    focus() {}
    scrollIntoView() {}
    closest() {
      return null;
    }
    querySelectorAll() {
      return [];
    }
    querySelector() {
      return null;
    }
  }

  const rootEl = new ElementMock('div');
  const docEl = new ElementMock('html');
  const bodyEl = new ElementMock('body');
  rootEl.parentNode = bodyEl;
  bodyEl.parentNode = docEl;
  docEl.parentNode = doc as unknown as NodeMock;

  doc.documentElement = docEl;
  doc.body = bodyEl;
  doc.activeElement = bodyEl;

  const win = new EventTargetMock();
  Object.assign(win, {
    document: doc,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    innerWidth: 1400,
    HTMLIFrameElement: class {},
    Element: ElementMock,
    HTMLElement: ElementMock,
    Node: NodeMock,
    Text: TextMock,
    confirm: () => true,
    alert: () => {},
    location: { reload() {} },
    navigator: globalThis.navigator,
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

function findButtons(root: { childNodes: unknown[] }, predicate: (el: { textContent?: string; getAttribute?: (k: string) => string | null }) => boolean) {
  const found: Array<{ textContent: string; dispatchEvent: (e: Record<string, unknown>) => void }> = [];
  const walk = (node: unknown) => {
    const el = node as {
      tagName?: string;
      textContent?: string;
      getAttribute?: (k: string) => string | null;
      childNodes?: unknown[];
      dispatchEvent?: (e: Record<string, unknown>) => void;
    };
    if (el.tagName === 'BUTTON' && predicate(el) && el.dispatchEvent) {
      found.push(el as { textContent: string; dispatchEvent: (e: Record<string, unknown>) => void });
    }
    for (const c of el.childNodes ?? []) walk(c);
  };
  walk(root);
  return found;
}

async function main() {
  const { rootEl } = createDomShim();
  const React = (await import('react')).default;
  const { createRoot } = await import('react-dom/client');
  const { App } = await import('../../src/App');
  const { createDefaultAttempt, createEmptySession } = await import('../../src/utils/schema');

  const p1 = {
    id: 'p1-custom',
    title: '待删自定义篇',
    gradeLevel: '6年级',
    genreLight: 'green-prose',
    genreLabel: '散文',
    paragraphs: [{ index: 1, text: '测试原文。' }],
    parentGuide: {
      step1Facts: [],
      pitfallAlert: '',
      step2ArchetypeIds: [],
      step2ExperienceNote: '',
      step3UmbrellaIds: [],
      step4SubEmotions: [],
      step5KeyWords: [],
      socraticPrompts: [],
    },
    questions: [
      {
        id: 'q1',
        type: 'appreciation',
        score: 4,
        stem: '请赏析本句。',
        targetParaIndices: [1],
        formulaHint: '手法+事实',
        rubricPoints: [{ id: 'r1', stepTag: 'shell', score: 1, criterionHint: '点明手法' }],
        modelAnswer: '参考',
        modelAnswerBreakdown: [],
      },
    ],
  };
  const p2 = {
    id: 'p2-seed',
    title: '内置保底篇',
    isSeed: true,
    gradeLevel: '6年级',
    genreLight: 'green-prose',
    genreLabel: '散文',
    paragraphs: [{ index: 1, text: '保底原文。' }],
    parentGuide: {
      step1Facts: [],
      pitfallAlert: '',
      step2ArchetypeIds: [],
      step2ExperienceNote: '',
      step3UmbrellaIds: [],
      step4SubEmotions: [],
      step5KeyWords: [],
      socraticPrompts: [],
    },
    questions: [],
  };

  const s1 = createEmptySession('p1-custom');
  s1.step5UnlockedNext = true;
  s1.questionAttempts['q1'] = {
    ...createDefaultAttempt('q1'),
    initialAnswer: '作者运用动作描写。',
  };

  const serverPassages = new Set(['p1-custom', 'p2-seed']);
  const saveRequestsAfterDelete: Array<{ passageId: string; status: number }> = [];
  let releaseDiagnose!: () => void;
  let releaseDelete!: () => void;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/bootstrap')) {
      return new Response(
        JSON.stringify({
          config: {
            activeThemeId: 't1',
            defaultScaffoldLevel: 'L1',
            readingFontSize: 19,
            leftPaneWidthPercent: 46,
            ai: { baseUrl: 'https://openrouter.ai/api/v1', apiKey: '', model: 'm', hasApiKey: false },
          },
          archetypes: [],
          emotions: [],
          themes: [
            {
              id: 't1',
              name: 'T1',
              isBuiltIn: true,
              fonts: { reading: 'serif', ui: 'sans', heading: 'serif' },
              colors: {
                appBg: '#000',
                topBarBg: '#000',
                topBarText: '#fff',
                leftPaperBg: '#fff',
                leftPaperText: '#000',
                rightPanelBg: '#fff',
                cardBg: '#fff',
                cardBorder: '#ccc',
                textPrimary: '#000',
                textMuted: '#666',
                accentPrimary: '#700',
                accentGold: '#b80',
                markFact: '#00f',
                markTurn: '#f60',
                markWord: '#808',
              },
              decorations: { paperVignette: true, cornerStyle: 'ornate-gold', stepBadgeStyle: 'wax-seal' },
            },
          ],
          passages: [p1, p2].filter((p) => serverPassages.has(p.id)),
          sessions: serverPassages.has('p1-custom') ? [s1] : [],
          warnings: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('/api/ai/diagnose-answer') && init?.method === 'POST') {
      await new Promise<void>((resolve) => {
        releaseDiagnose = resolve;
      });
      return new Response(JSON.stringify({ hitRubricIds: ['r1'], socraticHint: '提示' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.includes('/api/passages/p1-custom') && init?.method === 'DELETE') {
      serverPassages.delete('p1-custom');
      await new Promise<void>((resolve) => {
        releaseDelete = resolve;
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    if (url.includes('/api/sessions/p1-custom') && init?.method === 'PUT') {
      const status = serverPassages.has('p1-custom') ? 200 : 404;
      if (!serverPassages.has('p1-custom')) {
        saveRequestsAfterDelete.push({ passageId: 'p1-custom', status });
        return new Response(JSON.stringify({ error: '篇目不存在（可能已被删除），本次进度未保存' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(String(init.body), { status: 200 });
    }

    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  const root = createRoot(rootEl as unknown as Element);
  try {
    await React.act(async () => {
      root.render(React.createElement(App));
    });
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    // 1. Trigger in-flight AI diagnose on p1-custom AND bookmark edit (arms 380ms save timer)
    const aiBtn = findButtons(rootEl, (el) => Boolean(el.textContent?.includes('AI 智能判点与追问')))[0];
    const bookmarkBtn = findButtons(rootEl, (el) => Boolean(el.textContent?.includes('加入回炉错题本')))[0];
    assert.ok(aiBtn && bookmarkBtn, 'QuestionArena buttons should exist');

    await React.act(async () => {
      aiBtn.dispatchEvent({ type: 'click', bubbles: true });
      bookmarkBtn.dispatchEvent({ type: 'click', bubbles: true });
    });

    // 2. Open LibraryModal and delete p1-custom (DELETE takes >380ms while server deletes immediately)
    const libBtn = findButtons(rootEl, (el) => Boolean(el.textContent?.includes('题库书架')))[0];
    assert.ok(libBtn);
    await React.act(async () => {
      libBtn.dispatchEvent({ type: 'click', bubbles: true });
    });
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const delBtn = findButtons(rootEl, (el) => el.getAttribute?.('title') === '删除此篇目')[0];
    assert.ok(delBtn, 'Delete button for custom passage should exist');
    await React.act(async () => {
      delBtn.dispatchEvent({ type: 'click', bubbles: true });
    });

    // Wait >380ms while DELETE is still awaiting response
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 430));
    });
    const toastDuringDelete = rootEl.textContent.includes('学习进度保存失败');

    // Finish DELETE
    await React.act(async () => {
      releaseDelete();
      await Promise.resolve();
    });

    // 3. Now in-flight AI diagnose for deleted p1-custom resolves!
    await React.act(async () => {
      releaseDiagnose();
      await Promise.resolve();
    });
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 430));
    });

    const toastAfterDiagnose = rootEl.textContent.includes('学习进度保存失败');
    console.log('[repro] saveRequestsAfterDelete:', saveRequestsAfterDelete);
    console.log('[repro] toastDuringDelete:', toastDuringDelete, 'toastAfterDiagnose:', toastAfterDiagnose);

    assert.equal(
      saveRequestsAfterDelete.length,
      0,
      `App fired ${saveRequestsAfterDelete.length} PUT /api/sessions/p1-custom (404) requests after passage deletion (${JSON.stringify(saveRequestsAfterDelete)})`
    );
  } finally {
    await React.act(async () => {
      root.unmount();
    });
  }
}

main().catch((err) => {
  console.error('[REPRO FAILED AS EXPECTED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
