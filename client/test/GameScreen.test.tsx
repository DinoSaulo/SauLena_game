import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { GameScreen } from '../src/components/GameScreen';
import { makeState } from './fixtures';

const question = 'Qual é a tua mania mais engraçada?';

describe('GameScreen', () => {
  it('shows the question and the confirm button to the player whose turn it is', async () => {
    const onComplete = vi.fn();
    render(<GameScreen state={makeState()} pending={false} canAct actionError={null} onComplete={onComplete} />);
    expect(screen.getByText(question)).toBeInTheDocument();
    expect(screen.getByText('É a tua vez de perguntar a Bruno')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Resposta concluída' }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('does not let the listener complete the turn and hides the question until revealed', async () => {
    render(<GameScreen state={makeState({ you: 1 })} pending={false} canAct actionError={null} onComplete={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Resposta concluída' })).not.toBeInTheDocument();
    expect(screen.getByText('Ana vai perguntar-te')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /toca para ver/ }));
    expect(screen.getByText(question)).toBeVisible();
  });

  it('disables the button while a completion is in flight (no double completion)', () => {
    render(<GameScreen state={makeState()} pending canAct actionError={null} onComplete={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Resposta concluída' })).toBeDisabled();
  });

  it('shows level, progress and partner disconnection', () => {
    const state = makeState({
      currentLevel: 4,
      completedInLevel: 1,
      totalCompleted: 13,
      players: [
        { seat: 0, name: 'Ana', connected: true },
        { seat: 1, name: 'Bruno', connected: false },
      ],
    });
    render(<GameScreen state={state} pending={false} canAct actionError={null} onComplete={vi.fn()} />);
    expect(screen.getByText('Nível 4 de 10')).toBeInTheDocument();
    expect(screen.getByText('Pergunta 2 de 3')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '13');
    expect(screen.getByText(/Bruno perdeu a ligação/)).toBeInTheDocument();
  });
});
