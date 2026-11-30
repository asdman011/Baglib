'use client';

import { uiText } from '../../utils/ui-text';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { OcrPageResult, OcrWord } from '../../../shared/types/ocr';
import { isRtlOcrText, layoutOcrOverlayWords } from '../../../shared/utils/ocr-overlay-layout';
import { attachTextLayerSelection } from '../../libs/reader/pdf-text-selection';

interface OcrTextOverlayProps {
  pageResult: OcrPageResult | null;
  pageWidth?: number;
  pageHeight?: number;
  defaultDirection?: 'rtl' | 'ltr';
  showVisualDebug?: boolean;
  activeWordIndex?: number | null;
  onWordClick?: (word: OcrWord, index: number) => void;
  className?: string;
}

let measureCanvasCtx: CanvasRenderingContext2D | null | undefined;
function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureCanvasCtx !== undefined) return measureCanvasCtx;
  if (typeof document === 'undefined') {
    measureCanvasCtx = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  measureCanvasCtx = canvas.getContext('2d');
  return measureCanvasCtx;
}

function measureOcrWordWidth(text: string, fontSizePx: number): number {
  const ctx = getMeasureContext();
  if (!ctx) return 0;
  const family = isRtlOcrText(text) ? "'Amiri', 'Noto Naskh Arabic', serif" : 'sans-serif';
  ctx.font = `${fontSizePx}px ${family}`;
  return ctx.measureText(text).width;
}

export const OcrTextOverlay: React.FC<OcrTextOverlayProps> = ({
  pageResult,
  pageWidth,
  pageHeight,
  defaultDirection = 'rtl',
  showVisualDebug = false,
  activeWordIndex = null,
  onWordClick,
  className = '',
}) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [measuredSize, setMeasuredSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  useEffect(() => {
    const el = overlayRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setMeasuredSize(prev =>
          Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
            ? prev
            : { width: rect.width, height: rect.height },
        );
      }
    };
    updateSize();

    const detachSelection = attachTextLayerSelection(el);
    if (typeof ResizeObserver === 'undefined') {
      return detachSelection;
    }
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => {
      ro.disconnect();
      detachSelection();
    };
  }, [pageResult]);

  const effectiveDisplayWidth = pageWidth && pageWidth > 0
    ? pageWidth
    : measuredSize.width > 0
    ? measuredSize.width
    : pageResult?.width || 800;

  const effectiveDisplayHeight = pageHeight && pageHeight > 0
    ? pageHeight
    : measuredSize.height > 0
    ? measuredSize.height
    : pageResult?.height || 1100;

  const positionedWords = useMemo(() => {
    return layoutOcrOverlayWords(pageResult, {
      displayWidth: effectiveDisplayWidth,
      displayHeight: effectiveDisplayHeight,
      defaultDirection,
      measureTextWidth: measureOcrWordWidth,
    });
  }, [pageResult, effectiveDisplayWidth, effectiveDisplayHeight, defaultDirection]);

  if (!pageResult || (!pageResult.lines?.length && !pageResult.words?.length)) return null;

  return (
    <div
      ref={overlayRef}
      dir="ltr"
      data-ocr-overlay="true"
      className={`ocr-text-overlay absolute inset-0 select-text cursor-text overflow-hidden pointer-events-auto leading-none ${className}`}
      style={{
        zIndex: 20,
        direction: 'ltr',
        unicodeBidi: 'normal',
        textAlign: 'left',
        width: '100%',
        height: '100%',
      }}
      aria-label={uiText('uiOcrTextLayer')}
    >
      {positionedWords.map((item, renderIdx) => {
        const { word, originalIndex, lineIndex, isRtl, leftPct, topPct, heightPct, boxHeightPx, fontSizePx, scaleX } = item;
        const isActive = activeWordIndex === originalIndex;
        const confidenceText = word.confidence !== undefined ? ` (${(word.confidence * 100).toFixed(0)}%)` : '';
        const hasNext = renderIdx < positionedWords.length - 1;
        const trailingSpace = hasNext ? ' ' : '';

        return (
          <span
            key={`ocr-word-${originalIndex}-${renderIdx}`}
            data-ocr-word-index={originalIndex}
            data-ocr-active={isActive ? 'true' : undefined}
            dir={isRtl ? 'rtl' : 'ltr'}
            className={`ocr-word-node absolute select-text cursor-text inline-block whitespace-pre rounded-xs ${
              isActive
                ? 'bg-amber-400/45 border-2 border-amber-500 shadow-lg ring-2 ring-amber-400/60 z-30 text-amber-950 dark:text-amber-100'
                : showVisualDebug
                ? 'bg-sky-400/15 hover:bg-sky-400/35 border border-sky-500/40 text-transparent hover:text-sky-950 dark:hover:text-sky-100 hover:z-20'
                : 'text-transparent'
            }`}
            style={{
              left: `${leftPct.toFixed(3)}%`,
              top: `${topPct.toFixed(3)}%`,
              height: `${heightPct.toFixed(3)}%`,
              fontSize: `${fontSizePx.toFixed(2)}px`,
              lineHeight: `${boxHeightPx.toFixed(2)}px`,
              fontFamily: isRtl ? "'Amiri', 'Noto Naskh Arabic', serif" : 'sans-serif',
              transform: `scaleX(${scaleX.toFixed(4)})`,
              transformOrigin: '0% 0%',
              color: isActive ? undefined : 'transparent',
            }}
            title={showVisualDebug ? `${word.text}${confidenceText}` : undefined}
            onClick={e => {
              if (!onWordClick) return;
              const sel = window.getSelection();
              if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
              if (showVisualDebug || e.altKey || e.ctrlKey || e.metaKey) {
                e.stopPropagation();
                onWordClick(word, originalIndex);
              }
            }}
          >
            {word.text}{trailingSpace}
          </span>
        );
      })}
    </div>
  );
};
