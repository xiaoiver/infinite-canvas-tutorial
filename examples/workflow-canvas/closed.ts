import type { Appearance } from './appearance';
import { createCardTextures, releaseCardTextures } from './cards';
import { createEngine, type Engine } from './engine';
import { makeGraph, indexGraph, type Graph } from './graph';

function countValue(value: number): void {
  if (typeof value !== 'number') throw new TypeError('Expected a node count');
  if (![24, 120, 600, 2400].includes(value))
    throw new RangeError('Supported node counts: 24, 120, 600, 2400');
}
function numberValue(value: number, positive = false): void {
  if (typeof value !== 'number') throw new TypeError('Expected a number');
  if (
    !Number.isFinite(value) ||
    !Number.isFinite(Math.fround(value)) ||
    (positive && Math.fround(value) <= 0)
  )
    throw new RangeError(
      'Expected a finite renderer coordinate or positive size',
    );
}
function appearanceValue(value: Appearance): void {
  if (value !== 'light' && value !== 'dark')
    throw new TypeError('Expected light or dark');
}

/**
 * Closed caller boundary for the existing, unqualified Workflow source.
 * Recipes, textures and live UI intent stay inside this constructor. The API
 * document and full comparison path are unchanged; this is not a source owner.
 */
export async function createClosedWorkflow(
  canvas: HTMLCanvasElement,
  count = 24,
  appearance: Appearance = 'light',
) {
  // Do not coerce caller objects or create resources before primitive admission.
  countValue(count);
  appearanceValue(appearance);
  let disposed = false;
  let engine: Engine | undefined;
  let graph: Graph | undefined;
  let nodes = new Map<string, Graph['nodes'][number]>();
  let loading = false;
  let pending = 0;
  let changingAppearance = false;
  let disposal: Promise<void> | undefined;
  function open(): void {
    if (disposed) throw new Error('Workflow is disposed');
  }
  function ready(): void {
    open();
    if (loading) throw new Error('Workflow is replacing its graph');
  }
  function node(id: string) {
    if (typeof id !== 'string') throw new TypeError('Expected a node ID');
    const value = nodes.get(id);
    if (!value) throw new RangeError('Unknown Workflow node');
    return value;
  }
  async function applied(work: () => Promise<unknown>): Promise<boolean> {
    pending++;
    try {
      const result = await work();
      return !disposed && result !== false;
    } finally {
      pending--;
    }
  }
  function dispose(): Promise<void> {
    if (disposal) return disposal;
    disposed = true;
    window.removeEventListener('pagehide', onPageHide);
    graph = undefined;
    nodes.clear();
    // Startup may still be encoding textures or awaiting engine initialization.
    // That continuation releases its own result before exposing a facade.
    if (!engine) return Promise.resolve();
    disposal = engine.dispose();
    return disposal;
  }
  function onPageHide() {
    void dispose().catch((error) => console.error(error));
  }
  window.addEventListener('pagehide', onPageHide);
  try {
    const textures = await createCardTextures();
    if (disposed) {
      releaseCardTextures(textures);
      throw new Error('Workflow startup was cancelled');
    }
    // createEngine adopts the palettes, including cleanup on startup failure.
    engine = await createEngine(canvas, textures, appearance);
    if (disposed) {
      await dispose();
      throw new Error('Workflow startup was cancelled');
    }
    graph = makeGraph(count);
    nodes = indexGraph(graph).nodesById;
    await engine.load(graph);
    if (disposed) {
      await dispose();
      throw new Error('Workflow startup was cancelled');
    }
  } catch (error) {
    // Preserve the original failure even when teardown also fails.
    try {
      await dispose();
    } catch (cleanupError) {
      console.error(cleanupError);
    }
    throw error;
  }
  const runtime = engine;
  return {
    async replace(nextCount: number): Promise<boolean> {
      if (disposed) return false;
      countValue(nextCount);
      ready();
      if (pending) throw new Error('Workflow commands are still pending');
      loading = true;
      try {
        graph = makeGraph(nextCount);
        nodes = indexGraph(graph).nodesById;
        await runtime.load(graph);
        return !disposed;
      } finally {
        loading = false;
      }
    },
    positionIntent(id: string, x: number, y: number): void {
      ready();
      numberValue(x);
      numberValue(y);
      const target = node(id);
      target.x = x;
      target.y = y;
    },
    async move(id: string, x: number, y: number): Promise<boolean> {
      if (disposed) return false;
      ready();
      numberValue(x);
      numberValue(y);
      // A completion must never replace newer UI intent with this event.
      const event = { ...node(id), x, y };
      return applied(() => runtime.move(event));
    },
    async select(id?: string): Promise<boolean> {
      if (disposed) return false;
      ready();
      const target = id === undefined ? undefined : { ...node(id) };
      return applied(() => runtime.select(target));
    },
    async setAppearance(mode: Appearance): Promise<boolean> {
      if (disposed) return false;
      ready();
      appearanceValue(mode);
      if (changingAppearance)
        throw new Error('Appearance change is still pending');
      changingAppearance = true;
      try {
        return await applied(() => runtime.setAppearance(mode));
      } finally {
        changingAppearance = false;
      }
    },
    async view(x: number, y: number, zoom: number): Promise<boolean> {
      if (disposed) return false;
      ready();
      numberValue(x);
      numberValue(y);
      numberValue(zoom, true);
      return applied(() => runtime.view({ x, y, zoom }));
    },
    async resize(width: number, height: number): Promise<boolean> {
      if (disposed) return false;
      ready();
      numberValue(width, true);
      numberValue(height, true);
      return applied(() => runtime.resize(width, height));
    },
    counts() {
      open();
      return runtime.counts();
    },
    connections() {
      open();
      return runtime.connections();
    },
    graphSnapshot(): Graph {
      open();
      return structuredClone(graph!);
    },
    documentSnapshot() {
      open();
      return runtime.documentSnapshot();
    },
    dispose,
  };
}
export type ClosedWorkflow = Awaited<ReturnType<typeof createClosedWorkflow>>;
