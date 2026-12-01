import { appearances, type Appearance, type CardTextures } from './appearance';
import {
  API,
  App,
  Canvas,
  Theme,
  ThemeMode,
  Grid,
  Camera,
  Parent,
  Children,
  Transform,
  Renderable,
  FillLayers,
  StrokeLayers,
  Stroke,
  Rect,
  Polyline,
  Path,
  ComputedPoints,
  Visibility,
  Name,
  DropShadow,
  ZIndex,
  Opacity,
  GlobalTransform,
  VectorNetwork,
  Circle,
  Ellipse,
  Commands,
  ComputeZIndex,
  DefaultPlugins,
  DefaultStateManagement,
  PreStartUp,
  System,
  system,
  CheckboardStyle,
  StrokeAttenuation,
  type SerializedNode,
  inferXYWidthHeight,
} from '@infinite-canvas-tutorial/ecs';
import {
  edgePath,
  indexGraph,
  type Graph,
  type View,
  type WorkflowNode,
} from './graph';

type Point = { x: number; y: number };
export interface ConnectionSnapshot {
  id: string;
  fromId: string;
  toId: string;
  start: Point;
  end: Point;
  sourcePort: Point;
  targetPort: Point;
}

export interface FrameSample {
  elapsed: number;
  completedAt: number;
}

export async function createEngine(
  element: HTMLCanvasElement,
  textures: CardTextures,
  appearance: Appearance = 'light',
) {
  const themeState = (mode: Appearance) => ({
    themeMode: mode === 'dark' ? ThemeMode.DARK : ThemeMode.LIGHT,
    theme: {
      mode: mode === 'dark' ? ThemeMode.DARK : ThemeMode.LIGHT,
      colors: { light: appearances.light, dark: appearances.dark },
    },
  });
  const releaseTextures = () =>
    Object.values(textures)
      .flatMap(Object.values)
      .forEach((url) => URL.revokeObjectURL(url));
  let api: API;
  let disposed = false;
  let pendingLoadView: View | undefined;
  let loadViewQueued = false;
  const samples: FrameSample[] = [];
  let frameCount = 0;
  class Bootstrap extends System {
    access = this.query(
      (q) =>
        q.using(
          Canvas,
          Theme,
          Grid,
          Camera,
          Parent,
          Children,
          Transform,
          Renderable,
          FillLayers,
          StrokeLayers,
          Stroke,
          Rect,
          Polyline,
          Path,
          Visibility,
          Name,
          DropShadow,
          ZIndex,
          Opacity,
          GlobalTransform,
          StrokeAttenuation,
          VectorNetwork,
          Circle,
          Ellipse,
        ).write,
    );
    initialize() {
      api = new API(new DefaultStateManagement(), new Commands(this));
      api.createCanvas({
        element,
        width: element.clientWidth,
        height: element.clientHeight,
        devicePixelRatio: Math.min(devicePixelRatio, 2),
        // The example explicitly opts in; the renderer default remains off.
        pathInstancing: true,
        imageBatching: true,
      });
      api.createCamera({ x: 0, y: 0, zoom: 1 });
      api.setAppState({
        checkboardStyle: CheckboardStyle.DOTS,
        ...themeState(appearance),
      });
    }
  }
  const app = new App({ maxEntities: 16384 }).addPlugins(
    ...DefaultPlugins,
    () => {
      system(PreStartUp)(Bootstrap);
      system((s) => s.before(ComputeZIndex))(Bootstrap);
    },
  );
  try {
    await app.run();
    // A running World can exist even when context creation failed. Do not
    // return an engine or count empty executions as successful rendering.
    await api.initialized;
  } catch (error) {
    try {
      await app.exit();
    } catch (cleanupError) {
      console.error('Failed to release the unavailable renderer', cleanupError);
    }
    releaseTextures();
    throw error;
  }
  // Measure completed engine frames, not an unrelated UI requestAnimationFrame.
  // elapsed includes world.execute's async work; it is not GPU execution time.
  const execute = app.world.execute.bind(app.world);
  app.world.execute = async (...args: Parameters<typeof execute>) => {
    const start = performance.now();
    await execute(...args);
    const completedAt = performance.now();
    frameCount++;
    samples.push({ elapsed: completedAt - start, completedAt });
    while (samples[0]?.completedAt < completedAt - 30000) samples.shift();
  };
  const mutate = (callback: (editor: API) => void) =>
    api.edit(callback, { capture: 'NEVER' });
  const card = (node: WorkflowNode): SerializedNode => ({
    id: node.id,
    type: 'rect',
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    zIndex: 2,
    fills: [{ type: 'image', value: textures[appearance][node.kind] }],
    editable: false,
  });
  const edge = (
    id: string,
    from: WorkflowNode,
    to: WorkflowNode,
  ): SerializedNode => {
    const path: SerializedNode = {
      id,
      type: 'path',
      d: edgePath(from, to),
      zIndex: 0,
      fills: [],
      strokes: [{ type: 'solid', value: appearances[appearance].line }],
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      editable: false,
    };
    // Creation normalizes world-space paths into local geometry + translation.
    // Updates must use that same representation, including the new translation.
    inferXYWidthHeight(path);
    return path;
  };
  const updateNodes = (editor: API, nodes: SerializedNode[]) => {
    editor.updateNodes(nodes);
    for (const node of nodes)
      if (
        (node.type === 'path' && node.id.startsWith('edge-')) ||
        (node.type === 'rect' && node.id.startsWith('node-'))
      ) {
        // A runtime rendering hint; it is not written into the document/history.
        editor
          .getEntity(editor.getNodeById(node.id))
          .write(Renderable).batchable = true;
      }
  };
  let current: Graph | undefined;
  let graphIndex: ReturnType<typeof indexGraph>;
  let selected: string | undefined;
  function selectionNode(node: WorkflowNode): SerializedNode {
    return {
      id: 'selection',
      type: 'rect',
      visibility: 'visible',
      x: node.x - 3,
      y: node.y - 3,
      width: node.width + 6,
      height: node.height + 6,
      cornerRadius: 13,
      zIndex: 1,
      fills: [{ type: 'solid', value: appearances[appearance].brand }],
      editable: false,
    };
  }
  // Preserve initialization's late ordering and adaptive-curve cache history.
  // Live navigation below uses the early queue once the loading mask is gone.
  function flushLoadView() {
    if (loadViewQueued || disposed) return;
    loadViewQueued = true;
    api.runAtNextTick(() => {
      loadViewQueued = false;
      const view = pendingLoadView;
      pendingLoadView = undefined;
      if (view && !disposed)
        api.setAppState({
          cameraX: view.x,
          cameraY: view.y,
          cameraZoom: view.zoom,
        });
    });
  }
  return {
    samples,
    get frameCount() {
      return frameCount;
    },
    counts() {
      const nodes = api.getNodes();
      return {
        nodes: nodes.filter((n) => n.id.startsWith('node-')).length,
        edges: nodes.filter((n) => n.id.startsWith('edge-')).length,
      };
    },
    // Read the same sampled geometry and world transforms used for rendering.
    // This keeps interaction tests independent of the input path strings.
    connections(): ConnectionSnapshot[] {
      return (current?.edges.slice(0, 6) ?? []).flatMap((connection) => {
        const pathNode = api.getNodeById(connection.id);
        const fromNode = api.getNodeById(connection.from);
        const toNode = api.getNodeById(connection.to);
        const path = pathNode && api.getEntity(pathNode);
        const from = fromNode && api.getEntity(fromNode);
        const to = toNode && api.getEntity(toNode);
        if (!path?.has(ComputedPoints) || !from || !to) return [];
        const points = path.read(ComputedPoints).points?.[0];
        if (!points?.length) return [];
        const worldPoint = (
          matrix: GlobalTransform['matrix'],
          x: number,
          y: number,
        ): Point => ({
          x: matrix.m00 * x + matrix.m10 * y + matrix.m20,
          y: matrix.m01 * x + matrix.m11 * y + matrix.m21,
        });
        const start = points[0];
        const end = points[points.length - 1];
        const matrix = path.read(GlobalTransform).matrix;
        return [
          {
            id: connection.id,
            fromId: connection.from,
            toId: connection.to,
            start: worldPoint(matrix, start[0], start[1]),
            end: worldPoint(matrix, end[0], end[1]),
            sourcePort: worldPoint(
              from.read(GlobalTransform).matrix,
              from.read(Rect).width - 3,
              46,
            ),
            targetPort: worldPoint(to.read(GlobalTransform).matrix, 3, 46),
          },
        ];
      });
    },
    get appearance() {
      return appearance;
    },
    async setAppearance(next: Appearance) {
      if (disposed || appearance === next) return;
      appearance = next;
      await mutate((editor) => editor.setAppState(themeState(next)));
      if (!current || disposed) return;
      // Read live positions inside each queued batch, so ongoing pointer work
      // cannot be overwritten by an earlier palette snapshot.
      const graph = current;
      for (let i = 0; i < graph.nodes.length; i += 128) {
        if (disposed) return;
        await mutate((editor) =>
          updateNodes(editor, graph.nodes.slice(i, i + 128).map(card)),
        );
      }
      for (let i = 0; i < graph.edges.length; i += 128) {
        if (disposed) return;
        await mutate((editor) =>
          updateNodes(
            editor,
            graph.edges
              .slice(i, i + 128)
              .map((e) =>
                edge(
                  e.id,
                  graphIndex.nodesById.get(e.from)!,
                  graphIndex.nodesById.get(e.to)!,
                ),
              ),
          ),
        );
      }
      if (!disposed)
        await mutate((editor) => {
          const node = selected && graphIndex.nodesById.get(selected);
          if (node) editor.updateNodes([selectionNode(node)]);
        });
    },
    async load(graph: Graph) {
      if (disposed) return;
      const previous = current;
      const hadSelection = Boolean(selected);
      current = graph;
      selected = undefined;
      graphIndex = indexGraph(graph);
      const byId = graphIndex.nodesById;
      const nodes = [
        ...graph.edges.map((e) =>
          edge(e.id, byId.get(e.from)!, byId.get(e.to)!),
        ),
        ...graph.nodes.map(card),
      ];
      const nextIds = new Set(nodes.map((n) => n.id));
      const removed = previous
        ? [...previous.nodes, ...previous.edges]
            .map((n) => n.id)
            .filter((id) => !nextIds.has(id))
        : [];
      // Becsy's default per-frame shape log is bounded. Each logical shape adds
      // several ECS components, so large scene changes must span engine frames.
      if (hadSelection)
        await mutate((editor) =>
          editor.updateNodes([
            { id: 'selection', type: 'rect', zIndex: 1, visibility: 'hidden' },
          ]),
        );
      for (let i = 0; i < removed.length; i += 128) {
        if (disposed) return;
        await mutate((editor) =>
          editor.deleteNodesById(removed.slice(i, i + 128)),
        );
      }
      for (let i = 0; i < nodes.length; i += 128) {
        if (disposed) return;
        await mutate((editor) => updateNodes(editor, nodes.slice(i, i + 128)));
      }
    },
    prepareView(view: View) {
      if (disposed) return;
      pendingLoadView = { ...view };
      flushLoadView();
    },
    view(view: View) {
      // An older load request must not overwrite newer user input in Last.
      pendingLoadView = undefined;
      return disposed ? Promise.resolve(false) : api.setCameraView(view);
    },
    resize(width: number, height: number) {
      return mutate((editor) => editor.resizeCanvas(width, height));
    },
    async select(node?: WorkflowNode) {
      const hadSelection = Boolean(selected);
      selected = node?.id;
      await mutate((editor) => {
        if (node) editor.updateNodes([selectionNode(node)]);
        else if (hadSelection)
          editor.updateNodes([
            { id: 'selection', type: 'rect', zIndex: 1, visibility: 'hidden' },
          ]);
      });
    },
    move(node: WorkflowNode) {
      if (disposed) return Promise.resolve(false);
      // Resolve the moved endpoint from this immutable queued snapshot, while
      // other endpoints retain the UI's current positions. Do not replace the
      // indexed live node with an older queued movement.
      const endpoint = (id: string) =>
        id === node.id ? node : graphIndex.nodesById.get(id)!;
      const attached = graphIndex.edgesByNode.get(node.id) ?? [];
      const updates = [
        card(node),
        ...attached.map((e) => edge(e.id, endpoint(e.from), endpoint(e.to))),
        ...(selected === node.id ? [selectionNode(node)] : []),
      ];
      return mutate((editor) => updateNodes(editor, updates));
    },
    async dispose() {
      disposed = true;
      pendingLoadView = undefined;
      graphIndex?.nodesById.clear();
      graphIndex?.edgesByNode.clear();
      await app.exit();
      releaseTextures();
    },
  };
}
export type Engine = Awaited<ReturnType<typeof createEngine>>;
