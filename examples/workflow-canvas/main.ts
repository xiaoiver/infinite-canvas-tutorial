import {
  appearances,
  initialAppearance,
  nodeAccent,
  type Appearance,
} from './appearance';
import './style.css';
import { nodeIcon, playbackIcon } from './icons';
import { createCardTextures, paintLandscape } from './cards';
import { createEngine, type Engine } from './engine';
import {
  makeGraph,
  percentile,
  titles,
  visibleNodes,
  zoomAt,
  type Graph,
  type View,
  type WorkflowNode,
} from './graph';

const $ = <T extends HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const stage = $('#stage');
const canvas = $<HTMLCanvasElement>('#canvas');
const loading = $('#loading');
const scale = $<HTMLSelectElement>('#scale');
const minimap = $<HTMLCanvasElement>('#minimap');
const art = $<HTMLCanvasElement>('#inspector-art');
const graphLine = $<HTMLCanvasElement>('#sparkline');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const settings = new Map<
  string,
  {
    model: string;
    prompt: string;
    duration: string;
    ratio: string;
    motion: string;
  }
>();
const pendingDownloads = new Set<() => void>();
let appearance = initialAppearance();
document.documentElement.dataset.theme = appearance;
let applyingAppearance = false;
async function flushAppearance() {
  if (applyingAppearance || !engine || busy || disposed) return;
  applyingAppearance = true;
  stopTour();
  setBusy(true);
  try {
    while (!disposed && engine.appearance !== appearance)
      await engine.setAppearance(appearance);
  } finally {
    applyingAppearance = false;
    if (!disposed) {
      if (selected)
        $('#selected-icon').style.color = nodeAccent(selected.kind, appearance);
      setBusy(false);
    }
  }
}
let engine: Engine;
let graph: Graph = makeGraph(24);
let view: View = { x: 0, y: 0, zoom: 0.65 };
let selected: WorkflowNode | undefined;
let currentFlow = 0;
const narrow = matchMedia('(max-width: 850px)');
let autoFrame: 'initial' | 'flow' | 'overview' | undefined;
let tool = 'select';
let space = false;
let busy = true;
let raf = 0;
let toastTimer = 0;
let tour: { start: number; original: View; sampleStart: number } | undefined;
let running = false;
let disposed = false;
let loadRevision = 0;
let runTimer = 0;
let previewTimer = 0;
let metricsStart = performance.now();
const benchmarkButton = $<HTMLButtonElement>('#benchmark');
const result = $('#benchmark-result');
const controls = [
  '#scale',
  '#add',
  '#layout',
  '#benchmark',
  '#run',
  '#previous-flow',
  '#next-flow',
];

function toast(message: string) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  toastTimer = window.setTimeout(() => {
    $('#toast').hidden = true;
  }, 3300);
}
function setBusy(value: boolean) {
  busy = value;
  controls.forEach((selector) => {
    $<HTMLButtonElement | HTMLSelectElement>(selector).disabled = value;
  });
}
function applyView(next: View) {
  if (!engine) return;
  autoFrame = undefined;
  view = next;
  if (busy) engine.prepareView(view);
  else void engine.view(view).catch(reportError);
  const percent = Math.round(view.zoom * 100) + '%';
  if ($('#zoom').textContent !== percent) $('#zoom').textContent = percent;
}
function focusFlow(pipeline = currentFlow, mode: 'initial' | 'flow' = 'flow') {
  // At phone widths the full six-card row would shrink text below 4px.
  // Start with one column and keep the fit button for the full workflow.
  const column =
    mode === 'initial' && stage.clientWidth < 526 ? selected?.x : undefined;
  const nodes = graph.nodes.filter(
    (n) => n.pipeline === pipeline && (column === undefined || n.x === column),
  );
  if (!nodes.length) return;
  const minX = Math.min(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxX = Math.max(...nodes.map((n) => n.x + n.width));
  const maxY = Math.max(...nodes.map((n) => n.y + n.height));
  const width = stage.clientWidth,
    height = stage.clientHeight;
  const bottom = narrow.matches ? 136 : 88;
  const zoom = Math.max(
    0.018,
    Math.min(
      (width - Math.min(75, width * 0.08)) / (maxX - minX),
      (height - 76 - bottom) / (maxY - minY),
      1.1,
    ),
  );
  applyView({
    x: (maxX + minX - width / zoom) / 2,
    y: (maxY + minY - (height + 76 - bottom) / zoom) / 2,
    zoom,
  });
  autoFrame = mode;
}
function overviewView() {
  const width = stage.clientWidth,
    height = stage.clientHeight;
  const inset = Math.min(50, width * 0.06);
  const top = Math.min(180, height * 0.2);
  const bottom = Math.min(150, height * 0.24);
  const zoom = Math.min(
    (width - inset * 2) / graph.width,
    (height - top - bottom) / graph.height,
    0.8,
  );
  return { x: -inset / zoom, y: -top / zoom, zoom };
}
function overview() {
  applyView(overviewView());
  autoFrame = 'overview';
}
function zoom(
  factor: number,
  x = stage.clientWidth / 2,
  y = stage.clientHeight / 2,
) {
  stopTour();
  // A phone can fit the whole stress scene below the usual zoom floor.
  const minZoom = Math.min(0.018, overviewView().zoom);
  applyView(zoomAt(view, view.zoom * factor, x, y, minZoom));
}
function setTool(next: string) {
  tool = next;
  document
    .querySelectorAll<HTMLButtonElement>('[data-tool]')
    .forEach((button) => {
      const active = button.dataset.tool === tool;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  canvas.classList.toggle('hand', tool === 'hand' || space);
}
function selectNode(node?: WorkflowNode) {
  selected = node;
  void engine.select(node);
  if (!node) {
    $('#node-status').textContent = '';
    $('#selection-id').textContent = '未选择节点';
    $('#inspector').classList.add('empty');
    return;
  }
  $('#inspector').classList.remove('empty');
  $('#selected-title').textContent = titles[node.kind];
  paintLandscape(art.getContext('2d')!, 0, 0, art.width, art.height, node.kind);
  const descriptions = {
    prompt: '写下场景、主角和镜头构图。',
    reference: '参考峡谷实景的光线和地形。',
    image: '根据提示词和参考图生成首帧。',
    motion: '用生成的首帧设置跟车镜头。',
    grade: '调整天空和岩壁的冷暖对比。',
    output: '合并调色与镜头，预览最终画面。',
  };
  const types = {
    prompt: 'CREATIVE DIRECTION',
    reference: 'IMAGE REFERENCE',
    image: 'IMAGE GENERATION',
    motion: 'VIDEO GENERATION',
    grade: 'COLOR GRADING',
    output: 'FINAL OUTPUT',
  };
  $('#selected-description').textContent = descriptions[node.kind];
  $('#selected-type').textContent = types[node.kind];
  $('#selected-icon').style.color = nodeAccent(node.kind, appearance);
  $('#selected-icon').innerHTML = nodeIcon(node.kind);
  currentFlow = node.pipeline;
  $('#scene-label').textContent = [
    currentFlow + 1,
    Math.ceil(graph.nodes.length / 6),
  ]
    .map((n) => String(n).padStart(2, '0'))
    .join(' / ');
  $('#selection-id').textContent = `NODE / ${String(
    graph.nodes.indexOf(node) + 1,
  ).padStart(3, '0')}`;
  $('#node-status').textContent = 'READY';
  const saved = settings.get(node.id);
  $<HTMLSelectElement>('#model').value = saved?.model ?? 'Kling 2.1';
  const prompts = {
    prompt:
      '日落时分，一辆橙色老爷车驶过峡谷公路。低机位跟拍，让尘土在逆光里慢慢散开。',
    reference: '沿用参考图里的砂岩纹理、低角度夕阳与公路的弧线。',
    image: '35 mm 胶片质感，橙色老爷车在画面右侧，远处是逆光下的红色峡谷。',
    motion:
      '镜头缓缓向前推进，跟随公路上的车。落日余晖，轻微的胶片颗粒，安静而辽阔。',
    grade: '加暖高光，阴影保留深蓝。让夕阳照亮车身的轮廓。',
    output: '从低机位跟拍切到公路航拍，远景停留两秒后淡出。',
  };
  $<HTMLTextAreaElement>('#prompt').value = saved?.prompt ?? prompts[node.kind];
  $<HTMLSelectElement>('#duration').value = saved?.duration ?? '8 秒';
  $<HTMLSelectElement>('#ratio').value = saved?.ratio ?? '16:9';
  $<HTMLInputElement>('#motion').value = saved?.motion ?? '65';
  updateMotion();
}
function updateMotion() {
  $('#motion-value').textContent = (
    Number($<HTMLInputElement>('#motion').value) / 100
  ).toFixed(2);
}
function stopTour(restore = false) {
  if (!tour) return;
  const original = tour.original;
  tour = undefined;
  benchmarkButton.textContent = '性能巡航';
  benchmarkButton.setAttribute('aria-pressed', 'false');
  if (restore) applyView(original);
}
async function load(count: number, pipeline = 0) {
  if (busy && engine) return;
  if (running) {
    clearTimeout(runTimer);
    running = false;
    $('#run-label').textContent = '演示运行';
  }
  stopTour();
  setBusy(true);
  const revision = ++loadRevision;
  const start = performance.now();
  loading.hidden = false;
  loading.querySelector(
    'span',
  )!.textContent = `正在布置 ${count.toLocaleString()} 个节点…`;
  try {
    const next = makeGraph(count);
    // Hide the old overview behind the loading mask, then narrow the camera
    // before reclaiming it. Otherwise every deletion batch redraws thousands
    // of obsolete cards while the new scene is being prepared.
    focusFlow(0);
    await engine.load(next);
    if (disposed || revision !== loadRevision) return;
    graph = next;
    scale.value = String(count);
    if (!scale.value) {
      const option = new Option(
        `${count.toLocaleString()} 节点`,
        String(count),
      );
      scale.add(option);
      scale.value = String(count);
    }
    settings.clear();
    selectNode(graph.nodes[pipeline * 6 + 3] ?? graph.nodes[0]);
    focusFlow(pipeline, 'initial');
    $('#node-count').textContent = count.toLocaleString();
    $('#edge-count').textContent = graph.edges.length.toLocaleString();
    $('#minimap-count').textContent = `${Math.ceil(count / 6)} FLOWS`;
    result.hidden = true;
    metricsStart = performance.now() + 1500;
    $('#metrics-state').textContent = '引擎预热';
    toast(
      `${count.toLocaleString()} 个节点已就绪 · 场景提交 ${(
        performance.now() - start
      ).toFixed(0)} ms`,
    );
  } catch (error) {
    loading.classList.add('failed');
    loading.textContent = `场景加载失败：${
      error instanceof Error ? error.message : String(error)
    }`;
    throw error;
  } finally {
    if (!loading.classList.contains('failed')) loading.hidden = true;
    setBusy(false);
    void flushAppearance().catch(reportError);
  }
}

function drawMinimap() {
  const ctx = minimap.getContext('2d')!;
  const width = minimap.width,
    height = minimap.height;
  ctx.clearRect(0, 0, width, height);
  const factor = Math.min(
    (width - 14) / graph.width,
    (height - 14) / graph.height,
  );
  ctx.save();
  ctx.translate(7, 7);
  ctx.scale(factor, factor);
  for (const node of graph.nodes) {
    ctx.fillStyle =
      selected?.id === node.id
        ? appearances[appearance].brand
        : appearances[appearance].line;
    ctx.fillRect(node.x, node.y, node.width, node.height);
  }
  ctx.fillStyle = appearance === 'dark' ? '#a8b1ff20' : '#3451b218';
  ctx.strokeStyle = appearances[appearance].brand;
  ctx.lineWidth = 1 / factor;
  const x = Math.max(0, view.x),
    y = Math.max(0, view.y);
  const w = Math.max(
    0,
    Math.min(graph.width, view.x + stage.clientWidth / view.zoom) - x,
  );
  const h = Math.max(
    0,
    Math.min(graph.height, view.y + stage.clientHeight / view.zoom) - y,
  );
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}
function drawSparkline(values: number[]) {
  const ctx = graphLine.getContext('2d')!;
  const w = graphLine.width,
    h = graphLine.height;
  ctx.clearRect(0, 0, w, h);
  if (values.length < 2) return;
  const max = Math.max(20, ...values);
  ctx.strokeStyle = appearances[appearance].border;
  ctx.lineWidth = 1;
  const threshold = h - (16.67 / max) * (h - 8) - 4;
  ctx.setLineDash([2, 4]);
  ctx.beginPath();
  ctx.moveTo(0, threshold);
  ctx.lineTo(w, threshold);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  values.forEach((value, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - (value / max) * (h - 8) - 4;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = appearances[appearance].brand;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
let lastMetrics = 0;
function tick() {
  const now = performance.now();
  if (disposed) return;
  if (tour) {
    const t = Math.min(1, (now - tour.start) / 10000);
    // Fixed, repeatable world-space camera path. It crosses loaded workflows
    // and varies visible density; manual navigation cancels immediately.
    const eased = t * t * (3 - 2 * t);
    const fullZoom = Math.min(
      (stage.clientWidth - 75) / graph.width,
      (stage.clientHeight - 150) / graph.height,
      0.18,
    );
    const targetZoom =
      fullZoom + (0.6 - fullZoom) * (0.5 + 0.5 * Math.cos(t * Math.PI * 4));
    const x = Math.max(0, graph.width - stage.clientWidth / targetZoom) * eased;
    const y =
      Math.max(0, graph.height - stage.clientHeight / targetZoom) *
      (0.5 - 0.5 * Math.cos(t * Math.PI * 2));
    applyView({ x, y, zoom: targetZoom });
    const label = `停止 ${Math.ceil((1 - t) * 10)}s`;
    if (benchmarkButton.textContent !== label)
      benchmarkButton.textContent = label;
    if (t === 1) {
      const measured = engine.samples.filter(
        (s) => s.completedAt >= tour!.sampleStart,
      );
      const fps = measured.length / ((now - tour.sampleStart) / 1000);
      const p95 = percentile(
        measured.map((s) => s.elapsed),
        0.95,
      );
      result.textContent = `${graph.nodes.length.toLocaleString()} 节点 · ${graph.edges.length.toLocaleString()} 连线 · ${(
        (now - tour.sampleStart) /
        1000
      ).toFixed(1)}s 巡航：${fps.toFixed(1)} FPS / P95 ${p95.toFixed(
        1,
      )} ms（本机实测）`;
      result.hidden = false;
      stopTour(true);
    }
  }
  if (now - lastMetrics > 400) {
    const windowStart = Math.max(metricsStart, now - 2000);
    const samples = engine.samples.filter((s) => s.completedAt >= windowStart);
    const seconds = (now - windowStart) / 1000;
    if (samples.length >= 2 && seconds > 0.3) {
      $('#fps').textContent = (samples.length / seconds).toFixed(0);
      $('#frame-time').textContent = percentile(
        samples.map((s) => s.elapsed),
        0.95,
      ).toFixed(1);
      $('#metrics-state').textContent = tour ? '自动巡航中' : '最近 2 秒';
      drawSparkline(samples.slice(-80).map((s) => s.elapsed));
    }
    $('#visible-count').textContent = visibleNodes(
      graph.nodes,
      view,
      stage.clientWidth,
      stage.clientHeight,
    ).length.toLocaleString();
    if (minimap.offsetWidth) drawMinimap();
    lastMetrics = now;
  }
  raf = requestAnimationFrame(tick);
}

type Drag = {
  pointer: number;
  lastX: number;
  lastY: number;
  node?: WorkflowNode;
  moved: boolean;
  startX: number;
  startY: number;
};
let drag: Drag | undefined;
let pendingMove: WorkflowNode | undefined;
let moving = false;
async function flushMoves() {
  if (moving) return;
  moving = true;
  try {
    while (pendingMove && !disposed) {
      const node = { ...pendingMove };
      pendingMove = undefined;
      await engine.move(node);
    }
  } finally {
    moving = false;
  }
}
function pointerDown(event: PointerEvent) {
  event.stopImmediatePropagation();
  if (busy || (event.button !== 0 && event.button !== 1)) return;
  stopTour();
  canvas.focus({ preventScroll: true });
  canvas.setPointerCapture(event.pointerId);
  const bounds = canvas.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / view.zoom + view.x;
  const y = (event.clientY - bounds.top) / view.zoom + view.y;
  let node: WorkflowNode | undefined;
  if (!space && tool === 'select' && event.button === 0) {
    for (let i = graph.nodes.length - 1; i >= 0; i--) {
      const n = graph.nodes[i];
      if (x >= n.x && y >= n.y && x <= n.x + n.width && y <= n.y + n.height) {
        node = n;
        break;
      }
    }
  }
  if (node && node !== selected) selectNode(node);
  drag = {
    pointer: event.pointerId,
    lastX: event.clientX,
    lastY: event.clientY,
    node,
    moved: false,
    startX: event.clientX,
    startY: event.clientY,
  };
  canvas.classList.add('dragging');
}
function pointerMove(event: PointerEvent) {
  event.stopImmediatePropagation();
  if (!drag || drag.pointer !== event.pointerId) return;
  const dx = (event.clientX - drag.lastX) / view.zoom,
    dy = (event.clientY - drag.lastY) / view.zoom;
  if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 3)
    drag.moved = true;
  drag.lastX = event.clientX;
  drag.lastY = event.clientY;
  if (drag.node) {
    autoFrame = undefined;
    drag.node.x += dx;
    drag.node.y += dy;
    pendingMove = drag.node;
    void flushMoves();
  } else applyView({ ...view, x: view.x - dx, y: view.y - dy });
}
function pointerUp(event: PointerEvent) {
  event.stopImmediatePropagation();
  if (drag?.pointer !== event.pointerId) return;
  if (
    event.type === 'pointerup' &&
    !drag.moved &&
    !drag.node &&
    tool === 'select' &&
    !space
  )
    selectNode();
  drag = undefined;
  canvas.classList.remove('dragging');
  if (canvas.hasPointerCapture(event.pointerId))
    canvas.releasePointerCapture(event.pointerId);
}
canvas.addEventListener('pointerdown', pointerDown, true);
canvas.addEventListener('pointermove', pointerMove, true);
canvas.addEventListener('pointerup', pointerUp, true);
canvas.addEventListener('pointercancel', pointerUp, true);
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (busy) return;
    const bounds = canvas.getBoundingClientRect();
    const delta =
      event.deltaY *
      (event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
        ? stage.clientHeight
        : 1);
    zoom(
      Math.exp(-Math.max(-100, Math.min(100, delta)) * 0.0025),
      event.clientX - bounds.left,
      event.clientY - bounds.top,
    );
  },
  { capture: true, passive: false },
);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener(
  'dblclick',
  (event) => {
    event.stopImmediatePropagation();
    if (!busy) {
      stopTour();
      focusFlow();
    }
  },
  true,
);
minimap.addEventListener('pointerdown', (event) => {
  if (busy) return;
  stopTour();
  const bounds = minimap.getBoundingClientRect();
  const factor = Math.min(
    (minimap.width - 14) / graph.width,
    (minimap.height - 14) / graph.height,
  );
  const x =
    (((event.clientX - bounds.left) * minimap.width) / bounds.width - 7) /
    factor;
  const y =
    (((event.clientY - bounds.top) * minimap.height) / bounds.height - 7) /
    factor;
  applyView({
    ...view,
    x: x - stage.clientWidth / view.zoom / 2,
    y: y - stage.clientHeight / view.zoom / 2,
  });
});
const events = new AbortController();
window.addEventListener(
  'message',
  (event) => {
    if (
      parent === window ||
      event.source !== parent ||
      event.origin !== location.origin
    )
      return;
    if (
      event.data?.type !== 'workflow-appearance' ||
      !['light', 'dark'].includes(event.data.appearance)
    )
      return;
    appearance = event.data.appearance;
    document.documentElement.dataset.theme = appearance;
    void flushAppearance().catch(reportError);
  },
  { signal: events.signal },
);
window.addEventListener(
  'keydown',
  (event) => {
    if (
      event.target instanceof Element &&
      event.target.closest('input,textarea,select,button,dialog')
    )
      return;
    if (event.metaKey || event.ctrlKey || event.altKey || busy) return;
    const key = event.key.toLowerCase();
    if (key === ' ') {
      event.preventDefault();
      space = true;
      canvas.classList.add('hand');
    }
    if (key === 'v') setTool('select');
    if (key === 'h') setTool('hand');
    if (key === 'f') {
      stopTour();
      focusFlow();
    }
    if (key === '+' || key === '=') {
      event.preventDefault();
      zoom(1.2);
    }
    if (key === '-') {
      event.preventDefault();
      zoom(1 / 1.2);
    }
  },
  { signal: events.signal },
);
window.addEventListener(
  'keyup',
  (event) => {
    if (event.key === ' ') {
      space = false;
      setTool(tool);
    }
  },
  { signal: events.signal },
);
window.addEventListener(
  'blur',
  () => {
    space = false;
    setTool(tool);
    drag = undefined;
    canvas.classList.remove('dragging');
  },
  { signal: events.signal },
);
document.addEventListener(
  'visibilitychange',
  () => {
    metricsStart = performance.now();
    if (document.hidden && tour) {
      stopTour(true);
      toast('页面离开前台，已取消本次性能巡航。');
    }
  },
  { signal: events.signal },
);

document
  .querySelectorAll<HTMLButtonElement>('[data-tool]')
  .forEach((button) =>
    button.addEventListener('click', () => setTool(button.dataset.tool!)),
  );
$('#fit').onclick = () => {
  stopTour();
  focusFlow();
};
$('#overview').onclick = () => {
  stopTour();
  overview();
};
$('#zoom-in').onclick = () => zoom(1.2);
$('#zoom-out').onclick = () => zoom(1 / 1.2);
scale.onchange = () => {
  void load(Number(scale.value)).catch(reportError);
};
$('#layout').onclick = () => {
  void load(graph.nodes.length).catch(reportError);
};
$('#add').onclick = () => {
  if (graph.nodes.length >= 2400)
    return toast('已达到本示例的 2,400 节点上限。');
  void load(graph.nodes.length + 6, graph.nodes.length / 6).catch(reportError);
};
$('#motion').oninput = updateMotion;
$('#apply').onclick = () => {
  if (!selected) return toast('先选择一个节点，再应用参数。');
  settings.set(selected.id, {
    model: $<HTMLSelectElement>('#model').value,
    prompt: $<HTMLTextAreaElement>('#prompt').value,
    duration: $<HTMLSelectElement>('#duration').value,
    ratio: $<HTMLSelectElement>('#ratio').value,
    motion: $<HTMLInputElement>('#motion').value,
  });
  toast('节点参数已保存在当前演示会话中。');
};
$('#export').onclick = () => {
  if (disposed) return;
  let cancelDownload: (() => void) | undefined;
  try {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            version: 1,
            example: 'FRAME',
            nodes: graph.nodes,
            edges: graph.edges,
            settings: Object.fromEntries(settings),
            view,
          },
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    let timer: number | undefined;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      if (timer !== undefined) window.clearTimeout(timer);
      pendingDownloads.delete(release);
      URL.revokeObjectURL(url);
    };
    cancelDownload = release;
    pendingDownloads.add(release);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'frame-workflow.json';
    if (!disposed) a.click();
    // A synchronous activation handler can retire the entire application.
    if (disposed) release();
    else {
      timer = window.setTimeout(release, 1000);
      toast('工作流 JSON 已导出。');
    }
  } catch (error) {
    cancelDownload?.();
    if (!disposed) reportError(error);
  }
};
benchmarkButton.onclick = () => {
  if (tour) {
    stopTour(true);
    return;
  }
  if (reducedMotion.matches) {
    toast('系统开启了减少动态效果；关闭后可运行相机巡航。');
    return;
  }
  result.hidden = true;
  const now = performance.now();
  tour = { start: now, original: { ...view }, sampleStart: now };
  benchmarkButton.setAttribute('aria-pressed', 'true');
};
$('#run').onclick = () => {
  if (running) return;
  running = true;
  const button = $<HTMLButtonElement>('#run');
  button.disabled = true;
  let step = 0;
  const nodes = graph.nodes.filter((n) => n.pipeline === currentFlow);
  function next() {
    if (disposed) return;
    const node = nodes[step];
    if (!node) {
      running = false;
      button.disabled = false;
      $('#run-label').textContent = '演示运行';
      $('#node-status').textContent = 'COMPLETED';
      toast('流程演示完成 · 使用本地示例素材，未调用生成服务。');
      return;
    }
    selectNode(node);
    if (autoFrame === 'initial' && stage.clientWidth < 526)
      focusFlow(currentFlow, 'initial');
    $('#node-status').textContent = 'DEMO RUNNING';
    $('#run-label').textContent = `演示中 ${++step}/6`;
    runTimer = window.setTimeout(next, 650);
  }
  next();
};
$('#preview').onclick = () => {
  clearTimeout(previewTimer);
  const preview = $('.inspector-preview');
  const active = preview.classList.toggle('preview-playing');
  $('#preview').innerHTML = playbackIcon(active);
  if (active) {
    toast('镜头运动示意 · 本地静帧动画');
    previewTimer = window.setTimeout(() => {
      preview.classList.remove('preview-playing');
      $('#preview').innerHTML = playbackIcon(false);
    }, 8000);
  }
};
const helpDialog = $<HTMLDialogElement>('#help-dialog');
$('#help').onclick = () => helpDialog.showModal();
$('#close-help').onclick = () => helpDialog.close();
function setInspector(open: boolean) {
  $('#app').classList.toggle('inspector-open', open);
  $('#inspector-toggle').setAttribute('aria-expanded', String(open));
}
setInspector(!narrow.matches);
narrow.addEventListener('change', () => setInspector(!narrow.matches), {
  signal: events.signal,
});
$('#inspector-toggle').onclick = () =>
  setInspector(!$('#app').classList.contains('inspector-open'));
$('#properties-tab').onclick = () => {
  setInspector(false);
  $('#inspector-toggle').focus({ preventScroll: true });
};
const toggleMetrics = (open: boolean) => {
  $('#metrics-detail').hidden = !open;
  $('#metrics-toggle').setAttribute('aria-expanded', String(open));
};
$('#metrics-toggle').onclick = () => toggleMetrics($('#metrics-detail').hidden);
window.addEventListener(
  'keydown',
  (event) => {
    if (event.key !== 'Escape' || helpDialog.open) return;
    stopTour(true);
    toggleMetrics(false);
    result.hidden = true;
    if (narrow.matches) setInspector(false);
  },
  { signal: events.signal },
);
function stepFlow(delta: number) {
  if (busy || running) return;
  stopTour();
  const count = Math.ceil(graph.nodes.length / 6);
  const pipeline = (currentFlow + delta + count) % count;
  const kind = selected?.kind ?? 'motion';
  selectNode(
    graph.nodes.find((n) => n.pipeline === pipeline && n.kind === kind),
  );
  focusFlow(pipeline, 'initial');
}
$('#previous-flow').onclick = () => stepFlow(-1);
$('#next-flow').onclick = () => stepFlow(1);
function reportError(error: unknown) {
  console.error(error);
  toast(`操作失败：${error instanceof Error ? error.message : String(error)}`);
}
const resize = new ResizeObserver(() => {
  if (engine && !disposed && stage.clientWidth > 0 && stage.clientHeight > 0) {
    void engine.resize(stage.clientWidth, stage.clientHeight);
    if (autoFrame === 'overview') overview();
    else if (autoFrame) focusFlow(currentFlow, autoFrame);
  }
});
resize.observe(stage);
async function dispose() {
  if (disposed) return;
  disposed = true;
  ++loadRevision;
  pendingDownloads.forEach((release) => release());
  cancelAnimationFrame(raf);
  clearTimeout(toastTimer);
  clearTimeout(runTimer);
  clearTimeout(previewTimer);
  resize.disconnect();
  events.abort();
  await engine?.dispose();
}
window.addEventListener(
  'pagehide',
  () => {
    void dispose();
  },
  { once: true },
);
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    void dispose();
  });

declare global {
  interface Window {
    workflowDemo: {
      connections(): ReturnType<Engine['connections']>;
      snapshot(): {
        nodes: number;
        edges: number;
        selected?: string;
        view: View;
        ready: boolean;
        frames: number;
        renderedNodes: number;
        renderedEdges: number;
        positions: { id: string; x: number; y: number }[];
      };
    };
  }
}
window.workflowDemo = {
  connections: () => engine?.connections() ?? [],
  snapshot: () => ({
    nodes: graph.nodes.length,
    edges: graph.edges.length,
    selected: selected?.id,
    view: { ...view },
    ready: Boolean(engine) && !busy && !disposed,
    frames: engine?.frameCount ?? 0,
    renderedNodes: engine?.counts().nodes ?? 0,
    renderedEdges: engine?.counts().edges ?? 0,
    positions: graph.nodes.slice(0, 6).map(({ id, x, y }) => ({ id, x, y })),
  }),
};
async function start() {
  setBusy(true);
  engine = await createEngine(canvas, await createCardTextures(), appearance);
  busy = false;
  await load(24);
  raf = requestAnimationFrame(tick);
}
void start().catch((error) => {
  setBusy(true);
  // Keep failure visible. UI counters from an empty World are not render samples.
  $('#node-status').textContent = 'ERROR';
  $('#metrics-state').textContent = '渲染不可用';
  $('#fps').textContent = '—';
  $('#frame-time').textContent = '—';
  result.hidden = true;
  document
    .querySelectorAll<
      | HTMLInputElement
      | HTMLButtonElement
      | HTMLSelectElement
      | HTMLTextAreaElement
    >('button, select, input, textarea')
    .forEach((control) => {
      if (!['help', 'close-help'].includes(control.id)) control.disabled = true;
    });
  loading.hidden = false;
  loading.classList.add('failed');
  loading.textContent = `画布启动失败。请检查浏览器的 WebGL 支持及图形加速设置。\n${
    error instanceof Error ? error.message : String(error)
  }`;
  reportError(error);
});
