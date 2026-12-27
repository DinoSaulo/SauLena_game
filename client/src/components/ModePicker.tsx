import type { GameModeInfo } from '@saulena/shared';

interface ModePickerProps {
  modes: GameModeInfo[];
  value: string | null;
  onChange: (modeId: string) => void;
  disabled?: boolean;
  label?: string;
}

/** Accessible radio group showing each game mode as a card with its total of questions. */
export function ModePicker({ modes, value, onChange, disabled = false, label = 'Modo de jogo' }: ModePickerProps) {
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-semibold text-ink">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {modes.map((mode) => {
          const selected = mode.id === value;
          return (
            <label
              key={mode.id}
              className={`flex cursor-pointer flex-col gap-1 rounded-2xl border-2 p-3 transition has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-coral/70 ${
                selected ? 'border-coral bg-coral/5' : 'border-ink/10 bg-cream/60 hover:border-ink/25'
              } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <input
                type="radio"
                name="game-mode"
                value={mode.id}
                checked={selected}
                onChange={() => onChange(mode.id)}
                className="sr-only"
              />
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-ink">{mode.name}</span>
                <span className={`text-sm font-semibold ${selected ? 'text-coral-deep' : 'text-ink-soft'}`}>
                  {mode.totalQuestions} perguntas
                </span>
              </span>
              <span className="text-sm text-ink-soft">{mode.description}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
