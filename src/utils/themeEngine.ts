import type { ThemeConfig } from '../types';

export function applyThemeToDom(theme: ThemeConfig, readingFontSize: number) {
  const root = document.documentElement;
  root.style.setProperty('--font-reading', theme.fonts.reading);
  root.style.setProperty('--font-ui', theme.fonts.ui);
  root.style.setProperty('--font-heading', theme.fonts.heading);
  root.style.setProperty('--reading-font-size', `${readingFontSize}px`);

  root.style.setProperty('--bg-app', theme.colors.appBg);
  root.style.setProperty('--bg-topbar', theme.colors.topBarBg);
  root.style.setProperty('--text-topbar', theme.colors.topBarText);
  root.style.setProperty('--bg-left-paper', theme.colors.leftPaperBg);
  root.style.setProperty('--text-left-paper', theme.colors.leftPaperText);
  root.style.setProperty('--bg-right-panel', theme.colors.rightPanelBg);
  root.style.setProperty('--bg-card', theme.colors.cardBg);
  root.style.setProperty('--border-card', theme.colors.cardBorder);
  root.style.setProperty('--text-primary', theme.colors.textPrimary);
  root.style.setProperty('--text-muted', theme.colors.textMuted);
  root.style.setProperty('--accent-primary', theme.colors.accentPrimary);
  root.style.setProperty('--accent-gold', theme.colors.accentGold);
  root.style.setProperty('--mark-fact', theme.colors.markFact);
  root.style.setProperty('--mark-turn', theme.colors.markTurn);
  root.style.setProperty('--mark-word', theme.colors.markWord);

  root.dataset.vignette = theme.decorations.paperVignette ? 'true' : 'false';
  root.dataset.cornerStyle = theme.decorations.cornerStyle;
  root.dataset.badgeStyle = theme.decorations.stepBadgeStyle;
}
