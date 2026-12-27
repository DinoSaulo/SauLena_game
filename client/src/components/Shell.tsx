import type { ReactNode } from 'react';
import { Link } from 'react-router';

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" className={`inline-flex items-center gap-2 ${light ? 'text-white' : 'text-ink'}`} aria-label="SauLena - Entre Nós — início">
      <svg viewBox="0 0 64 64" className="size-7" aria-hidden="true">
        <circle cx="24" cy="32" r="15" fill="none" stroke="currentColor" strokeWidth="5" opacity="0.9" />
        <circle cx="40" cy="32" r="15" fill="none" stroke={light ? 'currentColor' : '#FF7A6B'} strokeWidth="5" />
      </svg>
      <span className="font-display text-xl font-semibold tracking-tight">
        SauLena <span className="font-normal opacity-70">- Entre Nós</span>
      </span>
    </Link>
  );
}

interface ShellProps {
  children: ReactNode;
  /** CSS background (e.g. a level gradient). Defaults to the warm cream page. */
  background?: string;
  light?: boolean;
  headerRight?: ReactNode;
}

/** Mobile-first page frame: centred column, safe-area padding, optional themed background. */
export function Shell({ children, background, light = false, headerRight }: ShellProps) {
  return (
    <div
      className="flex min-h-dvh flex-col transition-[background] duration-700"
      style={background ? { background } : undefined}
    >
      <header className="mx-auto flex w-full max-w-xl items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-2">
        <Logo light={light} />
        {headerRight}
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {children}
      </main>
    </div>
  );
}
