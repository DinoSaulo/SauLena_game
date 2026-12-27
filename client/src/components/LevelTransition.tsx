import { useEffect, useRef } from 'react';
import type { LevelInfo } from '@saulena/shared';
import { levelGradient, levelTheme } from '../theme/levels';
import { Button } from './ui';

interface LevelTransitionProps {
  from: LevelInfo;
  to: LevelInfo;
  totalLevels: number;
  onContinue: () => void;
}

/** Full-screen celebration shown to both players when they reach a new level. */
export function LevelTransition({ from, to, totalLevels, onContinue }: LevelTransitionProps) {
  const theme = levelTheme(to.level);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    buttonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onContinue();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onContinue]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="level-transition-title"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden px-6 text-white"
      style={{ background: levelGradient(to.level) }}
    >
      {/* Soft floating orbs for a little magic without being noisy. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {Array.from({ length: 14 }, (_, i) => (
          <span
            key={i}
            className="animate-pop absolute rounded-full bg-white/15"
            style={{
              width: `${24 + ((i * 37) % 90)}px`,
              height: `${24 + ((i * 37) % 90)}px`,
              left: `${(i * 53) % 100}%`,
              top: `${(i * 29) % 100}%`,
              animationDelay: `${i * 70}ms`,
            }}
          />
        ))}
      </div>

      <div className="relative flex max-w-md flex-col items-center gap-5 text-center">
        <p className="animate-float-in text-sm font-semibold tracking-[0.2em] uppercase opacity-85">
          Nível {from.level} concluído
        </p>
        <span aria-hidden="true" className="animate-pop text-7xl [animation-delay:150ms]">
          {theme.symbol}
        </span>
        <h2 id="level-transition-title" className="animate-float-in font-display text-4xl leading-tight font-semibold [animation-delay:250ms]">
          Nível {to.level}
          <span className="block font-normal italic">{to.title}</span>
        </h2>
        <p className="animate-float-in text-lg opacity-90 [animation-delay:400ms]">{to.description}</p>
        <p className="animate-float-in text-sm opacity-75 [animation-delay:500ms]">
          Etapa {to.level + 1} de {totalLevels} · {to.questionsPerGame} perguntas
        </p>
        <Button ref={buttonRef} variant="light" onClick={onContinue} className="animate-float-in mt-2 min-w-48 [animation-delay:650ms]">
          Vamos lá
        </Button>
      </div>
    </div>
  );
}
