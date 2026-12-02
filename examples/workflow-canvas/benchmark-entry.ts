import {
  drawingBufferQuery,
  installDrawingBufferProbe,
} from '../../__tests__/browser/fixtures/drawing-buffer';
import { continuousWheel } from '../../__tests__/browser/fixtures/continuous-wheel';
import { zoomAt } from './graph';
import { installECSCameraPhases } from '../../__tests__/browser/fixtures/ecs-camera-phases';
import {
  inputReplay,
  float32ReplayTarget,
} from '../../__tests__/browser/fixtures/input-replay';
import {
  completedCameraReplay,
  completedStateReplay,
  replaySurface,
  type ReplayView,
} from '../../__tests__/browser/fixtures/camera-replay';
/** Diagnostic entry only; the shipped index.html continues to import main.ts. */
import * as ECS from '@infinite-canvas-tutorial/ecs';
import { installSnapshotCosts } from '../../__tests__/browser/fixtures/snapshot-cost-probe';
import { ecsCommitStages } from '../../__tests__/browser/fixtures/ecs-commit-phases';
import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
import { observeSnapshotValues } from '../../__tests__/browser/fixtures/snapshot-value-capture';
import { SmoothPolyline } from '../../packages/ecs/src/drawcalls/SmoothPolyline';
import { PathDrawcall } from '../../packages/ecs/src/drawcalls/PathDrawcall';
import { StrokeBatch } from '../../packages/ecs/src/drawcalls/StrokeBatch';
import { Drawcall } from '../../packages/ecs/src/drawcalls/Drawcall';
import {
  framePhaseProbe,
  type FramePhases,
} from '../../__tests__/browser/fixtures/frame-phase-probe';
import { mixedFrameProbe } from '../../__tests__/browser/fixtures/mixed-frame-probe';
import {
  completedDragTarget,
  sameDragPose,
  validateDragPose,
  type DragInput,
  type DragOrigin,
  type DragPose,
} from '../../__tests__/browser/fixtures/completed-drag-target';

const canvas = document.querySelector<HTMLCanvasElement>('#canvas')!;
const originalGetContext = canvas.getContext;
const native = mixedFrameProbe(canvas);
const drawingBufferProbe = installDrawingBufferProbe(
  canvas,
  drawingBufferQuery(location.search),
);
const runtime: { api?: ECS.API; app?: ECS.App } = {};
let active = false;
let acquiringSnapshot = false;
let cancelValueAcquisition: (() => void) | undefined;
let valueObserver:
  | ReturnType<typeof observeSnapshotValues<string, ECS.SerializedNode>>
  | undefined;
const originalSnapshotMethod = Snapshot.prototype.maybeClone;
let previous = 0;
let phases: ReturnType<typeof framePhaseProbe> | undefined;
const detailedWheelPhases =
  new URLSearchParams(location.search).get('cameraPhases') === '1';
let wheelPhases: ReturnType<typeof framePhaseProbe> | undefined;
let capturedWheelPhases: FramePhases | undefined;
type Sample = {
  startedAt: number;
  view: { x: number; y: number; zoom: number };
  elapsed: number;
  completedAt: number;
  interval?: number;
  native: ReturnType<typeof native.snapshot>;
  phases?: FramePhases;
};
let samples: Sample[] = [];
let inFlight: Promise<void> | undefined;
let wanted:
  | { count: number; resolve: () => void; reject: (error: unknown) => void }
  | undefined;
let disposed = false;
const originalSubmit = Drawcall.prototype.submit;
const originalCanvas = ECS.API.prototype.createCanvas;
ECS.API.prototype.createCanvas = function (
  ...args: Parameters<typeof originalCanvas>
) {
  runtime.api = this;
  const control = new URLSearchParams(location.search).get('strokeBatching');
  if (control !== null)
    args[0] = { ...args[0], pathInstancing: control !== '0' };
  const imageControl = new URLSearchParams(location.search).get(
    'imageBatching',
  );
  if (imageControl !== null)
    args[0] = { ...args[0], imageBatching: imageControl !== '0' };
  return originalCanvas.apply(this, args);
};
let capturedReplayPhases: FramePhases | undefined;
const replay = completedCameraReplay({
  view: () => {
    const c = runtime.api!.getCamera().read(ECS.ComputedCamera);
    return { x: c.x, y: c.y, zoom: c.zoom };
  },
  before: () => {
    native.reset();
    phases?.begin();
  },
  after: () => {
    capturedReplayPhases = phases?.end();
  },
  snapshot: () => ({
    surface: replaySurface(canvas),
    native: native.snapshot(),
    phases: capturedReplayPhases,
    state: state(),
    visibleIds: runtime
      .api!.getNodes()
      .filter(
        (n) =>
          (n.id.startsWith('node-') || n.id.startsWith('edge-')) &&
          !runtime.api!.getEntity(n).has(ECS.Culled),
      )
      .map((n) => n.id)
      .sort(),
  }),
});
type WheelSample = {
  isTrusted: boolean;
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  clientX: number;
  clientY: number;
};
const wheelSnapshot = () => ({
  phaseDetail: wheelPhases ? 'camera' : undefined,
  phases: capturedWheelPhases,
  uiView: window.workflowDemo.snapshot().view,
  surface: replaySurface(canvas),
  native: native.snapshot(),
  state: state(false),
  visibleIds: runtime
    .api!.getNodes()
    .filter(
      (n) =>
        (n.id.startsWith('node-') || n.id.startsWith('edge-')) &&
        !runtime.api!.getEntity(n).has(ECS.Culled),
    )
    .map((n) => n.id)
    .sort(),
});
const wheelReplay = completedCameraReplay({
  view: () => {
    const c = runtime.api!.getCamera().read(ECS.ComputedCamera);
    return { x: c.x, y: c.y, zoom: c.zoom };
  },
  before: () => {
    native.reset();
    wheelPhases?.begin();
  },
  after: () => {
    capturedWheelPhases = wheelPhases?.end();
  },
  snapshot: wheelSnapshot,
});
const wheelInput = inputReplay<ReturnType<typeof wheelSnapshot>, WheelSample>(
  wheelReplay,
  () => float32ReplayTarget(window.workflowDemo.snapshot().view),
);
// Explicit diagnostic mode; ordinary camera/Workflow captures stay on their old path.
const completedDragMode =
  new URLSearchParams(location.search).get('completedDrag') === '1';
let dragNodeId: string | undefined;
let dragStart: Omit<DragOrigin, 'input'> | undefined;
let dragOrigin: DragOrigin | undefined;
let lastDragInput: DragInput | undefined;
let dragPhases: FramePhases | undefined;
let dragListeners = completedDragMode;
let dragRetired = false;
function dragView(): DragPose {
  const node = runtime.api!.getNodeById(dragNodeId!);
  if (!node) throw new Error('Observed drag node is missing');
  const matrix = runtime.api!.getEntity(node).read(ECS.GlobalTransform).matrix;
  const x = matrix.m20,
    y = matrix.m21;
  const camera = runtime.api!.getCamera().read(ECS.ComputedCamera);
  return { x, y, cameraX: camera.x, cameraY: camera.y, zoom: camera.zoom };
}
function requestedDragView(): DragPose {
  const node = runtime.api!.getNodeById(dragNodeId!) as ECS.RectSerializedNode;
  const camera = window.workflowDemo.snapshot().view;
  return {
    x: Math.fround(node.x),
    y: Math.fround(node.y),
    cameraX: Math.fround(camera.x),
    cameraY: Math.fround(camera.y),
    zoom: camera.zoom,
  };
}
const dragSnapshot = () => ({
  native: native.snapshot(),
  phases: dragPhases,
  state: state(false),
  connections: window.workflowDemo.connections(),
});
const dragReplay = completedStateReplay(
  {
    view: dragView,
    snapshot: dragSnapshot,
    before: () => {
      native.reset();
      phases?.begin();
    },
    after: () => {
      dragPhases = phases?.end();
    },
  },
  {
    validate: validateDragPose,
    same: sameDragPose,
    budgetError: 'Drag did not reach its completed state budget',
  },
);
const dragInput = inputReplay<
  ReturnType<typeof dragSnapshot>,
  DragInput,
  DragPose
>(dragReplay, () => {
  if (!dragOrigin || !lastDragInput)
    throw new Error('Missing trusted drag origin');
  return completedDragTarget(dragOrigin, lastDragInput);
});
const pointerSample = (event: PointerEvent): DragInput => ({
  isTrusted: event.isTrusted,
  pointerId: event.pointerId,
  clientX: event.clientX,
  clientY: event.clientY,
  buttons: event.buttons,
});
function observeDragDown(event: PointerEvent) {
  if (dragStart) dragOrigin = { ...dragStart, input: pointerSample(event) };
}
function observeDragMove(event: PointerEvent) {
  if (dragInput.busy) {
    lastDragInput = pointerSample(event);
    dragInput.observe(lastDragInput);
  }
}
function observeDragUp() {
  dragStart = undefined;
  dragOrigin = undefined;
}
function disposeDrag() {
  dragRetired = true;
  dragInput.dispose();
  if (dragListeners) {
    canvas.removeEventListener('pointerdown', observeDragDown, true);
    canvas.removeEventListener('pointermove', observeDragMove, true);
    canvas.removeEventListener('pointerup', observeDragUp, true);
    canvas.removeEventListener('pointercancel', observeDragUp, true);
  }
  dragListeners = false;
  dragStart = undefined;
  dragOrigin = undefined;
  lastDragInput = undefined;
}
if (completedDragMode) {
  canvas.addEventListener('pointerdown', observeDragDown, {
    capture: true,
    passive: true,
  });
  canvas.addEventListener('pointermove', observeDragMove, {
    capture: true,
    passive: true,
  });
  canvas.addEventListener('pointerup', observeDragUp, {
    capture: true,
    passive: true,
  });
  canvas.addEventListener('pointercancel', observeDragUp, {
    capture: true,
    passive: true,
  });
}
function requireDragMode() {
  if (!completedDragMode || disposed || dragRetired)
    throw new Error('Use a live completed-drag diagnostic page');
}
const continuousTrace =
  new URLSearchParams(location.search).get('continuousTrace') === '1';
let continuousTraceLabel = '';
const continuousMarks: string[] = [];
function clearContinuousMarks() {
  for (const name of continuousMarks.splice(0)) performance.clearMarks(name);
}
const continuous = continuousWheel<
  WheelSample,
  ReturnType<typeof native.snapshot>
>(
  (view, input) => {
    if (input.deltaMode !== 0 || input.deltaX !== 0)
      throw new Error('Continuous benchmark requires pixel zoom input');
    const bounds = canvas.getBoundingClientRect();
    return zoomAt(
      view,
      view.zoom *
        Math.exp(-Math.max(-100, Math.min(100, input.deltaY)) * 0.0025),
      input.clientX - bounds.left,
      input.clientY - bounds.top,
    );
  },
  () => performance.now(),
  float32ReplayTarget,
  continuousTrace
    ? (sequence) => {
        const mark = performance.mark(
          `continuous-wheel-${continuousTraceLabel}-${sequence}`,
        );
        continuousMarks.push(mark.name);
        return { name: mark.name, pageMs: mark.startTime };
      }
    : undefined,
);
let continuousDeltaY = 0;
function observeWheel(event: WheelEvent) {
  const sample = {
    isTrusted: event.isTrusted,
    deltaX: event.deltaX,
    deltaY: event.deltaY,
    deltaMode: event.deltaMode,
    clientX: event.clientX,
    clientY: event.clientY,
  };
  wheelInput.observe(sample);
  if (continuous.busy && sample.isTrusted) continuousDeltaY += sample.deltaY;
  continuous.observe(sample);
}
// Registered before main.ts: observation does not cancel or replace its handler.
canvas.addEventListener('wheel', observeWheel, {
  capture: true,
  passive: true,
});
const originalRun = ECS.App.prototype.run;
ECS.App.prototype.run = async function () {
  const result = await originalRun.call(this);
  runtime.app = this;
  runtime.api!.onDestroy(() => {
    disposeDrag();
    continuous.dispose();
    drawingBufferProbe?.dispose();
    clearContinuousMarks();
    replay.dispose();
    wheelInput.dispose();
  });
  const execute = this.world.execute.bind(this.world);
  this.world.execute = (...args: Parameters<typeof execute>) => {
    if (completedDragMode) {
      const pending = dragReplay.run(() => execute(...args));
      inFlight = pending;
      const clear = () => {
        if (inFlight === pending) inFlight = undefined;
      };
      void pending.then(clear, clear);
      return pending;
    }
    if (continuous.busy) {
      const pending = (async () => {
        native.reset();
        const startedAt = performance.now();
        await execute(...args);
        const completedAt = performance.now();
        const c = runtime.api!.getCamera().read(ECS.ComputedCamera);
        continuous.frame(
          startedAt,
          completedAt,
          { x: c.x, y: c.y, zoom: c.zoom },
          native.snapshot(),
        );
      })();
      inFlight = pending;
      return pending;
    }
    if (!active)
      return wheelReplay.busy
        ? wheelReplay.run(() => execute(...args))
        : replay.run(() => execute(...args));
    const pending = (async () => {
      const profile = phases;
      native.reset();
      profile?.begin();
      const start = performance.now();
      try {
        await execute(...args);
      } catch (error) {
        wanted?.reject(error);
        throw error;
      } finally {
        const completedAt = performance.now();
        const view = runtime.api!.getAppState();
        samples.push({
          startedAt: start,
          view: { x: view.cameraX, y: view.cameraY, zoom: view.cameraZoom },
          elapsed: completedAt - start,
          completedAt,
          interval: previous ? completedAt - previous : undefined,
          native: native.snapshot(),
          phases: profile?.end(),
        });
        previous = completedAt;
        if (wanted && samples.length >= wanted.count) wanted.resolve();
      }
    })();
    inFlight = pending;
    return pending;
  };
  return result;
};
function profile(
  enabled: boolean,
  detail: 'standard' | 'commit' | 'snapshot' = 'standard',
) {
  if (acquiringSnapshot) throw new Error('Finish snapshot acquisition first');
  if (!['standard', 'commit', 'snapshot'].includes(detail))
    throw new Error('Unknown edit phase detail');
  if (detailedWheelPhases)
    throw new Error('Detailed wheel phases require a dedicated capture');
  if (
    active ||
    inFlight ||
    replay.busy ||
    wheelInput.busy ||
    continuous.busy ||
    dragInput.busy ||
    dragReplay.busy
  )
    throw new Error('Stop measurement before changing instrumentation');
  phases?.dispose();
  phases = undefined;
  Drawcall.prototype.submit = originalSubmit;
  if (!enabled) return;
  const collector = framePhaseProbe();
  try {
    for (const [ctor, key, label] of [
      [ECS.ApplyEdits, 'execute', 'edit.apply'],
      [ECS.API, 'updateNodes', 'edit.nodes'],
      [ECS.ComputeCamera, 'execute', 'camera.derive'],
      [ECS.ComputeBounds, 'execute', 'bounds.derive'],
      [ECS.ViewportCulling, 'execute', 'visibility.cull'],
      [ECS.ComputeZIndex, 'execute', 'order.reconcile'],
      [ECS.Sort, 'execute', 'order.rank'],
      [ECS.MeshPipeline, 'renderCamera', 'render.camera'],
      [ECS.BatchManager, 'plan', 'batch.plan'],
      [ECS.BatchManager, 'flushDrawcalls', 'batch.submit'],
      [PathDrawcall, 'prepareGeometry', 'path.precision'],
      [StrokeBatch, 'prepareGeometry', 'stroke.prepare'],
      [SmoothPolyline, 'createGeometry', 'stroke.geometry'],
    ] as const)
      collector.wrap(ctor.prototype, key, label);
    for (const [target, key, label, within] of ecsCommitStages(
      detail !== 'standard',
    ))
      collector.wrap(target, key, label, within);
    if (detail === 'snapshot') installSnapshotCosts(collector);
    Drawcall.prototype.submit = function (
      ...args: Parameters<typeof originalSubmit>
    ) {
      return collector.run(`drawcall.${this.constructor.name}`, () =>
        originalSubmit.apply(this, args),
      );
    };
    phases = collector;
  } catch (error) {
    collector.dispose();
    Drawcall.prototype.submit = originalSubmit;
    throw error;
  }
}
function state(checkErrors = true) {
  const nodes = runtime.api?.getNodes() ?? [];
  const visible = { cards: 0, edges: 0, other: 0 };
  for (const n of nodes) {
    const e = runtime.api!.getEntity(n);
    if (!e || e.has(ECS.Culled)) continue;
    if (n.id.startsWith('node-')) visible.cards++;
    else if (n.id.startsWith('edge-')) visible.edges++;
    else visible.other++;
  }
  const camera = runtime.api?.getAppState();
  const theme = runtime.api?.getCanvas().read(ECS.Theme);
  const themeState = (mode: ECS.ThemeMode, colors: ECS.Theme['colors']) => ({
    mode,
    background: colors[mode]?.background,
    grid: colors[mode]?.grid,
  });
  return {
    theme: theme ? themeState(theme.mode, theme.colors) : undefined,
    requestedTheme: camera
      ? themeState(camera.themeMode, camera.theme.colors)
      : undefined,
    count: nodes.length,
    documentVersions: {
      present: nodes.filter((node) => node.version !== undefined).length,
      invalid: nodes.filter(
        (node) => node.version !== undefined && !Number.isFinite(node.version),
      ).length,
    },
    visible,
    view: { x: camera?.cameraX, y: camera?.cameraY, zoom: camera?.cameraZoom },
    canvas: {
      width: canvas.clientWidth,
      height: canvas.clientHeight,
      dpr: canvas.width / canvas.clientWidth,
    },
    allocatedBufferBytes: native.allocatedBufferBytes(),
    webglError: checkErrors ? native.webglError() : undefined,
    resources: window.lifecycleProbes.resources(),
  };
}
function begin() {
  if (acquiringSnapshot) throw new Error('Finish snapshot acquisition first');
  if (completedDragMode) throw new Error('Use completed-drag capture methods');
  if (active || inFlight || replay.busy || wheelInput.busy || continuous.busy)
    throw new Error('Finish the previous capture first');
  samples = [];
  previous = 0;
  active = true;
}
async function end() {
  active = false;
  try {
    await inFlight;
    return [...samples];
  } finally {
    inFlight = undefined;
    wanted = undefined;
  }
}
const harness = {
  completedDragStatus: () => ({
    mode: completedDragMode,
    busy: dragInput.busy || dragReplay.busy,
    listeners: dragListeners,
  }),
  async settleCompletedDrag() {
    requireDragMode();
    if (dragInput.busy) throw new Error('Finish the pending drag input');
    dragNodeId ??= runtime
      .api!.getNodes()
      .find((n) => n.id.startsWith('node-'))!.id;
    return dragReplay.stepFromInput(requestedDragView);
  },
  async profileCompletedDrag(enabled: boolean) {
    requireDragMode();
    await inFlight;
    profile(enabled, 'snapshot');
  },
  startCompletedDrag(id: string) {
    requireDragMode();
    if (dragStart || dragInput.busy || dragReplay.busy)
      throw new Error('Finish the previous drag');
    const node = runtime.api!.getNodeById(id) as ECS.RectSerializedNode;
    if (!node) throw new Error('Missing drag target');
    dragNodeId = id;
    dragStart = {
      position: { x: node.x, y: node.y },
      camera: { ...window.workflowDemo.snapshot().view },
    };
    return dragStart;
  },
  async armCompletedDrag(trustControl = false) {
    requireDragMode();
    if (!trustControl && !dragOrigin)
      throw new Error('Trusted pointerdown is required');
    if (trustControl && dragStart)
      throw new Error('Trust control requires an idle pointer');
    await dragInput.armBeforeInput();
  },
  completedDragResult: () => dragInput.take(),
  completedDragOrigin: () => dragOrigin,
  startContinuousWheel(label = '') {
    if (continuousTrace && !/^[a-z0-9-]+$/i.test(label))
      throw new Error('A diagnostic gesture label is required');
    continuousTraceLabel = label;
    if (
      detailedWheelPhases ||
      phases ||
      disposed ||
      !window.workflowDemo.snapshot().ready
    )
      throw new Error('Use a ready ordinary page for continuous input');
    begin();
    active = false;
    const initial = window.workflowDemo.snapshot().view;
    continuousDeltaY = 0;
    continuous.start(initial);
    return {
      view: initial,
      state: state(false),
      surface: replaySurface(canvas),
    };
  },
  continuousWheelStatus: () => ({
    ...continuous.status(),
    deltaY: continuousDeltaY,
  }),
  async finishContinuousWheel() {
    await inFlight;
    const stream = continuous.finish();
    await end();
    return {
      ...stream,
      final: {
        uiView: window.workflowDemo.snapshot().view,
        state: state(false),
        surface: replaySurface(canvas),
      },
    };
  },
  async cancelContinuousWheel() {
    continuous.cancel();
    await end();
  },
  armWheel(mode: 'ordinary' | 'phases' = 'ordinary') {
    if (
      (mode !== 'ordinary' && mode !== 'phases') ||
      detailedWheelPhases !== (mode === 'phases')
    )
      throw new Error(
        'Wheel phase mode must match the explicit diagnostic page',
      );
    if (
      acquiringSnapshot ||
      active ||
      continuous.busy ||
      inFlight ||
      replay.busy ||
      phases ||
      disposed ||
      !window.workflowDemo.snapshot().ready
    )
      throw new Error(
        'Finish other capture and use ordinary mode before wheel input',
      );
    if (detailedWheelPhases && !wheelPhases) {
      if (!runtime.api!.getCanvas().has(ECS.GPUResource))
        throw new Error('Wait for GPU readiness before phase capture');
      wheelPhases = framePhaseProbe();
      installECSCameraPhases(wheelPhases, canvas);
    }
    wheelInput.arm();
  },
  wheelResult: () => wheelInput.take(),
  checkInputErrors() {
    if (
      wheelInput.busy ||
      wheelReplay.busy ||
      continuous.busy ||
      dragInput.busy ||
      dragReplay.busy
    )
      throw new Error('Finish wheel capture before GPU validation');
    const startedAt = performance.now();
    const errors: number[] = [];
    for (let i = 0; i < 32; i++) {
      const error = native.webglError();
      if (error === undefined) throw new Error('Missing WebGL context');
      if (error === 0)
        return { errors, elapsed: performance.now() - startedAt };
      errors.push(error);
    }
    throw new Error('WebGL error queue did not clear');
  },
  dragTarget(connectedOnly = false) {
    const connected = connectedOnly
      ? new Set(
          window.workflowDemo.connections().flatMap((e) => [e.fromId, e.toId]),
        )
      : undefined;
    const candidates = runtime
      .api!.getNodes()
      .filter(
        (n) =>
          n.id.startsWith('node-') &&
          (!connected || connected.has(n.id)) &&
          !runtime.api!.getEntity(n).has(ECS.Culled),
      )
      .map((n) => {
        const rect = n as ECS.RectSerializedNode;
        const point = runtime.api!.canvas2Viewport({
          x: rect.x + rect.width / 2,
          y: rect.y + rect.height / 2,
        });
        return { id: n.id, x: rect.x, y: rect.y, point };
      })
      .filter(
        (n) =>
          n.point.x > 100 &&
          n.point.x < canvas.clientWidth - 100 &&
          n.point.y > 260 &&
          n.point.y < canvas.clientHeight - 100,
      );
    candidates.sort(
      (a, b) =>
        Math.hypot(
          a.point.x - canvas.clientWidth / 2,
          a.point.y - canvas.clientHeight / 2,
        ) -
        Math.hypot(
          b.point.x - canvas.clientWidth / 2,
          b.point.y - canvas.clientHeight / 2,
        ),
    );
    if (!candidates.length)
      throw new Error('No unobscured visible drag target');
    return candidates[0];
  },
  nodePosition(id: string) {
    const n = runtime.api!.getNodeById(id) as ECS.RectSerializedNode;
    return { x: n.x, y: n.y };
  },

  state,
  profile,
  begin,
  end,
  replayDocument: () => runtime.api!.getNodes(),
  replayCamera(view: ReplayView) {
    if (completedDragMode) throw new Error('Use completed-drag methods');
    if (acquiringSnapshot || active || inFlight || wheelInput.busy || disposed)
      throw new Error('Stop other captures before camera replay');
    return replay.step(view, () =>
      runtime.api!.edit(
        (e) =>
          e.setAppState({
            cameraX: view.x,
            cameraY: view.y,
            cameraZoom: view.zoom,
          }),
        { capture: 'NEVER' },
      ),
    );
  },
  snapshotAcquisitionStatus: () => ({
    busy: acquiringSnapshot,
    restored: Snapshot.prototype.maybeClone === originalSnapshotMethod,
  }),
  async acquireSnapshotValues(change = false) {
    if (
      disposed ||
      completedDragMode ||
      acquiringSnapshot ||
      active ||
      phases ||
      wheelPhases ||
      replay.busy ||
      wheelInput.busy ||
      continuous.busy
    )
      throw new Error('Use an idle ordinary page for snapshot acquisition');
    acquiringSnapshot = true;
    let cancel: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      cancel = () => reject(new Error('Snapshot acquisition was retired'));
    });
    cancelValueAcquisition = cancel;
    const wait = <T>(pending: Promise<T>) => Promise.race([pending, cancelled]);
    let observer:
      | ReturnType<typeof observeSnapshotValues<string, ECS.SerializedNode>>
      | undefined;
    let observerRestored = false;
    try {
      // Settle prior UI work before observing exactly one real edit/record boundary.
      await wait(runtime.api!.edit(() => {}, { capture: 'NEVER' }));
      if (disposed) throw new Error('Snapshot acquisition was retired');
      const before = state();
      const target = harness.dragTarget(true);
      observer = observeSnapshotValues(Snapshot.prototype);
      valueObserver = observer;
      try {
        await wait(
          runtime.api!.edit(
            (editor) => {
              if (change) {
                const node = editor.getNodeById(
                  target.id,
                ) as ECS.RectSerializedNode;
                editor.updateNode(node, { x: node.x + 6 });
              }
            },
            { capture: 'NEVER' },
          ),
        );
      } finally {
        observerRestored = observer.dispose();
      }
      if (observer.captures.length !== 1 || !observerRestored)
        throw new Error(
          'Snapshot acquisition did not isolate one restored boundary',
        );
      return {
        mode: 'snapshot-value-acquisition',
        timingEligible: false,
        change,
        before,
        after: state(),
        target,
        capture: observer.captures[0],
        observerRestored,
      };
    } finally {
      observer?.dispose();
      if (valueObserver === observer) valueObserver = undefined;
      if (cancelValueAcquisition === cancel) cancelValueAcquisition = undefined;
      acquiringSnapshot = false;
    }
  },
  async recordUnchanged(count = 30, warmup = 5) {
    if (
      disposed ||
      count < 2 ||
      warmup < 0 ||
      !Number.isInteger(count) ||
      !Number.isInteger(warmup)
    )
      throw new Error('Invalid snapshot capture');
    const before = state();
    begin();
    const original = Snapshot.prototype.maybeClone;
    const captures: {
      elapsedMs: number;
      reused: boolean;
      elementsReused: boolean;
    }[] = [];
    Snapshot.prototype.maybeClone = function (
      ...args: Parameters<typeof original>
    ) {
      const start = performance.now();
      const next = original.apply(this, args);
      captures.push({
        elapsedMs: performance.now() - start,
        reused: next === this,
        elementsReused: next.elements === this.elements,
      });
      return next;
    };
    let frames: Sample[];
    try {
      for (let i = 0; i < count + warmup; i++)
        await runtime.api!.edit(() => {}, { capture: 'NEVER' });
      frames = await end();
    } finally {
      Snapshot.prototype.maybeClone = original;
      await end();
    }
    return {
      before,
      after: state(),
      captures: captures.slice(warmup),
      captureCount: captures.length,
      frames: frames.slice(warmup),
      observerRestored: Snapshot.prototype.maybeClone === original,
    };
  },
  async collect(count = 30, warmup = 5) {
    if (count < 2 || warmup < 0) throw new Error('Invalid sample count');
    begin();
    await new Promise<void>((resolve, reject) => {
      wanted = { count: count + warmup, resolve, reject };
    });
    return (await end()).slice(warmup);
  },
  async dispose() {
    if (disposed) return;
    disposed = true;
    cancelValueAcquisition?.();
    valueObserver?.dispose();
    disposeDrag();
    continuous.dispose();
    drawingBufferProbe?.dispose();
    clearContinuousMarks();
    replay.dispose();
    wheelInput.dispose();
    canvas.removeEventListener('wheel', observeWheel, true);
    await end();
    try {
      // Exercise the real example's teardown, including its UI timers/listeners.
      window.dispatchEvent(new PageTransitionEvent('pagehide'));
      await runtime.app?.exit();
    } finally {
      phases?.dispose();
      phases = undefined;
      wheelPhases?.dispose();
      wheelPhases = undefined;
      native.dispose();
      Drawcall.prototype.submit = originalSubmit;
      ECS.App.prototype.run = originalRun;
      ECS.API.prototype.createCanvas = originalCanvas;
    }
    return {
      run: ECS.App.prototype.run === originalRun,
      createCanvas: ECS.API.prototype.createCanvas === originalCanvas,
      submit: Drawcall.prototype.submit === originalSubmit,
      context: canvas.getContext === originalGetContext,
    };
  },
};
window.workflowBenchmark = harness;
declare global {
  interface Window {
    workflowBenchmark: typeof harness;
  }
}
await import('./main');
