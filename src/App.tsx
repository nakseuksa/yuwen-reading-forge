import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpenText, Layers } from 'lucide-react';
import type {
  AppConfig,
  ArchetypeItem,
  EmotionUmbrella,
  PassagePack,
  ScaffoldLevel,
  SessionRecord,
  TextAnnotationMark,
  ThemeConfig,
  ViewMode,
} from './types';
import { SessionConflictError, api, createEmptySession, errorMessage } from './utils/api';
import { LEFT_PANE_RANGE, WORD_LENS_META, makeUid, syncStep4DerivedFields } from './utils/schema';
import { applyThemeToDom } from './utils/themeEngine';
import { TopBar } from './components/TopBar';
import { LeftReader } from './components/LeftReader';
import { RightWorkspace } from './components/RightWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  AnalyticsModal,
  LibraryModal,
  SettingsModal,
  ThemeStudioModal,
} from './components/Modals';

export type ConfigPatch = Partial<Omit<AppConfig, 'ai'>> & { ai?: Partial<AppConfig['ai']> };
type SessionUpdater = (prev: SessionRecord) => SessionRecord;

const SAVE_DEBOUNCE_MS = 380;

export const App: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [toast, setToast] = useState<{ id: number; text: string; kind: 'error' | 'info' } | null>(null);

  const [config, setConfig] = useState<AppConfig | null>(null);
  const [archetypes, setArchetypes] = useState<ArchetypeItem[]>([]);
  const [emotions, setEmotions] = useState<EmotionUmbrella[]>([]);
  const [themes, setThemes] = useState<ThemeConfig[]>([]);
  const themesRef = useRef<ThemeConfig[]>([]);
  const [passages, setPassages] = useState<PassagePack[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [sessionConflicts, setSessionConflicts] = useState<Record<string, SessionRecord>>({});
  const sessionConflictsRef = useRef<Record<string, SessionRecord>>({});
  const passagesRef = useRef<PassagePack[]>([]);
  const deletingPassageIdsRef = useRef(new Set<string>());
  const clientIdRef = useRef<string>(makeUid('tab'));
  const confirmedRevRef = useRef(new Map<string, number>());

  const [activePassageId, setActivePassageId] = useState<string>('');
  const [viewMode, setViewMode] = useState<ViewMode>('challenge');
  const [scaffoldLevel, setScaffoldLevel] = useState<ScaffoldLevel>('L1');
  const [highlightedParas, setHighlightedParas] = useState<number[]>([]);
  const [pickingEvidenceTarget, setPickingEvidenceTarget] = useState<{
    claimId: string;
    label: string;
  } | null>(null);

  const [activeModal, setActiveModal] = useState<
    'none' | 'library' | 'analytics' | 'theme' | 'settings'
  >('none');
  const [mobilePane, setMobilePane] = useState<'reader' | 'workspace'>('reader');

  // Split resizer state
  const [leftWidthPct, setLeftWidthPct] = useState(46);
  const leftWidthRef = useRef(46);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const draggingSplitRef = useRef(false);

  const notify = useCallback((text: string, kind: 'error' | 'info' = 'error') => {
    setToast({ id: Date.now(), text, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const handle = window.setTimeout(() => setToast(null), toast.kind === 'error' ? 6000 : 3000);
    return () => window.clearTimeout(handle);
  }, [toast]);

  /* ------------------------------ bootstrap ------------------------------ */
  const confirmedConfigRef = useRef<AppConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .bootstrap()
      .then((data) => {
        if (cancelled) return;
        confirmedConfigRef.current = data.config;
        setConfig(data.config);
        setArchetypes(data.archetypes);
        setEmotions(data.emotions);
        setThemes(data.themes);
        themesRef.current = data.themes;
        passagesRef.current = data.passages;
        setPassages(data.passages);
        for (const s of data.sessions) {
          confirmedRevRef.current.set(s.passageId, s.rev ?? 0);
        }
        setSessions(data.sessions);
        setWarnings(data.warnings ?? []);
        setScaffoldLevel(data.config.defaultScaffoldLevel || 'L1');
        const width = data.config.leftPaneWidthPercent || 46;
        leftWidthRef.current = width;
        setLeftWidthPct(width);
        if (data.passages.length > 0) {
          setActivePassageId(data.passages[0].id);
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* ------------------------------ config ------------------------------ */
  const configSeqRef = useRef(0);
  const confirmedConfigSeqRef = useRef(0);

  const syncUiFromConfig = useCallback((snapshot: AppConfig) => {
    setConfig(snapshot);
    setScaffoldLevel(snapshot.defaultScaffoldLevel || 'L1');
    if (!draggingSplitRef.current) {
      const nextWidth = snapshot.leftPaneWidthPercent || 46;
      leftWidthRef.current = nextWidth;
      setLeftWidthPct(nextWidth);
    }
  }, []);

  /** Optimistic update; server writes are serialized, only the latest response is applied. */
  const handleUpdateConfig = useCallback(
    async (partial: ConfigPatch): Promise<boolean> => {
      const seq = ++configSeqRef.current;
      const { ai: _ai, ...rest } = partial;
      setConfig((prev) => (prev ? { ...prev, ...rest } : prev));
      try {
        const saved = await api.saveConfig(partial);
        if (seq >= confirmedConfigSeqRef.current) {
          confirmedConfigSeqRef.current = seq;
          confirmedConfigRef.current = saved;
        }
        if (seq === configSeqRef.current) {
          syncUiFromConfig(saved);
        }
        return true;
      } catch (err) {
        if (seq === configSeqRef.current && confirmedConfigRef.current) {
          syncUiFromConfig(confirmedConfigRef.current);
        }
        notify(`设置保存失败：${errorMessage(err)}`);
        return false;
      }
    },
    [notify, syncUiFromConfig]
  );

  const activeTheme =
    themes.find((t) => t.id === config?.activeThemeId) || themes[0] || null;
  const readingFontSize = config?.readingFontSize;

  useEffect(() => {
    if (activeTheme && readingFontSize !== undefined) {
      applyThemeToDom(activeTheme, readingFontSize || 19);
    }
  }, [activeTheme, readingFontSize]);

  /* ------------------------------ split resizer ------------------------------ */
  const finishSplitDrag = useCallback(() => {
    if (!draggingSplitRef.current) return;
    draggingSplitRef.current = false;
    setDraggingSplit(false);
    document.body.classList.remove('is-resizing');
    void handleUpdateConfig({ leftPaneWidthPercent: leftWidthRef.current });
  }, [handleUpdateConfig]);

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const vw = window.innerWidth || 1;
    const pct = Math.min(
      LEFT_PANE_RANGE.max,
      Math.max(LEFT_PANE_RANGE.min, (clientX / vw) * 100)
    );
    const rounded = Math.round(pct * 10) / 10;
    leftWidthRef.current = rounded;
    setLeftWidthPct(rounded);
  }, []);

  useEffect(() => {
    if (!draggingSplit) return;
    document.body.classList.add('is-resizing');
    const onPointerMove = (e: PointerEvent) => {
      updateSplitFromClientX(e.clientX);
    };
    const onEnd = () => finishSplitDrag();
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('blur', onEnd);
    return () => {
      document.body.classList.remove('is-resizing');
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('blur', onEnd);
    };
  }, [draggingSplit, finishSplitDrag, updateSplitFromClientX]);

  /* ------------------------------ sessions & persistence ------------------------------ */
  const sessionsRef = useRef<SessionRecord[]>([]);
  const dirtyRef = useRef(new Set<string>());
  const saveTimersRef = useRef(new Map<string, number>());
  const saveChainRef = useRef(new Map<string, Promise<void>>());

  useEffect(() => {
    passagesRef.current = passages;
  }, [passages]);

  useEffect(() => {
    themesRef.current = themes;
  }, [themes]);

  useEffect(() => {
    sessionConflictsRef.current = sessionConflicts;
  }, [sessionConflicts]);

  const isPassageWritable = useCallback(
    (passageId: string) =>
      !deletingPassageIdsRef.current.has(passageId) &&
      passagesRef.current.some((p) => p.id === passageId),
    []
  );

  const clearPendingSessionSave = useCallback((passageId: string) => {
    const pending = saveTimersRef.current.get(passageId);
    if (pending !== undefined) window.clearTimeout(pending);
    saveTimersRef.current.delete(passageId);
    dirtyRef.current.delete(passageId);
  }, []);

  const markSessionConflict = useCallback(
    (passageId: string, serverSession: SessionRecord) => {
      clearPendingSessionSave(passageId);
      setSessionConflicts((prev) => {
        const next = { ...prev, [passageId]: serverSession };
        sessionConflictsRef.current = next;
        return next;
      });
    },
    [clearPendingSessionSave]
  );

  const clearSessionConflict = useCallback((passageId: string) => {
    setSessionConflicts((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, passageId)) return prev;
      const next = { ...prev };
      delete next[passageId];
      sessionConflictsRef.current = next;
      return next;
    });
  }, []);

  /** Saves the *latest* state of one session; saves of the same session are chained (never reordered). */
  const persistSession = useCallback(
    (passageId: string, opts: { forceOverwrite?: boolean } = {}) => {
      saveTimersRef.current.delete(passageId);
      if (!isPassageWritable(passageId)) return;
      if (!opts.forceOverwrite && Object.prototype.hasOwnProperty.call(sessionConflictsRef.current, passageId)) {
        return;
      }
      const prevChain = saveChainRef.current.get(passageId) ?? Promise.resolve();
      const nextChain = prevChain.then(async () => {
        if (!isPassageWritable(passageId)) return;
        if (!opts.forceOverwrite && Object.prototype.hasOwnProperty.call(sessionConflictsRef.current, passageId)) {
          return;
        }
        const latest = sessionsRef.current.find((s) => s.passageId === passageId);
        if (!latest) return;
        const baseRev = confirmedRevRef.current.get(passageId) ?? 0;
        try {
          const saved = await api.saveSession(latest, {
            clientId: clientIdRef.current,
            baseRev,
            forceOverwrite: opts.forceOverwrite,
          });
          const savedRev = saved.rev ?? 0;
          const curLatest = sessionsRef.current.find((s) => s.passageId === passageId);
          const curLocalRev = curLatest?.rev ?? latest.rev ?? 0;
          if (!opts.forceOverwrite && savedRev > curLocalRev) {
            // Fallback guard when talking to a server that returns 200 with a newer rev from elsewhere.
            markSessionConflict(passageId, saved);
            return;
          }
          confirmedRevRef.current.set(
            passageId,
            Math.max(confirmedRevRef.current.get(passageId) ?? 0, savedRev)
          );
          if (opts.forceOverwrite) {
            clearSessionConflict(passageId);
            if (savedRev > curLocalRev) {
              setSessions((prev) =>
                prev.map((s) => (s.passageId === passageId ? { ...s, rev: savedRev } : s))
              );
            }
            notify('已以当前窗口内容覆盖保存', 'info');
          }
        } catch (err) {
          if (!isPassageWritable(passageId)) return;
          if (err instanceof SessionConflictError) {
            markSessionConflict(passageId, err.serverSession);
            return;
          }
          notify(`学习进度保存失败：${errorMessage(err)}`);
        }
      });
      saveChainRef.current.set(passageId, nextChain);
    },
    [clearSessionConflict, isPassageWritable, markSessionConflict, notify]
  );

  // Per-session debounce: editing passage B never cancels the pending save of passage A.
  useEffect(() => {
    sessionsRef.current = sessions;
    if (dirtyRef.current.size === 0) return;
    for (const pid of dirtyRef.current) {
      if (!isPassageWritable(pid)) continue;
      if (Object.prototype.hasOwnProperty.call(sessionConflictsRef.current, pid)) continue;
      const existing = saveTimersRef.current.get(pid);
      if (existing !== undefined) window.clearTimeout(existing);
      saveTimersRef.current.set(
        pid,
        window.setTimeout(() => persistSession(pid), SAVE_DEBOUNCE_MS)
      );
    }
    dirtyRef.current.clear();
  }, [sessions, isPassageWritable, persistSession]);

  // Flush pending saves when the tab is hidden / closed.
  useEffect(() => {
    const flush = () => {
      for (const [pid, handle] of saveTimersRef.current) {
        window.clearTimeout(handle);
        if (!isPassageWritable(pid)) continue;
        if (Object.prototype.hasOwnProperty.call(sessionConflictsRef.current, pid)) continue;
        const latest = sessionsRef.current.find((s) => s.passageId === pid);
        if (latest) {
          const baseRev = confirmedRevRef.current.get(pid) ?? 0;
          api
            .saveSession(latest, {
              keepalive: true,
              clientId: clientIdRef.current,
              baseRev,
            })
            .then((saved) => {
              const savedRev = saved.rev ?? 0;
              confirmedRevRef.current.set(
                pid,
                Math.max(confirmedRevRef.current.get(pid) ?? 0, savedRev)
              );
            })
            .catch((err) => {
              if (err instanceof SessionConflictError) {
                markSessionConflict(pid, err.serverSession);
              }
            });
        }
      }
      saveTimersRef.current.clear();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isPassageWritable, markSessionConflict]);

  const handleResolveConflictAcceptServer = useCallback(
    (passageId: string) => {
      const serverSession = sessionConflictsRef.current[passageId];
      if (!serverSession) return;
      clearPendingSessionSave(passageId);
      confirmedRevRef.current.set(passageId, serverSession.rev ?? 0);
      setSessions((prev) => {
        const idx = prev.findIndex((s) => s.passageId === passageId);
        if (idx === -1) return [serverSession, ...prev];
        const copy = prev.slice();
        copy[idx] = serverSession;
        return copy;
      });
      clearSessionConflict(passageId);
      notify('已同步其他窗口的最新进度', 'info');
    },
    [clearPendingSessionSave, clearSessionConflict, notify]
  );

  const handleResolveConflictForceLocal = useCallback(
    (passageId: string) => {
      persistSession(passageId, { forceOverwrite: true });
    },
    [persistSession]
  );

  /** True functional update: the updater always receives the latest committed session. */
  const updateSession = useCallback(
    (passageId: string, updater: SessionUpdater) => {
      if (!isPassageWritable(passageId)) return;
      dirtyRef.current.add(passageId);
      setSessions((prev) => {
        if (!isPassageWritable(passageId)) return prev;
        const idx = prev.findIndex((s) => s.passageId === passageId);
        const base = idx === -1 ? createEmptySession(passageId) : prev[idx];
        const next: SessionRecord = {
          ...updater(base),
          id: `session-${passageId}`,
          passageId,
          rev: (base.rev ?? 0) + 1,
          updatedAt: new Date().toISOString(),
        };
        if (idx === -1) return [next, ...prev];
        const copy = prev.slice();
        copy[idx] = next;
        return copy;
      });
    },
    [isPassageWritable]
  );

  const activePassage = passages.find((p) => p.id === activePassageId) || passages[0] || null;
  const activePassageKey = activePassage?.id ?? '';

  const currentSession: SessionRecord = useMemo(
    () =>
      (activePassageKey && sessions.find((s) => s.passageId === activePassageKey)) ||
      createEmptySession(activePassageKey || 'empty'),
    [sessions, activePassageKey]
  );

  /** Bound to the passage that was active when the callback was created (safe across async gaps). */
  const updateCurrentSession = useCallback(
    (updater: SessionUpdater) => {
      if (!activePassageKey) return;
      updateSession(activePassageKey, updater);
    },
    [activePassageKey, updateSession]
  );

  // Cancel evidence-binding mode automatically if its target claim was deleted or passage switched to non-literary.
  useEffect(() => {
    if (!pickingEvidenceTarget) return;
    if (
      activePassage?.genreLight === 'red-nonliterary' ||
      !currentSession.step4Claims.some((c) => c.id === pickingEvidenceTarget.claimId)
    ) {
      setPickingEvidenceTarget(null);
    }
  }, [activePassage?.genreLight, currentSession.step4Claims, pickingEvidenceTarget]);

  /* ------------------------------ marks & evidence ------------------------------ */
  const handleAddMark = (
    paraIndex: number,
    text: string,
    markType: TextAnnotationMark['markType'],
    startOffset?: number
  ) => {
    const duplicateNow = currentSession.marks.some(
      (m) =>
        m.paraIndex === paraIndex &&
        m.text === text &&
        m.markType === markType &&
        (m.startOffset ?? -1) === (startOffset ?? -1)
    );
    if (duplicateNow) return;

    const isNonLiterary = activePassage?.genreLight === 'red-nonliterary';
    const hadProbeBefore = currentSession.step5Probes.some(
      (p) => p.word === text && (p.paraIndex ?? 0) === paraIndex
    );

    const markId = makeUid('m');
    const probeId = makeUid('probe');
    const createdAt = new Date().toISOString();

    updateCurrentSession((prev) => {
      const duplicate = prev.marks.some(
        (m) =>
          m.paraIndex === paraIndex &&
          m.text === text &&
          m.markType === markType &&
          (m.startOffset ?? -1) === (startOffset ?? -1)
      );
      if (duplicate) return prev;

      const newMark: TextAnnotationMark = {
        id: markId,
        paraIndex,
        text,
        markType,
        createdAt,
        ...(startOffset !== undefined ? { startOffset } : {}),
      };
      const isLongDetail = text.length > 12;
      const defaultLens = isLongDetail ? ('detail-voice' as const) : ('kinetic-precision' as const);
      const alreadyHasProbe = prev.step5Probes.some(
        (p) => p.word === text && (p.paraIndex ?? 0) === paraIndex
      );
      const nextProbes =
        markType === 'word' && !isNonLiterary && !alreadyHasProbe
          ? [
              ...prev.step5Probes,
              {
                id: probeId,
                word: text,
                paraIndex,
                lens: defaultLens,
                lever: WORD_LENS_META[defaultLens].defaultLever,
                swapCandidate: '',
                note: '',
                shellTag: WORD_LENS_META[defaultLens].shells[0],
                linkedEmotionWords: [],
                outputMode: 'appreciation' as const,
                examDraft: '',
                examDraftEdited: false,
                sourceMarkId: markId,
              },
            ]
          : prev.step5Probes;

      return {
        ...prev,
        marks: [...prev.marks, newMark],
        step5Probes: nextProbes,
      };
    });
    if (markType === 'word' && !isNonLiterary) {
      notify(
        hadProbeBefore
          ? `已标注「${text}」（第 5 步中已有该抠词卡）`
          : `已将「${text}」送入第 5 步抠词卡`,
        'info'
      );
    }
  };

  const handleRemoveMark = (markId: string) => {
    updateCurrentSession((prev) => ({
      ...prev,
      marks: prev.marks.filter((m) => m.id !== markId),
      // Remove the probe created by this ★ mark unless the child already wrote notes in it.
      step5Probes: prev.step5Probes
        .filter((p) => !(p.sourceMarkId === markId && !p.note.trim()))
        .map((p) => (p.sourceMarkId === markId ? { ...p, sourceMarkId: undefined } : p)),
    }));
  };

  const handleRemoveStep5Probe = (probeId: string) => {
    updateCurrentSession((prev) => {
      const target = prev.step5Probes.find((p) => p.id === probeId);
      return {
        ...prev,
        step5Probes: prev.step5Probes.filter((p) => p.id !== probeId),
        // Keep left-pane ★ highlights in sync when deleting a probe created by ★ mark.
        marks: target?.sourceMarkId
          ? prev.marks.filter((m) => m.id !== target.sourceMarkId)
          : prev.marks,
      };
    });
  };

  const handlePickParagraphEvidence = (paraIndex: number, quote: string) => {
    if (!pickingEvidenceTarget) return;
    const targetClaimId = pickingEvidenceTarget.claimId;
    updateCurrentSession((prev) =>
      syncStep4DerivedFields({
        ...prev,
        step4Claims: prev.step4Claims.map((claim) =>
          claim.id === targetClaimId
            ? { ...claim, evidenceParaIndex: paraIndex, evidenceQuote: quote }
            : claim
        ),
      })
    );
    setPickingEvidenceTarget(null);
    setMobilePane('workspace');
  };

  const highlightTimerRef = useRef<number | null>(null);
  const triggerHighlightParas = useCallback((indices: number[]) => {
    setHighlightedParas([]);
    setMobilePane('reader');
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(
      () => setHighlightedParas(indices.filter((i) => i > 0)),
      20
    );
  }, []);

  /* ------------------------------ passages & themes ------------------------------ */
  const selectPassage = useCallback((id: string) => {
    setActivePassageId(id);
    setHighlightedParas([]);
    setPickingEvidenceTarget(null);
  }, []);

  const libraryMutationRef = useRef(0);

  const handlePassageAdded = (pack: PassagePack) => {
    libraryMutationRef.current += 1;
    passagesRef.current = [pack, ...passagesRef.current.filter((p) => p.id !== pack.id)];
    setPassages((prev) => [pack, ...prev.filter((p) => p.id !== pack.id)]);
  };

  /**
   * Re-scans data/ (e.g. packs written by Antigravity) when the library opens.
   * Local sessions are kept as-is (they may contain unsaved edits); only sessions of
   * newly discovered passages are added.
   */
  const refreshLibrary = useCallback(async () => {
    const mutationAtStart = libraryMutationRef.current;
    try {
      const data = await api.bootstrap();
      // An add/delete happened while scanning: the scan result may be stale, keep local list.
      if (libraryMutationRef.current !== mutationAtStart) return;
      passagesRef.current = data.passages;
      setPassages(data.passages);
      setArchetypes(data.archetypes);
      setEmotions(data.emotions);
      setThemes(data.themes);
      setSessions((prev) => {
        const known = new Set(prev.map((s) => s.passageId));
        const added = data.sessions.filter((s) => !known.has(s.passageId));
        for (const s of added) {
          confirmedRevRef.current.set(s.passageId, s.rev ?? 0);
        }
        return [...prev, ...added];
      });
      setWarnings(data.warnings ?? []);
    } catch (err) {
      notify(`题库刷新失败：${errorMessage(err)}`);
    }
  }, [notify]);

  useEffect(() => {
    if (activeModal === 'library') void refreshLibrary();
  }, [activeModal, refreshLibrary]);

  const handlePassageDeleteStart = useCallback(
    (id: string) => {
      deletingPassageIdsRef.current.add(id);
      clearPendingSessionSave(id);
    },
    [clearPendingSessionSave]
  );

  const handlePassageDeleteFailed = useCallback((id: string) => {
    deletingPassageIdsRef.current.delete(id);
  }, []);

  const handlePassageDeleted = (id: string) => {
    libraryMutationRef.current += 1;
    deletingPassageIdsRef.current.delete(id);
    clearPendingSessionSave(id);
    clearSessionConflict(id);
    confirmedRevRef.current.delete(id);
    saveChainRef.current.delete(id);

    const remaining = passagesRef.current.filter((p) => p.id !== id);
    passagesRef.current = remaining;
    // Functional update: concurrent deletions never resurrect each other from a stale closure.
    setPassages((prev) => prev.filter((p) => p.id !== id));
    setSessions((prev) => prev.filter((s) => s.passageId !== id));
    if (activePassage?.id === id) {
      const nextFallback =
        remaining.find((p) => !deletingPassageIdsRef.current.has(p.id)) ?? remaining[0];
      selectPassage(nextFallback?.id ?? '');
    }
  };

  const handleThemeSaved = (saved: ThemeConfig) => {
    setThemes((prev) => {
      const exists = prev.some((t) => t.id === saved.id);
      const next = exists ? prev.map((t) => (t.id === saved.id ? saved : t)) : [...prev, saved];
      themesRef.current = next;
      return next;
    });
    void handleUpdateConfig({ activeThemeId: saved.id });
  };

  const handleThemeDeleted = (deletedId: string) => {
    const remaining = themesRef.current.filter((t) => t.id !== deletedId);
    themesRef.current = remaining;
    setThemes((prev) => prev.filter((t) => t.id !== deletedId));
    if (activeTheme?.id === deletedId) {
      const fallback = remaining.find((t) => t.isBuiltIn) ?? remaining[0];
      if (fallback) void handleUpdateConfig({ activeThemeId: fallback.id });
    }
  };

  /* ------------------------------ render ------------------------------ */
  if (loading) {
    return (
      <div className="app-state-screen">
        正在点亮冥想盆阅读精炼台……
      </div>
    );
  }

  if (loadError || !config) {
    return (
      <div className="app-state-screen error">
        <h2>本地数据服务连接异常</h2>
        <p>{loadError || '未能读取初始化配置，请确认后端服务已启动。'}</p>
      </div>
    );
  }

  const closeModal = () => setActiveModal('none');

  return (
    <div className="app-shell">
      <TopBar
        passage={activePassage}
        passageCount={passages.length}
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        scaffoldLevel={scaffoldLevel}
        onChangeScaffoldLevel={(lv) => {
          setScaffoldLevel(lv);
          void handleUpdateConfig({ defaultScaffoldLevel: lv });
        }}
        fontSize={config.readingFontSize}
        onChangeFontSize={(sz) => void handleUpdateConfig({ readingFontSize: sz })}
        themes={themes}
        activeThemeId={activeTheme?.id || ''}
        onSelectTheme={(id) => void handleUpdateConfig({ activeThemeId: id })}
        onOpenLibrary={() => setActiveModal('library')}
        onOpenThemeStudio={() => setActiveModal('theme')}
        onOpenAnalytics={() => setActiveModal('analytics')}
        onOpenSettings={() => setActiveModal('settings')}
      />

      {activePassage && Object.prototype.hasOwnProperty.call(sessionConflicts, activePassage.id) && (
        <div className="app-banner" role="alert">
          <div>
            <strong>检测到多窗口进度冲突：</strong>
            《{activePassage.title}》已在其他标签页或窗口被修改，为防止覆盖丢失，自动保存已暂停。请选择保留版本：
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="primary-btn compact-btn"
              onClick={() => handleResolveConflictAcceptServer(activePassage.id)}
            >
              采用其他窗口的最新进度
            </button>
            <button
              type="button"
              className="secondary-btn compact-btn"
              onClick={() => handleResolveConflictForceLocal(activePassage.id)}
            >
              以当前窗口内容覆盖保存
            </button>
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="app-banner" role="status">
          <div>
            <strong>部分本地数据未能完整载入：</strong>
            <ul>
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
          <button type="button" className="secondary-btn compact-btn" onClick={() => setWarnings([])}>
            知道了
          </button>
        </div>
      )}

      {activePassage ? (
        <ErrorBoundary
          resetKey={activePassage.id}
          fallback={(error, reset) => (
            <div className="app-empty">
              <h3>本篇题包渲染出错：{error.message}</h3>
              <p>可能是题包数据格式不符合规范。您可以切换到其他篇目，或在题库书架中删除该篇。</p>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                <button type="button" className="primary-btn" onClick={() => setActiveModal('library')}>
                  打开题库书架
                </button>
                <button type="button" className="secondary-btn" onClick={reset}>
                  重试
                </button>
              </div>
            </div>
          )}
        >
          <div className="mobile-pane-bar" role="tablist" aria-label="阅读与分析视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'reader'}
              className={`mobile-pane-tab ${mobilePane === 'reader' ? 'active' : ''}`}
              onClick={() => setMobilePane('reader')}
            >
              <BookOpenText size={16} aria-hidden="true" />
              <span>原文精读</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'workspace'}
              className={`mobile-pane-tab ${mobilePane === 'workspace' ? 'active' : ''}`}
              onClick={() => setMobilePane('workspace')}
            >
              <Layers size={16} aria-hidden="true" />
              <span>五步工作台</span>
            </button>
          </div>

          <main className="split-main" data-mobile-pane={mobilePane}>
            <div className="left-pane-shell" style={{ width: `${leftWidthPct}%` }}>
              <LeftReader
                passage={activePassage}
                marks={currentSession.marks}
                highlightedParaIndices={highlightedParas}
                pickingEvidenceLabel={pickingEvidenceTarget?.label ?? null}
                onCancelPickEvidence={() => setPickingEvidenceTarget(null)}
                onPickParagraphEvidence={handlePickParagraphEvidence}
                onAddMark={handleAddMark}
                onRemoveMark={handleRemoveMark}
                onNotice={(msg) => notify(msg, 'info')}
              />
            </div>

            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="左右分屏宽度调节条"
              aria-valuemin={LEFT_PANE_RANGE.min}
              aria-valuemax={LEFT_PANE_RANGE.max}
              aria-valuenow={Math.round(leftWidthPct)}
              className={`split-resizer ${draggingSplit ? 'dragging' : ''}`}
              onPointerDown={(e) => {
                e.preventDefault();
                if (typeof e.currentTarget.setPointerCapture === 'function') {
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore synthetic pointer events without an active pointer
                  }
                }
                draggingSplitRef.current = true;
                setDraggingSplit(true);
              }}
              onPointerMove={(e) => {
                if (draggingSplitRef.current) updateSplitFromClientX(e.clientX);
              }}
              onPointerUp={() => finishSplitDrag()}
              onPointerCancel={() => finishSplitDrag()}
              onLostPointerCapture={() => finishSplitDrag()}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.preventDefault();
                const delta = e.key === 'ArrowLeft' ? -2 : 2;
                const next = Math.min(
                  LEFT_PANE_RANGE.max,
                  Math.max(LEFT_PANE_RANGE.min, Math.round((leftWidthRef.current + delta) * 10) / 10)
                );
                leftWidthRef.current = next;
                setLeftWidthPct(next);
                void handleUpdateConfig({ leftPaneWidthPercent: next });
              }}
              title="左右拖拽或按方向键调节分屏比例"
            />

            <RightWorkspace
              key={activePassage.id}
              passage={activePassage}
              archetypes={archetypes}
              emotions={emotions}
              session={currentSession}
              viewMode={viewMode}
              scaffoldLevel={scaffoldLevel}
              pickingEvidenceClaimId={pickingEvidenceTarget?.claimId ?? null}
              onStartPickEvidence={(claimId, label) => {
                setPickingEvidenceTarget((cur) => {
                  const next = cur?.claimId === claimId ? null : { claimId, label };
                  if (next) setMobilePane('reader');
                  return next;
                });
              }}
              onCancelPickEvidence={() => setPickingEvidenceTarget(null)}
              onHighlightParas={triggerHighlightParas}
              onUpdateSession={updateCurrentSession}
              onRemoveStep5Probe={handleRemoveStep5Probe}
            />
          </main>
        </ErrorBoundary>
      ) : (
        <div className="app-empty">
          题库暂无篇目，请点击左上角「题库书架」导入新篇目。
        </div>
      )}

      <ErrorBoundary
        resetKey={activeModal}
        fallback={(error) => (
          <div className="modal-backdrop" onClick={closeModal}>
            <div className="modal-panel" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-body">
                <p className="error-note">窗口渲染出错：{error.message}</p>
                <button className="primary-btn" onClick={closeModal}>
                  关闭
                </button>
              </div>
            </div>
          </div>
        )}
      >
        {activeModal === 'library' && (
          <LibraryModal
            passages={passages}
            sessions={sessions}
            activePassageId={activePassage?.id || ''}
            onSelectPassage={selectPassage}
            onPassageAdded={handlePassageAdded}
            onPassageDeleteStart={handlePassageDeleteStart}
            onPassageDeleteFailed={handlePassageDeleteFailed}
            onPassageDeleted={handlePassageDeleted}
            onNotify={notify}
            onClose={closeModal}
          />
        )}

        {activeModal === 'analytics' && (
          <AnalyticsModal
            passages={passages}
            sessions={sessions}
            archetypes={archetypes}
            emotions={emotions}
            onJumpToPassage={selectPassage}
            onClose={closeModal}
          />
        )}

        {activeModal === 'theme' && activeTheme && (
          <ThemeStudioModal
            themes={themes}
            activeTheme={activeTheme}
            onThemeSaved={handleThemeSaved}
            onThemeDeleted={handleThemeDeleted}
            onNotify={notify}
            onClose={closeModal}
          />
        )}

        {activeModal === 'settings' && (
          <SettingsModal
            config={config}
            onSaveConfig={handleUpdateConfig}
            onNotify={notify}
            onClose={closeModal}
          />
        )}
      </ErrorBoundary>

      {toast && (
        <div key={toast.id} className={`app-toast ${toast.kind}`} role="alert" onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}
    </div>
  );
};
