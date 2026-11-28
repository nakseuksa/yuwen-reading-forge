import React, { useEffect, useState } from 'react';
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

function renderGenreBadge(light: GenreLight, label: string) {
  const map: Record<GenreLight, { dot: string; prefix: string }> = {
    'green-prose': { dot: '🟢', prefix: '绿灯' },
    'green-poetry': { dot: '🟢', prefix: '绿灯' },
    'yellow-classical': { dot: '🟡', prefix: '黄灯先译' },
    'red-nonliterary': { dot: '🔴', prefix: '红灯禁共情' },
  };
  const info = map[light] ?? map['green-prose'];
  return (
    <span className={`genre-badge genre-${light}`}>
      <span>{info.dot}</span>
      <span>{info.prefix} · {label}</span>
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

  useEffect(() => {
    if (!timerRunning) return;
    const handle = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(handle);
  }, [timerRunning]);

  // Stop the interval when time is up.
  useEffect(() => {
    if (secondsLeft === 0 && timerRunning) setTimerRunning(false);
  }, [secondsLeft, timerRunning]);

  // Pause the exam timer when leaving L3 (it is only visible in L3).
  useEffect(() => {
    if (scaffoldLevel !== 'L3') setTimerRunning(false);
  }, [scaffoldLevel]);

  const toggleTimer = () => {
    if (!timerRunning && secondsLeft === 0) setSecondsLeft(TIMER_SECONDS);
    setTimerRunning((r) => !r);
  };

  const timeUp = secondsLeft === 0;
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <header className="topbar">
      {/* Left: Library & Current Passage */}
      <div className="topbar-group">
        <button className="brand-btn" onClick={onOpenLibrary} title="打开题库书架或导入新篇目">
          <BookOpen size={15} />
          <span>题库书架 ({passageCount})</span>
        </button>

        {passage && (
          <div className="passage-header-meta">
            <span className="passage-title-top" title={passage.title}>
              《{passage.title}》
            </span>
            {renderGenreBadge(passage.genreLight, passage.genreLabel)}
          </div>
        )}
      </div>

      {/* Center: View Mode & Scaffold Level */}
      <div className="topbar-group">
        <div className="seg-group" title="切换亲子实战防剧透视图与家长备课导学底稿">
          <button
            className={`seg-btn ${viewMode === 'challenge' ? 'active' : ''}`}
            onClick={() => onChangeViewMode('challenge')}
          >
            <Compass size={13} />
            <span>闯关无剧透</span>
          </button>
          <button
            className={`seg-btn ${viewMode === 'guide' ? 'active-gold' : ''}`}
            onClick={() => onChangeViewMode('guide')}
          >
            <Eye size={13} />
            <span>家长导学视图</span>
          </button>
        </div>

        <div className="seg-group" title="6→9年级三阶动态搭脱拐档位">
          <button
            className={`seg-btn ${scaffoldLevel === 'L1' ? 'active' : ''}`}
            onClick={() => onChangeScaffoldLevel('L1')}
          >
            L1 开卷搭拐
          </button>
          <button
            className={`seg-btn ${scaffoldLevel === 'L2' ? 'active' : ''}`}
            onClick={() => onChangeScaffoldLevel('L2')}
          >
            L2 盲想半脱
          </button>
          <button
            className={`seg-btn ${scaffoldLevel === 'L3' ? 'active' : ''}`}
            onClick={() => onChangeScaffoldLevel('L3')}
          >
            L3 考场速记
          </button>
        </div>

        {scaffoldLevel === 'L3' && (
          <div className="seg-group" style={{ alignItems: 'center', padding: '2px 7px', gap: 5 }}>
            <Timer size={13} />
            <span
              style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 700, color: timeUp ? '#F87171' : undefined }}
              className={timeUp ? 'timer-up' : undefined}
            >
              {timeUp ? '时间到！' : `${mm}:${ss}`}
            </span>
            <button
              className="seg-btn"
              style={{ padding: '2px 5px' }}
              onClick={toggleTimer}
              title={timerRunning ? '暂停计时' : timeUp ? '重新开始15分钟限时' : '开始15分钟限时'}
            >
              {timerRunning ? <Pause size={11} /> : <Play size={11} />}
            </button>
            <button
              className="seg-btn"
              style={{ padding: '2px 5px' }}
              onClick={() => {
                setTimerRunning(false);
                setSecondsLeft(TIMER_SECONDS);
              }}
              title="重置15分钟计时"
            >
              <RotateCcw size={11} />
            </button>
          </div>
        )}
      </div>

      {/* Right: Font Size, Theme Selector, Analytics, Settings */}
      <div className="topbar-group">
        <div className="seg-group" title="调节左屏阅读字号">
          <button
            className="seg-btn"
            onClick={() => onChangeFontSize(Math.max(15, fontSize - 1))}
          >
            A-
          </button>
          <button
            className="seg-btn"
            onClick={() => onChangeFontSize(Math.min(26, fontSize + 1))}
          >
            A+
          </button>
        </div>

        <select
          className="theme-select"
          value={activeThemeId}
          onChange={(e) => onSelectTheme(e.target.value)}
          title="切换界面主题皮肤"
        >
          {themes.map((t) => (
            <option key={t.id} value={t.id}>
              ✨ {t.name}
            </option>
          ))}
        </select>

        <button className="icon-top-btn" onClick={onOpenThemeStudio} title="自定义与新建主题皮肤">
          <Palette size={14} />
          <span>主题工坊</span>
        </button>

        <button className="icon-top-btn" onClick={onOpenAnalytics} title="查看五步短板统计与母题图鉴">
          <BarChart3 size={14} />
          <span>档案库</span>
        </button>

        <button className="icon-top-btn" onClick={onOpenSettings} title="配置可选的在线大模型接口">
          <Settings size={14} />
        </button>
      </div>
    </header>
  );
};
