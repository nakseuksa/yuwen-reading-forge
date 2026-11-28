import React, { useEffect, useRef, useState } from 'react';
import type {
  AppConfig,
  ArchetypeItem,
  EmotionUmbrella,
  PassagePack,
  ScaffoldLevel,
  SessionRecord,
  ThemeConfig,
  ViewMode,
} from './types';
import { api, createEmptySession } from './utils/api';
import { applyThemeToDom } from './utils/themeEngine';
import { TopBar } from './components/TopBar';
import { LeftReader } from './components/LeftReader';
import { RightWorkspace } from './components/RightWorkspace';
import {
  AnalyticsModal,
  LibraryModal,
  SettingsModal,
  ThemeStudioModal,
} from './components/Modals';

export const App: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [config, setConfig] = useState<AppConfig | null>(null);
  const [archetypes, setArchetypes] = useState<ArchetypeItem[]>([]);
  const [emotions, setEmotions] = useState<EmotionUmbrella[]>([]);
  const [themes, setThemes] = useState<ThemeConfig[]>([]);
  const [passages, setPassages] = useState<PassagePack[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);

  const [activePassageId, setActivePassageId] = useState<string>('');
  const [viewMode, setViewMode] = useState<ViewMode>('challenge');
  const [scaffoldLevel, setScaffoldLevel] = useState<ScaffoldLevel>('L1');
  const [highlightedParas, setHighlightedParas] = useState<number[]>([]);
  const [pickingEvidenceWord, setPickingEvidenceWord] = useState<string | null>(null);

  const [activeModal, setActiveModal] = useState<
    'none' | 'library' | 'analytics' | 'theme' | 'settings'
  >('none');

  // Split resizer state
  const [leftWidthPct, setLeftWidthPct] = useState(46);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    api
      .bootstrap()
      .then((data) => {
        setConfig(data.config);
        setArchetypes(data.archetypes);
        setEmotions(data.emotions);
        setThemes(data.themes);
        setPassages(data.passages);
        setSessions(data.sessions);
        setScaffoldLevel(data.config.defaultScaffoldLevel || 'L1');
        setLeftWidthPct(data.config.leftPaneWidthPercent || 46);
        if (data.passages.length > 0) {
          setActivePassageId(data.passages[0].id);
        }
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setLoading(false));
  }, []);

  const activeTheme =
    themes.find((t) => t.id === config?.activeThemeId) || themes[0] || null;

  useEffect(() => {
    if (activeTheme && config) {
      applyThemeToDom(activeTheme, config.readingFontSize || 19);
    }
  }, [activeTheme, config?.readingFontSize]);

  // Drag split resizer
  useEffect(() => {
    if (!draggingSplit) return;
    const onMove = (e: MouseEvent) => {
      const pct = Math.min(68, Math.max(30, (e.clientX / window.innerWidth) * 100));
      setLeftWidthPct(Math.round(pct * 10) / 10);
    };
    const onUp = () => {
      setDraggingSplit(false);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [draggingSplit]);

  const activePassage = passages.find((p) => p.id === activePassageId) || passages[0] || null;

  const currentSession: SessionRecord =
    (activePassage && sessions.find((s) => s.passageId === activePassage.id)) ||
    createEmptySession(activePassage?.id || 'empty');

  const updateCurrentSession = (updater: (prev: SessionRecord) => SessionRecord) => {
    if (!activePassage) return;
    const nextSession = updater(currentSession);
    setSessions((prev) => {
      const idx = prev.findIndex((s) => s.passageId === activePassage.id);
      if (idx === -1) return [nextSession, ...prev];
      const copy = [...prev];
      copy[idx] = nextSession;
      return copy;
    });

    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      api.saveSession(nextSession).catch(console.error);
    }, 380);
  };

  const handleUpdateConfig = async (partial: Partial<AppConfig>) => {
    const saved = await api.saveConfig(partial);
    setConfig(saved);
  };

  const handleAddMark = (
    paraIndex: number,
    text: string,
    markType: 'fact' | 'turn' | 'word'
  ) => {
    updateCurrentSession((prev) => {
      const newMark = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        paraIndex,
        text,
        markType,
        createdAt: new Date().toISOString(),
      };
      const nextProbes =
        markType === 'word' && !prev.step5Probes.some((p) => p.word === text)
          ? [
              ...prev.step5Probes,
              {
                id: `probe-${Date.now()}`,
                word: text,
                paraIndex,
                lens: 'swap-compare' as const,
                note: '',
              },
            ]
          : prev.step5Probes;

      return {
        ...prev,
        marks: [...prev.marks, newMark],
        step5Probes: nextProbes,
      };
    });
  };

  const handleRemoveMark = (markId: string) => {
    updateCurrentSession((prev) => ({
      ...prev,
      marks: prev.marks.filter((m) => m.id !== markId),
    }));
  };

  const handlePickParagraphEvidence = (paraIndex: number, quote: string) => {
    if (!pickingEvidenceWord) return;
    const targetWord = pickingEvidenceWord;
    updateCurrentSession((prev) => ({
      ...prev,
      step4SelectedEmotions: prev.step4SelectedEmotions.map((item) =>
        item.word === targetWord
          ? { ...item, evidenceParaIndex: paraIndex, evidenceQuote: quote }
          : item
      ),
    }));
    setPickingEvidenceWord(null);
  };

  const triggerHighlightParas = (indices: number[]) => {
    setHighlightedParas([]);
    window.setTimeout(() => setHighlightedParas(indices), 20);
  };

  if (loading) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#F3E5C8', background: '#1B130E' }}>
        正在点亮冥想盆阅读精炼台……
      </div>
    );
  }

  if (loadError || !config) {
    return (
      <div style={{ padding: 40, color: '#FCA5A5', background: '#1B130E', height: '100vh' }}>
        <h2>本地数据服务连接异常</h2>
        <p>{loadError || '未能读取初始化配置，请确认后端服务已启动。'}</p>
      </div>
    );
  }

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
          handleUpdateConfig({ defaultScaffoldLevel: lv });
        }}
        fontSize={config.readingFontSize}
        onChangeFontSize={(sz) => handleUpdateConfig({ readingFontSize: sz })}
        themes={themes}
        activeThemeId={activeTheme?.id || ''}
        onSelectTheme={(id) => handleUpdateConfig({ activeThemeId: id })}
        onOpenLibrary={() => setActiveModal('library')}
        onOpenThemeStudio={() => setActiveModal('theme')}
        onOpenAnalytics={() => setActiveModal('analytics')}
        onOpenSettings={() => setActiveModal('settings')}
      />

      {activePassage ? (
        <main className="split-main">
          <div style={{ width: `${leftWidthPct}%`, height: '100%', flexShrink: 0 }}>
            <LeftReader
              passage={activePassage}
              marks={currentSession.marks}
              highlightedParaIndices={highlightedParas}
              pickingEvidenceForWord={pickingEvidenceWord}
              onCancelPickEvidence={() => setPickingEvidenceWord(null)}
              onPickParagraphEvidence={handlePickParagraphEvidence}
              onAddMark={handleAddMark}
              onRemoveMark={handleRemoveMark}
            />
          </div>

          <div
            className={`split-resizer ${draggingSplit ? 'dragging' : ''}`}
            onMouseDown={() => setDraggingSplit(true)}
            title="左右拖拽调节分屏比例"
          />

          <RightWorkspace
            passage={activePassage}
            archetypes={archetypes}
            emotions={emotions}
            session={currentSession}
            viewMode={viewMode}
            scaffoldLevel={scaffoldLevel}
            pickingEvidenceForWord={pickingEvidenceWord}
            onStartPickEvidence={(w) =>
              setPickingEvidenceWord((cur) => (cur === w ? null : w))
            }
            onHighlightParas={triggerHighlightParas}
            onUpdateSession={updateCurrentSession}
          />
        </main>
      ) : (
        <div style={{ padding: 40, textAlign: 'center', color: '#F3E5C8' }}>
          题库暂无篇目，请点击左上角「题库书架」导入新篇目。
        </div>
      )}

      {activeModal === 'library' && (
        <LibraryModal
          passages={passages}
          sessions={sessions}
          activePassageId={activePassage?.id || ''}
          onSelectPassage={(id) => {
            setActivePassageId(id);
            setHighlightedParas([]);
            setPickingEvidenceWord(null);
          }}
          onPassageAdded={(pack) => setPassages((prev) => [pack, ...prev])}
          onPassageDeleted={(id) => {
            setPassages((prev) => {
              const next = prev.filter((p) => p.id !== id);
              if (activePassageId === id && next.length > 0) {
                setActivePassageId(next[0].id);
              }
              return next;
            });
          }}
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'analytics' && (
        <AnalyticsModal
          passages={passages}
          sessions={sessions}
          archetypes={archetypes}
          emotions={emotions}
          onJumpToPassage={(id) => setActivePassageId(id)}
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'theme' && activeTheme && (
        <ThemeStudioModal
          themes={themes}
          activeTheme={activeTheme}
          onThemeSaved={(saved) => {
            setThemes((prev) => {
              const exists = prev.some((t) => t.id === saved.id);
              return exists ? prev.map((t) => (t.id === saved.id ? saved : t)) : [...prev, saved];
            });
            handleUpdateConfig({ activeThemeId: saved.id });
          }}
          onThemeDeleted={(deletedId) => {
            setThemes((prev) => prev.filter((t) => t.id !== deletedId));
            handleUpdateConfig({ activeThemeId: 'hogwarts-parchment' });
          }}
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'settings' && (
        <SettingsModal
          config={config}
          onSaveConfig={handleUpdateConfig}
          onClose={() => setActiveModal('none')}
        />
      )}
    </div>
  );
};
