import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref } from 'react';
import { useId } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'light';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-ink text-cream shadow-lg shadow-ink/20 hover:bg-ink/90 active:scale-[0.98] disabled:bg-ink/40 disabled:shadow-none',
  secondary: 'bg-white text-ink ring-1 ring-ink/10 hover:ring-ink/25 active:scale-[0.98] disabled:opacity-50',
  ghost: 'text-ink-soft hover:text-ink hover:bg-ink/5 disabled:opacity-50',
  light: 'bg-white/95 text-ink shadow-lg shadow-black/10 hover:bg-white active:scale-[0.98] disabled:opacity-60',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  block?: boolean;
  loading?: boolean;
}

export function Button({ variant = 'primary', block, loading, className = '', children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-6 py-3 text-base font-semibold transition duration-150 disabled:cursor-not-allowed ${
        BUTTON_VARIANTS[variant]
      } ${block ? 'w-full' : ''} ${className}`}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`}
    />
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl bg-white p-6 shadow-xl shadow-ink/5 ring-1 ring-ink/5 sm:p-8 ${className}`}>{children}</div>;
}

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

export function TextField({ label, hint, className = '', ...rest }: TextFieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
      </label>
      <input
        id={id}
        aria-describedby={hintId}
        {...rest}
        className={`min-h-12 rounded-2xl border border-ink/15 bg-cream/60 px-4 text-lg text-ink placeholder:text-ink-soft/60 focus:border-coral focus:bg-white focus:outline-none ${className}`}
      />
      {hint && (
        <p id={hintId} className="text-sm text-ink-soft">
          {hint}
        </p>
      )}
    </div>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-2xl bg-coral/10 px-4 py-3 text-sm font-medium text-coral-deep">
      {children}
    </p>
  );
}

export function PresenceDot({ online }: { online: boolean }) {
  return (
    <span className="relative inline-flex size-2.5" aria-hidden="true">
      {online && <span className="absolute inset-0 animate-ping rounded-full bg-sage/60" />}
      <span className={`relative inline-flex size-2.5 rounded-full ${online ? 'bg-sage' : 'bg-ink/25'}`} />
    </span>
  );
}
