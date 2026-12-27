import { useMemo } from 'react';
import { Link } from 'react-router';
import { Shell } from '../components/Shell';
import { listSessions } from '../lib/session';
import { levelGradient, levelTheme } from '../theme/levels';

const STEPS = [
  { title: 'Cria uma sala', text: 'Recebes um código de 6 caracteres para enviar ao teu par.' },
  { title: 'O teu par entra', text: 'Cada um no seu telemóvel — juntos no sofá ou numa videochamada.' },
  { title: 'Perguntem em voz alta', text: 'Na tua vez, lê a pergunta e ouve a resposta. Depois, é a vez do outro.' },
];

const JOURNEY = ['Rir', 'Lembrar', 'Imaginar', 'Sonhar', 'Aprofundar', 'Abrir o coração'];

export function HomePage() {
  const savedRooms = useMemo(() => listSessions(), []);

  return (
    <Shell>
      <section className="animate-float-in flex flex-col gap-6 pt-6 sm:pt-12">
        <div
          aria-hidden="true"
          className="h-2 w-full rounded-full"
          style={{ background: `linear-gradient(90deg, ${[0, 3, 6, 10].map((l) => levelTheme(l).from).join(', ')})` }}
        />
        <h1 className="font-display text-4xl leading-tight font-semibold text-balance sm:text-5xl">
          Perguntas que começam no riso e terminam <em className="font-normal text-coral">no coração.</em>
        </h1>
        <p className="text-lg text-ink-soft text-pretty">
          Um jogo para casais com 11 níveis de conversa: das diferenças engraçadas aos sonhos, às conversas difíceis e
          ao que vocês querem construir juntos.
        </p>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            to="/criar"
            className="inline-flex min-h-14 flex-1 items-center justify-center rounded-2xl bg-ink px-6 text-lg font-semibold text-cream shadow-lg shadow-ink/20 transition hover:bg-ink/90 active:scale-[0.98]"
          >
            Criar nova sala
          </Link>
          <Link
            to="/entrar"
            className="inline-flex min-h-14 flex-1 items-center justify-center rounded-2xl bg-white px-6 text-lg font-semibold text-ink ring-1 ring-ink/10 transition hover:ring-ink/25 active:scale-[0.98]"
          >
            Entrar numa sala
          </Link>
        </div>

        {savedRooms.length > 0 && (
          <div className="rounded-3xl bg-white/70 p-4 ring-1 ring-ink/5">
            <p className="mb-2 text-sm font-semibold text-ink-soft">Continuar a jogar</p>
            <ul className="flex flex-col gap-2">
              {savedRooms.map((room) => (
                <li key={room.code}>
                  <Link
                    to={`/sala/${room.code}`}
                    className="flex items-center justify-between rounded-2xl bg-white px-4 py-3 ring-1 ring-ink/5 transition hover:ring-coral/40"
                  >
                    <span className="font-display text-lg tracking-widest">{room.code}</span>
                    <span className="text-sm text-ink-soft">como {room.name} →</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="mt-12 flex flex-col gap-4" aria-labelledby="como-funciona">
        <h2 id="como-funciona" className="font-display text-2xl font-semibold">
          Como funciona
        </h2>
        <ol className="flex flex-col gap-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-4 rounded-3xl bg-white p-4 ring-1 ring-ink/5">
              <span
                className="flex size-10 shrink-0 items-center justify-center rounded-full font-display text-lg font-semibold text-white"
                style={{ background: levelGradient(i * 4) }}
              >
                {i + 1}
              </span>
              <div>
                <p className="font-semibold">{step.title}</p>
                <p className="text-ink-soft">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-2 flex flex-wrap gap-2" aria-label="A jornada do jogo">
          {JOURNEY.map((word, i) => (
            <span
              key={word}
              className="rounded-full px-3 py-1 text-sm font-medium text-white"
              style={{ background: levelGradient(i * 2, 90) }}
            >
              {word}
            </span>
          ))}
        </div>
      </section>
    </Shell>
  );
}
