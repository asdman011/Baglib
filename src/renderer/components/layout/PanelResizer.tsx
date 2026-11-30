'use client';

import React, { useEffect, useRef } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { PANELS, WIDTHS_KEY, clampPanelWidth, isFreeEdge, panelEdgeX, readPanelWidths, type PanelSpec } from './panel-resize-model';

/** How near the pointer must come to an edge: little enough to leave the scrollbars beside it their room. */
const OUTSIDE = 5, INSIDE = 3;

/**
 * Every side panel can be made wider or narrower by its free edge (KEY-511): the pointer turns into a resize pointer near
 * it, a drag moves it, a double click gives back the own width, and Alt+Shift+arrows do it from the keyboard. Widths are
 * remembered on this computer. Panels are found by the list in `panel-resize-model`, so they keep their own markup.
 */
export function PanelResizer() {
  const { t } = useWorkspace();
  const line = useRef<HTMLDivElement>(null);
  const hint = t('panelResizeHint');

  useEffect(() => {
    let widths: Record<string, number> = {};
    try { widths = readPanelWidths(localStorage.getItem(WIDTHS_KEY)); } catch { /* widths last for this session */ }
    const save = () => { try { localStorage.setItem(WIDTHS_KEY, JSON.stringify(widths)); } catch { /* this session only */ } };
    const styled = new Map<HTMLElement, { spec: PanelSpec; viewport: number; width: number }>();
    const rtl = (element: Element) => getComputedStyle(element.parentElement ?? element).direction === 'rtl';
    const room = () => window.innerWidth;

    const clear = (element: HTMLElement, spec: PanelSpec) => {
      if (spec.variable) (element.parentElement ?? element).style.removeProperty(spec.variable);
      else for (const name of ['width', 'min-width', 'max-width', 'flex-basis']) element.style.removeProperty(name);
      if (spec.own) element.style.width = spec.own;
      if (spec.shared) document.documentElement.style.setProperty(spec.shared, spec.own ?? '');
    };
    const set = (element: HTMLElement, spec: PanelSpec, width: number) => {
      const value = `${Math.round(width)}px`;
      if (spec.variable) (element.parentElement ?? element).style.setProperty(spec.variable, value);
      else {
        element.style.setProperty('width', value);
        element.style.setProperty('max-width', spec.floats ? '100%' : 'none');
        element.style.setProperty('min-width', '0');
      }
      if (spec.shared && getComputedStyle(element).position === 'fixed') document.documentElement.style.setProperty(spec.shared, value);
    };
    const find = (): [HTMLElement, PanelSpec][] => PANELS.flatMap(spec => [...document.querySelectorAll<HTMLElement>(spec.selector)].map((element): [HTMLElement, PanelSpec] => [element, spec]));
    const visible = (element: HTMLElement) => element.getClientRects().length > 0;

    const apply = () => {
      const now = new Set<HTMLElement>();
      for (const [element, spec] of find()) {
        if (!visible(element)) continue;
        now.add(element);
        const wanted = widths[spec.id];
        const done = styled.get(element);
        if (done && done.viewport === room() && done.width === wanted && done.spec === spec) continue;
        if (done) { clear(element, done.spec); styled.delete(element); }
        if (wanted === undefined) continue;
        // On a narrow window a panel fills the place it is in; then it keeps doing so.
        if (!spec.variable && !spec.wrapped && !isFreeEdge(element.getBoundingClientRect(), element.parentElement?.getBoundingClientRect(), room())) continue;
        set(element, spec, clampPanelWidth(spec, wanted, room()));
        styled.set(element, { spec, viewport: room(), width: wanted });
      }
      for (const [element, done] of styled) if (!now.has(element)) { if (element.isConnected) clear(element, done.spec); styled.delete(element); }
    };
    let frame = 0;
    const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; apply(); }); };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-sidebar-collapsed', 'data-open', 'hidden'] });
    window.addEventListener('resize', schedule);
    schedule();

    type Hit = { element: HTMLElement; spec: PanelSpec; x: number; side: 'left' | 'right' };
    const hitAt = (x: number, y: number): Hit | null => {
      let best: Hit | null = null, distance = Infinity;
      for (const [element, spec] of find()) {
        if (!visible(element)) continue;
        const box = element.getBoundingClientRect();
        if (y < box.top || y > box.bottom || box.width < 40) continue;
        const { x: edge, side } = panelEdgeX(spec, box, rtl(element));
        const away = side === 'right' ? x - edge : edge - x;
        if (away > OUTSIDE || away < -INSIDE || Math.abs(away) >= distance) continue;
        if (!spec.variable && !spec.wrapped && !isFreeEdge(box, element.parentElement?.getBoundingClientRect(), room())) continue;
        // Something over the panel has the pointer.
        const top = document.elementsFromPoint(side === 'right' ? edge - 4 : edge + 4, y).find(item => item !== line.current);
        if (!top || !(element.contains(top) || top.hasAttribute('data-quicknote-frame'))) continue;
        distance = Math.abs(away); best = { element, spec, x: edge, side };
      }
      return best;
    };
    const show = (hit: Hit | null) => {
      const root = document.documentElement;
      if (hit) root.dataset.panelEdge = hit.spec.id; else delete root.dataset.panelEdge;
      const mark = line.current;
      if (!mark) return;
      mark.hidden = !hit;
      if (hit) { const box = hit.element.getBoundingClientRect(); Object.assign(mark.style, { left: `${panelEdgeX(hit.spec, box, rtl(hit.element)).x - OUTSIDE}px`, top: `${box.top}px`, height: `${box.height}px` }); }
    };

    let drag: (Hit & { from: number; width: number; pointer: number; moved: boolean }) | null = null;
    const move = (event: PointerEvent) => {
      if (drag) {
        if (!(event.buttons & 1) || event.pointerId !== drag.pointer) { if (event.pointerId === drag.pointer) up(); return; }
        event.preventDefault();
        // A click on the edge is not a drag.
        if (!drag.moved && Math.abs(event.clientX - drag.from) < 3) return;
        drag.moved = true;
        const delta = (event.clientX - drag.from) * (drag.side === 'right' ? 1 : -1);
        widths[drag.spec.id] = clampPanelWidth(drag.spec, drag.width + delta, room());
        set(drag.element, drag.spec, widths[drag.spec.id]);
        styled.set(drag.element, { spec: drag.spec, viewport: room(), width: widths[drag.spec.id] });
        show(drag);
        return;
      }
      if (event.buttons || event.pointerType === 'touch') { if (document.documentElement.dataset.panelEdge) show(null); return; }
      show(hitAt(event.clientX, event.clientY));
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || event.pointerType === 'touch') return;
      const hit = hitAt(event.clientX, event.clientY);
      if (!hit) return;
      event.preventDefault(); event.stopPropagation();
      drag = { ...hit, from: event.clientX, width: hit.element.getBoundingClientRect().width, pointer: event.pointerId, moved: false };
      document.documentElement.dataset.panelDragging = '';
      try { line.current?.setPointerCapture(event.pointerId); } catch { /* the window still gets the moves */ }
      show(drag);
    };
    const up = () => {
      if (!drag) return;
      const { moved } = drag;
      drag = null;
      delete document.documentElement.dataset.panelDragging;
      // Kept for a second click.
      if (moved) show(null);
      if (moved) { save(); window.dispatchEvent(new Event('resize')); }
    };
    // An editor in a frame that takes the focus is no reason to let go.
    const away = () => { if (!document.hasFocus()) up(); };
    const swallow = (event: MouseEvent) => { if (document.documentElement.dataset.panelEdge && hitAt(event.clientX, event.clientY)) { event.preventDefault(); event.stopPropagation(); } };
    const reset = (event: MouseEvent) => {
      const hit = hitAt(event.clientX, event.clientY);
      if (!hit) return;
      event.preventDefault(); event.stopPropagation();
      delete widths[hit.spec.id]; clear(hit.element, hit.spec); styled.delete(hit.element);
      save(); show(null); window.dispatchEvent(new Event('resize'));
    };
    const key = (event: KeyboardEvent) => {
      if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      const focused = document.activeElement;
      const found = focused && find().filter(([element]) => element.contains(focused) && visible(element)).sort(([a], [b]) => (a.contains(b) ? 1 : -1))[0];
      if (!found) return;
      const [element, spec] = found;
      const { side } = panelEdgeX(spec, element.getBoundingClientRect(), rtl(element));
      event.preventDefault(); event.stopPropagation();
      widths[spec.id] = clampPanelWidth(spec, element.getBoundingClientRect().width + (event.key === 'ArrowRight' ? 20 : -20) * (side === 'right' ? 1 : -1), room());
      set(element, spec, widths[spec.id]); styled.set(element, { spec, viewport: room(), width: widths[spec.id] });
      save(); window.dispatchEvent(new Event('resize'));
    };
    const leave = () => { if (!drag) show(null); };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    window.addEventListener('blur', away);
    window.addEventListener('mousedown', swallow, true);
    window.addEventListener('click', swallow, true);
    window.addEventListener('dblclick', reset, true);
    window.addEventListener('keydown', key, true);
    document.documentElement.addEventListener('mouseleave', leave);
    return () => {
      observer.disconnect(); cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.removeEventListener('blur', away);
      window.removeEventListener('mousedown', swallow, true);
      window.removeEventListener('click', swallow, true);
      window.removeEventListener('dblclick', reset, true);
      window.removeEventListener('keydown', key, true);
      document.documentElement.removeEventListener('mouseleave', leave);
      delete document.documentElement.dataset.panelEdge; delete document.documentElement.dataset.panelDragging;
    };
  }, []);

  // It takes the pointer at the edge, so that a scrollbar there does not.
  return <div ref={line} hidden data-panel-resize-line title={hint} aria-hidden="true" className="fixed z-[9500] flex justify-center" style={{ width: OUTSIDE * 2 }}><span className="h-full w-0.5 bg-primary" /></div>;
}
