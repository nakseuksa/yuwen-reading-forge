import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Compass,
  Eye,
  BarChart3,
  Palette,
  Settings,
  Timer,
  Play,
  Pause,
  RotateCcw,
} from 'lucide-react';
import type { GenreLight, PassagePack, ScaffoldLevel, ThemeConfig, ViewMode } from '../types';

const TIMER_SECONDS = 15 * 60;

interface TopBarProps {
  passage: PassagePack | null;
  passageCount: number;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  scaffoldLevel: ScaffoldLevel;
  onChangeScaffoldLevel: (level: ScaffoldLevel) => void;
  fontSize: number;
  onChangeFontSize: (next: number) => void;
  themes: ThemeConfig[];
  activeThemeId: string;
  onSelectTheme: (id: string) => void;
  onOpenLibrary: () => void;
  onOpenThemeStudio: () => void;
  onOpenAnalytics: () => void;
  onOpenSettings: () => void;
}

function renderGenreIndicator(light: GenreLight, label: string) {
  const prefixMap: Record<GenreLight, string> = {
    'green-prose': '文学绿灯',
    'green-poetry': '诗词绿灯',
    'yellow-classical': '黄灯先译',
    'red-nonliterary': '红灯禁共情',
  };
  const prefix = prefixMap[light] ?? prefixMap['green-prose'];
  return (
    <span className={`genre-indicator genre-${light}`} title={`${prefix} · ${label}`}>
      <span className="genre-dot" aria-hidden="true" />
      <span>
        {prefix} · {label}
      </span>
    </span>
  );
}

export const TopBar: React.FC<TopBarProps> = ({
  passage,
  passageCount,
  viewMode,
  onChangeViewMode,
  scaffoldLevel,
  onChangeScaffoldLevel,
  fontSize,
  onChangeFontSize,
  themes,
  activeThemeId,
  onSelectTheme,
  onOpenLibrary,
  onOpenThemeStudio,
  onOpenAnalytics,
  onOpenSettings,
}) => {
  const [secondsLeft, setSecondsLeft] = useState(TIMER_SECONDS);
  const [timerRunning, setTimerRunning] = useState(false);
  const deadlineRef = useRef<number | null>(null);

  useEffect(() => {
    if (!timerRunning) {
      deadlineRef.current = null;
      return;
    }
    if (deadlineRef.current === null) {
      deadlineRef.current = Date.now() + secondsLeft * 1000;
    }
    const syncRemaining = () => {
      if (deadlineRef.current === null) return;
      const next = Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000));
      setSecondsLeft(next);
      if (next === 0) {
        deadlineRef.current = null;
        setTimerRunning(false);
      }
    };
    const handle = window.setInterval(syncRemaining, 250);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncRemaining();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(handle);
      document.removeEventListener('visibilitychange', onVis);
    };
    // Intentionally start/re-anchor deadline only when timerRunning toggles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerRunning]);

  useEffect(() => {
    if (scaffoldLevel !== 'L3') {
      deadlineRef.current = null;
      setTimerRunning(false);
    }
  }, [scaffoldLevel]);

  const toggleTimer = () => {
    if (!timerRunning) {
      const startSeconds = secondsLeft === 0 ? TIMER_SECONDS : secondsLeft;
      if (secondsLeft === 0) setSecondsLeft(TIMER_SECONDS);
      deadlineRef.current = Date.now() + startSeconds * 1000;
      setTimerRunning(true);
    } else {
      if (deadlineRef.current !== null) {
        setSecondsLeft(Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000)));
      }
      deadlineRef.current = null;
      setTimerRunning(false);
    }
  };

  const timeUp = secondsLeft === 0;
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <header className="topbar">
      {/* Left: Brand Masthead, Library Trigger & Active Passage */}
      <div className="topbar-section topbar-left">
        <div className="brand-masthead" aria-label="冥想盆书院">
          <span className="brand-mark-seal" aria-hidden="true">
            冥
          </span>
          <span className="brand-wordmark">冥想盆书院</span>
        </div>

        <button
          type="button"
          className="library-trigger-btn"
          onClick={onOpenLibrary}
          title="打开题库书架或导入新篇目"
        >
          <BookOpen size={15} aria-hidden="true" />
          <span className="tnum">题库书架 ({passageCount})</span>
        </button>

        {passage && (
          <div className="passage-crumb">
            <span className="passage-title-top" title={passage.title}>
              《{passage.title}》
            </span>
            {renderGenreIndicator(passage.genreLight, passage.genreLabel)}
          </div>
        )}
      </div>

      {/* Center: View Mode & Scaffold Level Segmented Controls */}
      <div className="topbar-section topbar-center">
        <div
          className="seg-group"
          role="group"
          aria-label="视图模式"
          title="切换亲子实战防剧透视图与家长备课导学底稿"
        >
          <button
            type="button"
            className={`seg-btn ${viewMode === 'challenge' ? 'active' : ''}`}
            aria-pressed={viewMode === 'challenge'}
            onClick={() => onChangeViewMode('challenge')}
          >
            <Compass size={14} aria-hidden="true" />
            <span>闯关无剧透</span>
          </button>
          <button
            type="button"
            className={`seg-btn ${viewMode === 'guide' ? 'active-gold' : ''}`}
            aria-pressed={viewMode === 'guide'}
            onClick={() => onChangeViewMode('guide')}
          >
            <Eye size={14} aria-hidden="true" />
            <span>家长导学视图</span>
          </button>
        </div>

        <div
          className="seg-group"
          role="group"
          aria-label="年级搭脱拐档位"
          title="6到9年级三阶动态搭脱拐档位"
        >
          <button
            type="button"
            className={`seg-btn ${scaffoldLevel === 'L1' ? 'active' : ''}`}
            aria-pressed={scaffoldLevel === 'L1'}
            onClick={() => onChangeScaffoldLevel('L1')}
          >
            L1 开卷搭拐
          </button>
          <button
            type="button"
            className={`seg-btn ${scaffoldLevel === 'L2' ? 'active' : ''}`}
            aria-pressed={scaffoldLevel === 'L2'}
            onClick={() => onChangeScaffoldLevel('L2')}
          >
            L2 盲想半脱
          </button>
          <button
            type="button"
            className={`seg-btn ${scaffoldLevel === 'L3' ? 'active' : ''}`}
            aria-pressed={scaffoldLevel === 'L3'}
            onClick={() => onChangeScaffoldLevel('L3')}
          >
            L3 考场速记
          </button>
        </div>

        {scaffoldLevel === 'L3' && (
          <div className="timer-strip" aria-label="考场限时计时器">
            <Timer size={14} aria-hidden="true" />
            <span className={`timer-readout ${timeUp ? 'is-up' : ''}`}>
              {timeUp ? '时间到' : `${mm}:${ss}`}
            </span>
            <button
              type="button"
              className="timer-icon-btn"
              onClick={toggleTimer}
              aria-label={timerRunning ? '暂停计时' : timeUp ? '重新开始15分钟限时' : '开始15分钟限时'}
              title={timerRunning ? '暂停计时' : timeUp ? '重新开始15分钟限时' : '开始15分钟限时'}
            >
              {timerRunning ? <Pause size={13} /> : <Play size={13} />}
            </button>
            <button
              type="button"
              className="timer-icon-btn"
              onClick={() => {
                deadlineRef.current = null;
                setTimerRunning(false);
                setSecondsLeft(TIMER_SECONDS);
              }}
              aria-label="重置15分钟计时"
              title="重置15分钟计时"
            >
              <RotateCcw size={13} />
            </button>
          </div>
        )}
      </div>

      {/* Right: Typography Stepper, Theme, Analytics, Settings */}
      <div className="topbar-section topbar-right">
        <div className="font-stepper" role="group" aria-label="阅读字号调节" title="调节左屏阅读字号">
          <button
            type="button"
            className="seg-btn"
            onClick={() => onChangeFontSize(Math.max(15, fontSize - 1))}
            aria-label="减小阅读字号"
          >
            A-
          </button>
          <span className="font-size-val">{fontSize}</span>
          <button
            type="button"
            className="seg-btn"
            onClick={() => onChangeFontSize(Math.min(26, fontSize + 1))}
            aria-label="增大阅读字号"
          >
            A+
          </button>
        </div>

        <select
          className="theme-select"
          value={activeThemeId}
          onChange={(e) => onSelectTheme(e.target.value)}
          aria-label="切换界面主题皮肤"
          title="切换界面主题皮肤"
        >
          {themes.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name.split('（')[0]}
            </option>
          ))}
        </select>

        <button
          type="button"
          className="icon-top-btn"
          onClick={onOpenThemeStudio}
          title="自定义与新建主题皮肤"
        >
          <Palette size={15} aria-hidden="true" />
          <span className="btn-label-hide-lg">主题工坊</span>
        </button>

        <button
          type="button"
          className="icon-top-btn"
          onClick={onOpenAnalytics}
          title="查看五步短板统计与母题图鉴"
        >
          <BarChart3 size={15} aria-hidden="true" />
          <span className="btn-label-hide-lg">档案库</span>
        </button>

        <button
          type="button"
          className="icon-top-btn"
          onClick={onOpenSettings}
          aria-label="模型接口设置"
          title="配置可选的在线大模型接口"
        >
          <Settings size={15} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
};
