import { JSDOM } from 'jsdom';
import {
  API,
  App,
  DOMAdapter,
  DefaultRendererPlugin,
  RendererPlugin,
  System,
} from '../../packages/ecs/src';
import { createEngine } from '../../examples/workflow-canvas/engine';
import { makeGraph } from '../../examples/workflow-canvas/graph';
import type { CardTextures } from '../../examples/workflow-canvas/appearance';

it('the actual Workflow bootstrap finalizer cancels queued document edits and navigation without another frame', async () => {
  // Actual engine, App, API, edit queue and scene systems; only GPU setup and
  // readiness are replaced. Browser tests separately exercise native resources.
  const previousAdapter = DOMAdapter.get();
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const pixelRatio = Object.getOwnPropertyDescriptor(
    globalThis,
    'devicePixelRatio',
  );
  const { window } = new JSDOM();
  globalThis.window = window as unknown as Window & typeof globalThis;
  globalThis.document = window.document;
  Object.defineProperty(globalThis, 'devicePixelRatio', {
    configurable: true,
    value: 1,
  });
  DOMAdapter.set({
    ...previousAdapter,
    getWindow: () => window as unknown as Window & typeof globalThis,
    getDocument: () => window.document,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
  });
  class NoopRenderer extends System {}
  class NoopDevice extends System {}
  let app: App;
  const add = App.prototype.addPlugins;
  const registration = jest
    .spyOn(App.prototype, 'addPlugins')
    .mockImplementation(function (this: App, ...plugins) {
      return add.apply(
        this,
        plugins.map((plugin) =>
          plugin === DefaultRendererPlugin
            ? RendererPlugin.configure({
                rendererSystemCtor: NoopRenderer as any,
                setupDeviceSystemCtor: NoopDevice as any,
              })
            : plugin,
        ),
      );
    });
  jest
    .spyOn(API.prototype, 'initialized', 'get')
    .mockImplementation(function (this: API) {
      return Promise.resolve(this);
    });
  const destroy = jest.spyOn(API.prototype, 'destroy');
  const revoke = jest
    .spyOn(URL, 'revokeObjectURL')
    .mockImplementation(() => {});
  const textures = Object.fromEntries(
    ['light', 'dark'].map((mode) => [
      mode,
      Object.fromEntries(
        ['prompt', 'reference', 'image', 'motion', 'grade', 'output'].map(
          (kind) => [kind, `blob:${mode}-${kind}`],
        ),
      ),
    ]),
  ) as CardTextures;
  let engine: Awaited<ReturnType<typeof createEngine>>;
  try {
    engine = await createEngine(
      window.document.createElement('canvas'),
      textures,
    );
    app = registration.mock.contexts[0] as App;
    let loaded = false;
    const initial = engine.load(makeGraph(2400)).then(() => {
      loaded = true;
    });
    for (let i = 0; i < 100 && !loaded; i++) await app!.world.execute();
    expect(loaded).toBe(true);
    await initial;
    expect(engine.counts()).toEqual({ nodes: 2400, edges: 2400 });
    const replacement = engine.load(makeGraph(24));
    await app!.world.execute();
    expect(engine.counts().nodes).toBeLessThan(2400);
    expect(engine.counts().nodes).toBeGreaterThan(24);
    const applied = engine.documentSnapshot();
    const navigation = engine.view({ x: 10, y: 20, zoom: 0.5 });
    await engine.dispose();
    expect(destroy).not.toHaveBeenCalled();
    await replacement;
    expect(await navigation).toBe(false);
    expect(await engine.move(makeGraph(24).nodes[0])).toBe(false);
    expect(revoke).toHaveBeenCalledTimes(12);
    expect(engine.documentSnapshot()).toEqual(applied);
  } finally {
    await app?.exit();
    jest.restoreAllMocks();
    DOMAdapter.set(previousAdapter);
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
    if (pixelRatio)
      Object.defineProperty(globalThis, 'devicePixelRatio', pixelRatio);
    else Reflect.deleteProperty(globalThis, 'devicePixelRatio');
    window.close();
  }
});
