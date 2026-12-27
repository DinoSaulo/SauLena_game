import { useState } from 'react';
import { Button } from './ui';

function joinUrl(code: string): string {
  return `${window.location.origin}/entrar?codigo=${code}`;
}

/** Shows the room code in large, easy-to-dictate characters with copy and share actions. */
export function RoomCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked (e.g. insecure origin); the code is still visible.
    }
  }

  async function share() {
    try {
      await navigator.share({
        title: 'SauLena - Entre Nós',
        text: `Vamos jogar SauLena - Entre Nós? O código da nossa sala é ${code}`,
        url: joinUrl(code),
      });
    } catch {
      // User cancelled the share sheet.
    }
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <p
        className="font-display text-5xl font-semibold tracking-[0.18em] text-ink tabular-nums sm:text-6xl"
        aria-label={`Código da sala: ${code.split('').join(' ')}`}
      >
        {code}
      </p>
      <div className="flex w-full flex-wrap justify-center gap-2">
        <Button variant="secondary" onClick={copy} className="flex-1">
          {copied ? 'Copiado!' : 'Copiar código'}
        </Button>
        {canShare && (
          <Button variant="secondary" onClick={share} className="flex-1">
            Partilhar
          </Button>
        )}
      </div>
    </div>
  );
}
