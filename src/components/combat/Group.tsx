import type { ReactNode } from 'react';

interface Props {
  id: string;
  title: ReactNode;
  /** One line shown on the right of the header (useful while folded). */
  summary?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  className?: string;
}

/** A section that folds. The body stays mounted while folded, so fields keep their state. */
export default function Group({ id, title, summary, open, onToggle, children, className }: Props) {
  return (
    <div className={`fold${open ? ' open' : ''}${className ? ` ${className}` : ''}`}>
      <button type="button" className="fold-head" id={`${id}-head`} aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle}>
        <span className="caret" aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span className="fold-title">{title}</span>
        {summary !== undefined && summary !== '' && <span className="fold-summary">{summary}</span>}
      </button>
      <div className="fold-body" id={`${id}-body`} hidden={!open}>
        {children}
      </div>
    </div>
  );
}

/** Open/closed state for a set of groups, with defaults. */
export function foldState(state: Record<string, boolean>, set: (f: (s: Record<string, boolean>) => Record<string, boolean>) => void) {
  return {
    isOpen: (k: string, dflt = false) => state[k] ?? dflt,
    toggle: (k: string, dflt = false) => () => set((s) => ({ ...s, [k]: !(s[k] ?? dflt) })),
  };
}
