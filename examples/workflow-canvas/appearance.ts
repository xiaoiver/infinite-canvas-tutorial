import type { NodeKind } from './graph';

/** VitePress-inspired tokens used by the documentation site. No font or theme network requests. */
export type Appearance = 'light' | 'dark';
export const appearances = {
  light: {
    background: '#f5f6fa',
    grid: '#eff0f5',
    card: '#ffffff',
    border: '#d4d8e2',
    text: '#3c3c43',
    muted: '#67676c',
    subtle: '#929295',
    soft: '#f6f6f7',
    brand: '#485fd0',
    line: '#939aaf',
  },
  dark: {
    background: '#18191f',
    grid: '#1b1c22',
    card: '#252730',
    border: '#3c3f44',
    text: '#dfdfd6',
    muted: '#98989f',
    subtle: '#808087',
    soft: '#292a31',
    brand: '#a8b1ff',
    line: '#787983',
  },
} as const;
export type CardTextures = Record<Appearance, Record<NodeKind, string>>;
export function initialAppearance(): Appearance {
  const requested = new URLSearchParams(location.search).get('theme');
  if (requested === 'light' || requested === 'dark') return requested;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function nodeAccent(kind: NodeKind, appearance: Appearance) {
  const light = {
    prompt: '#6f42c1',
    reference: '#915930',
    image: '#18794e',
    motion: '#3451b2',
    grade: '#b82762',
    output: '#946300',
  };
  const dark = {
    prompt: '#c8abfa',
    reference: '#e4be97',
    image: '#a2d5c4',
    motion: '#a8b1ff',
    grade: '#e2adc4',
    output: '#d8c5a4',
  };
  return (appearance === 'dark' ? dark : light)[kind];
}
