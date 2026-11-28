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
    getPropertyValue(k: string) {
      return this.props[k] ?? '';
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

  return { rootEl, docEl };
}

function findButtons(root: { childNodes: unknown[] }, textMatch: string) {
  const found: Array<{ textContent: string; dispatchEvent: (e: Record<string, unknown>) => void }> = [];
  const walk = (node: unknown) => {
    const el = node as { tagName?: string; textContent?: string; childNodes?: unknown[]; dispatchEvent?: (e: Record<string, unknown>) => void };
    if (el.tagName === 'BUTTON' && el.textContent?.includes(textMatch) && el.dispatchEvent) {
      found.push(el as { textContent: string; dispatchEvent: (e: Record<string, unknown>) => void });
    }
    for (const c of el.childNodes ?? []) walk(c);
  };
  walk(root);
  return found;
}

async function main() {
  const { rootEl, docEl } = createDomShim();
  const React = (await import('react')).default;
  const { createRoot } = await import('react-dom/client');
  const { App } = await import('../../src/App');
  const { applyConfigPatch } = await import('../../src/utils/schema');

  let serverConfig = {
    activeThemeId: 't1',
    defaultScaffoldLevel: 'L1' as const,
    readingFontSize: 19,
    leftPaneWidthPercent: 46,
    ai: { baseUrl: 'https://openrouter.ai/api/v1', apiKey: '', model: 'm', hasApiKey: false },
  };

  let saveCount = 0;
  const resolvers = new Map<number, (r: Response) => void>();

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/bootstrap')) {
      return new Response(
        JSON.stringify({
          config: serverConfig,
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
          passages: [
            {
              id: 'p1',
              title: '配置回滚与失步复现篇',
              gradeLevel: '6年级',
              genreLight: 'green-prose',
              genreLabel: '散文',
              paragraphs: [{ index: 1, text: '测试段落。' }],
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
            },
          ],
          sessions: [],
          warnings: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('/api/config') && init?.method === 'PUT') {
      saveCount += 1;
      const callIdx = saveCount;
      const patch = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
      return await new Promise<Response>((resolve) => {
        resolvers.set(callIdx, resolve);
        if (callIdx === 1 || callIdx === 4) {
          serverConfig = {
            ...applyConfigPatch(serverConfig, patch),
            ai: { ...serverConfig.ai },
          };
        }
      });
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

    const plusBtn = findButtons(rootEl, 'A+')[0];
    const l3Btn = findButtons(rootEl, 'L3 考场速记')[0];
    assert.ok(plusBtn && l3Btn, 'A+ and L3 buttons should exist');

    // Scenario A (in-order FIFO responses):
    // #1 A+ (19 -> 20) succeeds on server; #2 A+ (20 -> 21) dispatched while #1 is in-flight, then #2 fails.
    await React.act(async () => {
      plusBtn.dispatchEvent({ type: 'click', bubbles: true });
    });
    await React.act(async () => {
      plusBtn.dispatchEvent({ type: 'click', bubbles: true });
    });

    // #1 resolves FIRST with 200 OK (readingFontSize: 20)
    const savedAfter1 = { ...serverConfig };
    await React.act(async () => {
      resolvers.get(1)!(
        new Response(JSON.stringify(savedAfter1), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      await Promise.resolve();
    });

    // #2 resolves SECOND with 500 error
    await React.act(async () => {
      resolvers.get(2)!(
        new Response(JSON.stringify({ error: 'Simulated #2 failure' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      await Promise.resolve();
    });

    const fontAfterCase1 = docEl.style.getPropertyValue('--reading-font-size');
    console.log('[repro] Scenario A - server readingFontSize:', serverConfig.readingFontSize, 'DOM font:', fontAfterCase1);

    // Scenario B (in-order FIFO responses):
    // #3 L3 (scaffoldLevel -> L3) dispatched and fails 500; #4 A+ dispatched while #3 is in-flight and succeeds 200 OK.
    await React.act(async () => {
      l3Btn.dispatchEvent({ type: 'click', bubbles: true });
    });
    await React.act(async () => {
      plusBtn.dispatchEvent({ type: 'click', bubbles: true });
    });

    // #3 resolves FIRST with 500 error (server stays L1)
    await React.act(async () => {
      resolvers.get(3)!(
        new Response(JSON.stringify({ error: 'Simulated L3 failure' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      await Promise.resolve();
    });

    // #4 resolves SECOND with 200 OK (server has defaultScaffoldLevel: 'L1')
    const savedAfter4 = { ...serverConfig };
    await React.act(async () => {
      resolvers.get(4)!(
        new Response(JSON.stringify(savedAfter4), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      await Promise.resolve();
    });

    const uiStuckInL3 = rootEl.textContent.includes('L3 考场实战模拟模式');
    console.log('[repro] Scenario B - server scaffoldLevel:', serverConfig.defaultScaffoldLevel, 'UI stuck in L3:', uiStuckInL3);

    assert.equal(
      fontAfterCase1,
      `${savedAfter1.readingFontSize}px`,
      `Committed #1 save (${savedAfter1.readingFontSize}px) was wiped out to ${fontAfterCase1} when #2 failed`
    );
    assert.equal(
      uiStuckInL3,
      false,
      `Failed #3 L3 save left UI stuck in L3 mode even after #4 returned authoritative defaultScaffoldLevel=${savedAfter4.defaultScaffoldLevel}`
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
