import { createClosedWorkflow } from '../../examples/workflow-canvas/closed';
import { createEngine } from '../../examples/workflow-canvas/engine';
import {
  createCardTextures,
  releaseCardTextures,
} from '../../examples/workflow-canvas/cards';
import type { Appearance } from '../../examples/workflow-canvas/appearance';
import type { Graph, WorkflowNode } from '../../examples/workflow-canvas/graph';

// Adapter contracts only. Native tests separately use the unmodified engine,
// DefaultPlugins and the actual API document; these mocks certify no source owner.
jest.mock('../../examples/workflow-canvas/engine', () => ({
  createEngine: jest.fn(),
}));
jest.mock('../../examples/workflow-canvas/cards', () => ({
  createCardTextures: jest.fn(),
  releaseCardTextures: jest.fn(),
}));
const canvas = {} as HTMLCanvasElement;
const palettes = { light: {}, dark: {} };
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function mockEngine() {
  let graph: Graph;
  let document: WorkflowNode[];
  return {
    load: jest.fn(async (next: Graph) => {
      graph = next;
      document = structuredClone(next.nodes);
    }),
    move: jest.fn(async (value: WorkflowNode) => {
      document = document.map((n) => (n.id === value.id ? { ...value } : n));
      return true;
    }),
    select: jest.fn(async () => {}),
    setAppearance: jest.fn(async () => {}),
    resize: jest.fn(async () => true),
    view: jest.fn(async () => true),
    counts: () => ({ nodes: document.length, edges: graph.edges.length }),
    connections: () => [
      { start: { x: graph.nodes[0].x, y: graph.nodes[0].y } },
    ],
    documentSnapshot: () => structuredClone(document),
    dispose: jest.fn(async () => {}),
  };
}
let engine: ReturnType<typeof mockEngine>;
let windowDescriptor: PropertyDescriptor | undefined;
beforeEach(() => {
  jest.clearAllMocks();
  windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: new EventTarget(),
  });
  engine = mockEngine();
  (createEngine as jest.Mock).mockResolvedValue(engine);
  (createCardTextures as jest.Mock).mockResolvedValue(palettes);
});
afterEach(() => {
  if (windowDescriptor)
    Object.defineProperty(globalThis, 'window', windowDescriptor);
  else Reflect.deleteProperty(globalThis, 'window');
  jest.restoreAllMocks();
});

it('rejects caller objects before allocating, coercing or running proxy traps', async () => {
  const trap = jest.fn(() => {
    throw new Error('must not run');
  });
  const hostile = new Proxy({}, { get: trap, ownKeys: trap });
  await expect(createClosedWorkflow(canvas, hostile as number)).rejects.toThrow(
    TypeError,
  );
  await expect(
    createClosedWorkflow(canvas, 24, hostile as Appearance),
  ).rejects.toThrow(TypeError);
  expect(trap).not.toHaveBeenCalled();
  expect(createCardTextures).not.toHaveBeenCalled();
  expect(createEngine).not.toHaveBeenCalled();
});
it.each([0, 23, 2401, NaN, Infinity])(
  'rejects unsupported count %s before startup',
  async (count) => {
    await expect(createClosedWorkflow(canvas, count)).rejects.toThrow(
      RangeError,
    );
    expect(createCardTextures).not.toHaveBeenCalled();
  },
);
it('constructs recipes internally and returns detached observations without runtime objects', async () => {
  const workflow = await createClosedWorkflow(canvas);
  expect(createEngine).toHaveBeenCalledWith(canvas, palettes, 'light');
  expect(workflow.counts()).toEqual({ nodes: 24, edges: 24 });
  const snapshot = workflow.graphSnapshot();
  const document = workflow.documentSnapshot();
  snapshot.nodes[0].x = 999;
  snapshot.edges.length = 0;
  document[0].x = 888;
  expect(workflow.graphSnapshot().nodes[0].x).not.toBe(999);
  expect(workflow.documentSnapshot()[0].x).not.toBe(888);
  expect(workflow.graphSnapshot().edges).toHaveLength(24);
  expect(Object.keys(workflow)).toEqual([
    'replace',
    'positionIntent',
    'move',
    'select',
    'setAppearance',
    'view',
    'resize',
    'counts',
    'connections',
    'graphSnapshot',
    'documentSnapshot',
    'dispose',
  ]);
  await workflow.dispose();
});
it('validates commands without invoking caller accessors or altering intent', async () => {
  const workflow = await createClosedWorkflow(canvas);
  const trap = jest.fn(() => {
    throw new Error('must not run');
  });
  const hostile = new Proxy({}, { get: trap, ownKeys: trap });
  const original = workflow.graphSnapshot();
  await expect(workflow.move(hostile as string, 1, 2)).rejects.toThrow(
    TypeError,
  );
  await expect(workflow.move('node-0', hostile as number, 2)).rejects.toThrow(
    TypeError,
  );
  await expect(workflow.select(hostile as string)).rejects.toThrow(TypeError);
  await expect(workflow.setAppearance(hostile as Appearance)).rejects.toThrow(
    TypeError,
  );
  await expect(workflow.replace(hostile as number)).rejects.toThrow(TypeError);
  await expect(workflow.move('unknown', 1, 2)).rejects.toThrow(RangeError);
  for (const bad of [NaN, Infinity, -Infinity, Number.MAX_VALUE]) {
    await expect(workflow.move(original.nodes[0].id, bad, 2)).rejects.toThrow(
      RangeError,
    );
  }
  await expect(workflow.view(0, 0, 0)).rejects.toThrow(RangeError);
  await expect(workflow.view(0, 0, Number.MIN_VALUE)).rejects.toThrow(
    RangeError,
  );
  await expect(workflow.resize(100, -1)).rejects.toThrow(RangeError);
  expect(() =>
    workflow.positionIntent(original.nodes[0].id, 1, hostile as number),
  ).toThrow(TypeError);
  expect(workflow.graphSnapshot()).toEqual(original);
  expect(trap).not.toHaveBeenCalled();
  expect(engine.move).not.toHaveBeenCalled();
  await workflow.dispose();
});
it('keeps latest UI intent separate from an older applied movement and theme refresh', async () => {
  const workflow = await createClosedWorkflow(canvas);
  const id = workflow.graphSnapshot().nodes[0].id;
  const gate = deferred();
  const move = engine.move.getMockImplementation()!;
  engine.move.mockImplementationOnce(async (value) => {
    await gate.promise;
    return move(value);
  });
  workflow.positionIntent(id, 10, 20);
  const pending = workflow.move(id, 10, 20);
  workflow.positionIntent(id, 30, 40);
  await workflow.setAppearance('dark');
  expect(engine.load.mock.calls[0][0].nodes[0]).toMatchObject({ x: 30, y: 40 });
  gate.resolve();
  expect(await pending).toBe(true);
  expect(workflow.graphSnapshot().nodes[0]).toMatchObject({ x: 30, y: 40 });
  expect(workflow.documentSnapshot()[0]).toMatchObject({ x: 10, y: 20 });
  await workflow.move(id, 30, 40);
  expect(workflow.documentSnapshot()[0]).toMatchObject({ x: 30, y: 40 });
  await workflow.dispose();
});
it('rejects topology replacement across pending commands and rejects overlap while replacing', async () => {
  const workflow = await createClosedWorkflow(canvas);
  const gate = deferred();
  engine.select.mockImplementationOnce(() => gate.promise);
  const selection = workflow.select();
  await expect(workflow.replace(120)).rejects.toThrow(/pending/);
  gate.resolve();
  await selection;
  const loadGate = deferred();
  const load = engine.load.getMockImplementation()!;
  engine.load.mockImplementationOnce(async (graph) => {
    await loadGate.promise;
    await load(graph);
  });
  const replacement = workflow.replace(120);
  await expect(workflow.replace(600)).rejects.toThrow(/replacing/);
  await expect(workflow.move('node-0', 1, 2)).rejects.toThrow(/replacing/);
  expect(() => workflow.positionIntent('node-0', 1, 2)).toThrow(/replacing/);
  loadGate.resolve();
  expect(await replacement).toBe(true);
  expect(workflow.counts()).toEqual({ nodes: 120, edges: 120 });
  await workflow.dispose();
});
it('rejects overlapping themes, preserves failures and remains usable afterwards', async () => {
  const workflow = await createClosedWorkflow(canvas);
  const gate = deferred();
  const failure = new Error('original engine failure');
  engine.setAppearance.mockImplementationOnce(async () => {
    await gate.promise;
    throw failure;
  });
  const changing = workflow.setAppearance('dark');
  await expect(workflow.setAppearance('light')).rejects.toThrow(/pending/);
  const rejected = expect(changing).rejects.toBe(failure);
  gate.resolve();
  await rejected;
  expect(await workflow.setAppearance('light')).toBe(true);
  await workflow.dispose();
});
it('cancels pending completion and makes repeated/pagehide disposal idempotent', async () => {
  const workflow = await createClosedWorkflow(canvas);
  const gate = deferred();
  engine.select.mockImplementationOnce(() => gate.promise);
  const pending = workflow.select();
  window.dispatchEvent(new Event('pagehide'));
  const first = workflow.dispose();
  expect(workflow.dispose()).toBe(first);
  gate.resolve();
  expect(await pending).toBe(false);
  await first;
  expect(engine.dispose).toHaveBeenCalledTimes(1);
  expect(await workflow.replace(24)).toBe(false);
  expect(await workflow.move('node-0', 1, 2)).toBe(false);
  expect(() => workflow.documentSnapshot()).toThrow(/disposed/);
  expect(() => workflow.graphSnapshot()).toThrow(/disposed/);
});
it('releases textures that finish encoding after pagehide without starting the engine', async () => {
  let encoded!: (value: unknown) => void;
  (createCardTextures as jest.Mock).mockReturnValueOnce(
    new Promise((resolve) => {
      encoded = resolve;
    }),
  );
  const pending = createClosedWorkflow(canvas);
  window.dispatchEvent(new Event('pagehide'));
  encoded(palettes);
  await expect(pending).rejects.toThrow(/cancelled/);
  expect(releaseCardTextures).toHaveBeenCalledWith(palettes);
  expect(createEngine).not.toHaveBeenCalled();
});
it('disposes a late startup engine once before exposing any facade', async () => {
  let initialized!: (value: unknown) => void;
  (createEngine as jest.Mock).mockReturnValueOnce(
    new Promise((resolve) => {
      initialized = resolve;
    }),
  );
  const pending = createClosedWorkflow(canvas);
  await Promise.resolve();
  window.dispatchEvent(new Event('pagehide'));
  initialized(engine);
  await expect(pending).rejects.toThrow(/cancelled/);
  expect(engine.dispose).toHaveBeenCalledTimes(1);
  expect(engine.load).not.toHaveBeenCalled();
  expect(releaseCardTextures).not.toHaveBeenCalled();
});
it('preserves initial load failure and cleans the adopted engine even if teardown fails', async () => {
  const failure = new Error('load failed');
  engine.load.mockRejectedValueOnce(failure);
  engine.dispose.mockRejectedValueOnce(new Error('cleanup failed'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  await expect(createClosedWorkflow(canvas)).rejects.toBe(failure);
  expect(engine.dispose).toHaveBeenCalledTimes(1);
  expect(releaseCardTextures).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledTimes(1);
});
it('keeps separate constructor instances independent', async () => {
  const first = await createClosedWorkflow(canvas);
  const secondEngine = mockEngine();
  (createEngine as jest.Mock).mockResolvedValueOnce(secondEngine);
  const second = await createClosedWorkflow(canvas, 120, 'dark');
  const id = first.graphSnapshot().nodes[0].id;
  first.positionIntent(id, 3, 4);
  expect(second.graphSnapshot().nodes[0]).not.toMatchObject({ x: 3, y: 4 });
  await first.dispose();
  expect(second.counts()).toEqual({ nodes: 120, edges: 120 });
  await second.dispose();
});
