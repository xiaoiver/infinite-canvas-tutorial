import type { NodeKind } from './graph';

/** Shared paths keep raster card and DOM inspector symbols consistent. */
export const nodeIcons: Record<NodeKind, string> = {
  prompt: 'M5 5h14M12 5v14M8 19h8',
  reference: 'M12 3 21 12 12 21 3 12Z M12 8v8M8 12h8',
  image: 'M4 4h16v16H4Z M4 16l5-5 4 4 3-3 4 4 M15 8h.01',
  motion: 'M4 18 18 4M8 4h10v10',
  grade: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 3v18M8 5v14',
  output: 'M8 5 19 12 8 19Z',
};

export function nodeIcon(kind: NodeKind) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${nodeIcons[kind]}"/></svg>`;
}

export function playbackIcon(playing: boolean) {
  const path = playing ? 'M8 5v14M16 5v14' : nodeIcons.output;
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
}
