import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Highlighter, Crosshair } from 'lucide-react';
import type {
  ParagraphAnnotation,
  PassagePack,
  TextAnnotationMark,
} from '../types';
import { safeSliceUtf16 } from '../utils/schema';

interface LeftReaderProps {
  passage: PassagePack;
  marks: TextAnnotationMark[];
  highlightedParaIndices: number[];
  pickingEvidenceLabel: string | null;
  onCancelPickEvidence: () => void;
  onPickParagraphEvidence: (paraIndex: number, paraText: string) => void;
  onAddMark: (
    paraIndex: number,
    text: string,
    markType: TextAnnotationMark['markType'],
    startOffset?: number
  ) => void;
  onRemoveMark: (markId: string) => void;
  onNotice?: (message: string) => void;
}

interface SelectionState {
  paraIndex: number;
  text: string;
  startOffset: number;
  x: number;
  y: number;
}

const MAX_MARK_LENGTH = 80;
/** DOM text that is rendered inside a paragraph but is NOT part of the original passage text. */
const NON_SOURCE_SELECTOR = '.note-tooltip, .para-index-tag';

/**
 * Maps a DOM boundary point inside `.para-text` to a char offset in the raw paragraph text.
 * Works because the rich renderer emits the raw text in order, and all decorative text
 * (index tag, annotation tooltip) is skipped; mark glyphs are CSS pseudo-elements.
 */
function rawOffsetOf(root: HTMLElement, container: Node, offset: number): number {
  const boundary = document.createRange();
  boundary.setStart(container, offset);
  boundary.collapse(true);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let acc = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const excluded = node.parentElement?.closest(NON_SOURCE_SELECTOR) != null;
    const len = (node as Text).length;
    if (node === container) return excluded ? acc : acc + offset;
    if (boundary.comparePoint(node, len) <= 0) {
      if (!excluded) acc += len;
      continue;
    }
    return acc;
  }
  return acc;
}

function locateSelection(
  textEl: HTMLElement,
  range: Range,
  rawText: string
): { text: string; startOffset: number } | null {
  const start = rawOffsetOf(textEl, range.startContainer, range.startOffset);
  const end = rawOffsetOf(textEl, range.endContainer, range.endOffset);
  if (end <= start) return null;
  const slice = rawText.slice(start, end);
  const text = slice.trim();
  if (!text) return null;
  const startOffset = start + (slice.length - slice.trimStart().length);
  return rawText.startsWith(text, startOffset) ? { text, startOffset } : null;
}

type MarkKind = TextAnnotationMark['markType'];
interface ResolvedMark {
  start: number;
  end: number;
  kind: MarkKind;
}
interface ResolvedAnnotation {
  start: number;
  end: number;
  word: string;
  note: string;
}

const MARK_ORDER: readonly MarkKind[] = ['fact', 'turn', 'word'];

/** Resolves dictionary annotations without overlapping each other (user marks are never dropped). */
function resolveNonOverlappingAnnotations(
  text: string,
  annotations: ParagraphAnnotation[] | undefined
): ResolvedAnnotation[] {
  const candidates: ResolvedAnnotation[] = [];
  for (const a of annotations || []) {
    const w = a.word.trim();
    if (!w) continue;
    let from = 0;
    let idx: number;
    while ((idx = text.indexOf(w, from)) !== -1) {
      candidates.push({ start: idx, end: idx + w.length, word: w, note: a.note });
      from = idx + w.length;
    }
  }
  candidates.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const accepted: ResolvedAnnotation[] = [];
  for (const c of candidates) {
    if (!accepted.some((x) => c.start < x.end && x.start < c.end)) accepted.push(c);
  }
  return accepted.sort((a, b) => a.start - b.start);
}

/**
 * Atomic span sweeping: preserves all overlapping/nested user marks while emitting
 * start-only classes for pseudo-element glyphs (△/★) and single-tooltip annotations.
 */
function renderRichParagraphText(
  text: string,
  annotations: ParagraphAnnotation[] | undefined,
  paraMarks: TextAnnotationMark[]
): React.ReactNode {
  const resolvedMarks: ResolvedMark[] = [];
  for (const m of paraMarks) {
    const t = m.text;
    if (!t) continue;
    const start =
      m.startOffset !== undefined && text.startsWith(t, m.startOffset)
        ? m.startOffset
        : text.indexOf(t); // legacy marks without offset: first occurrence only
    if (start < 0) continue;
    resolvedMarks.push({ start, end: start + t.length, kind: m.markType });
  }

  const resolvedAnns = resolveNonOverlappingAnnotations(text, annotations);
  if (resolvedMarks.length === 0 && resolvedAnns.length === 0) return text;

  const pointSet = new Set<number>([0, text.length]);
  for (const m of resolvedMarks) {
    pointSet.add(m.start);
    pointSet.add(m.end);
  }
  for (const a of resolvedAnns) {
    pointSet.add(a.start);
    pointSet.add(a.end);
  }
  const points = [...pointSet].sort((a, b) => a - b);

  const nodes: React.ReactNode[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    if (start >= end) continue;

    const part = text.slice(start, end);
    const activeAnn = resolvedAnns.find((a) => a.start <= start && a.end >= end);
    let inner: React.ReactNode = part;
    if (activeAnn) {
      inner =
        activeAnn.start === start ? (
          <span className="annotated-word">
            {part}
            <span className="note-tooltip">
              <strong>{activeAnn.word}</strong>：{activeAnn.note}
            </span>
          </span>
        ) : (
          <span className="annotated-word-cont">{part}</span>
        );
    }

    const activeMarks = resolvedMarks.filter((m) => m.start <= start && m.end >= end);
    for (let k = MARK_ORDER.length - 1; k >= 0; k--) {
      const kind = MARK_ORDER[k];
      const ofKind = activeMarks.filter((m) => m.kind === kind);
      if (ofKind.length === 0) continue;
      const cls =
        kind === 'fact' || ofKind.some((m) => m.start === start)
          ? `inline-mark-${kind}`
          : `inline-mark-${kind}-cont`;
      inner = <span className={cls}>{inner}</span>;
    }

    nodes.push(
      typeof inner === 'string'
        ? inner
        : React.cloneElement(inner as React.ReactElement, { key: `seg-${start}-${end}` })
    );
  }
  return nodes;
}

export const LeftReader: React.FC<LeftReaderProps> = ({
  passage,
  marks,
  highlightedParaIndices,
  pickingEvidenceLabel,
  onCancelPickEvidence,
  onPickParagraphEvidence,
  onAddMark,
  onRemoveMark,
  onNotice,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const paraRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [selection, setSelection] = useState<SelectionState | null>(null);

  // Smooth scroll when Right Pane triggers paragraph highlight
  useEffect(() => {
    if (highlightedParaIndices.length > 0) {
      const firstIdx = highlightedParaIndices[0];
      const el = paraRefs.current[firstIdx];
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [highlightedParaIndices]);

  // Clear floating selection bar on scroll
  useEffect(() => {
    const clearSel = () => setSelection(null);
    const paneEl = containerRef.current;
    paneEl?.addEventListener('scroll', clearSel);
    return () => paneEl?.removeEventListener('scroll', clearSel);
  }, []);

  // Drop a stale floating bar when switching passage
  useEffect(() => {
    setSelection(null);
  }, [passage.id]);

  /** Returns the selection inside this paragraph's text, or null (with an optional notice). */
  const readParagraphSelection = useCallback(
    (
      blockEl: HTMLElement,
      rawText: string,
      silent: boolean
    ): { text: string; startOffset: number; rect: DOMRect } | null => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
      const range = sel.getRangeAt(0);
      const textEl = blockEl.querySelector<HTMLElement>('.para-text');
      if (!textEl) return null;
      if (!textEl.contains(range.startContainer) || !textEl.contains(range.endContainer)) {
        if (!silent && sel.toString().trim()) onNotice?.('请在同一段落内划选词句（暂不支持跨段标记）');
        return null;
      }
      const located = locateSelection(textEl, range, rawText);
      if (!located) return null;
      return { ...located, rect: range.getBoundingClientRect() };
    },
    [onNotice]
  );

  const openSelectionToolbar = useCallback(
    (blockEl: HTMLElement, paraIndex: number, rawText: string, silent: boolean) => {
      if (pickingEvidenceLabel) return;
      const picked = readParagraphSelection(blockEl, rawText, silent);
      if (!picked) {
        setSelection(null);
        return;
      }
      if (picked.text.length > MAX_MARK_LENGTH) {
        if (!silent) onNotice?.(`划选内容过长（上限 ${MAX_MARK_LENGTH} 字），请缩短后再标记`);
        setSelection(null);
        return;
      }
      const rawX = picked.rect.left + picked.rect.width / 2;
      const vw = window.innerWidth || 800;
      const margin = Math.min(180, Math.floor(vw / 2) - 8);
      const clampedX = margin > 0 ? Math.max(margin, Math.min(vw - margin, rawX)) : vw / 2;
      setSelection({
        paraIndex,
        text: picked.text,
        startOffset: picked.startOffset,
        x: clampedX,
        y: Math.max(72, picked.rect.top),
      });
    },
    [onNotice, pickingEvidenceLabel, readParagraphSelection]
  );

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>, paraIndex: number, rawText: string) => {
    openSelectionToolbar(e.currentTarget, paraIndex, rawText, false);
  };

  // Support touch long-press selection (iOS/Android) and keyboard selection (Shift+Arrows)
  // via debounced document selectionchange.
  useEffect(() => {
    if (pickingEvidenceLabel) return;
    let timer: number | null = null;
    const onSelectionChange = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
          setSelection(null);
          return;
        }
        const range = sel.getRangeAt(0);
        for (const para of passage.paragraphs) {
          const blockEl = paraRefs.current[para.index];
          if (!blockEl) continue;
          const textEl = blockEl.querySelector<HTMLElement>('.para-text');
          if (textEl && textEl.contains(range.startContainer) && textEl.contains(range.endContainer)) {
            openSelectionToolbar(blockEl, para.index, para.text, true);
            return;
          }
        }
        setSelection(null);
      }, 140);
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [openSelectionToolbar, passage.paragraphs, pickingEvidenceLabel]);

  const triggerMark = (type: TextAnnotationMark['markType']) => {
    if (!selection) return;
    onAddMark(selection.paraIndex, selection.text, type, selection.startOffset);
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  };

  const isPoetry = passage.genreLight === 'green-poetry';
  const isRedNonLiterary = passage.genreLight === 'red-nonliterary';

  return (
    <article
      ref={containerRef}
      className={`left-pane ${isPoetry ? 'poetry-mode' : ''}`}
      aria-label="原文精读区"
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement).closest('.selection-floating-bar')) {
          setSelection(null);
        }
      }}
    >
      {/* Floating 3-button ink toolbar when text is selected */}
      {selection && (
        <div
          className="selection-floating-bar"
          role="toolbar"
          aria-label="划词批注工具栏"
          style={{ left: selection.x, top: selection.y }}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button type="button" className="sel-action-btn fact" onClick={() => triggerMark('fact')}>
            标事实动作
          </button>
          <button type="button" className="sel-action-btn turn" onClick={() => triggerMark('turn')}>
            △ 标转折拐点
          </button>
          {!isRedNonLiterary && (
            <button type="button" className="sel-action-btn word" onClick={() => triggerMark('word')}>
              ★ 送第5步抠词
            </button>
          )}
        </div>
      )}

      {/* Evidence Binding Banner */}
      {pickingEvidenceLabel && (
        <div className="evidence-pick-banner" role="status">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Crosshair size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>
              正在为锚点卡 <strong>「{pickingEvidenceLabel}」</strong> 绑定原文铁证：直接点击下方段落（也可先划选一句再点段落）
            </span>
          </span>
          <button
            type="button"
            className="evidence-cancel-btn"
            onClick={onCancelPickEvidence}
          >
            取消绑定
          </button>
        </div>
      )}

      {/* Minimal Editorial Annotation Key */}
      <div className="reader-legend-bar">
        <span className="reader-legend-lead">
          <Highlighter size={14} aria-hidden="true" />
          <span>划选正文词句即可批注</span>
        </span>
        <div className="reader-legend-keys">
          <span className="legend-swatch legend-swatch-fact">
            <span className="swatch-glyph">画线</span> 事实动作
          </span>
          <span className="legend-swatch legend-swatch-turn">
            <span className="swatch-glyph">△</span> 转折拐点
          </span>
          {!isRedNonLiterary && (
            <span className="legend-swatch legend-swatch-word">
              <span className="swatch-glyph">★</span> 送第5步抠词
            </span>
          )}
        </div>
      </div>

      {/* Yellow Light Classical Glossary Pre-Check */}
      {passage.genreLight === 'yellow-classical' && passage.parentGuide.classicalGlossary && (
        <div className="classical-glossary-strip">
          <div className="classical-glossary-title">
            文言文黄灯门禁：先核对重点实虚词直译，再进入情感赏析
          </div>
          <div className="classical-glossary-list">
            {passage.parentGuide.classicalGlossary.map((g, i) => (
              <span key={i}>
                <strong>{g.word}</strong>：{g.meaning}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Editorial Chapter Header */}
      <header className="reader-header">
        <h1 className="reader-title">{passage.title}</h1>
        <div className="reader-byline">
          {passage.dynastyOrPeriod ? `〔${passage.dynastyOrPeriod}〕` : ''}
          {passage.author || '佚名'} · {passage.gradeLevel} · {passage.genreLabel}
        </div>
      </header>

      {/* Paragraphs / Poetry Lines with Clean Margin Gutter */}
      {passage.paragraphs.map((para) => {
        const paraMarks = marks.filter((m) => m.paraIndex === para.index);
        const isHighlighted = highlightedParaIndices.includes(para.index);

        return (
          <div
            key={para.index}
            ref={(el) => {
              paraRefs.current[para.index] = el;
            }}
            className={`para-block ${isHighlighted ? 'highlighted' : ''} ${
              pickingEvidenceLabel ? 'pickable' : ''
            }`}
            onMouseUp={(e) => handleMouseUp(e, para.index, para.text)}
            onClick={(e) => {
              if (!pickingEvidenceLabel) return;
              const picked = readParagraphSelection(e.currentTarget, para.text, true);
              const quote =
                picked && picked.text.length <= 200
                  ? picked.text
                  : safeSliceUtf16(para.text, 42) + (para.text.length > 42 ? '……' : '');
              window.getSelection()?.removeAllRanges();
              onPickParagraphEvidence(para.index, quote);
            }}
          >
            <span className="para-index-tag" aria-hidden="true">
              {isPoetry ? `第${para.index}联` : `第${para.index}段`}
            </span>

            <div className="para-body-col">
              <p className="para-text">
                {renderRichParagraphText(para.text, para.annotations, paraMarks)}
              </p>

              {paraMarks.length > 0 && (
                <div className="para-marks-row">
                  {paraMarks.map((m) => (
                    <span key={m.id} className={`mark-chip ${m.markType}`}>
                      <span>
                        {m.markType === 'fact' && '事实 · '}
                        {m.markType === 'turn' && '△ '}
                        {m.markType === 'word' && '★ '}
                        {m.text}
                      </span>
                      <button
                        type="button"
                        onMouseUp={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveMark(m.id);
                        }}
                        aria-label={`删除批注 ${m.text}`}
                        title="删除此标记"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </article>
  );
};
