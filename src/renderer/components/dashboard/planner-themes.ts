import type { CSSProperties } from 'react';
import type { PlannerTheme } from '../../../shared/study-planner';

/**
 * KEY-469: how each list theme looks in the planner header (and its swatch in the list menu). Solid colours and a few
 * picture-like gradients; text stays readable on all of them (white on the dark ones, the normal ink on the light ones).
 */
export const PLANNER_THEME_STYLES: Record<PlannerTheme, { className: string; style?: CSSProperties; isLight?: boolean }> = {
  blue: { className: 'bg-blue-500 text-white' },
  violet: { className: 'bg-violet-500 text-white' },
  rose: { className: 'bg-rose-500 text-white' },
  red: { className: 'bg-red-500 text-white' },
  green: { className: 'bg-emerald-600 text-white' },
  teal: { className: 'bg-teal-600 text-white' },
  slate: { className: 'bg-slate-500 text-white' },
  sky: { className: 'bg-sky-200 text-slate-900', isLight: true },
  lavender: { className: 'bg-violet-200 text-slate-900', isLight: true },
  pink: { className: 'bg-pink-200 text-slate-900', isLight: true },
  peach: { className: 'bg-orange-200 text-slate-900', isLight: true },
  mint: { className: 'bg-emerald-200 text-slate-900', isLight: true },
  aqua: { className: 'bg-cyan-200 text-slate-900', isLight: true },
  silver: { className: 'bg-slate-200 text-slate-900', isLight: true },
  dawn: { className: 'text-white', style: { backgroundImage: 'linear-gradient(135deg, #f59e0b 0%, #ef4444 55%, #7c3aed 100%)' } },
  forest: { className: 'text-white', style: { backgroundImage: 'linear-gradient(160deg, #14532d 0%, #15803d 50%, #65a30d 100%)' } },
  sea: { className: 'text-white', style: { backgroundImage: 'linear-gradient(180deg, #0ea5e9 0%, #0369a1 60%, #0c4a6e 100%)' } },
  desert: { className: 'text-slate-900', style: { backgroundImage: 'linear-gradient(180deg, #fde68a 0%, #f59e0b 70%, #b45309 100%)' }, isLight: true },
  night: { className: 'text-white', style: { backgroundImage: 'linear-gradient(180deg, #0f172a 0%, #312e81 60%, #4c1d95 100%)' } },
};
