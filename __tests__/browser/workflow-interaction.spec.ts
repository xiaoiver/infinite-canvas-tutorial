import { Buffer } from 'node:buffer';
import { PNG } from 'pngjs';
import { expect, type Page } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import { installProbes } from './fixtures/probes';
import {
  makeGraph,
  type Graph,
  type View,
} from '../../examples/workflow-canvas/graph';
import type {} from '../../examples/workflow-canvas/main';

declare global {
  interface Window {
    workflowOwnership(): { urls: number; frames: number };
    workflowPaletteURLs(): number;
    workflowTextureEncodingState(): {
      completed: number;
      created: number;
      revoked: number;
      active: number;
    };
  }
}

test.use({
  viewport: { width: 1500, height: 980 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
});
const snapshot = (page: Page) =>
  page.evaluate(() => window.workflowDemo.snapshot());
type WorkflowExport = {
  version: number;
  example: string;
  nodes: Graph['nodes'];
  edges: Graph['edges'];
  settings: Record<string, { prompt: string }>;
  view: View;
};
async function exportGraph(
  page: Page,
  root: Pick<Page, 'locator'> = page,
): Promise<WorkflowExport> {
  const pending = page.waitForEvent('download');
  await root.locator('#export').click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('frame-workflow.json');
  const body = await download.createReadStream();
  if (!body) throw new Error('Export download has no body');
  const chunks: Buffer[] = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function nodePoint(page: Page, id: string) {
  const state = await snapshot(page);
  const node = state.positions.find((n) => n.id === id)!;
  const box = (await page.locator('#canvas').boundingBox())!;
  const x = (node.x - state.view.x + 90) * state.view.zoom;
  const y = (node.y - state.view.y + 30) * state.view.zoom;
  expect(x).toBeGreaterThan(20);
  expect(x).toBeLessThan(box.width - 20);
  expect(y).toBeGreaterThan(180);
  expect(y).toBeLessThan(box.height - 20);
  return { x: box.x + x, y: box.y + y };
}

test('2400-node Workflow preserves drag connections, node settings and exported data after navigation and scene replacement', async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(installProbes, { resourceStacks: false });
  // This fixture loads the shipped markup and entry, with no benchmark hooks.
  await page.goto('/workflow-startup.html');
  await page.waitForFunction(() => window.workflowDemo?.snapshot().ready);
  const graph = makeGraph(2400);
  const widths = Object.fromEntries(
    graph.nodes.slice(0, 6).map((n) => [n.id, n.width]),
  );
  const edgeIds = graph.edges.slice(0, 6).map((e) => e.id);
  async function connected() {
    await expect
      .poll(
        async () => {
          const state = await page.evaluate(() => ({
            positions: window.workflowDemo.snapshot().positions,
            connections: window.workflowDemo.connections(),
          }));
          if (state.connections.map((e) => e.id).join() !== edgeIds.join())
            return Infinity;
          const positions = new Map(state.positions.map((n) => [n.id, n]));
          return Math.max(
            ...state.connections.flatMap((edge) => {
              const from = positions.get(edge.fromId)!,
                to = positions.get(edge.toId)!;
              return [
                Math.hypot(
                  edge.start.x - edge.sourcePort.x,
                  edge.start.y - edge.sourcePort.y,
                ),
                Math.hypot(
                  edge.end.x - edge.targetPort.x,
                  edge.end.y - edge.targetPort.y,
                ),
                Math.hypot(
                  edge.sourcePort.x - from.x - widths[from.id] + 3,
                  edge.sourcePort.y - from.y - 46,
                ),
                Math.hypot(
                  edge.targetPort.x - to.x - 3,
                  edge.targetPort.y - to.y - 46,
                ),
              ];
            }),
          );
        },
        {
          message:
            'rendered curve endpoints and ports must follow the current card positions',
        },
      )
      .toBeLessThan(0.05);
  }
  await page.locator('#scale').selectOption('2400');
  await page.waitForFunction(() => {
    const s = window.workflowDemo.snapshot();
    return (
      s.ready &&
      s.nodes === 2400 &&
      s.edges === 2400 &&
      s.renderedNodes === 2400 &&
      s.renderedEdges === 2400
    );
  });
  await page.locator('#overview').click();
  const overview = await snapshot(page);
  await page.locator('#fit').click();
  await expect
    .poll(async () => (await snapshot(page)).view.zoom)
    .toBeGreaterThan(overview.view.zoom);
  const beforeZoom = await snapshot(page);
  const box = (await page.locator('#canvas').boundingBox())!;
  const anchor = { x: box.width / 2, y: box.height / 2 };
  await page.mouse.move(box.x + anchor.x, box.y + anchor.y);
  await page.mouse.wheel(0, -90);
  await expect
    .poll(async () => (await snapshot(page)).view.zoom)
    .toBeGreaterThan(beforeZoom.view.zoom);
  const zoomed = await snapshot(page);
  expect(zoomed.view.x + anchor.x / zoomed.view.zoom).toBeCloseTo(
    beforeZoom.view.x + anchor.x / beforeZoom.view.zoom,
    3,
  );
  expect(zoomed.view.y + anchor.y / zoomed.view.zoom).toBeCloseTo(
    beforeZoom.view.y + anchor.y / beforeZoom.view.zoom,
    3,
  );
  await page.locator('[data-tool="hand"]').click();
  await page.mouse.move(box.x + anchor.x, box.y + anchor.y);
  await page.mouse.down();
  await page.mouse.move(box.x + anchor.x + 80, box.y + anchor.y + 40, {
    steps: 4,
  });
  await page.mouse.up();
  await expect
    .poll(async () => (await snapshot(page)).view.x)
    .toBeCloseTo(zoomed.view.x - 80 / zoomed.view.zoom, 2);
  await page.locator('[data-tool="select"]').click();
  await connected();

  const beforeDrag = await snapshot(page);
  const id = 'node-0-2',
    node = beforeDrag.positions.find((n) => n.id === id)!;
  const point = await nodePoint(page, id),
    dx = 56,
    dy = -28;
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  for (let step = 1; step <= 3; step++) {
    await page.mouse.move(
      point.x + (dx * step) / 3,
      point.y + (dy * step) / 3,
      { steps: 2 },
    );
    await connected();
  }
  await page.mouse.up();
  await connected();
  expect((await snapshot(page)).selected).toBe(id);
  const edited = (await snapshot(page)).positions.find((n) => n.id === id)!;
  expect(edited.x).toBeCloseTo(node.x + dx / beforeDrag.view.zoom, 2);
  expect(edited.y).toBeCloseTo(node.y + dy / beforeDrag.view.zoom, 2);
  const prompt = 'Keep this 2400-node scene edit after selecting another card.';
  await page.locator('#prompt').fill(prompt);
  await page.locator('#apply').click();
  for (const selected of ['node-0-3', id]) {
    const at = await nodePoint(page, selected);
    await page.mouse.click(at.x, at.y);
    await expect
      .poll(async () => (await snapshot(page)).selected)
      .toBe(selected);
    if (selected !== id)
      await expect(page.locator('#prompt')).not.toHaveValue(prompt);
  }
  await expect(page.locator('#prompt')).toHaveValue(prompt);
  const exported = await exportGraph(page);
  expect(exported).toMatchObject({ version: 1, example: 'FRAME' });
  expect(exported.edges).toEqual(graph.edges);
  expect(exported.nodes).toEqual(
    graph.nodes.map((n) =>
      n.id === id ? { ...n, x: edited.x, y: edited.y } : n,
    ),
  );
  expect(exported.settings[id].prompt).toBe(prompt);
  expect(Object.keys(exported.settings)).toEqual([id]);
  expect(exported.view).toEqual((await snapshot(page)).view);

  await page.locator('#scale').selectOption('24');
  await page.waitForFunction(() => {
    const s = window.workflowDemo.snapshot();
    return s.ready && s.renderedNodes === 24 && s.renderedEdges === 24;
  });
  await connected();
  const reduced = await exportGraph(page),
    small = makeGraph(24);
  expect(reduced.nodes).toEqual(small.nodes);
  expect(reduced.edges).toEqual(small.edges);
  // Reused IDs belong to the replacement graph, and a moved neighbor must
  // continue using the current UI node rather than a cached movement copy.
  await page.locator('#fit').click();
  for (const nextId of ['node-0-2', 'node-0-3', 'node-0-2']) {
    const start = await snapshot(page);
    const initial = start.positions.find((n) => n.id === nextId)!;
    const at = await nodePoint(page, nextId);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (let step = 1; step <= 3; step++) {
      await page.mouse.move(at.x + step * 9, at.y - step * 3);
      await connected();
    }
    await page.mouse.up();
    await connected();
    const moved = (await snapshot(page)).positions.find(
      (n) => n.id === nextId,
    )!;
    expect(moved.x).toBeCloseTo(initial.x + 27 / start.view.zoom, 2);
    expect(moved.y).toBeCloseTo(initial.y - 9 / start.view.zoom, 2);
  }
  const positions = new Map(
    (await snapshot(page)).positions.map((n) => [n.id, n]),
  );
  const replaced = await exportGraph(page);
  expect(replaced.edges).toEqual(small.edges);
  expect(replaced.nodes).toEqual(
    small.nodes.map((n) => {
      const point = positions.get(n.id);
      return point ? { ...n, x: point.x, y: point.y } : n;
    }),
  );
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect
    .poll(() => page.evaluate(() => window.lifecycleProbes.leaks()))
    .toEqual([]);
  expect((await snapshot(page)).ready).toBe(false);
  expect(errors).toEqual([]);
});

test('Workflow texture encoding failure releases sources that complete after startup has failed', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const urls = new Set<string>();
    let completed = 0,
      calls = 0,
      created = 0,
      revoked = 0;
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
      if (++calls === 1) {
        queueMicrotask(() => {
          callback(null);
          completed++;
        });
        return;
      }
      encode.call(
        this,
        (blob) =>
          setTimeout(() => {
            callback(blob);
            completed++;
          }, 30),
        ...args,
      );
    };
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      urls.add(url);
      created++;
      return url;
    };
    URL.revokeObjectURL = (url) => {
      if (urls.delete(url)) revoked++;
      revoke(url);
    };
    window.workflowTextureEncodingState = () => ({
      completed,
      created,
      revoked,
      active: urls.size,
    });
  });
  await page.goto('/workflow-startup.html');
  await expect(page.locator('#loading')).toContainText(
    'Card texture encoding failed',
  );
  await page.waitForFunction(
    () => window.workflowTextureEncodingState().completed === 12,
  );
  expect(
    await page.evaluate(() => window.workflowTextureEncodingState()),
  ).toEqual({ completed: 12, created: 11, revoked: 11, active: 0 });
  await expect(page.locator('#metrics-state')).toHaveText('渲染不可用');
  expect((await snapshot(page)).ready).toBe(false);
  expect((await snapshot(page)).frames).toBe(0);
});

test('Workflow appearance changes preserve edits, camera, selection and exports and release both palettes', async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(installProbes, { resourceStacks: false });
  await page.addInitScript(() => {
    const urls = new Set<string>();
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      revoke(url);
    };
    window.workflowPaletteURLs = () => urls.size;
  });
  await page.route('**/workflow-theme-shell.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html><body style="margin:0"><iframe title="Workflow" src="/workflow-startup.html?theme=light" style="border:0;width:100vw;height:100vh"></iframe></body></html>',
    }),
  );
  await page.goto('/workflow-theme-shell.html');
  const frame = page
    .frames()
    .find((f) => f.url().includes('workflow-startup.html'))!;
  await frame.waitForFunction(() => window.workflowDemo?.snapshot().ready);
  await frame.locator('#scale').selectOption('120');
  await frame.waitForFunction(
    () =>
      window.workflowDemo.snapshot().ready &&
      window.workflowDemo.snapshot().nodes === 120,
  );
  const state = await frame.evaluate(() => window.workflowDemo.snapshot());
  const box = (await frame.locator('#canvas').boundingBox())!;
  const node = state.positions[0];
  const x = box.x + (node.x - state.view.x + 90) * state.view.zoom;
  const y = box.y + (node.y - state.view.y + 30) * state.view.zoom;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 24, y + 12, { steps: 3 });
  await page.mouse.up();
  await frame
    .locator('#prompt')
    .fill('Keep this edit across appearance changes.');
  await frame.locator('#apply').click();
  const before = await exportGraph(page, frame);
  const selected = await frame.evaluate(
    () => window.workflowDemo.snapshot().selected,
  );
  for (const appearance of ['dark', 'light', 'dark']) {
    await page.evaluate(
      (appearance) =>
        document
          .querySelector('iframe')!
          .contentWindow!.postMessage(
            { type: 'workflow-appearance', appearance },
            location.origin,
          ),
      appearance,
    );
    await expect(frame.locator('html')).toHaveAttribute(
      'data-theme',
      appearance,
    );
    await frame.waitForFunction(() => window.workflowDemo.snapshot().ready);
    await expect
      .poll(async () => {
        const pixels = PNG.sync.read(
          await frame.locator('#canvas').screenshot(),
        );
        const red = pixels.data[(150 * pixels.width + pixels.width - 8) * 4];
        return appearance === 'dark' ? red < 60 : red > 235;
      })
      .toBe(true);
    expect(await exportGraph(page, frame)).toEqual(before);
    expect(
      await frame.evaluate(() => window.workflowDemo.snapshot().selected),
    ).toBe(selected);
  }
  await expect
    .poll(() => frame.evaluate(() => window.workflowPaletteURLs()))
    .toBe(12);
  await frame.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect
    .poll(() => frame.evaluate(() => window.workflowPaletteURLs()))
    .toBe(0);
  await expect
    .poll(() => frame.evaluate(() => window.lifecycleProbes.leaks()))
    .toEqual([]);
  expect(errors).toEqual([]);
});

test('Workflow phone controls remain reachable and the run icon survives a full demo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/workflow-startup.html');
  await page.waitForFunction(() => window.workflowDemo?.snapshot().ready);
  await expect(page.locator('.inspector')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  const performance = (await page.locator('.performance').boundingBox())!;
  const zoom = (await page.locator('.zoom-control').boundingBox())!;
  expect(performance.y + performance.height).toBeLessThan(zoom.y);
  for (const control of [
    '#scale',
    '#benchmark',
    '#zoom-in',
    '#overview',
    '#run',
  ]) {
    const box = (await page.locator(control).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
  }
  const before = (await snapshot(page)).view.zoom;
  await page.locator('#zoom-in').click();
  await expect
    .poll(async () => (await snapshot(page)).view.zoom)
    .toBeGreaterThan(before);
  await page.locator('#benchmark').click();
  await expect(page.locator('#toast')).toContainText('减少动态效果');
  await page.locator('#run').click();
  await expect(page.locator('#run')).toBeEnabled();
  await expect(page.locator('#run-label')).toHaveText('演示运行');
  await expect(page.locator('#run svg')).toHaveCount(1);
  await page.locator('#help').click();
  await expect(page.locator('#help-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#help-dialog')).toBeHidden();
});

for (const [initial, target] of [
  [24, 2400],
  [2400, 24],
] as const)
  test(`Workflow pagehide during partial ${initial} → ${target} replacement releases resources and stops queued work`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(installProbes, { resourceStacks: false });
    await page.addInitScript(() => {
      const urls = new Set<string>(),
        frames = new Set<number>();
      const create = URL.createObjectURL.bind(URL),
        revoke = URL.revokeObjectURL.bind(URL);
      const request = requestAnimationFrame.bind(window),
        cancel = cancelAnimationFrame.bind(window);
      URL.createObjectURL = (blob) => {
        const url = create(blob);
        urls.add(url);
        return url;
      };
      URL.revokeObjectURL = (url) => {
        urls.delete(url);
        revoke(url);
      };
      window.requestAnimationFrame = (fn) => {
        const id = request((time) => {
          frames.delete(id);
          fn.call(window, time);
        });
        frames.add(id);
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        frames.delete(id);
        cancel(id);
      };
      window.workflowOwnership = () => ({
        urls: urls.size,
        frames: frames.size,
      });
    });
    await page.goto('/workflow-startup.html');
    await page.waitForFunction(() => window.workflowDemo?.snapshot().ready);
    if (initial !== 24) {
      await page.locator('#scale').selectOption(String(initial));
      await page.waitForFunction((count) => {
        const state = window.workflowDemo.snapshot();
        return (
          state.ready &&
          state.renderedNodes === count &&
          state.renderedEdges === count
        );
      }, initial);
    }
    const ownership = await page.evaluate(() => window.workflowOwnership());
    expect(ownership.urls).toBeGreaterThan(0);
    expect(ownership.frames).toBeGreaterThan(0);
    await expect
      .poll(() => page.evaluate(() => window.lifecycleProbes.leaks()))
      .not.toEqual([]);
    await page.locator('#scale').selectOption(String(target));
    // Observe a real partial commit and close in that same callback. No elapsed
    // delay or renderer/editor substitution decides the cancellation point.
    const checkpoint = await page.waitForFunction(
      ({ initial, target }) => {
        const state = window.workflowDemo.snapshot();
        if (
          state.ready ||
          state.renderedNodes <= Math.min(initial, target) ||
          state.renderedNodes >= Math.max(initial, target)
        )
          return;
        window.dispatchEvent(new Event('pagehide'));
        return state;
      },
      { initial, target },
    );
    const partial = (await checkpoint.jsonValue())!;
    await checkpoint.dispose();
    expect(partial.ready).toBe(false);
    expect(partial.nodes).toBe(initial);
    expect(partial.renderedNodes).toBeGreaterThan(Math.min(initial, target));
    expect(partial.renderedNodes).toBeLessThan(Math.max(initial, target));
    await expect
      .poll(() => page.evaluate(() => window.lifecycleProbes.leaks()))
      .toEqual([]);
    await expect
      .poll(() => page.evaluate(() => window.workflowOwnership()))
      .toEqual({ urls: 0, frames: 0 });
    const settled = await snapshot(page);
    // Cross two browser frames after shutdown; late load continuations must not
    // restart rendering or replace the last committed application graph.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    expect((await snapshot(page)).frames).toBe(settled.frames);
    expect((await snapshot(page)).nodes).toBe(initial);
    expect((await snapshot(page)).ready).toBe(false);
    expect(await page.evaluate(() => window.lifecycleProbes.leaks())).toEqual(
      [],
    );
    expect(await page.evaluate(() => window.workflowOwnership())).toEqual({
      urls: 0,
      frames: 0,
    });
    expect(errors).toEqual([]);
  });

type DownloadOwnership = {
  active: number;
  created: number;
  revoked: number;
  downloadTimers: number;
  toastTimers: number;
};
declare global {
  interface Window {
    workflowDownloadOwnership(): DownloadOwnership;
    workflowDownloadCheckpoint?: DownloadOwnership;
  }
}
function installDownloadProbe() {
  const owned = new Set<string>(),
    active = new Set<string>();
  const timers = new Map<number, number>();
  let created = 0,
    revoked = 0;
  const create = URL.createObjectURL.bind(URL),
    revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (blob) => {
    const url = create(blob);
    if (blob instanceof Blob && blob.type === 'application/json') {
      owned.add(url);
      active.add(url);
      created++;
    }
    return url;
  };
  URL.revokeObjectURL = (url) => {
    if (owned.has(url)) {
      active.delete(url);
      revoked++;
    }
    revoke(url);
  };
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
  window.workflowDownloadOwnership = () => ({
    active: active.size,
    created,
    revoked,
    downloadTimers: [...timers.values()].filter((delay) => delay === 1000)
      .length,
    toastTimers: [...timers.values()].filter((delay) => delay === 3300).length,
  });
}
async function interruptDownload(
  page: Page,
  mode: 'throw' | 'exit' | 'exit-throw' | 'after',
) {
  await page.evaluate((mode) => {
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLAnchorElement.prototype,
      'click',
    );
    const click = HTMLAnchorElement.prototype.click;
    Object.defineProperty(HTMLAnchorElement.prototype, 'click', {
      configurable: true,
      value(this: HTMLAnchorElement) {
        // Restore before invoking application callbacks or the native download.
        if (descriptor)
          Object.defineProperty(
            HTMLAnchorElement.prototype,
            'click',
            descriptor,
          );
        else
          delete (HTMLAnchorElement.prototype as Partial<HTMLAnchorElement>)
            .click;
        if (mode === 'after') {
          click.call(this);
          queueMicrotask(() => {
            window.workflowDownloadCheckpoint =
              window.workflowDownloadOwnership();
            window.dispatchEvent(new Event('pagehide'));
          });
          return;
        }
        if (mode !== 'throw') window.dispatchEvent(new Event('pagehide'));
        if (mode !== 'exit')
          throw new Error('injected JSON download activation failure');
      },
    });
  }, mode);
  await page.locator('#export').click();
}

test.describe('Workflow JSON download ownership', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(installProbes, { resourceStacks: false });
    await page.addInitScript(installDownloadProbe);
    await page.goto('/workflow-startup.html');
    await page.waitForFunction(() => window.workflowDemo?.snapshot().ready);
    await expect
      .poll(() => page.evaluate(() => window.lifecycleProbes.leaks()))
      .not.toEqual([]);
    expect(
      await page.evaluate(() => window.workflowDownloadOwnership()),
    ).toMatchObject({ active: 0, created: 0, revoked: 0, downloadTimers: 0 });
  });

  test('failed activation releases JSON URL, preserves navigation and permits a complete retry', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const initial = await snapshot(page);
    await interruptDownload(page, 'throw');
    expect(
      await page.evaluate(() => window.workflowDownloadOwnership()),
    ).toMatchObject({ active: 0, created: 1, revoked: 1, downloadTimers: 0 });
    await expect(page.locator('#toast')).toHaveText(
      '操作失败：injected JSON download activation failure',
    );
    await expect
      .poll(async () => (await snapshot(page)).frames)
      .toBeGreaterThan(initial.frames);
    await page.locator('#zoom-in').click();
    await expect
      .poll(async () => (await snapshot(page)).view.zoom)
      .toBeGreaterThan(initial.view.zoom);
    const exported = await exportGraph(page),
      graph = makeGraph(24);
    expect(exported).toEqual({
      version: 1,
      example: 'FRAME',
      nodes: graph.nodes,
      edges: graph.edges,
      settings: {},
      view: (await snapshot(page)).view,
    });
    await expect
      .poll(() => page.evaluate(() => window.workflowDownloadOwnership()))
      .toMatchObject({ active: 0, created: 2, revoked: 2, downloadTimers: 0 });
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await expect
      .poll(() => page.evaluate(() => window.lifecycleProbes.leaks()))
      .toEqual([]);
    expect(errors).toEqual([]);
  });

  for (const mode of ['exit', 'exit-throw', 'after'] as const)
    test(`${mode} activation cancels download ownership and rejects late exports`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await interruptDownload(page, mode);
      if (mode === 'after') {
        expect(
          await page.evaluate(() => window.workflowDownloadCheckpoint),
        ).toEqual({
          active: 1,
          created: 1,
          revoked: 0,
          downloadTimers: 1,
          toastTimers: 1,
        });
      }
      expect(
        await page.evaluate(() => window.workflowDownloadOwnership()),
      ).toEqual({
        active: 0,
        created: 1,
        revoked: 1,
        downloadTimers: 0,
        toastTimers: 0,
      });
      await expect
        .poll(() => page.evaluate(() => window.lifecycleProbes.leaks()))
        .toEqual([]);
      const settled = await snapshot(page);
      expect(settled.ready).toBe(false);
      // The document remains available to catch work scheduled after disposal.
      await page.locator('#export').click();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      expect((await snapshot(page)).frames).toBe(settled.frames);
      expect(
        await page.evaluate(() => window.workflowDownloadOwnership()),
      ).toEqual({
        active: 0,
        created: 1,
        revoked: 1,
        downloadTimers: 0,
        toastTimers: 0,
      });
      expect(errors).toEqual([]);
    });
});
