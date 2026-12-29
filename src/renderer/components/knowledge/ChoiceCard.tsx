import React from 'react';

/** One of a few choices, each with a sentence that says what it does (REV-04, REV-08, REV-10). */
export function ChoiceCard({ name, checked, onChoose, title, hint, end, disabled, children, ...rest }: {
  /** The same for all choices of one question. */ name: string;
  checked: boolean; onChoose: () => void; title: React.ReactNode; hint?: React.ReactNode;
  /** At the end of the line: a number, or a date. */ end?: React.ReactNode; disabled?: boolean;
  /** What belongs to this choice, under it while it is chosen. */ children?: React.ReactNode;
} & Record<`data-${string}`, unknown>) {
  return (
    <div className={`rounded-xl border transition-colors ${checked ? 'border-primary bg-primary/8' : 'border-border bg-surface-raised'} ${disabled ? 'opacity-50' : ''}`}>
      <label className={`flex items-center gap-3 px-3.5 py-3 ${disabled ? '' : 'cursor-pointer'} rounded-xl focus-within:outline-2 focus-within:outline-focus`}>
        <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChoose} {...rest} className="size-[18px] shrink-0 accent-[var(--color-primary)] outline-none" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold leading-relaxed text-text">{title}</span>
          {hint && <span className="block text-[13px] leading-relaxed text-text-muted">{hint}</span>}
        </span>
        {end && <span className="shrink-0 text-[13px] text-text-muted tabular-nums">{end}</span>}
      </label>
      {checked && children && <div className="px-3.5 pb-3.5 ps-[46px]">{children}</div>}
    </div>
  );
}
