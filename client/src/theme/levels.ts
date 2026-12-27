/**
 * Visual identity per level: the palette travels from a sunny, playful coral
 * (level 0) to a deep night blue (level 10), mirroring the conversation getting deeper.
 */
export interface LevelTheme {
  from: string;
  to: string;
  /** Whether text placed directly on the gradient should be light. */
  dark: boolean;
  symbol: string;
}

const THEMES: LevelTheme[] = [
  { from: '#FFC46B', to: '#FF7A6B', dark: false, symbol: '☀' },
  { from: '#FFA88B', to: '#FF6F91', dark: false, symbol: '✿' },
  { from: '#F79BC0', to: '#C86DD7', dark: false, symbol: '✦' },
  { from: '#E58BC8', to: '#A26BE0', dark: true, symbol: '❀' },
  { from: '#C58CF5', to: '#8E6CF0', dark: true, symbol: '◐' },
  { from: '#A08AF5', to: '#6C7EF0', dark: true, symbol: '☄' },
  { from: '#8790F0', to: '#5468D4', dark: true, symbol: '❍' },
  { from: '#6F7EDB', to: '#4453A8', dark: true, symbol: '☾' },
  { from: '#5966B8', to: '#34407F', dark: true, symbol: '✧' },
  { from: '#46519A', to: '#2A2F63', dark: true, symbol: '∞' },
  { from: '#343873', to: '#1B1838', dark: true, symbol: '★' },
];

export function levelTheme(level: number): LevelTheme {
  return THEMES[Math.max(0, Math.min(level, THEMES.length - 1))]!;
}

export function levelGradient(level: number, angle = 160): string {
  const theme = levelTheme(level);
  return `linear-gradient(${angle}deg, ${theme.from}, ${theme.to})`;
}
