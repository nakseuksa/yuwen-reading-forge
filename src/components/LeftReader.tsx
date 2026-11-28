import React, { useEffect, useRef, useState } from 'react';
import type {
  ParagraphAnnotation,
  PassagePack,
  TextAnnotationMark,
} from '../types';

interface LeftReaderProps {
  passage: PassagePack;
  marks: TextAnnotationMark[];
  highlightedParaIndices: number[];
  pickingEvidenceForWord: string | null;
  onCancelPickEvidence: () => void;
  onPickParagraphEvidence: (paraIndex: number, paraText: string) => void;
  onAddMark: (paraIndex: number, text: string, markType: 'fact' | 'turn' | 'word') => void;
  onRemoveMark: (markId: string) => void;
}

interface SelectionState {
  paraIndex: number;
  text: string;
  x: number;
  y: number;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderRichParagraphText(
  text: string,
  annotations: ParagraphAnnotation[] | undefined,
  paraMarks: TextAnnotationMark[]
): React.ReactNode {
  type TokenRule = {
    phrase: string;
    kind: 'annotation' | 'fact' | 'turn' | 'word';
    note?: string;
  };

  const rules: TokenRule[] = [];
  for (const m of paraMarks) {
    if (m.text.trim()) {
      rules.push({ phrase: m.text.trim(), kind: m.markType });
    }
  }
  for (const a of annotations || []) {
    if (a.word.trim() && !rules.some((r) => r.phrase === a.word.trim())) {
      rules.push({ phrase: a.word.trim(), kind: 'annotation', note: a.note });
    }
  }

  if (rules.length === 0) return text;

  // Sort longer phrases first so multi-char matches win cleanly
  rules.sort((a, b) => b.phrase.length - a.phrase.length);
  const pattern = new RegExp(`(${rules.map((r) => escapeRegExp(r.phrase)).join('|')})`, 'g');
  const parts = text.split(pattern);

  return parts.map((part, idx) => {
    const matched = rules.find((r) => r.phrase === part);
    if (!matched) return <React.Fragment key={idx}>{part}</React.Fragment>;

    if (matched.kind === 'annotation') {
      return (
        <span key={idx} className="annotated-word">
          {part}
          <span className="note-tooltip">
            <strong>{part}</strong>：{matched.note}
          </span>
        </span>
      );
    }

    if (matched.kind === 'turn') {
      return (
        <span key={idx} className="inline-mark-turn">
          △{part}
        </span>
      );
    }

    if (matched.kind === 'word') {
      return (
        <span key={idx} className="inline-mark-word">
          ★{part}
        </span>
      );
    }

    return (
      <span key={idx} className="inline-mark-fact">
        {part}
      </span>
    );
  });
}

export const LeftReader: React.FC<LeftReaderProps> = ({
  passage,
  marks,
  highlightedParaIndices,
  pickingEvidenceForWord,
  onCancelPickEvidence,
  onPickParagraphEvidence,
  onAddMark,
  onRemoveMark,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const paraRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [selection, setSelection] = useState<SelectionState | null>(null);

  // Smooth scroll when Right Pane triggers paragraph highlight
  useEffect(() => {
    if (highlightedParaIndices.length > 0) {
      const firstIdx = highlightedParaIndices[0];
      const el = paraRefs.current[firstIdx];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [highlightedParaIndices]);

  // Clear floating selection bar on scroll or outside click
  useEffect(() => {
    const clearSel = () => setSelection(null);
    const paneEl = containerRef.current;
    paneEl?.addEventListener('scroll', clearSel);
    return () => paneEl?.removeEventListener('scroll', clearSel);
  }, []);

  const handleMouseUp = (paraIndex: number) => {
    if (pickingEvidenceForWord) return;
    const sel = window.getSelection();
    const selectedText = sel?.toString().trim() || '';
    if (!selectedText || selectedText.length > 80) {
      setSelection(null);
      return;
    }
    const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
    if (!range) return;
    const rect = range.getBoundingClientRect();
    setSelection({
      paraIndex,
      text: selectedText,
      x: rect.left + rect.width / 2,
      y: Math.max(70, rect.top),
    });
  };

  const triggerMark = (type: 'fact' | 'turn' | 'word') => {
    if (!selection) return;
    onAddMark(selection.paraIndex, selection.text, type);
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  };

  const isPoetry = passage.genreLight === 'green-poetry';

  return (
    <div
      ref={containerRef}
      className={`left-pane ${isPoetry ? 'poetry-mode' : ''}`}
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest('.selection-floating-bar')) {
          setSelection(null);
        }
      }}
    >
      {/* Floating 3-button highlighter when text is selected */}
      {selection && (
        <div
          className="selection-floating-bar"
          style={{ left: selection.x, top: selection.y }}
        >
          <button className="sel-action-btn fact" onClick={() => triggerMark('fact')}>
            ── 标事实动作
          </button>
          <button className="sel-action-btn turn" onClick={() => triggerMark('turn')}>
            △ 标转折拐点
          </button>
          <button className="sel-action-btn word" onClick={() => triggerMark('word')}>
            ★ 送第5步抠词
          </button>
        </div>
      )}

      {/* Evidence Binding Banner */}
      {pickingEvidenceForWord && (
        <div className="evidence-pick-banner">
          <span>
            🎯 正在为情绪词 <strong>「{pickingEvidenceForWord}」</strong> 寻找铁证：请直接点击下方包含依据的段落（也可先划选一句再点段落）！
          </span>
          <button
            className="secondary-btn"
            style={{ padding: '3px 9px', fontSize: 12 }}
            onClick={onCancelPickEvidence}
          >
            取消绑定
          </button>
        </div>
      )}

      {/* Top Reading Guide Legend */}
      <div className="reader-toolbar-hint">
        <span>💡 <strong>考场3分钟批注习惯</strong>：鼠标划选词句即可标记</span>
        <div className="legend-pills">
          <span className="legend-dot" style={{ color: 'var(--mark-fact)' }}>── 事实动作(Step1)</span>
          <span className="legend-dot" style={{ color: 'var(--mark-turn)' }}>△ 转折拐点(防漏)</span>
          <span className="legend-dot" style={{ color: 'var(--mark-word)' }}>★ 送第5步抠词</span>
        </div>
      </div>

      {/* Yellow Light Classical Glossary Pre-Check */}
      {passage.genreLight === 'yellow-classical' && passage.parentGuide.classicalGlossary && (
        <div className="guide-box" style={{ marginBottom: 18 }}>
          <div className="guide-box-title">🟡 文言文黄灯门禁：先过重点实虚词直译关，再谈情感赏析</div>
          <div className="capsule-wrap">
            {passage.parentGuide.classicalGlossary.map((g, i) => (
              <span key={i} className="mark-chip">
                <strong>{g.word}</strong>：{g.meaning}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Title & Author */}
      <div className="reader-header">
        <h1 className="reader-title">{passage.title}</h1>
        <div className="reader-byline">
          {passage.dynastyOrPeriod ? `〔${passage.dynastyOrPeriod}〕` : ''}
          {passage.author || '佚名'} · 适用学段：{passage.gradeLevel}
        </div>
      </div>

      {/* Paragraphs / Poetry Lines */}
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
              pickingEvidenceForWord ? 'pickable' : ''
            }`}
            onMouseUp={() => handleMouseUp(para.index)}
            onClick={() => {
              if (pickingEvidenceForWord) {
                const sel = window.getSelection()?.toString().trim();
                const quote = sel && para.text.includes(sel) ? sel : para.text.slice(0, 42) + (para.text.length > 42 ? '……' : '');
                onPickParagraphEvidence(para.index, quote);
              }
            }}
          >
            <p className="para-text">
              <span className="para-index-tag">
                {isPoetry ? `第${para.index}联` : `第${para.index}段`}
              </span>
              {renderRichParagraphText(para.text, para.annotations, paraMarks)}
            </p>

            {paraMarks.length > 0 && (
              <div className="para-marks-row">
                {paraMarks.map((m) => (
                  <span key={m.id} className={`mark-chip ${m.markType}`}>
                    <span>
                      {m.markType === 'fact' && '── '}
                      {m.markType === 'turn' && '△ '}
                      {m.markType === 'word' && '★ '}
                      {m.text}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveMark(m.id);
                      }}
                      title="删除此标记"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
