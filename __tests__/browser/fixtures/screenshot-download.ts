import {
  Canvas as CoreCanvas,
  Rect,
  ImageExporter,
  CheckboardStyle,
} from '../../../packages/core/src';
import {
  Canvas,
  Camera,
  InputPoint,
  Font,
  Screenshot,
  World,
  System,
  type Entity,
} from '@infinite-canvas-tutorial/ecs';
import { DownloadScreenshot } from '../../../packages/webcomponents/src/systems/DownloadScreenshot';
import { Event } from '../../../packages/webcomponents/src/event';

// Observe the real native URL registry. Do not replace the encoder or download.
const active = new Set<string>();
const creates: string[] = [],
  revokes: string[] = [];
const create = URL.createObjectURL,
  revoke = URL.revokeObjectURL;
URL.createObjectURL = function (blob) {
  const url = create.call(this, blob);
  creates.push(url);
  active.add(url);
  return url;
};
URL.revokeObjectURL = function (url) {
  revokes.push(url);
  active.delete(url);
  return revoke.call(this, url);
};

const core = await new CoreCanvas({
  canvas: document.querySelector('canvas')!,
  devicePixelRatio: 1,
  checkboardStyle: CheckboardStyle.NONE,
}).initialized;
core.appendChild(
  new Rect({ x: 0, y: 0, width: 48, height: 32, fill: '#2563eb' }),
);
core.render();
const exporter = new ImageExporter({
  canvas: core,
  defaultFilename: 'core-screenshot',
});
const png = await core.toDataURL({ type: 'image/png', grid: false });
const svg = exporter.toSVGDataURL({ grid: false });
// Exercise the actual ECS output consumer in a real World, without replacing
// its query or calling a private method. The payload comes from the Core scene;
// renderer encoding/LOD accuracy has separate Core/ECS export regressions.
const requests: { dataURL: string; svg: string; download: boolean }[] = [];
class EmitScreenshots extends System {
  constructor() {
    super();
    this.query((q) => q.using(Screenshot).write);
    this.schedule((s) => s.before(DownloadScreenshot));
  }
  execute() {
    for (const request of requests.splice(0))
      this.createEntity(Screenshot, { canvas: target, ...request });
  }
}
const world = await World.create({
  defs: [
    Canvas,
    Camera,
    InputPoint,
    Font,
    Screenshot,
    EmitScreenshots,
    DownloadScreenshot,
  ],
  maxEntities: 128,
  maxLimboComponents: 128,
});
let target: Entity;
const element = document.createElement('div');
const notifications: { dataURL: string; svg: string }[] = [];
element.addEventListener(Event.SCREENSHOT_DOWNLOADED, (event) =>
  notifications.push(event.detail),
);
world.build((system) => {
  target = system.createEntity(Canvas, { api: { element } }).hold();
});
const backend = new URLSearchParams(location.search).get('backend');
const harness = {
  png,
  svg,
  state: () => ({
    active: active.size,
    created: creates.length,
    revoked: revokes.length,
    notifications: notifications.length,
  }),
  async download(format: 'png' | 'svg' = 'png', download = true) {
    const dataURL = format === 'png' ? png : svg;
    if (backend === 'core') {
      exporter.downloadImage({ dataURL });
    } else {
      requests.push({
        dataURL,
        svg: format === 'svg' ? svg : '',
        download,
      });
      await world.execute();
    }
  },
  async dispose() {
    await world.terminate();
    core.destroy();
  },
};
Object.assign(window, { screenshotDownload: harness });
document.querySelector('output')!.textContent = 'Ready';
declare global {
  interface Window {
    screenshotDownload: typeof harness;
  }
}
