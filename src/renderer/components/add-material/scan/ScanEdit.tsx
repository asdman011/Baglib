'use client';

import React, { useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Crop, Image as ImageIcon, LoaderCircle, RotateCcw, RotateCw, Smartphone, Trash2, WandSparkles } from 'lucide-react';
import type { DocumentScan, PageChange, ScanPage } from '../../../../shared/document-scan';
import { WHOLE, pageFrame, tiltQuad } from '../../../../shared/page-finder';
import { useThemeLanguage } from '../../context/WorkspaceContext';
import { AddButton, AddWindow, Hint } from '../add-ui';
import { numberWord } from '../words';
import { usePicture } from './usePicture';

interface Props { scan: DocumentScan; page: ScanPage; onPage: (id: string | null) => void; onAgain: (id: string) => void; onRemove: (page: ScanPage) => void; onClose: () => void }

const Tool = ({ Icon, label, on, onClick, mark, disabled }: { Icon: typeof Crop; label: string; on?: boolean; onClick: () => void; mark: string; disabled?: boolean }) =>
  <button type="button" data-scan-tool={mark} aria-pressed={on} disabled={disabled} onClick={onClick} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 text-start font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50 ${on ? 'border-primary bg-primary text-primary-contrast' : 'border-border bg-surface-raised hover:bg-text/5'}`}>
    <Icon className="size-5 shrink-0" aria-hidden="true" /><span>{label}</span>
  </button>;

/** One page: its photo with the outline that can be pulled, and the photo turned under it by any angle. The photo itself is never changed. */
export function ScanEdit({ scan, page, onPage, onAgain, onRemove, onClose }: Props) {
  const { t, lang, dir } = useThemeLanguage();
  const at = scan.pages.indexOf(page), rtl = dir === 'rtl', word = (value: number) => numberWord(lang, value);
  const url = usePicture(scan.id, page.id, 'photo', page.photo);
  const [size, setSize] = useState<{ url: string; w: number; h: number } | null>(null);
  /** What was changed here and is not yet made; the page itself says the rest. */
  const [draft, setDraft] = useState<PageChange | null>(null);
  const layer = useRef<SVGGElement>(null);
  const now: PageChange = draft ?? { trim: page.trim, quad: page.quad, tilt: page.tilt, turn: page.turn };
  const { w, h } = size && size.url === url ? size : { w: 3, h: 4 };
  const quad = now.trim === 'whole' ? null : now.quad, base = quad ?? [...WHOLE], shown: number[] = pageFrame(quad, now.tilt, w, h);
  const making = !page.ready && !draft && now.trim === 'auto';

  const send = (change: PageChange) => { void window.electronAPI.documentScan.change(scan.id, page.id, change); };
  /** Leaves the page as it now is. */
  const keep = () => { if (draft) { send(draft); setDraft(null); } };
  const go = (id: string | null) => { keep(); onPage(id); };
  const at_ = (event: React.PointerEvent): [number, number] => {
    const matrix = layer.current!.getScreenCTM()!.inverse(), point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
    return [Math.min(1, Math.max(0, point.x / w)), Math.min(1, Math.max(0, point.y / h))];
  };
  const place = (moved: number[]) => {
    // Corners may not cross: the outline stays a page.
    for (let i = 0; i < 4; i++) {
      const [x, y, nx, ny, mx, my] = [0, 1, 2, 3, 4, 5].map(k => moved[(i * 2 + k) % 8] * (k % 2 ? h : w));
      if ((nx - x) * (my - ny) - (ny - y) * (mx - nx) < w * h * 0.004) return;
    }
    setDraft({ ...now, trim: 'hand', quad: tiltQuad(moved, -now.tilt, w, h) });
  };
  const corner = (i: number, x: number, y: number) => { const moved = [...shown]; moved[i * 2] = Math.min(1, Math.max(0, x)); moved[i * 2 + 1] = Math.min(1, Math.max(0, y)); place(moved); };
  const side = (i: number, dx: number, dy: number) => {
    const j = (i + 1) % 4, moved = [...shown];
    // A side moves outwards and inwards only.
    const sx = (shown[j * 2] - shown[i * 2]) * w, sy = (shown[j * 2 + 1] - shown[i * 2 + 1]) * h, long = Math.hypot(sx, sy) || 1, nx = -sy / long, ny = sx / long, by = dx * w * nx + dy * h * ny;
    for (const k of [i, j]) { moved[k * 2] = Math.min(1, Math.max(0, moved[k * 2] + by * nx / w)); moved[k * 2 + 1] = Math.min(1, Math.max(0, moved[k * 2 + 1] + by * ny / h)); }
    place(moved);
  };
  const drag = (move: (x: number, y: number, dx: number, dy: number) => void) => ({
      onPointerDown: (event: React.PointerEvent<SVGElement>) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.focus({ preventScroll: true }); event.currentTarget.dataset.last = at_(event).join(' '); },
      onPointerMove: (event: React.PointerEvent<SVGElement>) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const [x, y] = at_(event), [px, py] = (event.currentTarget.dataset.last ?? '0 0').split(' ').map(Number);
        event.currentTarget.dataset.last = `${x} ${y}`;
        move(x, y, x - px, y - py);
      },
  });
  const keys = (move: (dx: number, dy: number) => void) => (event: React.KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    // The keys go by what is seen, also when the photo is shown turned.
    const angle = -(now.turn * 90 - now.tilt) * Math.PI / 180, x = step[0] * Math.cos(angle) - step[1] * Math.sin(angle), y = step[0] * Math.sin(angle) + step[1] * Math.cos(angle), far = event.shiftKey ? 0.02 : 0.004;
    move(x * far, y * far);
  };

  const sideways = now.turn % 2 !== 0;
  // The page stays upright and the photo turns under it, about the middle of the page; the view holds all of the photo.
  const middle = [0, 1].map(axis => [0, 2, 4, 6].reduce((sum, i) => sum + base[i + axis], 0) / 4 * (axis ? h : w)), lean = -now.tilt * Math.PI / 180;
  const seen = (x: number, y: number) => {
    const dx = x - middle[0], dy = y - middle[1], px = middle[0] + dx * Math.cos(lean) - dy * Math.sin(lean), py = middle[1] + dx * Math.sin(lean) + dy * Math.cos(lean);
    return [[px, py], [h - py, px], [w - px, h - py], [py, w - px]][now.turn];
  };
  const edges = [[0, 0], [w, 0], [w, h], [0, h], ...[0, 2, 4, 6].map(i => [shown[i] * w, shown[i + 1] * h])].map(([x, y]) => seen(x, y));
  const [left, top] = [0, 1].map(axis => Math.min(...edges.map(edge => edge[axis]))), vw = Math.max(...edges.map(edge => edge[0])) - left, vh = Math.max(...edges.map(edge => edge[1])) - top, unit = Math.max(vw / 560, vh / 600);
  const p = (i: number) => [shown[i * 2] * w, shown[i * 2 + 1] * h], line = [0, 1, 2, 3].map(i => p(i).join(' ')).join(' L');
  const across = Math.hypot(p(1)[0] - p(0)[0], p(1)[1] - p(0)[1]), down = Math.hypot(p(3)[0] - p(0)[0], p(3)[1] - p(0)[1]), wide = (sideways ? down / across : across / down) > 1.12 && !page.half;
  const split = async () => {
    if (draft) await window.electronAPI.documentScan.change(scan.id, page.id, draft);
    // An open Arabic book begins on the right.
    await window.electronAPI.documentScan.split(scan.id, page.id, lang === 'ar' || /[\u0600-\u06ff]/u.test(scan.name));
    onPage(null);
  };
  const Before = rtl ? ChevronRight : ChevronLeft, After = rtl ? ChevronLeft : ChevronRight;
  return <AddWindow title={t('scanPageNumber', { n: word(at + 1) })} width={940} onBack={() => go(null)} onClose={() => { keep(); onClose(); }} data-scan-edit={page.id}>
    <div className="flex flex-col gap-6 md:flex-row md:items-stretch">
      <div className="relative h-[min(600px,62vh)] min-w-0 flex-1 overflow-hidden rounded-2xl bg-[#211b16]">
        {url && <>
          {/* eslint-disable-next-line @next/next/no-img-element -- only read for its size */}
          <img src={url} alt="" className="hidden" onLoad={event => setSize({ url, w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })} />
          {size?.url === url && <svg role="group" aria-label={t('scanPhotoLabel')} viewBox={`${left - vw * 0.03} ${top - vh * 0.03} ${vw * 1.06} ${vh * 1.06}`} className="absolute inset-0 size-full touch-none select-none">
            <g ref={layer} transform={`${[`translate(0 0)`, `translate(${h} 0) rotate(90)`, `translate(${w} ${h}) rotate(180)`, `translate(0 ${w}) rotate(270)`][now.turn]} rotate(${-now.tilt} ${middle.join(' ')})`}>
              <image href={url} width={w} height={h} preserveAspectRatio="none" />
              {quad && <path d={`M0 0 H${w} V${h} H0 Z M${line} Z`} fill="rgba(10,14,16,.55)" fillRule="evenodd" />}
              <path d={`M${line} Z`} fill="none" stroke="#8fd0a8" strokeWidth={4 * unit} strokeLinejoin="round" />
              {!making && (quad || !now.tilt) && [0, 1, 2, 3].map(i => {
                const [x1, y1] = p(i), [x2, y2] = p((i + 1) % 4), long = Math.hypot(x2 - x1, y2 - y1) || 1, mx = (x1 + x2) / 2, my = (y1 + y2) / 2, ux = (x2 - x1) / long * 25 * unit, uy = (y2 - y1) / long * 25 * unit, d = `M${mx - ux} ${my - uy} L${mx + ux} ${my + uy}`;
                return <g key={`s${i}`} role="button" tabIndex={0} aria-label={t('scanEdge', { n: word(i + 1) })} data-scan-side={i} className="cursor-move outline-none [&:focus-visible>path]:stroke-focus" {...drag((_x, _y, dx, dy) => side(i, dx, dy))} onKeyDown={keys((dx, dy) => side(i, dx, dy))}>
                  <path d={d} stroke="transparent" strokeWidth={40 * unit} strokeLinecap="round" /><path d={d} stroke="#1e3e2b" strokeWidth={14 * unit} strokeLinecap="round" /><path d={d} stroke="#fff" strokeWidth={8 * unit} strokeLinecap="round" className="!stroke-white" />
                </g>;
              })}
              {!making && (quad || !now.tilt) && [0, 1, 2, 3].map(i => { const [x, y] = p(i); return <g key={`c${i}`} role="button" tabIndex={0} aria-label={t('scanCorner', { n: word(i + 1) })} data-scan-corner={i} className="cursor-move outline-none [&:focus-visible>circle]:stroke-focus" {...drag((nx, ny) => corner(i, nx, ny))} onKeyDown={keys((dx, dy) => corner(i, shown[i * 2] + dx, shown[i * 2 + 1] + dy))}>
                <circle cx={x} cy={y} r={26 * unit} fill="transparent" stroke="none" className="!stroke-none" /><circle cx={x} cy={y} r={13 * unit} fill="#fff" stroke="#1e3e2b" strokeWidth={5 * unit} />
              </g>; })}
            </g>
          </svg>}
        </>}
        {(making || !url) && !page.failed && <span className="absolute inset-0 grid place-items-center text-white"><LoaderCircle className="size-9 animate-spin motion-reduce:animate-none" aria-hidden="true" /><span role="status" className="sr-only">{t('scanMaking', { n: word(at + 1) })}</span></span>}
        {page.failed && <p role="alert" className="absolute inset-0 grid place-items-center bg-[#211b16] p-6 text-center text-white">{t('scanFailedPage')}</p>}
      </div>
      <div className="flex shrink-0 flex-col gap-3 md:w-70">
        <Tool Icon={WandSparkles} label={t('scanAuto')} mark="auto" on={now.trim === 'auto'} onClick={() => { setDraft(null); send({ trim: 'auto', quad: null, tilt: 0, turn: now.turn }); }} />
        <Tool Icon={Crop} label={t('scanHand')} mark="hand" on={now.trim === 'hand'} onClick={() => setDraft({ ...now, trim: 'hand', quad: base })} />
        <Tool Icon={ImageIcon} label={t('scanWhole')} mark="whole" on={now.trim === 'whole'} onClick={() => setDraft({ ...now, trim: 'whole', quad: null, tilt: 0 })} />
        {wide && <Tool Icon={BookOpen} label={t('scanTwo')} mark="two" onClick={() => void split()} />}
        <div className="flex flex-col gap-2 py-2">
          <div className="flex justify-between text-[15px]"><label htmlFor="scan-tilt" className="font-bold">{t('scanTilt')}</label><span dir="ltr" className="tabular-nums">{word(-now.tilt || 0)}°</span></div>
          <input id="scan-tilt" data-scan-tilt dir="ltr" type="range" min={-45} max={45} step={0.5} value={-now.tilt} onChange={event => setDraft({ ...now, tilt: -Number(event.target.value) || 0 })} className="h-8 w-full cursor-pointer accent-[var(--primary-text)]" />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <Tool Icon={RotateCcw} label={t('scanLeft')} mark="left" onClick={() => setDraft({ ...now, turn: (now.turn + 3) % 4 })} />
          <Tool Icon={RotateCw} label={t('scanRight')} mark="right" onClick={() => setDraft({ ...now, turn: (now.turn + 1) % 4 })} />
        </div>
        <span className="flex-1" />
        <AddButton kind="ghost" data-scan-remove icon={<Trash2 className="size-5" aria-hidden="true" />} className="min-h-11" onClick={() => onRemove(page)}>{t('scanRemove')}</AddButton>
        <AddButton kind="plain" data-scan-again icon={<Smartphone className="size-5" aria-hidden="true" />} className="min-h-12" onClick={() => onAgain(page.id)}>{t('scanAgain')}</AddButton>
        <AddButton data-scan-done className="min-h-13 text-lg" onClick={() => go(null)}>{t('scanDone')}</AddButton>
      </div>
    </div>
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
      <span className="flex justify-start">{at > 0 && <AddButton kind="ghost" data-scan-before className="min-h-11" icon={<Before className="size-5" aria-hidden="true" />} onClick={() => go(scan.pages[at - 1].id)}>{t('scanPageNumber', { n: word(at) })}</AddButton>}</span>
      <Hint className="text-center">{t('scanEditHint')}</Hint>
      <span className="flex justify-end">{at < scan.pages.length - 1 && <AddButton kind="ghost" data-scan-after className="min-h-11" onClick={() => go(scan.pages[at + 1].id)}>{t('scanPageNumber', { n: word(at + 2) })}<After className="size-5" aria-hidden="true" /></AddButton>}</span>
    </div>
  </AddWindow>;
}
