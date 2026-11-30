import {
  API,
  App,
  Commands,
  DefaultPlugins,
  DefaultRenderer3DPlugin,
  DefaultStateManagement,
  PreStartUp,
  System,
  system,
  Canvas,
  Camera,
  Font,
  InputPoint,
  World,
  AnimationExportOutput,
  Camera3D,
  Canvas3DScope,
  ExportFormat,
  downloadIcDocument,
  stringifyIcDocument,
  type Entity,
} from '@infinite-canvas-tutorial/ecs';
import { DownloadAnimationExport } from '../../../packages/webcomponents/src/systems/DownloadAnimationExport';
import { encodeGifFromCanvas } from '../../../packages/ecs/src/utils/animationExportCodec';
import { settleECSFrames } from './ecs-frames';
import { Event as CanvasEvent } from '../../../packages/webcomponents/src/event';

export type BinaryKind = 'ic' | 'glb' | 'glb-async' | 'animation';
const kind = new URLSearchParams(location.search).get('kind') as BinaryKind;
let api: API;
let app: App | undefined;
let world: World | undefined;
let target: Entity;
const element = document.createElement('div');
const notifications: { blob: Blob; fileName: string }[] = [];
element.addEventListener(CanvasEvent.SCREENSHOT_DOWNLOADED, (event) => {
  const { animationBlob, fileName } = (
    event as unknown as CustomEvent<{ animationBlob: Blob; fileName: string }>
  ).detail;
  notifications.push({ blob: animationBlob, fileName });
});
const requests: { download: boolean; fileName: string }[] = [];
let animation: Blob;
class EmitAnimation extends System {
  constructor() {
    super();
    this.query((q) => q.using(AnimationExportOutput).write);
    this.schedule((s) => s.before(DownloadAnimationExport));
  }
  execute() {
    for (const request of requests.splice(0))
      this.createEntity(AnimationExportOutput, {
        ...request,
        blob: animation,
        canvas: target,
      });
  }
}
if (kind === 'animation') {
  const canvas = document.querySelector<HTMLCanvasElement>('#canvas')!;
  canvas.width = 16;
  canvas.height = 8;
  const context = canvas.getContext('2d')!;
  animation = await encodeGifFromCanvas(
    () => canvas,
    2,
    5,
    (i) => {
      context.fillStyle = i ? '#00cc33' : '#cc0033';
      context.fillRect(0, 0, 16, 8);
    },
  );
  world = await World.create({
    defs: [
      Canvas,
      Camera,
      Font,
      InputPoint,
      AnimationExportOutput,
      EmitAnimation,
      DownloadAnimationExport,
    ],
    maxEntities: 128,
    maxLimboComponents: 128,
  });
  world.build((system) => {
    target = system.createEntity(Canvas, { api: { element } }).hold();
  });
} else {
  class Bootstrap extends System {
    access = this.query((q) => q.usingAll.write);
    initialize() {
      api = new API(new DefaultStateManagement(), new Commands(this));
      api.createCanvas({
        element: document.querySelector<HTMLCanvasElement>('#canvas')!,
        width: 160,
        height: 120,
        devicePixelRatio: 1,
      });
      api.createCamera({ x: 0, y: 0, zoom: 1 });
      const commands = new Commands(this);
      commands.spawn(
        new Camera3D({
          linked: true,
          projection: 'perspective',
          clearColor: false,
        }),
        new Canvas3DScope({ canvas: api.getCanvas() }),
      );
      commands.execute();
    }
  }
  app = new App({ maxEntities: 16384 }).addPlugins(
    ...DefaultPlugins,
    DefaultRenderer3DPlugin,
    () => {
      system(PreStartUp)(Bootstrap);
      system((s) => s.inAnyOrderWith(s.allSystems))(Bootstrap);
    },
  );
  await app.run();
  await api.initialized;
  await api.edit(
    (editor) =>
      editor.updateNodes([
        {
          id: 'box',
          type: 'rect',
          zIndex: 0,
          x: 20,
          y: 20,
          width: 80,
          height: 60,
          fills: [{ type: 'solid', value: '#2563eb' }],
          extrude3d: { depth: 20, z: 10 },
        },
      ]),
    { capture: 'NEVER' },
  );
  await settleECSFrames(api, 3);
}
const originalDocument = api?.exportIcDocument('binary-download-fixture');
const expected =
  kind === 'ic'
    ? [...new TextEncoder().encode(stringifyIcDocument(originalDocument))]
    : kind === 'animation'
    ? [...new Uint8Array(await animation.arrayBuffer())]
    : [...api.export({ format: ExportFormat.GLB, download: false })];

// Scope probes to transport, after real scene/encoder initialization.
const owned = new Set<string>(),
  active = new Set<string>();
let created = 0,
  revoked = 0;
const create = URL.createObjectURL.bind(URL),
  revoke = URL.revokeObjectURL.bind(URL);
URL.createObjectURL = (blob) => {
  const url = create(blob);
  owned.add(url);
  active.add(url);
  created++;
  return url;
};
URL.revokeObjectURL = (url) => {
  if (owned.has(url)) {
    active.delete(url);
    revoked++;
  }
  revoke(url);
};
const timers = new Map<number, number>();
const schedule = window.setTimeout.bind(window),
  cancel = window.clearTimeout.bind(window);
Object.defineProperty(window, 'setTimeout', {
  configurable: true,
  writable: true,
  value(fn: TimerHandler, delay?: number, ...args: unknown[]) {
    if (typeof fn !== 'function') return schedule(fn, delay, ...args);
    const id = schedule(() => {
      timers.delete(id);
      fn.apply(window, args);
    }, delay);
    timers.set(id, delay ?? 0);
    return id;
  },
});
window.clearTimeout = (id) => {
  if (id !== undefined) timers.delete(id);
  cancel(id);
};
let disposal: Promise<void> | undefined;
const harness = {
  expected,
  originalDocument,
  state: () => ({
    active: active.size,
    created,
    revoked,
    timers: [...timers.values()].filter((delay) => delay === 1000).length,
    anchors: document.querySelectorAll('a[download]').length,
    notifications: notifications.length,
  }),
  scene: () => api?.getNodes(),
  notifications: () =>
    notifications.map(({ blob, fileName }) => ({
      size: blob.size,
      type: blob.type,
      fileName,
    })),
  async download(download = true, fileName = 'scene.gif') {
    if (kind === 'ic')
      downloadIcDocument(
        api.exportIcDocument('binary-download-fixture'),
        'scene',
      );
    else if (kind === 'glb')
      return [...api.export({ format: ExportFormat.GLB, download })];
    else if (kind === 'glb-async')
      return [...(await api.exportGlb({ download }))];
    else {
      requests.push({ download, fileName });
      await world!.execute();
    }
  },
  dispose() {
    return (disposal ??= (async () => {
      if (api) await api.destroy();
      if (app) await app.exit();
      if (world) await world.terminate();
    })());
  },
};
Object.assign(window, { binaryDownload: harness });
document.querySelector('#status')!.textContent = 'Ready';
declare global {
  interface Window {
    binaryDownload: typeof harness;
    binaryDownloadCheckpoint?: ReturnType<typeof harness.state>;
  }
}
