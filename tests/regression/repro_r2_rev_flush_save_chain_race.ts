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

  return { rootEl, doc };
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
  const { rootEl, doc } = createDomShim();
  const React = (await import('react')).default;
  const { createRoot } = await import('react-dom/client');
  const { App } = await import('../../src/App');

  let persistedOnServer: { step2SelectedIds?: string[]; updatedAt?: string; rev?: number } | null = null;
  let inFlightSaves = 0;
  let maxConcurrentSaves = 0;
  const putLog: Array<{ step2SelectedIds: string[]; keepalive: boolean; rev?: number }> = [];
  let releaseFirstSave!: () => void;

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
          archetypes: [
            {
              id: 'A1',
              side: 'A',
              domain: '成长域',
              title: '成长阵痛',
              humanExperience: '体验',
              sloganTrap: '忌口号',
              textbookAnchors: [],
              examWeightNote: '',
            },
          ],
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
              title: 'Flush竞态测试篇',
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
              questions: [],
            },
          ],
          sessions: [],
          warnings: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('/api/sessions/p1') && init?.method === 'PUT') {
      inFlightSaves += 1;
      maxConcurrentSaves = Math.max(maxConcurrentSaves, inFlightSaves);
      const body = JSON.parse(String(init.body || '{}')) as {
        step2SelectedIds: string[];
        updatedAt: string;
        rev?: number;
      };
      const callNum = putLog.length + 1;
      putLog.push({
        step2SelectedIds: body.step2SelectedIds,
        keepalive: Boolean(init.keepalive),
        rev: body.rev,
      });

      if (callNum === 1) {
        // Hold v1 (step2SelectedIds: []) in-flight while user makes v2 and flushes
        await new Promise<void>((resolve) => {
          releaseFirstSave = resolve;
        });
      }
      // Server monotonic rev guard (mirrors server/index.ts PUT /api/sessions/:passageId):
      // stale rev cannot overwrite a newer persisted rev.
      const existingRev =
        typeof persistedOnServer?.rev === 'number' && Number.isInteger(persistedOnServer.rev) && persistedOnServer.rev > 0
          ? persistedOnServer.rev
          : 0;
      const incomingRev =
        typeof body.rev === 'number' && Number.isInteger(body.rev) && body.rev >= 0 ? body.rev : 0;
      if (!persistedOnServer || existingRev <= 0 || incomingRev >= existingRev) {
        persistedOnServer = body;
      }
      inFlightSaves -= 1;
      return new Response(JSON.stringify(persistedOnServer), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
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

    // Step 1: Edit v1 (unlock Step 2) and wait for debounce (>380ms) to send PUT #1
    const unlockStep2Btn = findButtons(rootEl, '解锁第 2 步')[0];
    assert.ok(unlockStep2Btn, 'Unlock step 2 button should exist');
    await React.act(async () => {
      unlockStep2Btn.dispatchEvent({ type: 'click', bubbles: true });
    });
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 430));
    });
    assert.equal(putLog.length, 1, 'v1 save should be in-flight');

    // Step 2: While v1 is still in-flight, edit v2 (select archetype A1)
    const a1Btn = findButtons(rootEl, '成长阵痛')[0];
    assert.ok(a1Btn, 'Archetype A1 card should be rendered');
    await React.act(async () => {
      a1Btn.dispatchEvent({ type: 'click', bubbles: true });
    });

    // Step 3: Trigger tab hide before 380ms debounce fires -> flush() fires keepalive PUT #2 immediately!
    await React.act(async () => {
      doc.visibilityState = 'hidden';
      doc.dispatchEvent({ type: 'visibilitychange' });
      await new Promise((r) => setTimeout(r, 20));
    });

    // Now release the stalled v1 save so it arrives AFTER flushed v2
    await React.act(async () => {
      releaseFirstSave();
      await new Promise((r) => setTimeout(r, 30));
    });

    console.log('[repro] PUT log:', putLog);
    console.log('[repro] maxConcurrentSaves:', maxConcurrentSaves);
    console.log('[repro] Final persistedOnServer.step2SelectedIds:', persistedOnServer?.step2SelectedIds);

    assert.equal(putLog.length, 2, `Expected 2 PUT requests (debounced v1 + flushed v2), got ${putLog.length}`);
    assert.equal(putLog[1].keepalive, true, 'flush() must synchronously dispatch keepalive: true on page hide');
    assert.ok(
      typeof putLog[0].rev === 'number' &&
        typeof putLog[1].rev === 'number' &&
        putLog[1].rev > putLog[0].rev,
      `Expected strictly increasing rev across v1 (${putLog[0].rev}) and flushed v2 (${putLog[1].rev})`
    );
    assert.deepEqual(
      persistedOnServer?.step2SelectedIds,
      ['A1'],
      `Older in-flight v1 overwrote newer flushed v2 on server: got ${JSON.stringify(persistedOnServer?.step2SelectedIds)}`
    );
    assert.equal(
      persistedOnServer?.rev,
      putLog[1].rev,
      `Expected persisted rev ${putLog[1].rev}, got ${persistedOnServer?.rev}`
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
