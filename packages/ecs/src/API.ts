import { downloadBlob } from './utils/download-blob';
import { registerAPIWorldExit } from './api-world-exit';
import { registerSystemStateRead } from './api-system-state';
import { CanvasInitialization } from './resources/CanvasInitialization';
import { Entity, type ComponentType } from '@lastolivegames/becsy';
import { hitTestTextPath } from './utils/glyph/measure-text-path';
import { IPointData } from '@pixi/math';
import { mat3, vec2 } from 'gl-matrix';
import { isEntityAlive, updateGlobalTransform } from './systems/Transform';
import { isNil, path2Curve } from '@antv/util';
import {
  CaptureUpdateAction,
  CaptureUpdateActionType,
  Store,
  StoreIncrementEvent,
} from './history/Store';
import { Commands, EntityCommands } from './commands';
import type { Bundle } from './components';
import { AppState, getDefaultAppState } from './context';
import {
  BitmapFont,
  copyTextToClipboard,
  createSVGElement,
  deserializeBrushPoints,
  deserializePoints,
  distanceBetweenPoints,
  EASING_FUNCTION,
  getScale,
  inferXYWidthHeight,
  inLine,
  inPolyline,
  isDataUrl,
  isEntity,
  isPointInEllipse,
  isUrl,
  parsePath,
  serializeBrushPoints,
  serializedNodesToEntities,
  serializeNodesToSVGElements,
  serializePoints,
  shiftPath,
  strokeOffset,
  strokeWidthForHitTest,
  entityHasRenderableStrokePaint,
  entityHasValidStrokeGeometry,
  resolveGpuStrokeColor,
  cloneStrokeWithHitTestWidth,
  cloneSerializedNodes,
  expandRefSerializedNodes,
  mergeSerializedNodesForRefLookup,
  prepareSerializedNodesForSvgExport,
  type DesignVariablesSvgExportMode,
  decompose,
  transformPath,
  mat3WithoutTranslation,
  transformVectorNetworkGeometry,
  buildDesignVariableRefreshPatch,
  expandSerializedNodesForSvgExport,
  serializedNodesToCode,
  type CodegenOptions,
} from './utils';
import type { AnimationGifQuality } from './utils/animationExportCodec';
export type { AnimationGifQuality } from './utils/animationExportCodec';
import { getRegisteredIconifyIconFamilies as getRegisteredIconifyIconFamiliesList } from './utils/icon-font';
import type {
  Camera3DNodeConfig,
  BrushSerializedNode,
  FillAttributes,
  GSerializedNode,
  LineSerializedNode,
  PathSerializedNode,
  PolylineSerializedNode,
  SerializedNode,
  StrokeAttributes,
  TextSerializedNode,
  VectorNetworkSerializedNode,
} from './types/serialized-node';
import {
  firstEnabledFillPresentation,
  migrateLegacyFillWireInPlace,
} from './utils/normalize-fill-wire';
import {
  firstEnabledStrokePresentation,
  migrateLegacyStrokeWireInPlace,
} from './utils/normalize-stroke-wire';
import { fillLayerOpacity, getEnabledFillLayers } from './utils/fillLayers';
import { resolveExtrude3DDepth } from './utils/extrude3d';
import { exportMeshesToGlb, type GlbMeshSource } from './utils/gltf/export-glb';
import { loadGlbImages } from './utils/gltf/load-glb-images';
import { getMesh3DNodeParts } from './utils/mesh3d-node';
import { set3DMeshGizmoSelectedForCanvas } from './utils/pick3d-bridge';
import { resolveMesh3DCameraConfig } from './utils/mesh3d-companion';
import {
  camera3DPlaneHit,
  camera3DPlanePoint,
  camera3DViewportPoint,
  isNavigableCamera3D,
} from './utils/isometric-navigation';
import {
  pathAnchor3DLocalPoint,
  pathAnchor3DPlane,
  pathAnchor3DWorldPoint,
} from './utils/path-anchor3d-plane';
import { v4 as uuidv4 } from 'uuid';
import {
  AABB,
  Brush,
  Camera,
  Camera3D,
  Canvas,
  Canvas3DScope,
  CheckboardStyle,
  Children,
  Circle,
  ComputedBounds,
  ComputedCamera,
  ComputedPoints,
  Cursor,
  Ellipse,
  FillLayers,
  Font,
  GlobalTransform,
  GlobalRenderOrder,
  Grid,
  Highlighted,
  Landmark,
  LandmarkAnimationEffectTiming,
  Line,
  Locked,
  Mat3,
  Material3D,
  Mesh3D,
  Mesh3DNode,
  Extrude3D,
  OBB,
  Parent,
  Path,
  Polyline,
  RasterAnimationExportRequest,
  RasterScreenshotRequest,
  RBush,
  Rect,
  Selected,
  Selected3D,
  Stroke,
  Text,
  ComputedTextMetrics,
  Theme,
  mergeThemeState,
  resolveThemeModeFromPreference,
  ToBeDeleted,
  Transform,
  Transform3D,
  UI,
  VectorNetwork,
  AnimationPlayer,
  VectorScreenshotRequest,
  ZIndex,
} from './components';
import { AnimationController, AnimationOptions, Keyframe } from './animation';
import {
  getComputedInheritGroupWireMap,
  INHERITABLE_GROUP_WIRE_KEYS,
} from './utils/inherit-group-wire';
import { History, safeAddComponent, safeRemoveComponent } from './history';
import {
  mutateElementWithAccess,
  syncInheritedPresentationWithAccess,
} from './history/ElementsChange';
import type {
  ElementMutationAccess,
  PresentationAccess,
} from './history/mutation-access';
import {
  drawDotsGrid,
  drawLinesGrid,
  maybeShiftPoints,
  sortByFractionalIndex,
  toSVGElement,
  measureText,
  updateMatrix,
} from './systems';
import { DOMAdapter } from './environment';
import { TaskQueue } from './TaskQueue';
import { EditQueue } from './EditQueue';
import { CapabilityRegistry } from './CapabilityRegistry';
import { ResourceScope } from './resources/ResourceScope';
import { documentValueEqual, validateDocument } from './document';
import { SIBLINGS_MAX_Z_INDEX, SIBLINGS_MIN_Z_INDEX } from './context';
import {
  applyIcDocumentToApi,
  buildIcDocumentFromState,
  parseIcDocumentJson,
} from './format/ic-document';

export interface CanvasSnapshot {
  appState: AppState;
  nodes: SerializedNode[];
}

export interface CanvasChanges {
  nodesChanged: boolean;
  appStateChanged: boolean;
}

export interface CanvasHistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

/** Transient 2D navigation; omitted rotation preserves the latest queued or applied value. */
export interface CameraView {
  x: number;
  y: number;
  zoom: number;
  rotation?: number;
}

export interface CanvasEditOptions {
  /** Default: IMMEDIATELY. NEVER commits without creating an undo entry. */
  capture?: 'IMMEDIATELY' | 'NEVER';
  /** Cancel queued work; cancellation does not roll back applied mutations. */
  signal?: AbortSignal;
}

export interface StateManagement {
  getAppState: () => AppState;
  setAppState: (appState: AppState) => void;
  getNodes: () => SerializedNode[];
  setNodes: (nodes: SerializedNode[]) => void;
  onChange: (snapshot: { appState: AppState; nodes: SerializedNode[] }) => void;
}

/** 多选时按选区几何包络（世界坐标系）对齐，与 {@link API.alignSelectedNodes} 一致。 */
export type NodeAlignment =
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'centerH'
  | 'centerV';

/** 多选时按几何包络在水平或竖直方向作等间距分布。 */
export type DistributeSpacingAxis = 'horizontal' | 'vertical';

export enum ExportFormat {
  SVG = 'svg',
  /** Self-contained glTF binary of ready extruded Path and Rect meshes. */
  GLB = 'glb',
  PNG = 'png',
  JPEG = 'jpeg',
  /** WebM（VP8/VP9），适合带引擎时间动画的滤镜 */
  WEBM = 'webm',
  GIF = 'gif',
}

/** {@link API.export} 的选项：格式、下载行为、目标节点、栅格倍率等。 */
export interface ExportOptions {
  format: ExportFormat;
  /** 为 `true` 时触发下载；默认 `true`。 */
  download?: boolean;
  /** 要导出的节点；空数组表示整幅画布。默认 `[]`。 */
  nodes?: SerializedNode[];
  /**
   * 局部栅格导出的边长倍率（相对逻辑选区），仅对 PNG / JPEG 等有效；默认 `1`。
   * @see RasterScreenshotRequest.scale
   */
  scale?: number;
  /**
   * 动画导出时长（秒），仅 WEBM / GIF；默认 `3`，上限约 `15`。
   */
  durationSec?: number;
  /**
   * 动画导出帧率，仅 WEBM / GIF；默认 `24`，上限约 `30`。
   */
  fps?: number;
  /**
   * 第一帧引擎时间（秒），仅 WEBM / GIF；默认 `0`。
   * @see RasterAnimationExportRequest.timeStart
   */
  timeStart?: number;
  /**
   * GIF 导出质量（每帧 palette 色数档）：仅 `ExportFormat.GIF`；默认 `high`（256 色）。
   * @see RasterAnimationExportRequest.gifQuality
   */
  gifQuality?: AnimationGifQuality;
  /**
   * raindrop-fx（`rain()` / `rain(url("…"))`）专用：导出前离线模拟雨的秒数（从 t=0 重置）。
   * PNG/JPEG：预热后截单帧；WEBM/GIF：在 `timeStart` 之前预热。默认 `0` 表示用当前预览状态。
   */
  rainWarmupSec?: number;
  /**
   * raindrop-fx 专用：截图帧的引擎时间（秒）；默认等于 `rainWarmupSec`。
   * @see RasterScreenshotRequest.rainCaptureTimeSec
   */
  rainCaptureTimeSec?: number;
}

export class DefaultStateManagement implements StateManagement {
  #appState = getDefaultAppState();
  #nodes: SerializedNode[] = [];

  getAppState() {
    return this.#appState;
  }

  setAppState(appState: AppState) {
    this.#appState = appState;
  }

  getNodes() {
    return this.#nodes;
  }

  setNodes(nodes: SerializedNode[]) {
    this.#nodes = nodes;
  }

  onChange(snapshot: { appState: AppState; nodes: SerializedNode[] }) {}
}

export const mapToArray = <T extends { id: string } | string>(
  map: Map<string, T>,
) => Array.from(map.values());

/**
 * Transforms array of objects containing `id` attribute,
 * or array of ids (strings), into a Map, keyd by `id`.
 */
export const arrayToMap = <T extends { id: string } | string>(
  items: readonly T[] | Map<string, T>,
) => {
  if (items instanceof Map) {
    return items;
  }
  return items.reduce((acc: Map<string, T>, element) => {
    acc.set(typeof element === 'string' ? element : element.id, element);
    return acc;
  }, new Map());
};

export interface Mesh3DLayer {
  id: string;
  name: string;
  sourceNodeId?: string;
  vertexCount: number;
}

export type Mesh3DLayerRegistration = Mesh3DLayer & {
  entity: Entity;
};

/** Internal node-list access only. This does not close lower-level API callbacks. */
type NodeWriteSource = Pick<API, 'getNodes' | 'setNodes' | 'getAppState'> & {
  // Batch dispatch uses exactly these three arguments, including overridden methods.
  updateNode(
    node: SerializedNode,
    diff: Partial<SerializedNode> | undefined,
    updateAppState: boolean,
  ): void;
};

/**
 * Expose the API to the outside world.
 *
 * @see https://docs.excalidraw.com/docs/@excalidraw/excalidraw/api/props/excalidraw-api
 */
export class API {
  #canvas: Entity;
  #camera: Entity;
  /**
   * Animation ID of landmark animation.
   */
  #landmarkAnimationID: number;
  #idEntityMap: Map<string, EntityCommands> = new Map();
  #mesh3DLayers: Mesh3DLayer[] = [];
  #mesh3DLayerEntities: Map<string, Entity> = new Map();
  #selectedMesh3DLayerIds: string[] = [];
  #history = new History(() => this.notifyHistoryChange());
  #historyState: CanvasHistoryState = { canUndo: false, canRedo: false };
  #historySubscribers = new Set<(state: CanvasHistoryState) => void>();
  #beforeHistoryChange = new Set<() => void>();
  #restoringHistory = false;
  #store = new Store(this);
  #tasks = new TaskQueue();
  #editTasks = new TaskQueue();
  #edits = new EditQueue((task) => this.#editTasks.add(task));
  #pendingCameraView?: {
    request: { view: CameraView };
    result: Promise<boolean>;
  };
  #editing = false;
  #flushingEdits = false;
  #afterDeleteTasks = new TaskQueue();
  #destroyed = false;
  #initialization?: CanvasInitialization;
  #scope = new ResourceScope();
  #activeImageTasks = 0;

  // Legacy dispatch remains late-bound. These private facets own no document data.
  #legacyMutationAccess: ElementMutationAccess = {
    getAppState: () => this.getAppState(),
    getNodes: () => this.getNodes(),
    getCommands: () => this.getCommands(),
    getNodeById: (id) => this.getNodeById(id),
    getEntity: (node) => this.getEntity(node),
    getCamera: () => this.getCamera(),
    runAtNextTick: (fn) => this.runAtNextTick(fn),
    getNodeByEntity: (entity) => this.getNodeByEntity(entity),
    deselectNodes: (nodes) => this.deselectNodes(nodes),
    unhighlightNodes: (nodes) => this.unhighlightNodes(nodes),
  };
  #legacyPresentationAccess: PresentationAccess = {
    getAppState: this.#legacyMutationAccess.getAppState,
    getNodes: this.#legacyMutationAccess.getNodes,
    getCommands: this.#legacyMutationAccess.getCommands,
  };
  #legacyNodeWriteSource: NodeWriteSource = {
    getNodes: this.#legacyMutationAccess.getNodes,
    getAppState: this.#legacyMutationAccess.getAppState,
    setNodes: (nodes) => this.setNodes(nodes),
    updateNode: (node, diff, updateAppState) =>
      this.updateNode(node, diff, updateAppState),
  };
  #subscribers = new Set<
    (snapshot: CanvasSnapshot, changes: CanvasChanges) => void
  >();

  readonly capabilities = new CapabilityRegistry();

  onchange: (snapshot: { appState: AppState; nodes: SerializedNode[] }) => void;
  onNodesChange: (nodes: SerializedNode[]) => void;
  onAppStateChange: (appState: AppState) => void;

  constructor(
    private readonly stateManagement: StateManagement,
    private readonly commands: Commands,
  ) {
    // Resolve legacy overrides at each read, with the original API receiver.
    // One callback per API; no AppState copy or retained borrowed state.
    registerSystemStateRead(this, (key) => this.getAppState()[key]);
    registerAPIWorldExit(this, () => {
      if (this.#destroyed) return;
      this.#retireWork();
      this.#scope.dispose();
    });
    this.#store.onStoreIncrementEmitter.on(StoreIncrementEvent, (event) => {
      this.#history.record(event.elementsChange, event.appStateChange);

      this.notifyChange(
        !event.elementsChange.isEmpty(),
        !event.appStateChange.isEmpty(),
      );
    });
  }

  private notifyChange(nodesChanged = true, appStateChanged = true) {
    const snapshot = { appState: this.getAppState(), nodes: this.getNodes() };
    this.stateManagement.onChange?.(snapshot);
    if (nodesChanged) this.onNodesChange?.(snapshot.nodes);
    if (appStateChanged) this.onAppStateChange?.(snapshot.appState);
    if (nodesChanged || appStateChanged) this.onchange?.(snapshot);
    if (nodesChanged || appStateChanged) {
      this.notifySubscribers(snapshot, { nodesChanged, appStateChanged });
    }
  }

  private notifySubscribers(snapshot: CanvasSnapshot, changes: CanvasChanges) {
    this.#subscribers.forEach((listener) => listener(snapshot, changes));
  }

  /** Observe committed changes, including initialization and non-undoable updates. */
  subscribe(
    listener: (snapshot: CanvasSnapshot, changes: CanvasChanges) => void,
  ) {
    if (this.#destroyed) return () => {};
    const subscriber = (snapshot: CanvasSnapshot, changes: CanvasChanges) =>
      listener(snapshot, changes);
    this.#subscribers.add(subscriber);
    return this.onDestroy(() => this.#subscribers.delete(subscriber));
  }

  getHistoryState(): Readonly<CanvasHistoryState> {
    return this.#historyState;
  }

  /** Observe undo/redo availability, including clearHistory(), without polling. */
  subscribeHistory(listener: (state: Readonly<CanvasHistoryState>) => void) {
    if (this.#destroyed) return () => {};
    const subscriber = (state: CanvasHistoryState) => listener(state);
    this.#historySubscribers.add(subscriber);
    return this.onDestroy(() => this.#historySubscribers.delete(subscriber));
  }

  private notifyHistoryChange() {
    const canUndo = !this.#history.isUndoStackEmpty;
    const canRedo = !this.#history.isRedoStackEmpty;
    if (
      canUndo === this.#historyState.canUndo &&
      canRedo === this.#historyState.canRedo
    ) {
      return;
    }
    this.#historyState = { canUndo, canRedo };
    this.#historySubscribers.forEach((listener) =>
      listener(this.#historyState),
    );
  }

  /** Register cleanup owned by this canvas. Returns an idempotent disposer. */
  onDestroy(cleanup: () => void) {
    return this.#scope.add(cleanup);
  }

  /** End transient edits before undo/redo reads the current document. */
  onBeforeHistoryChange(callback: () => void) {
    this.#beforeHistoryChange.add(callback);
    return this.onDestroy(() => this.#beforeHistoryChange.delete(callback));
  }

  getCommands() {
    return this.commands;
  }

  /**
   * Spawn 3D ECS entities scoped to this canvas (multi-canvas safe).
   */
  spawn3D(...bundles: (ComponentType<any> | Bundle)[]) {
    return this.commands.spawn(
      ...bundles,
      new Canvas3DScope({ canvas: this.#canvas }),
    );
  }

  /** Configure this canvas's 3D view. The canvas camera takes priority over mesh cameras. */
  setCamera3D(config: Camera3DNodeConfig) {
    const camera = new Camera3D(resolveMesh3DCameraConfig(config));
    if (this.#canvas.has(Camera3D)) {
      Object.assign(this.#canvas.write(Camera3D), camera);
    } else {
      this.commands.entity(this.#canvas).insert(camera);
      this.commands.execute();
    }
  }

  /** Intersect a viewport pointer with a Z plane in this canvas's free 3D view. */
  viewport2WorldOnPlane(
    { x, y }: IPointData,
    planeZ = 0,
  ): [number, number, number] | null {
    if (!this.#canvas.has(Camera3D)) return null;
    const camera = this.#canvas.read(Camera3D);
    if (!isNavigableCamera3D(camera)) return null;
    const { width, height } = this.#canvas.read(Canvas);
    return camera3DPlanePoint(camera, [x, y], width, height, planeZ);
  }

  /** Project a 3D world point into CSS viewport pixels of this canvas. */
  world3D2Viewport(
    point: readonly [number, number, number],
  ): [number, number] | null {
    if (!this.#canvas.has(Camera3D)) return null;
    const camera = this.#canvas.read(Camera3D);
    if (!isNavigableCamera3D(camera)) return null;
    const { width, height } = this.#canvas.read(Canvas);
    return camera3DViewportPoint(camera, point, width, height);
  }

  /** Project a source Path point on its companion mesh's front face. */
  pathLocal2Viewport3D(
    node: SerializedNode,
    point: readonly [number, number],
  ): [number, number] | null {
    const source = this.getEntity(node);
    const plane = source && pathAnchor3DPlane(source);
    return plane
      ? this.world3D2Viewport(pathAnchor3DWorldPoint(plane, point))
      : null;
  }

  /** Map a viewport pointer back to an extruded Path's local front plane. */
  viewport2PathLocal3D(
    node: SerializedNode,
    viewport: IPointData,
  ): [number, number] | null {
    const source = this.getEntity(node);
    const plane = source && pathAnchor3DPlane(source);
    if (!plane || !this.#canvas.has(Camera3D)) return null;
    const camera = this.#canvas.read(Camera3D);
    if (!isNavigableCamera3D(camera)) return null;
    const { width, height } = this.#canvas.read(Canvas);
    const hit = camera3DPlaneHit(
      camera,
      [viewport.x, viewport.y],
      width,
      height,
      plane.origin,
      plane.normal,
    );
    return hit ? pathAnchor3DLocalPoint(plane, hit) : null;
  }

  getAppState() {
    return this.stateManagement.getAppState();
  }

  /** 当前已注册的 icon 集合 id（`registerIconifyIcons` 的 `family` 参数）。 */
  getRegisteredIconifyIconFamilies(): string[] {
    return getRegisteredIconifyIconFamiliesList();
  }

  setAppState(
    appState: Partial<AppState>,
    options?: {
      /** Record changed variable definitions, never a theme-only refresh. */
      recordDesignVariableUndo?: boolean;
      /** 为 true 时 `variables` 整表替换（用于删除键等），默认与旧键合并 */
      replaceVariables?: boolean;
    },
  ) {
    const patch: Partial<AppState> = { ...appState };
    if (
      Object.prototype.hasOwnProperty.call(patch, 'themePreference') &&
      patch.themePreference !== undefined &&
      !Object.prototype.hasOwnProperty.call(patch, 'themeMode')
    ) {
      patch.themeMode = resolveThemeModeFromPreference(patch.themePreference);
    }

    const oldAppState = this.getAppState();
    const { cameraZoom, cameraX, cameraY, cameraRotation } = {
      ...oldAppState,
      ...patch,
    };

    if (
      Object.prototype.hasOwnProperty.call(patch, 'checkboardStyle') &&
      patch.checkboardStyle !== oldAppState.checkboardStyle
    ) {
      safeAddComponent(this.#canvas, Grid, {
        checkboardStyle: patch.checkboardStyle as CheckboardStyle,
      });
    }

    let themeAppStatePatch: Partial<AppState> = {};

    if (
      Object.prototype.hasOwnProperty.call(patch, 'theme') ||
      Object.prototype.hasOwnProperty.call(patch, 'themeMode') ||
      Object.prototype.hasOwnProperty.call(patch, 'themePreference')
    ) {
      const nextThemeMode =
        patch.themeMode !== undefined ? patch.themeMode : oldAppState.themeMode;
      const mergedTheme = mergeThemeState(
        { ...oldAppState.theme, mode: oldAppState.themeMode },
        {
          ...(patch.theme ?? {}),
          mode: nextThemeMode,
        },
      );
      themeAppStatePatch = {
        themeMode: nextThemeMode,
        theme: {
          mode: mergedTheme.mode,
          colors: mergedTheme.colors,
        },
      };
      if (this.#canvas?.has(Theme)) {
        safeAddComponent(this.#canvas, Theme, {
          mode: mergedTheme.mode,
          colors: mergedTheme.colors,
        });
      }
    }

    let propertiesPanelSectionsOpenPatch: Partial<AppState> = {};
    if (
      Object.prototype.hasOwnProperty.call(patch, 'propertiesPanelSectionsOpen')
    ) {
      propertiesPanelSectionsOpenPatch = {
        propertiesPanelSectionsOpen: {
          ...oldAppState.propertiesPanelSectionsOpen,
          ...patch.propertiesPanelSectionsOpen,
        },
      };
    }

    let variablesPatch: Partial<AppState> = {};
    const prevVariables = oldAppState.variables ?? {};
    if (Object.prototype.hasOwnProperty.call(patch, 'variables')) {
      const mergedVariables = options?.replaceVariables
        ? (patch.variables as NonNullable<AppState['variables']>)
        : {
            ...prevVariables,
            ...patch.variables,
          };
      variablesPatch = { variables: mergedVariables };
    }

    if (
      cameraZoom !== oldAppState.cameraZoom ||
      cameraX !== oldAppState.cameraX ||
      cameraY !== oldAppState.cameraY ||
      cameraRotation !== oldAppState.cameraRotation
    ) {
      if (this.#camera?.has(ComputedCamera)) {
        const { x, y, zoom, rotation } = this.#camera.read(ComputedCamera);
        // Camera systems publish their computed state here each frame. Echoing
        // it back as a new destination would cancel the animation being observed.
        if (
          x !== (cameraX ?? 0) ||
          y !== (cameraY ?? 0) ||
          zoom !== (cameraZoom ?? 1) ||
          rotation !== (cameraRotation ?? 0)
        ) {
          this.gotoLandmark(
            {
              zoom: cameraZoom ?? 1,
              x: cameraX ?? 0,
              y: cameraY ?? 0,
              rotation: cameraRotation ?? 0,
            },
            { duration: 0 },
          );
        }
      } else {
        this.runAtNextTick(() => {
          this.gotoLandmark(
            {
              zoom: cameraZoom ?? 1,
              x: cameraX ?? 0,
              y: cameraY ?? 0,
              rotation: cameraRotation ?? 0,
            },
            { duration: 0 },
          );
        });
      }
    }

    const nextAppState = {
      ...oldAppState,
      ...patch,
      ...themeAppStatePatch,
      ...propertiesPanelSectionsOpenPatch,
      ...variablesPatch,
    };
    const themeModeChanged = nextAppState.themeMode !== oldAppState.themeMode;

    this.stateManagement.setAppState(nextAppState);

    const variablesActuallyChanged =
      Object.prototype.hasOwnProperty.call(patch, 'variables') &&
      JSON.stringify((variablesPatch as { variables?: object }).variables) !==
        JSON.stringify(prevVariables);

    const shouldRefreshDesignVariableBindings =
      variablesActuallyChanged ||
      (themeModeChanged &&
        Object.keys(nextAppState.variables ?? {}).length > 0);

    if (shouldRefreshDesignVariableBindings) {
      const refresh = () => {
        const nodes = this.getNodes();
        const wasUpdatingNodes = this.#updatingNodes;
        this.#updatingNodes = true;
        try {
          for (const node of nodes) {
            if (this.#idEntityMap.has(node.id)) {
              const varPatch = buildDesignVariableRefreshPatch(node);
              if (Object.keys(varPatch).length > 0) {
                this.updateNode(node, varPatch, false);
              }
            }
          }
        } finally {
          this.#updatingNodes = wasUpdatingNodes;
        }
        if (!wasUpdatingNodes) this.#refreshInheritedPresentation(nodes);
        // Theme is a display preference, outside document history. Refreshing
        // its bindings must neither capture pending edits nor advance their
        // baseline via record(NEVER). Variable definitions remain document edits.
        // Undo/redo opts out when applying AppStateChange as well.
        if (
          variablesActuallyChanged &&
          options?.recordDesignVariableUndo !== false
        ) {
          this.record();
        }
      };
      // edit() already owns a safe ECS write phase and its history commit.
      if (this.#flushingEdits || this.#editing) refresh();
      else this.runAtNextTick(refresh);
    }
  }

  getNodes() {
    return this.stateManagement.getNodes();
  }

  /** Detached mutable view of current nodes; does not record or certify ownership. */
  getNodesSnapshot(): SerializedNode[] {
    return structuredClone(this.getNodes());
  }

  /** Document IDs in document order, without exposing mutable node records. */
  getNodeIds(): string[] {
    return this.getNodes().map((node) => node.id);
  }

  getMesh3DLayers() {
    return this.#mesh3DLayers;
  }

  getSelectedMesh3DLayerIds() {
    return this.#selectedMesh3DLayerIds;
  }

  setMesh3DLayers(layers: Mesh3DLayerRegistration[]) {
    const nextLayers = layers.map(({ entity: _entity, ...layer }) => layer);
    const changed =
      JSON.stringify(nextLayers) !== JSON.stringify(this.#mesh3DLayers);

    this.#mesh3DLayers = nextLayers;
    this.#mesh3DLayerEntities = new Map(
      layers.map((layer) => [layer.id, layer.entity.hold()]),
    );

    const validIds = new Set(nextLayers.map((layer) => layer.id));
    const selected = this.#selectedMesh3DLayerIds.filter((id) =>
      validIds.has(id),
    );
    if (selected.length !== this.#selectedMesh3DLayerIds.length) {
      this.setSelectedMesh3DLayerIds(selected);
    }

    return changed;
  }

  setSelectedMesh3DLayerIds(ids: string[]) {
    const selected = ids.filter(
      (id, index, self) => self.indexOf(id) === index,
    );
    const changed =
      selected.length !== this.#selectedMesh3DLayerIds.length ||
      selected.some((id, i) => id !== this.#selectedMesh3DLayerIds[i]);

    this.#selectedMesh3DLayerIds = selected;
    return changed;
  }

  getMesh3DLayerIdByEntity(entity: Entity) {
    for (const [id, layerEntity] of this.#mesh3DLayerEntities.entries()) {
      if (isEntityAlive(layerEntity) && layerEntity.isSame(entity)) {
        return id;
      }
    }
  }

  private clear2DSelectionComponents(ids = this.getAppState().layersSelected) {
    ids.forEach((id) => {
      const entity = this.#idEntityMap.get(id)?.id();
      if (entity && entity.has(Selected)) {
        entity.remove(Selected);
      }
      if (entity) {
        safeRemoveComponent(entity, Highlighted);
      }
    });
  }

  clearSelectedMesh3DLayers() {
    this.#selectedMesh3DLayerIds.forEach((id) => {
      const entity = this.#mesh3DLayerEntities.get(id);
      if (isEntityAlive(entity) && entity.has(Selected3D)) {
        entity.remove(Selected3D);
      }
    });
    return this.setSelectedMesh3DLayerIds([]);
  }

  /** Layer panel / app state only — no ECS {@link Selected} or {@link Selected3D} writes. */
  syncMesh3DLayerAppState(entity: Entity) {
    const id = this.getMesh3DLayerIdByEntity(entity);
    const layer = this.#mesh3DLayers.find((item) => item.id === id);
    if (!id || !layer) {
      return false;
    }

    this.setSelectedMesh3DLayerIds([id]);
    this.setAppState({
      layersSelected: layer.sourceNodeId ? [layer.sourceNodeId] : [],
      layersHighlighted: [],
    });
    return true;
  }

  /** Clear 3D layer panel selection in app state only (companion {@link Selected3D} is managed by Pick3D). */
  clearMesh3DLayerAppState() {
    this.setSelectedMesh3DLayerIds([]);
    const prevAppState = this.getAppState();
    this.setAppState({
      layersSelected: prevAppState.layersSelected.filter((id) => {
        const node = this.getNodeById(id);
        return (
          node?.type !== 'mesh3d' &&
          !(
            (node?.type === 'rect' || node?.type === 'path') &&
            resolveExtrude3DDepth(node.extrude3d) !== undefined
          )
        );
      }),
      layersHighlighted: prevAppState.layersHighlighted.filter((id) => {
        const node = this.getNodeById(id);
        return (
          node?.type !== 'mesh3d' &&
          !(
            (node?.type === 'rect' || node?.type === 'path') &&
            resolveExtrude3DDepth(node.extrude3d) !== undefined
          )
        );
      }),
    });
  }

  /** Select one or more registered 3D layers without using their flat 2D bounds. */
  selectMesh3DLayers(ids: string[]) {
    const layers = ids
      .filter((id, index) => ids.indexOf(id) === index)
      .map((id) => ({
        id,
        entity: this.#mesh3DLayerEntities.get(id),
        layer: this.#mesh3DLayers.find((item) => item.id === id),
      }))
      .filter((entry) => isEntityAlive(entry.entity) && !!entry.layer);
    const selectedIds = layers.map(({ id }) => id);
    const selectedSet = new Set(selectedIds);
    const prevAppState = this.getAppState();
    this.clear2DSelectionComponents(prevAppState.layersSelected);

    this.#mesh3DLayerEntities.forEach((selectedEntity, selectedId) => {
      if (
        isEntityAlive(selectedEntity) &&
        !selectedSet.has(selectedId) &&
        selectedEntity.has(Selected3D)
      ) {
        selectedEntity.remove(Selected3D);
      }
    });

    for (const { entity } of layers) {
      if (entity && !entity.has(Selected3D)) {
        entity.add(Selected3D, {
          mode: 'transform',
          activeAxis: 'none',
          activePartKind: null,
          dragging: false,
        });
      }
    }

    const selectedChanged = this.setSelectedMesh3DLayerIds(selectedIds);
    this.setAppState({
      layersSelected: layers
        .map(({ layer }) => layer?.sourceNodeId)
        .filter((id): id is string => !!id),
      layersHighlighted: [],
    });
    set3DMeshGizmoSelectedForCanvas(this.#canvas, selectedIds.length > 0);

    return selectedChanged;
  }

  selectMesh3DLayer(id: string) {
    if (!this.#mesh3DLayerEntities.has(id)) return false;
    return this.selectMesh3DLayers([id]);
  }

  selectMesh3DLayerByEntity(entity: Entity) {
    const id = this.getMesh3DLayerIdByEntity(entity);
    return id ? this.selectMesh3DLayer(id) : false;
  }

  /**
   * 增量 {@link updateNode} / {@link updateNodes} 只传入「本批」节点时，边的 `fromId`/`toId` 仍需从完整场景解析。
   */
  #mergeSceneWithBatchForEdgeLookup(
    batch: SerializedNode[],
    source: NodeWriteSource = this.#legacyNodeWriteSource,
  ): SerializedNode[] {
    const merged = new Map<string, SerializedNode>();
    for (const n of source.getNodes()) {
      merged.set(n.id, n);
    }
    for (const n of batch) {
      merged.set(n.id, n);
    }
    return [...merged.values()];
  }

  /**
   * 与 {@link serializedNodesToEntities} 中一致：将 `ref` 解析为可渲染 wire（含子树 id 重映射）。
   * 须用于 `setNodes`，否则 {@link getNodeByEntity} / Yoga 会拿到 `type: 'ref'`，子节点 id 也不存在于场景图中。
   */
  #refExpandedWireForBatch(
    batch: SerializedNode[],
    source: NodeWriteSource,
  ): SerializedNode[] {
    return expandRefSerializedNodes(
      batch,
      mergeSerializedNodesForRefLookup(
        batch,
        this.#mergeSceneWithBatchForEdgeLookup(batch, source),
      ),
    );
  }

  setNodes(nodes: SerializedNode[]) {
    this.stateManagement.setNodes(nodes.slice());
  }

  getEntityCommands() {
    return this.#idEntityMap;
  }

  getEntity(node: SerializedNode | string) {
    const id = typeof node === 'string' ? node : node.id;
    return this.#idEntityMap.get(id)?.id();
  }

  getNodeById(id: string) {
    return this.getNodes().find((node) => node.id === id);
  }

  getNodeByEntity(entity: Entity) {
    if (!entity) return undefined;
    for (const [id, entityCommands] of this.#idEntityMap.entries()) {
      if (entityCommands.id().isSame(entity)) {
        return this.getNodeById(id);
      }
    }
  }

  getParentTransform(entity: Entity) {
    if (entity.has(Children) && !entity.read(Children).parent.has(Camera)) {
      return Mat3.toGLMat3(
        entity.read(Children).parent.read(GlobalTransform).matrix,
      );
    }

    return mat3.create();
  }

  getTransform(entity: Entity | SerializedNode) {
    if (isEntity(entity)) {
      return Mat3.toGLMat3(Mat3.fromTransform(entity.read(Transform)));
    }

    return Mat3.toGLMat3(
      Mat3.from_scale_angle_translation(
        {
          x: entity.scaleX,
          y: entity.scaleY,
        },
        entity.rotation,
        {
          x: entity.x ?? 0,
          y: entity.y ?? 0,
        },
      ),
    );
  }

  getAbsoluteTransformAndSize(node: SerializedNode) {
    const entity = this.getEntity(node);
    if (entity.has(ComputedBounds)) {
      const { translation, rotation, scale } = entity.read(Transform);
      const { width, height } = entity.read(ComputedBounds).transformOBB;
      return {
        id: node.id,
        x: translation.x,
        y: translation.y,
        width,
        height,
        rotation,
        scaleX: scale.x,
        scaleY: scale.y,
      };
    } else {
      return {
        id: node.id,
        x: node.x ?? 0,
        y: node.y ?? 0,
        width: node.width ?? 0,
        height: node.height ?? 0,
        rotation: node.rotation ?? 0,
        scaleX: node.scaleX ?? 1,
        scaleY: node.scaleY ?? 1,
      };
    }
  }

  /**
   * 浅拷贝节点列表，并用 ECS 当前几何覆盖 x/y/width/height/rotation/scale（如 Flex/Yoga 仅写 ECS、序列化节点未同步时，导出 SVG 前调用）。
   * 对带 {@link Rect} 的 `rect` / `rough-rect` 同时覆盖 `cornerRadius`，保证导出与运行时一致。
   */
  readLayoutFromECS(nodes: SerializedNode[]): SerializedNode[] {
    return nodes.map((node) => {
      const g = this.getAbsoluteTransformAndSize(node);
      const out: SerializedNode = {
        ...node,
        x: g.x,
        y: g.y,
        width: g.width,
        height: g.height,
        rotation: g.rotation,
        scaleX: g.scaleX,
        scaleY: g.scaleY,
      };
      const entity = this.getEntity(node);
      if (
        entity &&
        entity.has(Rect) &&
        (node.type === 'rect' || node.type === 'rough-rect')
      ) {
        (out as { cornerRadius?: number }).cornerRadius =
          entity.read(Rect).cornerRadius;
      }
      return out;
    });
  }

  /** Queue a runtime-only experimental text LOD switch for this canvas. Defaults to false. */
  setTextLODEnabled(enabled: boolean) {
    this.runAtNextTick(() => {
      this.#canvas.write(Canvas).textLOD = enabled;
    });
  }

  /** Runtime only; original points, interaction and exports keep full precision. */
  setPolylineLODEnabled(enabled: boolean) {
    this.runAtNextTick(() => {
      this.#canvas.write(Canvas).polylineLOD = enabled;
    });
  }

  /** Experimental screen-only ordinary-text batching; disabled by default. */
  setTextBatchingEnabled(enabled: boolean) {
    this.runAtNextTick(() => {
      this.#canvas.write(Canvas).textBatching = enabled;
    });
  }

  /** Experimental screen-only Path fill/stroke pages; disabled by default. */
  setPathInstancingEnabled(enabled: boolean) {
    this.runAtNextTick(() => {
      this.#canvas.write(Canvas).pathInstancing = enabled;
    });
  }

  /** Experimental screen-only immutable image rectangles; defaults off. */
  setImageBatchingEnabled(enabled: boolean) {
    this.runAtNextTick(() => {
      this.#canvas.write(Canvas).imageBatching = enabled;
    });
  }

  getCanvas() {
    return this.#canvas;
  }

  getCamera() {
    return this.#camera;
  }

  getCanvasElement() {
    return this.#canvas.read(Canvas).element as HTMLCanvasElement;
  }

  getHtmlLayer() {
    return this.#canvas.read(Canvas).htmlLayer as HTMLDivElement;
  }

  getSvgLayer() {
    return this.#canvas.read(Canvas).svgLayer as HTMLDivElement;
  }

  /**
   * Resolves with this API after the default renderer attaches this canvas's
   * GPU resources. Rejects on initialization failure or destruction while pending.
   * App.run() alone only guarantees a running World, not a ready device/frame.
   */
  get initialized(): Promise<this> {
    if (!this.#initialization)
      return Promise.reject(new Error('Canvas has not been created'));
    return this.#initialization.promise.then(() => this);
  }

  /** Create a canvas; await initialized outside ECS execution to use its device. */
  createCanvas(canvasProps: Partial<Canvas>) {
    if (this.#destroyed) throw new Error('Canvas has been destroyed');
    const initialization = new CanvasInitialization();
    this.#initialization = initialization;
    try {
      this.#canvas = this.commands
        .spawn(
          new Canvas({
            ...canvasProps,
            api: this,
            initialization,
          }),
        )
        .id()
        .hold();

      this.commands.execute();
    } catch (error) {
      initialization.reject(error);
      throw error;
    }

    return this.#canvas;
  }

  /**
   * Create a new camera.
   */
  createCamera(cameraProps: Partial<ComputedCamera>) {
    const { zoom, x, y } = cameraProps;
    this.#camera = this.commands
      .spawn(
        new Camera({
          canvas: this.#canvas,
        }),
        new Transform({
          scale: {
            x: 1 / zoom,
            y: 1 / zoom,
          },
          translation: {
            x,
            y,
          },
        }),
      )
      .id()
      .hold();

    this.commands.execute();

    return this.#camera;
  }

  /**
   * Should account for CSS Transform applied on container.
   * @see https://github.com/antvis/G/issues/1161
   * @see https://github.com/antvis/G/issues/1677
   * @see https://developer.mozilla.org/zh-CN/docs/Web/API/MouseEvent/offsetX
   */
  client2Viewport({ x, y }: IPointData): IPointData {
    const { scaleX, scaleY, bbox } = getScale(this.getCanvasElement());
    return {
      x: (x - (bbox?.left || 0)) / scaleX,
      y: (y - (bbox?.top || 0)) / scaleY,
    };
  }

  viewport2Client({ x, y }: IPointData): IPointData {
    const { scaleX, scaleY, bbox } = getScale(this.getCanvasElement());
    return {
      x: x * scaleX + (bbox?.left || 0),
      y: y * scaleY + (bbox?.top || 0),
    };
  }

  viewport2Canvas(
    { x, y }: IPointData,
    viewProjectionMatrixInv?: mat3,
  ): IPointData {
    const camera = this.#camera;
    const { width, height } = camera.read(Camera).canvas.read(Canvas);

    if (!viewProjectionMatrixInv) {
      viewProjectionMatrixInv = Mat3.toGLMat3(
        camera.read(ComputedCamera).viewProjectionMatrixInv,
      );
    }

    const canvas = vec2.transformMat3(
      vec2.create(),
      [(x / width) * 2 - 1, (1 - y / height) * 2 - 1],
      viewProjectionMatrixInv,
    );
    return { x: canvas[0], y: canvas[1] };
  }

  canvas2Viewport(
    { x, y }: IPointData,
    viewProjectionMatrix?: mat3,
  ): IPointData {
    const { width, height } = this.#camera.read(Camera).canvas.read(Canvas);

    if (!viewProjectionMatrix) {
      viewProjectionMatrix = Mat3.toGLMat3(
        this.#camera.read(ComputedCamera).viewProjectionMatrix,
      );
    }

    const clip = vec2.transformMat3(
      vec2.create(),
      [x, y],
      viewProjectionMatrix,
    );
    return {
      x: ((clip[0] + 1) / 2) * width,
      y: (1 - (clip[1] + 1) / 2) * height,
    };
  }

  /**
   * Calculate anchor's position in canvas coordinate, account for transformer's transform.
   */
  transformer2Canvas(point: IPointData, mask: Entity) {
    const matrix = Mat3.toGLMat3(mask.read(GlobalTransform).matrix);
    const [x, y] = vec2.transformMat3(
      vec2.create(),
      [point.x, point.y],
      matrix,
    );
    return {
      x,
      y,
    };
  }

  canvas2Transformer(point: IPointData, mask: Entity) {
    const matrix = Mat3.toGLMat3(mask.read(GlobalTransform).matrix);
    const invMatrix = mat3.invert(mat3.create(), matrix);
    const [x, y] = vec2.transformMat3(
      vec2.create(),
      [point.x, point.y],
      invMatrix,
    );
    return { x, y };
  }

  /**
   * Search entites within a bounding box. Use rbush under the hood to accelerate the search.
   */
  elementsFromBBox(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    shouldFilterLocked = true,
  ) {
    if (!this.#camera.has(RBush)) {
      return [];
    }

    const rBush = this.#camera.read(RBush).value;
    const rBushNodes = rBush.search({
      minX,
      minY,
      maxX,
      maxY,
    });

    // Sort by fractional index
    return rBushNodes
      .map((node) => node.entity)
      .filter(
        (entity) =>
          entity.__valid && (!shouldFilterLocked || !entity.has(Locked)),
      )
      .sort(sortByFractionalIndex)
      .reverse();
  }

  elementsFromPoint(point: IPointData, shouldFilterLocked = true) {
    const entities = this.elementsFromBBox(
      point.x,
      point.y,
      point.x,
      point.y,
      shouldFilterLocked,
    );

    const results: Entity[] = [];
    entities.forEach((entity) => {
      if (!entity.has(GlobalTransform)) {
        console.warn('entity has no GlobalTransform', entity.__id);
        return;
      }

      const matrix = Mat3.toGLMat3(entity.read(GlobalTransform).matrix);
      const invMatrix = mat3.invert(mat3.create(), matrix);
      const [x, y] = vec2.transformMat3(
        vec2.create(),
        [point.x, point.y],
        invMatrix,
      );

      let isIntersected = false;
      const hasFill =
        entity.has(FillLayers) && getEnabledFillLayers(entity).length > 0;
      const fill = hasFill ? 'black' : undefined;
      const hasStrokeGeom = entityHasValidStrokeGeometry(entity);
      const hasStrokePaint = entityHasRenderableStrokePaint(entity);
      const hasStroke = hasStrokeGeom && hasStrokePaint;
      const stroke = hasStrokeGeom ? entity.read(Stroke) : undefined;
      const halfStrokeWidth = hasStroke ? stroke.width / 2 : 0;
      const lineHitStrokeWidth = hasStroke
        ? strokeWidthForHitTest(entity, stroke)
        : 0;
      const offset = strokeOffset(stroke);

      if (entity.has(Circle)) {
        const { cx, cy, r } = entity.read(Circle);
        const distance = distanceBetweenPoints(x, y, cx, cy);
        if (hasFill && hasStroke) {
          isIntersected = distance <= r + offset;
        } else if (hasFill) {
          isIntersected = distance <= r;
        } else if (hasStroke) {
          isIntersected =
            distance >= r + offset - halfStrokeWidth &&
            distance <= r + offset + halfStrokeWidth;
        }
      } else if (entity.has(Ellipse)) {
        const { cx, cy, rx, ry } = entity.read(Ellipse);
        if (hasFill && hasStroke) {
          isIntersected = isPointInEllipse(
            x,
            y,
            cx,
            cy,
            rx + offset,
            ry + offset,
          );
        } else if (hasFill) {
          isIntersected = isPointInEllipse(x, y, cx, cy, rx, ry);
        } else if (hasStroke) {
          isIntersected =
            !isPointInEllipse(
              x,
              y,
              cx,
              cy,
              rx + offset - halfStrokeWidth * 2,
              ry + offset - halfStrokeWidth * 2,
            ) && isPointInEllipse(x, y, cx, cy, rx + offset, ry + offset);
        }
      } else if (entity.has(Line)) {
        if (Line.hitTestProvider && hasStroke) {
          const { x1, y1, x2, y2 } = entity.read(Line);
          const strokeForHit = cloneStrokeWithHitTestWidth(entity, stroke);
          isIntersected = Line.hitTestProvider({
            x1,
            y1,
            x2,
            y2,
            x,
            y,
            stroke: strokeForHit,
          });
        } else if (hasStroke) {
          const { x1, y1, x2, y2 } = entity.read(Line);
          isIntersected = inLine(x1, y1, x2, y2, lineHitStrokeWidth, x, y);
        }
      } else if (entity.has(Polyline)) {
        if (Polyline.hitTestProvider && hasStroke) {
          const { points } = entity.read(Polyline);
          const strokeForHit = cloneStrokeWithHitTestWidth(entity, stroke);
          isIntersected = Polyline.hitTestProvider({
            points,
            x,
            y,
            stroke: strokeForHit,
          });
        } else if (hasStroke) {
          const { shiftedPoints } = entity.read(ComputedPoints);
          isIntersected = inPolyline(shiftedPoints, lineHitStrokeWidth, x, y);
        }
      } else if (entity.has(Path)) {
        const { d, fillRule } = entity.read(Path);
        if (Path.hitTestProvider) {
          const strokeForHit = hasStroke
            ? cloneStrokeWithHitTestWidth(entity, stroke)
            : undefined;
          isIntersected = Path.hitTestProvider({
            d,
            x,
            y,
            fill: hasFill,
            fillRule: fillRule ?? 'nonzero',
            stroke: strokeForHit,
          });
        } else {
          const ctx = DOMAdapter.get()
            .createCanvas(100, 100)
            .getContext('2d') as CanvasRenderingContext2D;
          const path = new Path2D(d);
          if (hasStroke) {
            ctx.strokeStyle = resolveGpuStrokeColor(entity) ?? 'transparent';
            ctx.lineWidth = lineHitStrokeWidth;
            ctx.lineCap = stroke.linecap;
            ctx.lineJoin = stroke.linejoin;
            ctx.miterLimit = stroke.miterlimit;
            ctx.stroke(path);
          }
          if (hasFill) {
            ctx.fillStyle = fill;
            ctx.fill(path, fillRule);
          }
          if (hasStroke && !hasFill) {
            isIntersected = ctx.isPointInStroke(path, x, y);
          } else if (hasFill) {
            isIntersected = ctx.isPointInPath(path, x, y);
          }
        }
      } else if (entity.has(Text) && entity.read(Text).path) {
        isIntersected = hitTestTextPath(
          entity.read(ComputedTextMetrics).pathGlyphs ?? [],
          x,
          y,
          offset,
        );
      } else {
        isIntersected = true;
      }

      if (isIntersected) {
        results.push(entity);
      }
    });
    return results;
  }

  getViewportBounds() {
    const { width, height } = this.#canvas.read(Canvas);
    // tl, tr, br, bl
    const tl = this.viewport2Canvas({
      x: 0,
      y: 0,
    });
    const tr = this.viewport2Canvas({
      x: width,
      y: 0,
    });
    const br = this.viewport2Canvas({
      x: width,
      y: height,
    });
    const bl = this.viewport2Canvas({
      x: 0,
      y: height,
    });

    return {
      minX: Math.min(tl.x, tr.x, br.x, bl.x),
      minY: Math.min(tl.y, tr.y, br.y, bl.y),
      maxX: Math.max(tl.x, tr.x, br.x, bl.x),
      maxY: Math.max(tl.y, tr.y, br.y, bl.y),
    };
  }

  /**
   * Create a new landmark.
   */
  createLandmark(params: Partial<Landmark> = {}): Partial<Landmark> {
    const { zoom, x, y, rotation } = this.#camera.read(ComputedCamera);

    return {
      zoom,
      x,
      y,
      rotation,
      ...params,
    };
  }

  /**
   * Go to a landmark.
   * @see https://infinitecanvas.cc/guide/lesson-004#camera-animation
   */
  gotoLandmark(
    landmark: Partial<Landmark>,
    options: Partial<LandmarkAnimationEffectTiming> = {},
  ) {
    const {
      easing = 'linear',
      duration = 100,
      onframe = undefined,
      onfinish = undefined,
    } = options;

    const {
      x,
      y,
      zoom,
      rotation,
      viewportX = 0,
      viewportY = 0,
    } = this.createLandmark(landmark);
    const endAnimation = () => {
      this.applyLandmark({ x, y, zoom, rotation, viewportX, viewportY });
      if (onfinish) {
        onfinish();
      }
    };

    this.cancelLandmarkAnimation();

    if (duration === 0) {
      endAnimation();
      return;
    }

    let timeStart: number | undefined;
    const startingLandmark = this.#camera.read(ComputedCamera);
    const startPosition: vec2 = [startingLandmark.x, startingLandmark.y];
    const startZoomRotation: vec2 = [
      startingLandmark.zoom,
      startingLandmark.rotation,
    ];
    const destPosition: vec2 = [x, y]; // in world space
    const destZoomRotation: vec2 = [zoom, rotation];
    const EPSILON = 0.0001;

    const animate = (timestamp: number) => {
      if (this.#destroyed) return;
      if (timeStart === undefined) {
        timeStart = timestamp;
      }
      const elapsed = timestamp - timeStart;

      if (elapsed > duration) {
        endAnimation();
        return;
      }

      // use the same ease function in animation system
      const t = EASING_FUNCTION[easing](elapsed / duration);

      const interPosition = vec2.create();
      const interZoomRotation = vec2.fromValues(1, 0);

      vec2.lerp(interPosition, startPosition, destPosition, t);
      vec2.lerp(interZoomRotation, startZoomRotation, destZoomRotation, t);

      this.applyLandmark({
        x: interPosition[0],
        y: interPosition[1],
        zoom: interZoomRotation[0],
        rotation: interZoomRotation[1],
        viewportX,
        viewportY,
      });

      if (
        vec2.dist(interPosition, destPosition) <= EPSILON &&
        vec2.dist(interZoomRotation, destZoomRotation) <= EPSILON
      ) {
        endAnimation();
        return;
      }

      if (elapsed < duration) {
        if (onframe) {
          onframe(t);
        }
        if (!this.#destroyed) {
          this.#landmarkAnimationID =
            DOMAdapter.get().requestAnimationFrame(animate);
        }
      }
    };

    this.#landmarkAnimationID = DOMAdapter.get().requestAnimationFrame(animate);
  }

  private applyLandmark(landmark: Landmark) {
    const transform = this.#camera.write(Transform);
    const { x, y, zoom, rotation, viewportX, viewportY } = landmark;
    const useFixedViewport = viewportX || viewportY;

    let preZoomX = 0;
    let preZoomY = 0;
    if (useFixedViewport) {
      const canvas = this.viewport2Canvas({
        x: viewportX,
        y: viewportY,
      });
      preZoomX = canvas.x;
      preZoomY = canvas.y;
    }

    Object.assign(transform, {
      translation: {
        x,
        y,
      },
      rotation,
      scale: { x: 1 / zoom, y: 1 / zoom },
    });

    if (useFixedViewport) {
      const { projectionMatrix } = this.#camera.read(ComputedCamera);

      const viewMatrix = mat3.create();
      const viewProjectionMatrix = mat3.create();
      const viewProjectionMatrixInv2 = mat3.create();
      const matrix = updateMatrix(x, y, rotation, zoom);
      mat3.invert(viewMatrix, matrix);
      mat3.multiply(
        viewProjectionMatrix,
        Mat3.toGLMat3(projectionMatrix),
        viewMatrix,
      );
      mat3.invert(viewProjectionMatrixInv2, viewProjectionMatrix);

      const { x: postZoomX, y: postZoomY } = this.viewport2Canvas(
        {
          x: viewportX,
          y: viewportY,
        },
        viewProjectionMatrixInv2,
      );

      transform.translation.x += preZoomX - postZoomX;
      transform.translation.y += preZoomY - postZoomY;
    }
  }

  cancelLandmarkAnimation() {
    if (this.#landmarkAnimationID !== undefined) {
      DOMAdapter.get().cancelAnimationFrame(this.#landmarkAnimationID);
    }
  }

  animate(
    target: Entity | SerializedNode | SerializedNode['id'],
    keyframes: Keyframe[],
    options: AnimationOptions,
  ) {
    let entity: Entity | undefined;
    if (typeof target === 'string') {
      const node = this.getNodeById(target);
      entity = node ? this.getEntity(node) : undefined;
    } else if (isEntity(target)) {
      entity = target;
    } else {
      entity = this.getEntity(target);
    }

    if (!entity) {
      return undefined;
    }

    const controller = new AnimationController(keyframes, options);
    if (entity.has(AnimationPlayer)) {
      entity.write(AnimationPlayer).controller = controller;
    } else {
      entity.add(AnimationPlayer, new AnimationPlayer({ controller }));
    }
    this.commands.execute();
    return controller;
  }

  // -------------------------------------------------------------------------
  // Animation editor API
  //
  // Editor-facing helpers used by the Animation panel (per-element keyframes)
  // and the Timeline panel (scene-wide tracks + scrubbable playhead). Reads are
  // sourced from the authoritative `AnimationPlayer` controller on each entity;
  // edits go through `updateNode({ animation })` so they participate in history,
  // serialization, and appState propagation like any other node mutation.
  // -------------------------------------------------------------------------

  /** @returns the live {@link AnimationController} attached to a node, if any. */
  getNodeAnimationController(
    id: SerializedNode['id'],
  ): AnimationController | null {
    const node = this.getNodeById(id);
    if (!node) {
      return null;
    }
    const entity = this.getEntity(node);
    if (!entity || !entity.has(AnimationPlayer)) {
      return null;
    }
    return entity.read(AnimationPlayer).controller ?? null;
  }

  /** @returns serializable `{ keyframes, options }` for a node, or `null`. */
  getNodeAnimation(
    id: SerializedNode['id'],
  ): { keyframes: Keyframe[]; options: AnimationOptions } | null {
    const controller = this.getNodeAnimationController(id);
    if (!controller) {
      return null;
    }
    const { keyframes, options } = controller.serialize();
    return {
      keyframes: keyframes as Keyframe[],
      options: options as AnimationOptions,
    };
  }

  /**
   * Replace (or remove, when `animation` is `null`) a node's animation. Goes
   * through {@link updateNode} so undo/redo and serialization work.
   */
  setNodeAnimation(
    id: SerializedNode['id'],
    animation: { keyframes: Keyframe[]; options: AnimationOptions } | null,
  ) {
    const node = this.getNodeById(id);
    if (!node) {
      return;
    }
    this.updateNode(node, { animation: animation ?? undefined });
  }

  /** Remove a node's animation entirely. */
  removeNodeAnimation(id: SerializedNode['id']) {
    this.setNodeAnimation(id, null);
  }

  /** Merge a partial options patch into a node's animation (duration, delay, …). */
  updateNodeAnimationOptions(
    id: SerializedNode['id'],
    patch: Partial<AnimationOptions>,
  ) {
    const current = this.getNodeAnimation(id);
    if (!current) {
      return;
    }
    this.setNodeAnimation(id, {
      keyframes: current.keyframes,
      options: { ...current.options, ...patch },
    });
  }

  /** Replace a node's keyframes, keeping its existing options. */
  setNodeAnimationKeyframes(id: SerializedNode['id'], keyframes: Keyframe[]) {
    const current = this.getNodeAnimation(id);
    if (!current) {
      return;
    }
    this.setNodeAnimation(id, { keyframes, options: current.options });
  }

  /** Insert a new keyframe into a node's animation. */
  addNodeAnimationKeyframe(id: SerializedNode['id'], keyframe: Keyframe) {
    const current = this.getNodeAnimation(id);
    if (!current) {
      return;
    }
    this.setNodeAnimationKeyframes(id, [...current.keyframes, { ...keyframe }]);
  }

  /** Patch a keyframe (by index) of a node's animation. */
  updateNodeAnimationKeyframe(
    id: SerializedNode['id'],
    index: number,
    patch: Partial<Keyframe>,
  ) {
    const current = this.getNodeAnimation(id);
    if (!current || index < 0 || index >= current.keyframes.length) {
      return;
    }
    const keyframes = current.keyframes.map((kf, i) =>
      i === index ? { ...kf, ...patch } : { ...kf },
    );
    this.setNodeAnimationKeyframes(id, keyframes);
  }

  /** Remove a keyframe (by index) of a node's animation. Keeps ≥1 keyframe. */
  removeNodeAnimationKeyframe(id: SerializedNode['id'], index: number) {
    const current = this.getNodeAnimation(id);
    if (
      !current ||
      current.keyframes.length <= 1 ||
      index < 0 ||
      index >= current.keyframes.length
    ) {
      return;
    }
    const keyframes = current.keyframes.filter((_, i) => i !== index);
    this.setNodeAnimationKeyframes(id, keyframes);
  }

  /**
   * @returns one descriptor per animated node in the scene, for the bottom
   * Timeline panel. `delay`/`duration`/`totalDuration` are in milliseconds.
   */
  getAnimatedTracks(): {
    id: SerializedNode['id'];
    name: string;
    properties: string[];
    delay: number;
    duration: number;
    totalDuration: number;
  }[] {
    const tracks: ReturnType<API['getAnimatedTracks']> = [];
    for (const node of this.getNodes()) {
      const controller = this.getNodeAnimationController(node.id);
      if (!controller) {
        continue;
      }
      const options = controller.getOptions();
      tracks.push({
        id: node.id,
        name: (node as { name?: string }).name || node.id,
        properties: controller.getAnimatedProperties(),
        delay: options.delay,
        duration: controller.getDuration() - options.delay,
        totalDuration: controller.getDuration(),
      });
    }
    return tracks;
  }

  /** @returns the longest active track end-time (ms) across the scene. */
  getSceneAnimationDuration(): number {
    let max = 0;
    for (const node of this.getNodes()) {
      const controller = this.getNodeAnimationController(node.id);
      if (controller) {
        max = Math.max(max, controller.getDuration());
      }
    }
    return max;
  }

  // --- Timeline transport (drives the scene playhead via appState) ---

  /** Enter/leave the deterministic scrub mode used by the Animation editor. */
  setAnimationEditing(editing: boolean) {
    this.setAppState({ animationEditing: editing });
  }

  /** Set the global playhead time (ms) and pause so the frame is sampled there. */
  setAnimationCurrentTime(time: number) {
    this.setAppState({
      animationCurrentTime: Math.max(0, time),
      animationPlaying: false,
    });
  }

  playAnimation() {
    this.setAppState({ animationEditing: true, animationPlaying: true });
  }

  pauseAnimation() {
    this.setAppState({ animationPlaying: false });
  }

  toggleAnimationPlaying() {
    if (this.getAppState().animationPlaying) {
      this.pauseAnimation();
    } else {
      this.playAnimation();
    }
  }

  setAnimationLoop(loop: boolean) {
    this.setAppState({ animationLoop: loop });
  }

  private getSceneGraphBounds() {
    const rbush = this.#camera.read(RBush).value;

    // Get bounds of all renderables.
    const bounds = new AABB();
    rbush.all().forEach((node) => {
      const { minX, minY, maxX, maxY, entity } = node;
      // Editor overlays (including hidden handles) are also indexed for picking.
      if (entity.has(UI) || entity.has(ToBeDeleted)) return;
      bounds.addFrame(minX, minY, maxX, maxY);
    });

    return bounds;
  }

  zoomTo(zoom: number, effectTiming?: Partial<LandmarkAnimationEffectTiming>) {
    const { width, height } = this.getCanvas().read(Canvas);

    this.gotoLandmark(
      this.createLandmark({
        viewportX: width / 2,
        viewportY: height / 2,
        zoom,
      }),
      effectTiming ?? { duration: 300, easing: 'ease' },
    );
  }

  private zoomToFit(
    zoomCompare: (...values: number[]) => number,
    effectTiming?: Partial<LandmarkAnimationEffectTiming>,
  ) {
    const { minX, minY, maxX, maxY } = this.getSceneGraphBounds();

    // If the bounds are invalid, do nothing, e.g. when there are no elements in the canvas.
    if (minX > maxX || minY > maxY) {
      return;
    }

    const { width, height } = this.#canvas.read(Canvas);

    const { rotation } = this.#camera.read(ComputedCamera);
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const boundsWidth = maxX - minX;
    const boundsHeight = maxY - minY;
    const scaleX =
      width / (Math.abs(cos) * boundsWidth + Math.abs(sin) * boundsHeight);
    const scaleY =
      height / (Math.abs(sin) * boundsWidth + Math.abs(cos) * boundsHeight);

    const newZoom = zoomCompare(scaleX, scaleY);
    if (!Number.isFinite(newZoom) || newZoom <= 0) return;

    // Fit to center
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    const halfWidth = width / 2 / newZoom;
    const halfHeight = height / 2 / newZoom;

    // Compute one destination. Chaining an instant pan and zoom would read the
    // previous frame's ComputedCamera when resolving the zoom's viewport anchor.
    this.gotoLandmark(
      this.createLandmark({
        x: centerX - cos * halfWidth + sin * halfHeight,
        y: centerY - sin * halfWidth - cos * halfHeight,
        zoom: newZoom,
      }),
      effectTiming ?? { duration: 300, easing: 'ease' },
    );
  }

  fitToScreen(effectTiming?: Partial<LandmarkAnimationEffectTiming>) {
    this.zoomToFit(Math.min, effectTiming);
  }

  fillScreen(effectTiming?: Partial<LandmarkAnimationEffectTiming>) {
    this.zoomToFit(Math.max, effectTiming);
  }

  /**
   * Resize the canvas.
   * @see https://infinitecanvas.cc/guide/lesson-001
   */
  resizeCanvas(width: number, height: number) {
    Object.assign(this.#canvas.write(Canvas), {
      width,
      height,
    });
  }

  /**
   * @see https://docs.excalidraw.com/docs/@excalidraw/excalidraw/api/props/excalidraw-api#setcursor
   */
  setCursor(cursor: string) {
    if (!this.#canvas.has(Cursor)) {
      this.#canvas.add(Cursor);
    }

    Object.assign(this.#canvas.write(Cursor), {
      value: cursor,
    });
  }

  /**
   * Select nodes.
   */
  /** Remove {@link Selected3D} from a declarative 3D companion mesh (deferred: runs in {@link Deleter}). */
  #deselectMesh3DCompanion(source: Entity): void {
    this.runAtNextTick(() => this.#deselectMesh3DCompanionDeferred(source));
  }

  #getDeclarative3DCompanion(source: Entity): Entity | undefined {
    if (source.has(Mesh3DNode)) return source.read(Mesh3DNode).meshEntity;
    if (source.has(Extrude3D)) return source.read(Extrude3D).meshEntity;
  }

  #deselectMesh3DCompanionDeferred(source: Entity): void {
    const mesh = this.#getDeclarative3DCompanion(source);
    if (!mesh || !isEntityAlive(mesh) || !mesh.has(Selected3D)) {
      return;
    }
    try {
      mesh.remove(Selected3D);
    } catch {
      /* companion already deleted */
    }
  }

  /** Attach {@link Selected3D} once the companion mesh exists (after {@link EnsureMesh3DNodes}). */
  #selectMesh3DCompanion(source: Entity): void {
    this.runAtNextTick(() => this.#selectMesh3DCompanionDeferred(source, 0));
  }

  #selectMesh3DCompanionDeferred(source: Entity, attempt = 0): void {
    if (
      (!source.has(Mesh3DNode) && !source.has(Extrude3D)) ||
      !source.has(Selected)
    ) {
      return;
    }
    const mesh = this.#getDeclarative3DCompanion(source);
    if (!mesh || !isEntityAlive(mesh)) {
      if (attempt < 120) {
        this.runAtNextTick(() =>
          this.#selectMesh3DCompanionDeferred(source, attempt + 1),
        );
      }
      return;
    }
    if (!mesh.has(Selected3D)) {
      mesh.add(Selected3D, {
        mode: 'transform',
        activeAxis: 'none',
        activePartKind: null,
        dragging: false,
      });
    }
    set3DMeshGizmoSelectedForCanvas(this.#canvas, true);
  }

  #scheduleSyncMesh3DGizmoBridge(): void {
    this.runAtNextTick(() => this.#syncMesh3DGizmoBridge());
  }

  #syncMesh3DGizmoBridge(): void {
    const has3DSelection = this.getAppState().layersSelected.some((id) => {
      const entity = this.#idEntityMap.get(id)?.id();
      const mesh = entity && this.#getDeclarative3DCompanion(entity);
      return !!(mesh && isEntityAlive(mesh) && mesh.has(Selected3D));
    });
    set3DMeshGizmoSelectedForCanvas(this.#canvas, has3DSelection);
  }

  selectNodes(
    nodes: SerializedNode[],
    preserveSelection = false,
    updateAppState = true,
  ) {
    const prevAppState = this.getAppState();
    const prevSelectedIds = prevAppState.layersSelected;

    if (!preserveSelection) {
      this.clearSelectedMesh3DLayers();
      prevSelectedIds.forEach((id) => {
        const entity = this.#idEntityMap.get(id)?.id();
        if (entity) {
          this.#deselectMesh3DCompanion(entity);
        }
      });
      // 与 handleSelectedMoved 等路径写入的 Highlighted 同步清理，否则取消选中后仍残留描边高亮
      this.clear2DSelectionComponents(prevSelectedIds);
    }

    // remove duplicates
    const layersSelected = preserveSelection
      ? [
          ...prevAppState.layersSelected,
          ...nodes.map((node) => node.id),
        ].filter((id, index, self) => self.indexOf(id) === index)
      : nodes
          .map((node) => node.id)
          .filter((id, index, self) => self.indexOf(id) === index);
    if (updateAppState) {
      const layersHighlighted = preserveSelection
        ? prevAppState.layersHighlighted
        : prevAppState.layersHighlighted.filter(
            (id) =>
              !prevSelectedIds.includes(id) || layersSelected.includes(id),
          );
      this.setAppState({
        layersSelected,
        layersHighlighted,
      });
    }

    // Select nodes in the canvas.
    layersSelected.forEach((id) => {
      const entity = this.#idEntityMap.get(id)?.id();
      if (entity && !entity.has(Selected)) {
        entity.add(Selected, { camera: this.#camera });
      }
      // Deferred in Deleter; no-ops for nodes without a 3D companion.
      if (entity) {
        this.#selectMesh3DCompanion(entity);
      }
    });
  }

  deselectNodes(nodes: SerializedNode[]) {
    const deselectIds = nodes.map((node) => node.id);
    nodes.forEach((node) => {
      const entity = this.#idEntityMap.get(node.id)?.id();
      if (entity && entity.has(Selected)) {
        entity.remove(Selected);
      }
      if (entity) {
        safeRemoveComponent(entity, Highlighted);
        this.#deselectMesh3DCompanion(entity);
      }
    });

    const prevAppState = this.getAppState();
    this.setAppState({
      layersSelected: prevAppState.layersSelected.filter(
        (id) => !deselectIds.includes(id),
      ),
      layersHighlighted: prevAppState.layersHighlighted.filter(
        (id) => !deselectIds.includes(id),
      ),
    });
    this.#scheduleSyncMesh3DGizmoBridge();
  }

  highlightNodes(
    nodes: SerializedNode[],
    preserveSelection = false,
    updateAppState = true,
  ) {
    const isDeclarative3DNode = (id: string) => {
      const node = this.getNodeById(id);
      return node?.type === 'mesh3d' || node?.type === 'light3d';
    };

    nodes = nodes.filter(
      (node) => node.type !== 'mesh3d' && node.type !== 'light3d',
    );

    if (!preserveSelection) {
      this.getAppState().layersHighlighted.forEach((id) => {
        const entity = this.#idEntityMap.get(id)?.id();
        safeRemoveComponent(entity, Highlighted);
      });
    }

    const prevAppState = this.getAppState();
    // remove duplicates
    const layersHighlighted = preserveSelection
      ? [
          ...prevAppState.layersHighlighted,
          ...nodes.map((node) => node.id),
        ].filter((id, index, self) => self.indexOf(id) === index)
      : nodes
          .map((node) => node.id)
          .filter((id, index, self) => self.indexOf(id) === index);
    if (updateAppState) {
      this.setAppState({
        layersHighlighted,
      });
    }

    layersHighlighted.forEach((id) => {
      const entity = this.#idEntityMap.get(id)?.id();
      if (!entity || isDeclarative3DNode(id)) {
        safeRemoveComponent(entity, Highlighted);
        return;
      }
      safeAddComponent(entity, Highlighted);
    });
  }

  unhighlightNodes(nodes: SerializedNode[]) {
    nodes.forEach((node) => {
      const entity = this.#idEntityMap.get(node.id)?.id();
      safeRemoveComponent(entity, Highlighted);
    });

    const ids = new Set(nodes.map((node) => node.id));
    const prevAppState = this.getAppState();
    this.setAppState({
      layersHighlighted: prevAppState.layersHighlighted.filter(
        (id) => !ids.has(id),
      ),
    });
  }

  applyCrop() {
    this.finishCrop();
  }

  cancelCrop() {
    // Preserve the existing exit behavior: cancellation keeps the current crop.
    this.finishCrop();
  }

  private finishCrop() {
    const [id] = this.getAppState().layersCropping;
    const node = id && this.getNodeById(id);
    if (!node || node.isDeleted || !this.getEntity(node)) {
      this.setAppState({ layersCropping: [] });
      return;
    }
    const children = this.getChildren(node)
      .map((child) => this.getNodeByEntity(child))
      .filter((child): child is SerializedNode => !!child && !child.isDeleted);
    if (node.clipMode === 'soft') {
      this.updateNode(node, { clipMode: 'clip', locked: false });
    }
    children.forEach((child) => {
      if (!child.locked) this.updateNode(child, { locked: true });
    });
    this.setAppState({ layersCropping: [] });
    this.selectNodes([node]);
    this.record();
  }

  cancelLasso() {
    const [lassoingNodeId] = this.getAppState().layersLassoing;
    const node = this.getNodeById(lassoingNodeId);
    // Delete all children
    const children = this.getChildren(node);
    this.deleteNodesById(
      children.map((child) => this.getNodeByEntity(child).id),
    );
    this.setAppState({
      layersLassoing: [],
      penbarLasso: {
        ...this.getAppState().penbarLasso,
        mode: undefined,
      },
    });
    this.selectNodes([node]);
    this.record();
  }

  #updatingNodes = false;

  /** Resolve a batch once against its final scene, including untouched descendants. */
  #refreshInheritedPresentation(
    batch: SerializedNode[],
    initializedIds: ReadonlySet<string> = new Set(),
    source: NodeWriteSource = this.#legacyNodeWriteSource,
    presentation: PresentationAccess = this.#legacyPresentationAccess,
  ) {
    const scene = this.#mergeSceneWithBatchForEdgeLookup(batch, source);
    const affected = new Set(batch.map((node) => node.id));
    const children = new Map<string, string[]>();
    for (const node of scene) {
      if (node.parentId) {
        const ids = children.get(node.parentId) ?? [];
        ids.push(node.id);
        children.set(node.parentId, ids);
      }
    }
    for (const id of affected) {
      for (const child of children.get(id) ?? []) affected.add(child);
    }
    const inherited = getComputedInheritGroupWireMap(scene, affected);
    for (const node of scene) {
      // Newly created entities already receive computed paint during deserialization.
      // Rewriting them here also unnecessarily requires startup systems to declare
      // write access to every presentation component.
      if (
        !affected.has(node.id) ||
        node.isDeleted ||
        initializedIds.has(node.id)
      )
        continue;
      const entity = this.#idEntityMap.get(node.id)?.id();
      if (entity)
        syncInheritedPresentationWithAccess(
          entity,
          node,
          inherited.get(node.id) ?? {},
          presentation,
        );
    }
  }

  /**
   * If diff is provided, no need to calculate diffs.
   */
  updateNode(
    node: SerializedNode,
    diff?: Partial<SerializedNode>,
    updateAppState = true,
    skipOverrideKeys: string[] = [],
  ) {
    this.#updateNode(
      node,
      diff,
      updateAppState,
      skipOverrideKeys,
      this.#legacyNodeWriteSource,
      this.#legacyMutationAccess,
      this.#legacyPresentationAccess,
    );
  }

  #updateNode(
    node: SerializedNode,
    diff: Partial<SerializedNode> | undefined,
    updateAppState: boolean,
    skipOverrideKeys: string[],
    source: NodeWriteSource,
    mutation: ElementMutationAccess,
    presentation: PresentationAccess,
  ) {
    const entity = this.#idEntityMap.get(node.id)?.id();
    const nodes = source.getNodes();

    if (!entity) {
      const cameraEntityCommands = this.commands.entity(this.#camera);

      // TODO: Calculate diffs and only update the changed nodes.
      const { entities, idEntityMap } = serializedNodesToEntities(
        [node],
        this.#canvas.read(Canvas).fonts,
        this.commands,
        this.#idEntityMap,
        {
          lookupNodes: this.#mergeSceneWithBatchForEdgeLookup([node], source),
          variables: source.getAppState().variables,
          themeMode: source.getAppState().themeMode,
          canvas: this.#canvas,
        },
      );
      this.#idEntityMap.set(node.id, idEntityMap.get(node.id));

      this.commands.execute();

      entities.forEach((entity) => {
        // Append roots to the camera.
        if (!entity.has(Children)) {
          cameraEntityCommands.appendChild(this.commands.entity(entity));
        }
        // Late callers may run after PropagateTransforms; initialize new nodes'
        // world matrices for SmoothPolyline, transformer anchors, etc.
        updateGlobalTransform(entity);
      });

      this.commands.execute();

      if (updateAppState) {
        source.setNodes([
          ...nodes,
          ...this.#refExpandedWireForBatch([node], source),
        ]);
      }
    } else {
      const updated = mutateElementWithAccess(
        entity,
        node,
        diff ?? node,
        skipOverrideKeys,
        mutation,
      );

      this.commands.execute();

      if (updateAppState) {
        const index = nodes.findIndex((n) => n.id === updated.id);
        if (index !== -1) {
          nodes[index] = updated;
          source.setNodes(nodes);
        }
      }
    }
    const patch = diff ?? node;
    if (
      entity &&
      !this.#updatingNodes &&
      ('parentId' in patch ||
        INHERITABLE_GROUP_WIRE_KEYS.some((key) => key in patch) ||
        'fill' in patch ||
        'fillLayers' in patch ||
        'stroke' in patch ||
        'strokeOpacity' in patch)
    ) {
      this.#refreshInheritedPresentation(
        [node],
        undefined,
        source,
        presentation,
      );
    }
  }

  /**
   * Update the scene with new nodes.
   * It will calculate diffs and only update the changed nodes.
   *
   * @see https://docs.excalidraw.com/docs/@excalidraw/excalidraw/api/props/excalidraw-api#updatescene
   */
  updateNodes(nodes: SerializedNode[], updateAppState = true) {
    this.#updateNodes(
      nodes,
      updateAppState,
      this.#legacyNodeWriteSource,
      this.#legacyPresentationAccess,
    );
  }

  #updateNodes(
    nodes: SerializedNode[],
    updateAppState: boolean,
    source: NodeWriteSource,
    presentation: PresentationAccess,
  ) {
    if (!nodes.length) return;
    const initializedIds = new Set(
      nodes
        .filter((node) => !this.#idEntityMap.has(node.id))
        .map((node) => node.id),
    );
    const wasUpdatingNodes = this.#updatingNodes;
    this.#updatingNodes = true;
    try {
      const nextNodes = updateAppState ? source.getNodes().slice() : [];
      const existentNodes = nodes.filter((node) =>
        this.#idEntityMap.has(node.id),
      );
      // A drag typically edits a card and a few connections. Avoid allocating
      // an index entry and tuple for every unrelated node on each pointer move.
      const indices = new Map<string, number>();
      if (existentNodes.length < nextNodes.length / 4) {
        const pending = new Set(existentNodes.map((node) => node.id));
        // As with a Map built in forward order, the last duplicate ID wins.
        for (let i = nextNodes.length - 1; i >= 0 && pending.size; i--) {
          const id = nextNodes[i].id;
          if (pending.delete(id)) indices.set(id, i);
        }
      } else {
        nextNodes.forEach((node, i) => indices.set(node.id, i));
      }
      const nonExistentNodes = nodes.filter(
        (node) => !this.#idEntityMap.has(node.id),
      );

      if (nonExistentNodes.length > 0) {
        const cameraEntityCommands = this.commands.entity(this.#camera);

        // TODO: Calculate diffs and only update the changed nodes.
        const { entities, idEntityMap } = serializedNodesToEntities(
          nonExistentNodes,
          this.#canvas.read(Canvas).fonts,
          this.commands,
          this.#idEntityMap,
          {
            lookupNodes: this.#mergeSceneWithBatchForEdgeLookup(nodes, source),
            variables: source.getAppState().variables,
            themeMode: source.getAppState().themeMode,
            canvas: this.#canvas,
          },
        );
        nonExistentNodes.forEach((node) => {
          this.#idEntityMap.set(node.id, idEntityMap.get(node.id));
        });

        this.commands.execute();

        entities.forEach((entity) => {
          // Append roots to the camera.
          if (!entity.has(Children)) {
            cameraEntityCommands.appendChild(this.commands.entity(entity));
          }
          // Late callers may run after PropagateTransforms; initialize new nodes'
          // world matrices for SmoothPolyline, transformer anchors, etc.
          updateGlobalTransform(entity);
        });

        this.commands.execute();

        if (updateAppState) {
          nextNodes.push(
            ...this.#refExpandedWireForBatch(nonExistentNodes, source),
          );
        }
      }

      if (existentNodes.length > 0) {
        existentNodes.forEach((node) => {
          source.updateNode(node, undefined, false);
          const index = indices.get(node.id);
          if (updateAppState && index !== undefined)
            nextNodes[index] = { ...node };
        });
      }
      if (updateAppState) source.setNodes(nextNodes);
    } finally {
      this.#updatingNodes = wasUpdatingNodes;
    }
    if (!wasUpdatingNodes)
      this.#refreshInheritedPresentation(
        nodes,
        initializedIds,
        source,
        presentation,
      );
  }

  /**
   * Apply a complete document snapshot. Missing IDs are deleted, unlike updateNodes.
   * Await remote preparation, then call inside edit() with capture: 'NEVER'.
   */
  replaceDocument(
    nodes: readonly SerializedNode[],
    source: 'local' | 'remote' = 'remote',
  ) {
    const received = structuredClone(nodes.filter((node) => !node.isDeleted));
    validateDocument(received);
    const next = expandRefSerializedNodes(received, received);
    validateDocument(next);
    next.forEach((node) => {
      if (node.type === 'mesh3d') {
        node.x ??= 0;
        node.y ??= 0;
        const scale =
          typeof node.scale3d === 'number'
            ? node.scale3d
            : node.scale3d?.[0] ?? 100;
        node.width ??= scale;
        node.height ??= scale;
      }
      if ([node.x, node.y, node.width, node.height].some(isNil))
        inferXYWidthHeight(node);
    });
    const previous = this.getNodes();
    const previousById = new Map(previous.map((node) => [node.id, node]));
    const nextIds = new Set(next.map((node) => node.id));
    const changed = next.filter(
      (node) => !documentValueEqual(previousById.get(node.id), node),
    );
    // Structural changes and removed attributes need fresh components with their defaults.
    const rebuild = changed.some((node) => {
      const old = previousById.get(node.id);
      return (
        old &&
        (old.type !== node.type ||
          old.parentId !== node.parentId ||
          Object.keys(old).some(
            (key) => old[key] !== undefined && node[key] === undefined,
          ))
      );
    });
    const selected = this.getAppState().layersSelected.filter((id) =>
      nextIds.has(id),
    );
    const removed = previous.filter((node) => rebuild || !nextIds.has(node.id));
    if (removed.length)
      this.deleteNodesById(
        removed.map((node) => node.id),
        false,
      );
    // mutateElement updates local version metadata; keep the received document intact.
    this.updateNodes(structuredClone(rebuild ? next : changed), false);
    this.setNodes(next);
    if (rebuild && selected.length) {
      this.selectNodes(selected.map((id) => this.getNodeById(id)));
    }
    this.record(
      source === 'remote'
        ? CaptureUpdateAction.NEVER
        : CaptureUpdateAction.IMMEDIATELY,
    );
  }

  updateNodeVectorNetwork(node: SerializedNode, vectorNetwork: VectorNetwork) {
    const vertices = vectorNetwork.vertices ?? [];
    const segments = vectorNetwork.segments ?? [];
    const { regions } = vectorNetwork;

    // Re-normalize the geometry so its bounding box top-left sits at the local
    // origin (0,0), mirroring the deserialize convention (see
    // utils/deserialize/entity.ts). The node translation absorbs the offset so
    // the geometry keeps its world position, including under rotation and scale.
    const { minX, minY, maxX, maxY } = VectorNetwork.getGeometryBounds({
      vertices,
      segments,
    });

    const normalizedVertices = vertices.map((vertex) => ({
      ...vertex,
      x: vertex.x - minX,
      y: vertex.y - minY,
    }));

    // Rebase in the parent's coordinate system, preserving rotated/scaled anchors.
    const angle = node.rotation ?? 0;
    const dx = minX * (node.scaleX ?? 1);
    const dy = minY * (node.scaleY ?? 1);
    this.updateNode(node, {
      x: (node.x ?? 0) + Math.cos(angle) * dx - Math.sin(angle) * dy,
      y: (node.y ?? 0) + Math.sin(angle) * dx + Math.cos(angle) * dy,
      width: maxX - minX,
      height: maxY - minY,
      vertices: normalizedVertices,
      segments,
      ...(regions !== undefined ? { regions } : {}),
    } as Partial<SerializedNode>);
  }

  updateNodeOBB(
    node: SerializedNode,
    obb: Partial<OBB>,
    lockAspectRatio = false,
    delta?: mat3,
    oldNode?: SerializedNode,
    // Fraction of the original text box that stays fixed while its font reflows.
    textResizeOrigin?: { x: number; y: number },
  ) {
    const { x, y, width, height, rotation, scaleX, scaleY } = obb;

    const diff: Partial<SerializedNode> = {};
    if (!isNil(x)) {
      diff.x = x;
    }
    if (!isNil(y)) {
      diff.y = y;
    }
    if (!isNil(rotation)) {
      diff.rotation = rotation;
    }
    if (!isNil(scaleX)) {
      diff.scaleX = scaleX;
    }
    if (!isNil(scaleY)) {
      diff.scaleY = scaleY;
    }
    if (!isNil(width)) {
      if (lockAspectRatio) {
        const aspectRatio = (node.width ?? 0) / (node.height ?? 1);
        diff.height = width / aspectRatio;
      }
      diff.width = width;
    }
    if (!isNil(height)) {
      if (lockAspectRatio) {
        const aspectRatio = (node.width ?? 0) / (node.height ?? 1);
        diff.width = height * aspectRatio;
      }
      diff.height = height;
    }

    if ((node as { display?: string }).display === 'flex') {
      if (!isNil(width))
        (diff as { flexHugWidth?: boolean }).flexHugWidth = false;
      if (!isNil(height))
        (diff as { flexHugHeight?: boolean }).flexHugHeight = false;
    }

    if (node.type === 'text' && node.path) {
      // Keep the curve and its glyphs in one coordinate system. Baking only
      // fontSize would lose horizontal scale and distort curved baselines.
      const original = (oldNode ?? node) as TextSerializedNode;
      const entity = this.getEntity(node);
      const bounds = entity?.has(ComputedBounds)
        ? entity.read(ComputedBounds).geometryBounds
        : Text.getGeometryBounds(original, measureText(original));
      const localWidth = bounds.maxX - bounds.minX;
      const localHeight = bounds.maxY - bounds.minY;
      if (delta) {
        const { scale } = decompose(delta);
        diff.scaleX = scale[0];
        diff.scaleY = scale[1];
      } else {
        if (isNil(scaleX) && !isNil(diff.width) && localWidth > 0)
          diff.scaleX = ((original.scaleX ?? 1) * diff.width) / localWidth;
        if (isNil(scaleY) && !isNil(diff.height) && localHeight > 0)
          diff.scaleY = ((original.scaleY ?? 1) * diff.height) / localHeight;
      }
      diff.width = localWidth;
      diff.height = localHeight;
      this.updateNode(node, diff);
      return;
    }

    if (delta) {
      // Bake only the residual geometry transform. Rotation and reflection are
      // already retained on the node; baking either again mirrors/rotates twice.
      const retained = mat3.fromRotation(
        mat3.create(),
        rotation ?? oldNode?.rotation ?? node.rotation ?? 0,
      );
      mat3.scale(retained, retained, [
        scaleX ?? oldNode?.scaleX ?? node.scaleX ?? 1,
        scaleY ?? oldNode?.scaleY ?? node.scaleY ?? 1,
      ]);
      const inverse = mat3.invert(mat3.create(), retained);
      if (!inverse) return;
      const geomDelta = mat3.multiply(
        mat3.create(),
        inverse,
        mat3WithoutTranslation(delta),
      );
      if (node.type === 'polyline' || node.type === 'rough-polyline') {
        const { strokeAlignment = 'center', strokeWidth = 1 } = node;
        const shiftedPoints = maybeShiftPoints(
          deserializePoints((oldNode as PolylineSerializedNode)?.points).map(
            (point) => {
              const [x, y] = point;
              const [newX, newY] = vec2.transformMat3(
                vec2.create(),
                [x, y],
                geomDelta,
              );
              return [newX, newY] as [number, number];
            },
          ),
          strokeAlignment,
          strokeWidth,
        );

        const { minX, minY } = Polyline.getGeometryBounds({
          points: shiftedPoints,
        });

        (diff as PolylineSerializedNode).points = serializePoints(
          shiftedPoints.map((point) => [point[0] - minX, point[1] - minY]),
        );
      } else if (node.type === 'path' || node.type === 'rough-path') {
        const d = transformPath((oldNode as PathSerializedNode).d, geomDelta);
        const { subPaths } = parsePath(d);
        const points = subPaths.map((subPath) =>
          subPath
            .getPoints()
            .map((point) => [point[0], point[1]] as [number, number]),
        );
        // @ts-ignore
        const { minX, minY } = Path.getGeometryBounds({ d }, { points });
        (diff as PathSerializedNode).d = shiftPath(d, -minX, -minY);
      } else if (node.type === 'line' || node.type === 'rough-line') {
        const { x1, y1, x2, y2 } = oldNode as LineSerializedNode;
        const [newX1, newY1] = vec2.transformMat3(
          vec2.create(),
          [x1, y1],
          geomDelta,
        );
        const [newX2, newY2] = vec2.transformMat3(
          vec2.create(),
          [x2, y2],
          geomDelta,
        );
        const { minX, minY } = Line.getGeometryBounds({
          x1: newX1,
          y1: newY1,
          x2: newX2,
          y2: newY2,
        });
        (diff as LineSerializedNode).x1 = newX1 - minX;
        (diff as LineSerializedNode).y1 = newY1 - minY;
        (diff as LineSerializedNode).x2 = newX2 - minX;
        (diff as LineSerializedNode).y2 = newY2 - minY;
      } else if (node.type === 'vector-network') {
        const oldNetwork = oldNode as VectorNetworkSerializedNode;
        const transformed = transformVectorNetworkGeometry(
          {
            vertices: (oldNetwork.vertices ?? []).map((v) => ({ ...v })),
            segments: (oldNetwork.segments ?? []).map((s) => ({
              ...s,
              tangentStart: s.tangentStart ? { ...s.tangentStart } : undefined,
              tangentEnd: s.tangentEnd ? { ...s.tangentEnd } : undefined,
            })),
            regions: oldNetwork.regions?.map((region) => ({
              fillRule: region.fillRule,
              loops: region.loops.map((loop) => [...loop]),
            })),
          },
          geomDelta,
        );
        (diff as VectorNetworkSerializedNode).vertices = transformed.vertices;
        (diff as VectorNetworkSerializedNode).segments = transformed.segments;
        if (transformed.regions !== undefined) {
          (diff as VectorNetworkSerializedNode).regions =
            transformed.regions as VectorNetworkSerializedNode['regions'];
        }
      } else if (node.type === 'brush') {
        const shiftedPoints = deserializeBrushPoints(
          (oldNode as BrushSerializedNode)?.points,
        ).map((point) => {
          const { x, y, radius } = point;
          const [newX, newY] = vec2.transformMat3(vec2.create(), [x, y], delta);
          return { x: newX, y: newY, radius };
        });

        const { minX, minY } = Brush.getGeometryBounds({
          points: shiftedPoints,
        });

        (diff as BrushSerializedNode).points = serializeBrushPoints(
          shiftedPoints.map((point) => ({
            x: point.x - minX,
            y: point.y - minY,
            radius: point.radius,
          })),
        );
      } else if (node.type === 'text') {
        const textOld = (oldNode ?? node) as TextSerializedNode;
        const { scale } = decompose(geomDelta);
        const sX = Math.abs(scale[0]);
        const sY = Math.abs(scale[1]);
        const fs = textOld.fontSize;
        const oldFontSize =
          typeof fs === 'number'
            ? fs
            : typeof fs === 'string'
            ? parseFloat(fs) || 12
            : 12;
        (diff as TextSerializedNode).fontSize = oldFontSize * sY;

        const ww = textOld.wordWrapWidth ?? 0;
        if (ww > 0) {
          (diff as TextSerializedNode).wordWrapWidth = ww * sX;
        }

        // Font metrics are rounded and wrapping can change the number of lines;
        // neither dimension is necessarily the requested affine box size.
        // Rebase the measured local box, not a rotated parent-space AABB, so
        // baseline/alignment offsets remain local and the frame hugs the text.
        const resizedText = { ...textOld, ...diff, anchorX: 0, anchorY: 0 };
        const bounds = Text.getGeometryBounds(
          resizedText,
          measureText(resizedText),
        );
        (diff as TextSerializedNode).anchorX = -bounds.minX;
        (diff as TextSerializedNode).anchorY = -bounds.minY;
        diff.width = bounds.maxX - bounds.minX;
        diff.height = bounds.maxY - bounds.minY;

        if (textResizeOrigin) {
          const { x: ox, y: oy } = textResizeOrigin;
          const fixed = vec2.transformMat3(
            vec2.create(),
            [(textOld.width ?? 0) * ox, (textOld.height ?? 0) * oy],
            delta,
          );
          const offset = vec2.transformMat3(
            vec2.create(),
            [diff.width * ox, diff.height * oy],
            retained,
          );
          diff.x = fixed[0] - offset[0];
          diff.y = fixed[1] - offset[1];
        }
      }
    }

    this.updateNode(node, diff);
  }

  /**
   * Get the bounds of the nodes.
   */
  getBounds(nodes: SerializedNode[]) {
    const bounds = new AABB();
    nodes.forEach((node) => {
      const entity = this.#idEntityMap.get(node.id)?.id();
      if (entity && entity.has(ComputedBounds)) {
        // Account for parent's clip
        const parentEntity = this.getParent(node);
        const parent = this.getNodeByEntity(parentEntity);
        if (parent && parent.clipMode && parent.clipMode === 'clip') {
          // Union node's bounds with parent's clip bounds
          const { minX, minY, maxX, maxY } =
            entity.read(ComputedBounds).renderWorldBounds;
          const {
            minX: parentMinX,
            minY: parentMinY,
            maxX: parentMaxX,
            maxY: parentMaxY,
          } = parentEntity.read(ComputedBounds).renderWorldBounds;
          const isectMinX = Math.max(minX, parentMinX);
          const isectMinY = Math.max(minY, parentMinY);
          const isectMaxX = Math.min(maxX, parentMaxX);
          const isectMaxY = Math.min(maxY, parentMaxY);
          bounds.addFrame(isectMinX, isectMinY, isectMaxX, isectMaxY);
        } else {
          bounds.addBounds(entity.read(ComputedBounds).renderWorldBounds);
        }
      }
    });
    return bounds;
  }

  getGeometryBounds(nodes: SerializedNode[]) {
    const bounds = new AABB();
    nodes.forEach((node) => {
      const entity = this.#idEntityMap.get(node.id)?.id();
      if (entity && entity.has(ComputedBounds)) {
        bounds.addBounds(entity.read(ComputedBounds).geometryWorldBounds);
      }
    });
    return bounds;
  }

  /** Resolve a stable, top-level selection before any layout mutations. */
  #getSelectionLayoutEntries(nodeIds?: string[]) {
    const scene = new Map(this.getNodes().map((node) => [node.id, node]));
    const ids = new Set(nodeIds ?? this.getAppState().layersSelected);
    const entries: {
      node: SerializedNode;
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
      w: number;
      h: number;
    }[] = [];
    for (const id of ids) {
      const node = scene.get(id);
      if (!node || node.isDeleted || node.locked) continue;
      const entity = this.getEntity(node);
      if (!entity?.has(ComputedBounds)) continue;
      const g = entity.read(ComputedBounds).geometryWorldBounds;
      if (
        ![g.minX, g.minY, g.maxX, g.maxY].every(Number.isFinite) ||
        g.minX > g.maxX ||
        g.minY > g.maxY ||
        !mat3.invert(mat3.create(), this.getParentTransform(entity))
      )
        continue;
      entries.push({
        node,
        minX: g.minX,
        maxX: g.maxX,
        minY: g.minY,
        maxY: g.maxY,
        w: g.maxX - g.minX,
        h: g.maxY - g.minY,
      });
    }
    const movable = new Set(entries.map(({ node }) => node.id));
    return entries.filter(({ node }) => {
      const seen = new Set([node.id]);
      let parentId = node.parentId;
      while (parentId) {
        if (seen.has(parentId) || movable.has(parentId)) return false;
        seen.add(parentId);
        parentId = scene.get(parentId)?.parentId;
      }
      return true;
    });
  }

  /** Align top-level unlocked nodes by their world geometry. Returns whether any moved. */
  alignSelectedNodes(alignment: NodeAlignment, nodeIds?: string[]) {
    const entries = this.#getSelectionLayoutEntries(nodeIds);
    if (entries.length < 2) return false;
    const union = new AABB();
    entries.forEach((g) => union.addFrame(g.minX, g.minY, g.maxX, g.maxY));
    let changed = false;
    for (const g of entries) {
      let dx = 0;
      let dy = 0;
      if (alignment === 'left') dx = union.minX - g.minX;
      else if (alignment === 'right') dx = union.maxX - g.maxX;
      else if (alignment === 'top') dy = union.minY - g.minY;
      else if (alignment === 'bottom') dy = union.maxY - g.maxY;
      else if (alignment === 'centerH')
        dx = (union.minX + union.maxX - g.minX - g.maxX) / 2;
      else dy = (union.minY + union.maxY - g.minY - g.maxY) / 2;
      changed = this.#applyNodeWorldDelta(g.node, dx, dy) || changed;
    }
    if (changed) this.record();
    return changed;
  }

  /** Distribute equal gaps in world geometry, retaining the selection's outer bounds. */
  distributeSelectedNodesSpacing(
    axis: DistributeSpacingAxis,
    nodeIds?: string[],
  ) {
    const entries = this.#getSelectionLayoutEntries(nodeIds);
    if (entries.length < 2) return false;
    const horizontal = axis === 'horizontal';
    const min = horizontal ? 'minX' : 'minY';
    const max = horizontal ? 'maxX' : 'maxY';
    const size = horizontal ? 'w' : 'h';
    entries.sort((a, b) => a[min] - b[min]);
    const end = Math.max(...entries.map((e) => e[max]));
    const span = end - entries[0][min];
    const gap =
      (span - entries.reduce((sum, e) => sum + e[size], 0)) /
      (entries.length - 1);
    if (!Number.isFinite(gap)) return false;
    let target = entries[0][min];
    let changed = false;
    for (const entry of entries) {
      const delta = target - entry[min];
      changed =
        this.#applyNodeWorldDelta(
          entry.node,
          horizontal ? delta : 0,
          horizontal ? 0 : delta,
        ) || changed;
      target += entry[size] + gap;
    }
    if (changed) this.record();
    return changed;
  }

  #applyNodeWorldDelta(node: SerializedNode, dx: number, dy: number) {
    if (
      !Number.isFinite(dx) ||
      !Number.isFinite(dy) ||
      (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9)
    )
      return false;
    const entity = this.getEntity(node);
    if (!entity) return false;
    const inverse = mat3.invert(mat3.create(), this.getParentTransform(entity));
    if (!inverse) return false;
    // A world translation is a vector, so the inverse parent's translation
    // must not contribute. Preserve every geometry/scale/rotation field.
    const { translation } = entity.read(Transform);
    this.updateNode(node, {
      x: translation.x + inverse[0] * dx + inverse[3] * dy,
      y: translation.y + inverse[1] * dx + inverse[4] * dy,
    });
    updateGlobalTransform(entity);
    return true;
  }

  deleteNodesById(ids: SerializedNode['id'][], updateAppState = true) {
    const previous = this.getNodes();
    const children = new Map<string, string[]>();
    previous.forEach((node) => {
      if (node.parentId != null) {
        const siblings = children.get(node.parentId) ?? [];
        siblings.push(node.id);
        children.set(node.parentId, siblings);
      }
    });
    const deletedIds = new Set<string>();
    const pending = [...ids];
    while (pending.length) {
      const id = pending.pop()!;
      if (deletedIds.has(id)) continue;
      deletedIds.add(id);
      pending.push(...(children.get(id) ?? []));
    }
    const nodes = previous.filter((node) => !deletedIds.has(node.id));
    const deletedNodes = previous.filter((node) => deletedIds.has(node.id));

    this.deselectNodes(deletedNodes);
    this.unhighlightNodes(deletedNodes);

    deletedNodes.forEach((node) => {
      const entity = this.#idEntityMap.get(node.id);
      if (entity) {
        entity.id().add(ToBeDeleted);
      }
      this.#idEntityMap.delete(node.id);
    });

    if (updateAppState) this.setNodes(nodes);

    return deletedNodes;
  }

  getSiblings(node: SerializedNode) {
    const entity = this.getEntity(node);
    if (!entity.has(Children)) {
      return [];
    }

    // We can't set backrefs manually.
    // @see https://lastolivegames.github.io/becsy/guide/architecture/components#referencing-entities

    const parent = entity.read(Children).parent;
    const children = parent
      .read(Parent)
      .children.filter((child) => !!this.getNodeByEntity(child)); // Filter out entities that are not in the scene graph e.g. Transformer UI.

    return children;
  }

  getParent(node: SerializedNode) {
    const entity = this.getEntity(node);
    if (!entity.has(Children)) {
      return undefined;
    }

    return entity.read(Children).parent;
  }

  getChildren(node: SerializedNode) {
    const entity = this.getEntity(node);
    if (!entity.has(Parent)) {
      return [];
    }

    return entity.read(Parent).children;
  }

  getChildrenRecursively(node: SerializedNode): SerializedNode[] {
    const children = this.getChildren(node);
    return children.flatMap((child) => {
      const childNode = this.getNodeByEntity(child);
      if (!childNode) {
        return [];
      }
      return [childNode, ...this.getChildrenRecursively(childNode)];
    });
  }

  reparentNode(node: SerializedNode, parent: SerializedNode) {
    // Modify x,y to be relative to the parent
    this.updateNode(node, {
      parentId: parent.id,
      x: (node.x ?? 0) - (parent.x ?? 0),
      y: (node.y ?? 0) - (parent.y ?? 0),
    });
  }

  /**
   * Bring current node to the front in its context.
   * The context is the parent of the node.
   * @see https://developer.mozilla.org/en-US/docs/Web/CSS/z-index
   */
  bringToFront(node: SerializedNode) {
    const children = this.getSiblings(node).filter((child) => !child.has(UI));
    const maxZIndex = Math.max(
      ...children.map((child) => child.read(ZIndex).value),
    );

    if (node.zIndex === maxZIndex) {
      return;
    }

    this.updateNode(node, { zIndex: maxZIndex + 1 });
  }

  bringForward(node: SerializedNode) {
    const children = this.getSiblings(node).filter((child) => !child.has(UI));
    const zIndexes = children
      .map((child) => child.read(ZIndex).value)
      .sort((a, b) => a - b);
    const index = zIndexes.indexOf(node.zIndex);

    if (index === zIndexes.length - 1) {
      return;
    }

    const nextZIndex = zIndexes[index + 1] ?? SIBLINGS_MAX_Z_INDEX;
    const nextNextZIndex = zIndexes[index + 2] ?? SIBLINGS_MAX_Z_INDEX;

    this.updateNode(node, { zIndex: (nextZIndex + nextNextZIndex) / 2 });
  }

  sendBackward(node: SerializedNode) {
    const children = this.getSiblings(node).filter((child) => !child.has(UI));
    const zIndexes = children
      .map((child) => child.read(ZIndex).value)
      .sort((a, b) => a - b);
    const index = zIndexes.indexOf(node.zIndex);

    if (index === 0) {
      return;
    }

    const prevZIndex = zIndexes[index - 1] ?? SIBLINGS_MIN_Z_INDEX;
    const prevPrevZIndex = zIndexes[index - 2] ?? SIBLINGS_MIN_Z_INDEX;

    this.updateNode(node, { zIndex: (prevZIndex + prevPrevZIndex) / 2 });
  }

  /**
   * Send current node to the back in its context.
   */
  sendToBack(node: SerializedNode) {
    const children = this.getSiblings(node).filter((child) => !child.has(UI));
    const minZIndex = Math.min(
      ...children.map((child) => child.read(ZIndex).value),
    );

    if (node.zIndex === minZIndex) {
      return;
    }

    this.updateNode(node, { zIndex: minZIndex - 1 });
  }

  group(nodes: SerializedNode[]) {
    const targets = [...new Map(nodes.map((n) => [n.id, n])).values()].filter(
      Boolean,
    );
    if (targets.length === 0) {
      return;
    }

    const bounds = this.getGeometryBounds(targets);
    if (
      !Number.isFinite(bounds.minX) ||
      !Number.isFinite(bounds.minY) ||
      !Number.isFinite(bounds.maxX) ||
      !Number.isFinite(bounds.maxY)
    ) {
      return;
    }

    const parentIds = new Set(targets.map((n) => n.parentId ?? '__ROOT__'));
    const commonParentId =
      parentIds.size === 1 ? targets[0].parentId ?? undefined : undefined;

    const zIndex = Math.max(...targets.map((n) => n.zIndex ?? 0), 0);
    const groupNode: GSerializedNode = {
      id: uuidv4(),
      type: 'g',
      parentId: commonParentId,
      zIndex,
    };

    this.updateNode(groupNode);

    targets.forEach((node) => {
      if (node.id === groupNode.id) {
        return;
      }
      this.reparentNode(node, groupNode);
    });

    this.selectNodes([groupNode]);
  }

  ungroup(node: SerializedNode) {
    if (node.type !== 'g') {
      return;
    }

    const parentId = node.parentId;
    const groupX = node.x ?? 0;
    const groupY = node.y ?? 0;
    const groupZ = node.zIndex ?? 0;

    const children = this.getChildren(node)
      .map((child) => this.getNodeByEntity(child))
      .filter(Boolean);
    if (children.length === 0) {
      this.deleteNodesById([node.id]);
      return;
    }

    children.forEach((child, index) => {
      this.updateNode(child, {
        parentId,
        x: (child.x ?? 0) + groupX,
        y: (child.y ?? 0) + groupY,
        zIndex: groupZ + index * 0.001,
      });
    });

    this.deleteNodesById([node.id]);
    this.selectNodes(children);
  }

  /**
   * Record the current state of the canvas.
   * @param captureUpdateAction Record the changes immediately or never.
   */
  record(
    captureUpdateAction: CaptureUpdateActionType = CaptureUpdateAction.IMMEDIATELY,
  ) {
    // Operations that record internally participate in the enclosing edit.
    if (this.#editing) return;
    const previous = this.#store.snapshot;
    const updateSnapshot =
      captureUpdateAction === CaptureUpdateAction.NEVER || previous.isEmpty();
    // Public input getters can throw. Prepare before scheduling so a failed
    // record cannot leave an IMMEDIATELY action for a later NEVER edit.
    const elements = arrayToMap(this.getNodes());
    const appState = this.getAppState();
    const next = this.#commitPreparedRecord(elements, appState, updateSnapshot);
    if (
      updateSnapshot &&
      !this.#restoringHistory &&
      next !== previous &&
      (next.meta.didElementsChange || next.meta.didAppStateChange)
    ) {
      // Legacy callbacks are for local edits/history; remote commits must not
      // feed back into collaboration adapters that write through onchange.
      this.notifySubscribers(
        { appState: this.getAppState(), nodes: this.getNodes() },
        {
          nodesChanged: next.meta.didElementsChange,
          appStateChanged: next.meta.didAppStateChange,
        },
      );
    }
  }

  /** Submit prepared input to Store, including its synchronous capture notifications. */
  #commitPreparedRecord(
    elements: Map<string, SerializedNode>,
    appState: AppState,
    updateSnapshot: boolean,
  ) {
    if (updateSnapshot) {
      this.#store.shouldUpdateSnapshot();
    } else {
      this.#store.shouldCaptureIncrement();
    }
    this.#store.commit(elements, appState);
    return this.#store.snapshot;
  }

  undo() {
    this.restoreHistory('undo');
  }

  redo() {
    this.restoreHistory('redo');
  }

  private restoreHistory(action: 'undo' | 'redo') {
    this.#editTasks.add(() => {
      this.#beforeHistoryChange.forEach((callback) => callback());
      let changed = false;
      this.#restoringHistory = true;
      try {
        changed = !!this.#history[action](
          arrayToMap(this.getNodes()),
          this.getAppState(),
          this.#store.snapshot,
        );
        if (changed) this.record(CaptureUpdateAction.NEVER);
      } finally {
        this.#restoringHistory = false;
      }
      if (changed) this.notifyChange();
    });
  }

  isUndoStackEmpty() {
    return this.#history.isUndoStackEmpty;
  }

  isRedoStackEmpty() {
    return this.#history.isRedoStackEmpty;
  }

  clearHistory() {
    this.#history.clear();
  }

  private collectGlbSources(nodes: SerializedNode[]): GlbMeshSource[] {
    const scene = this.getNodes();
    const byId = new Map(scene.map((node) => [node.id, node]));
    const selectedIds = new Set(nodes.map((node) => node.id));
    const included = (node: SerializedNode): boolean => {
      if (!selectedIds.size) return true;
      const visited = new Set<string>();
      let current: SerializedNode | undefined = node;
      while (current && !visited.has(current.id)) {
        if (selectedIds.has(current.id)) return true;
        visited.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
      return false;
    };
    const sources = scene.flatMap((node) => {
      if (node.isDeleted || !included(node)) return [];
      const entity = this.getEntity(node);
      if (!entity?.alive) return [];
      const mesh = entity.has(Extrude3D)
        ? entity.read(Extrude3D).meshEntity
        : entity.has(Mesh3DNode)
        ? entity.read(Mesh3DNode).meshEntity
        : null;
      const meshes = mesh
        ? [mesh, ...(entity.has(Mesh3DNode) ? getMesh3DNodeParts(entity) : [])]
        : [];
      const painterOrder =
        entity.has(Extrude3D) && entity.has(GlobalRenderOrder)
          ? entity.read(GlobalRenderOrder).value
          : undefined;
      return meshes.flatMap((part, index) => {
        if (
          !part.alive ||
          part.has(ToBeDeleted) ||
          !part.has(Mesh3D) ||
          !part.has(Material3D) ||
          !part.has(Transform3D)
        )
          return [];
        // Becsy reuses component views when reading another entity. Keep plain
        // values so each exported source remains valid while collecting others.
        const geometry = part.read(Mesh3D);
        const meshData = {
          positions: geometry.positions,
          normals: geometry.normals,
          tangents: geometry.tangents,
          colors: geometry.colors,
          uvs: geometry.uvs,
          uvs1: geometry.uvs1,
          indices: geometry.indices,
        };
        const surface = part.read(Material3D);
        const material = {
          baseColor: surface.baseColor,
          sideColor: surface.sideColor,
          metallic: surface.metallic,
          roughness: surface.roughness,
          alphaMode: surface.alphaMode,
          alphaCutoff: surface.alphaCutoff,
          map: surface.map,
          mapTexCoord: surface.mapTexCoord,
          mapTextureTransform: surface.mapTextureTransform,
          metallicRoughnessMap: surface.metallicRoughnessMap,
          metallicRoughnessTexCoord: surface.metallicRoughnessTexCoord,
          metallicRoughnessTextureTransform:
            surface.metallicRoughnessTextureTransform,
          emissiveFactor: surface.emissiveFactor,
          emissiveStrength: surface.emissiveStrength,
          unlit: surface.unlit,
          emissiveMap: surface.emissiveMap,
          emissiveTexCoord: surface.emissiveTexCoord,
          emissiveTextureTransform: surface.emissiveTextureTransform,
          doubleSided: surface.doubleSided,
          normalMap: surface.normalMap,
          normalTexCoord: surface.normalTexCoord,
          normalTextureTransform: surface.normalTextureTransform,
          normalScale: surface.normalScale,
          occlusionMap: surface.occlusionMap,
          occlusionTexCoord: surface.occlusionTexCoord,
          occlusionTextureTransform: surface.occlusionTextureTransform,
          occlusionStrength: surface.occlusionStrength,
        };
        const pose = part.read(Transform3D);
        const transform = {
          translation: pose.translation,
          rotation: pose.rotation,
          scale: pose.scale,
        };
        return [
          {
            name: index ? `${node.id}:part-${index}` : node.id,
            mesh: meshData,
            material,
            transform,
            painterOrder,
          },
        ];
      });
    });
    if (!sources.length) throw new Error('No ready 3D meshes to export');
    return sources;
  }

  private downloadGlb(glb: Uint8Array): void {
    downloadBlob(
      DOMAdapter.get().getDocument().createElement('a'),
      new Blob([glb], { type: 'model/gltf-binary' }),
      'infinite-canvas.glb',
    );
  }

  /** Export a self-contained GLB, fetching and embedding material textures. */
  async exportGlb(
    options: Pick<ExportOptions, 'download' | 'nodes'> = {},
  ): Promise<Uint8Array> {
    const { download = true, nodes = [] } = options;
    const sources = this.collectGlbSources(nodes);
    const images = await loadGlbImages(sources);
    const glb = exportMeshesToGlb(sources, images);
    if (download) this.downloadGlb(glb);
    return glb;
  }

  export(options: ExportOptions & { format: ExportFormat.GLB }): Uint8Array;
  export(options: ExportOptions): Uint8Array | void;
  export(options: ExportOptions): Uint8Array | void {
    const { format, download = true, nodes = [] } = options;
    if (format === ExportFormat.GLB) {
      const glb = exportMeshesToGlb(this.collectGlbSources(nodes));
      if (download) {
        this.downloadGlb(glb);
      }
      return glb;
    }
    if (format === ExportFormat.SVG) {
      safeAddComponent(this.#canvas, VectorScreenshotRequest, {
        canvas: this.#canvas,
        download,
        nodes,
      });
    } else if (format === ExportFormat.PNG || format === ExportFormat.JPEG) {
      const scale =
        options.scale != null && Number.isFinite(options.scale)
          ? Math.max(0.25, Math.min(8, options.scale))
          : 1;
      const rainWarmupRaw = options.rainWarmupSec;
      const rainWarmupSec = Math.max(
        0,
        Math.min(
          30,
          rainWarmupRaw != null && Number.isFinite(rainWarmupRaw)
            ? rainWarmupRaw
            : 0,
        ),
      );
      const rainCaptureRaw = options.rainCaptureTimeSec;
      const rainCaptureTimeSec =
        rainCaptureRaw != null && Number.isFinite(rainCaptureRaw)
          ? Math.max(0, Math.min(120, rainCaptureRaw))
          : 0;
      safeAddComponent(this.#canvas, RasterScreenshotRequest, {
        canvas: this.#canvas,
        type: `image/${format}`,
        download,
        nodes,
        scale,
        rainWarmupSec,
        rainCaptureTimeSec,
      });
    } else if (format === ExportFormat.WEBM || format === ExportFormat.GIF) {
      const scale =
        options.scale != null && Number.isFinite(options.scale)
          ? Math.max(0.25, Math.min(8, options.scale))
          : 1;
      const durationRaw = options.durationSec;
      const durationSec = Math.max(
        0.2,
        Math.min(
          15,
          durationRaw != null && Number.isFinite(durationRaw) ? durationRaw : 3,
        ),
      );
      const fpsRaw = options.fps;
      const fps = Math.max(
        1,
        Math.min(30, fpsRaw != null && Number.isFinite(fpsRaw) ? fpsRaw : 24),
      );
      const timeStartRaw = options.timeStart;
      const timeStart =
        timeStartRaw != null && Number.isFinite(timeStartRaw)
          ? timeStartRaw
          : 0;
      const gq = options.gifQuality;
      const gifQuality: AnimationGifQuality =
        gq === 'medium' || gq === 'low' || gq === 'high' ? gq : 'high';
      const rainWarmupRaw = options.rainWarmupSec;
      const rainWarmupSec = Math.max(
        0,
        Math.min(
          30,
          rainWarmupRaw != null && Number.isFinite(rainWarmupRaw)
            ? rainWarmupRaw
            : 0,
        ),
      );
      safeAddComponent(this.#canvas, RasterAnimationExportRequest, {
        canvas: this.#canvas,
        download,
        format: format === ExportFormat.WEBM ? 'webm' : 'gif',
        durationSec,
        fps,
        grid: false,
        nodes,
        scale,
        timeStart,
        rainWarmupSec,
        gifQuality: format === ExportFormat.GIF ? gifQuality : 'high',
      });
    }

    this.commands.execute();
  }

  /**
   * Render nodes or the whole scene to SVG.
   */
  async renderToSVG(
    nodes: SerializedNode[],
    options: Partial<{
      grid: boolean;
      padding?: number;
      /** 默认 `resolved`；`css-var` 会注入 `:root` 变量并输出 `var(--token)` */
      designVariablesExport?: DesignVariablesSvgExportMode;
    }> = {},
  ) {
    const canvas = this.#canvas;
    const {
      grid: gridEnabled,
      padding = 0,
      designVariablesExport = 'resolved',
    } = options;
    const { cameras, api } = canvas.read(Canvas);
    const { width, height } = canvas.read(Canvas);
    const { mode, colors } = canvas.read(Theme);
    const { checkboardStyle } = canvas.read(Grid);
    const { grid: gridColor, background: backgroundColor } = colors[mode];
    const hasNodes = nodes && nodes.length;

    if (hasNodes) {
      return toSVGElement(api, nodes, padding, { designVariablesExport });
    }

    const $namespace = createSVGElement('svg');
    $namespace.setAttribute('width', `${width}`);
    $namespace.setAttribute('height', `${height}`);

    if (checkboardStyle !== CheckboardStyle.NONE) {
      // @see https://www.geeksforgeeks.org/how-to-set-the-svg-background-color/
      $namespace.setAttribute('style', `background-color: ${backgroundColor}`);
    }

    {
      // Calculate viewBox according to the camera's transform.
      const { x, y, zoom } = cameras[0].read(ComputedCamera);
      $namespace.setAttribute(
        'viewBox',
        `${x} ${y} ${width / zoom} ${height / zoom}`,
      );
    }

    if (gridEnabled) {
      if (checkboardStyle === CheckboardStyle.GRID) {
        drawLinesGrid($namespace, gridColor);
      } else if (checkboardStyle === CheckboardStyle.DOTS) {
        drawDotsGrid($namespace, gridColor);
      }
    }

    const prep = prepareSerializedNodesForSvgExport(
      api.readLayoutFromECS(api.getNodes()),
      api.getAppState().variables,
      designVariablesExport,
      api.getAppState().themeMode,
    );
    const exportNodes = expandSerializedNodesForSvgExport(
      prep.nodes,
      api.getNodes(),
    );
    if (prep.cssRootStyle) {
      const $defs = createSVGElement('defs');
      const $style = DOMAdapter.get()
        .getDocument()
        .createElementNS('http://www.w3.org/2000/svg', 'style');
      $style.textContent = prep.cssRootStyle;
      $defs.appendChild($style);
      $namespace.insertBefore($defs, $namespace.firstChild);
    }
    (await serializeNodesToSVGElements(exportNodes)).forEach((element) => {
      $namespace.appendChild(element);
    });
    return $namespace;
  }

  /**
   * Transpile nodes (or the whole scene) to framework code (design-to-code).
   *
   * 确定性转译，对照 {@link renderToSVG}：默认 `react-tailwind` + `resolved`。变量与 `reusable`/
   * `ref` 组件结构会被保留并映射为目标框架的 token / 组件。
   */
  exportCode(nodes?: SerializedNode[], options: CodegenOptions = {}): string {
    const api = this.#canvas.read(Canvas).api;
    const source = nodes && nodes.length ? nodes : api.getNodes();
    return serializedNodesToCode(source, {
      variables: api.getAppState().variables,
      themeMode: api.getAppState().themeMode,
      ...options,
    });
  }

  async renderToCanvas(
    node: SerializedNode,
    options: {
      canvas?: HTMLCanvasElement;
      width?: number;
      height?: number;
    } = {},
  ): Promise<HTMLCanvasElement> {
    const canvas =
      options.canvas ??
      (DOMAdapter.get().createCanvas(
        options.width ?? node.width ?? 0,
        options.height ?? node.height ?? 0,
      ) as HTMLCanvasElement);
    const ctx = canvas.getContext('2d')!;
    migrateLegacyFillWireInPlace(node as unknown as Record<string, unknown>);
    migrateLegacyStrokeWireInPlace(node as unknown as Record<string, unknown>);
    const fillPresentation = firstEnabledFillPresentation(
      (node as FillAttributes).fills,
    );
    const strokePresentation = firstEnabledStrokePresentation(
      (node as StrokeAttributes).strokes,
    );
    const fill = fillPresentation?.fill ?? '';
    const stroke = strokePresentation?.stroke ?? '';
    const {
      strokeWidth = 1,
      strokeLinecap = 'butt',
      strokeLinejoin = 'miter',
    } = node as StrokeAttributes;
    const hasFill = !!fill && fill !== 'none';
    const hasStroke =
      !!stroke &&
      stroke !== 'none' &&
      Number.isFinite(strokeWidth) &&
      strokeWidth > 0;

    ctx.save();
    try {
      ctx.translate(node.x ?? 0, node.y ?? 0);
      const nodeAlpha =
        ctx.globalAlpha * fillLayerOpacity((node as FillAttributes).opacity);
      ctx.globalAlpha = nodeAlpha;
      const fillShape = (fillRule: CanvasFillRule = 'nonzero') => {
        if (!hasFill) return;
        ctx.globalAlpha =
          nodeAlpha *
          fillLayerOpacity(fillPresentation?.fillOpacity as number | string);
        ctx.fillStyle = fill;
        ctx.fill(fillRule);
      };
      const strokeShape = () => {
        if (!hasStroke) return;
        ctx.globalAlpha =
          nodeAlpha *
          fillLayerOpacity(
            strokePresentation?.strokeOpacity as number | string,
          );
        ctx.strokeStyle = stroke;
        ctx.lineWidth = strokeWidth;
        ctx.lineCap = strokeLinecap;
        ctx.lineJoin = strokeLinejoin;
        ctx.stroke();
      };

      if (node.type === 'rect' || node.type === 'rough-rect') {
        ctx.beginPath();
        const width = node.width ?? 0;
        const height = node.height ?? 0;
        const requestedRadius = (node as { cornerRadius?: number })
          .cornerRadius;
        const radius =
          width > 0 && height > 0 && Number.isFinite(requestedRadius)
            ? Math.max(0, Math.min(requestedRadius!, width / 2, height / 2))
            : 0;
        if (radius > 0) {
          ctx.moveTo(radius, 0);
          ctx.lineTo(width - radius, 0);
          ctx.arcTo(width, 0, width, radius, radius);
          ctx.lineTo(width, height - radius);
          ctx.arcTo(width, height, width - radius, height, radius);
          ctx.lineTo(radius, height);
          ctx.arcTo(0, height, 0, height - radius, radius);
          ctx.lineTo(0, radius);
          ctx.arcTo(0, 0, radius, 0, radius);
          ctx.closePath();
        } else {
          ctx.rect(0, 0, width, height);
        }
        if (hasFill && (isDataUrl(fill) || isUrl(fill))) {
          ctx.globalAlpha =
            nodeAlpha *
            fillLayerOpacity(fillPresentation?.fillOpacity as number | string);
          const image = (await DOMAdapter.get().createImage(
            fill,
          )) as ImageBitmap;
          try {
            if (radius > 0) {
              ctx.save();
              ctx.clip();
            }
            try {
              ctx.drawImage(image, 0, 0, width, height);
            } finally {
              if (radius > 0) ctx.restore();
            }
          } finally {
            image.close?.();
          }
        } else {
          fillShape();
        }
        strokeShape();
      } else if (node.type === 'ellipse' || node.type === 'rough-ellipse') {
        ctx.beginPath();
        ctx.ellipse(
          (node.width ?? 0) / 2,
          (node.height ?? 0) / 2,
          (node.width ?? 0) / 2,
          (node.height ?? 0) / 2,
          0,
          0,
          2 * Math.PI,
        );
        fillShape();
        strokeShape();
      } else if (node.type === 'path' || node.type === 'rough-path') {
        ctx.beginPath();
        const [commands, closed] = path2Curve(node.d, true) as [
          Array<[string, ...number[]]>,
          number[],
        ];
        commands.forEach(([command, ...data], index) => {
          if (command === 'M') ctx.moveTo(data[0], data[1]);
          else if (command === 'C')
            ctx.bezierCurveTo(
              data[0],
              data[1],
              data[2],
              data[3],
              data[4],
              data[5],
            );
          if (closed.includes(index)) ctx.closePath();
        });
        fillShape(node.fillRule ?? 'nonzero');
        strokeShape();
      } else if (node.type === 'polyline' || node.type === 'rough-polyline') {
        ctx.beginPath();
        deserializePoints(node.points).forEach(([x, y], index) => {
          if (index === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        strokeShape();
      } else if (node.type === 'line' || node.type === 'rough-line') {
        ctx.beginPath();
        ctx.moveTo(node.x1 ?? 0, node.y1 ?? 0);
        ctx.lineTo(node.x2 ?? 0, node.y2 ?? 0);
        strokeShape();
      }

      // Children share this canvas. Await each image decode before drawing the
      // next sibling, preserving scene order and inherited transforms/opacity.
      ctx.globalAlpha = nodeAlpha;
      for (const child of this.getChildren(node)) {
        const childNode = this.getNodeByEntity(child);
        if (childNode) await this.renderToCanvas(childNode, { canvas });
      }
    } finally {
      ctx.restore();
    }
    return canvas;
  }

  /** Retire API-owned work without deleting World-owned entities. */
  #retireWork() {
    this.#destroyed = true;
    this.#initialization?.cancel();
    this.#pendingCameraView = undefined;
    this.#edits.dispose();
    this.#editTasks.dispose();
    this.#tasks.dispose();
    this.#afterDeleteTasks.dispose();
    this.cancelLandmarkAnimation();
    this.capabilities.dispose();
  }

  /**
   * Tear down this canvas instance (scene nodes, camera, and canvas entity).
   */
  destroy() {
    if (this.#destroyed) return;
    this.#retireWork();
    try {
      this.#scope.dispose();
    } finally {
      const prev = this.getAppState();
      this.setAppState({
        ...prev,
        layersSelected: [],
        layersHighlighted: [],
        layersCropping: [],
      });

      for (const node of [...this.getNodes()]) {
        const entity = this.getEntity(node);
        if (entity) {
          try {
            if (entity.has(Selected)) {
              entity.remove(Selected);
            }
            safeRemoveComponent(entity, Highlighted);
          } catch {
            /* entity already deleted */
          }
          try {
            entity.delete();
          } catch {
            /* already deleted */
          }
        }
        this.#idEntityMap.delete(node.id);
      }
      this.setNodes([]);

      if (this.#camera) {
        try {
          this.#camera.delete();
        } catch {
          /* already deleted */
        }
      }
      if (this.#canvas) {
        try {
          this.#canvas.delete();
        } catch {
          /* already deleted */
        }
      }
    }
  }

  loadBitmapFont(bitmapFont: BitmapFont) {
    this.commands.spawn(
      new Font({
        canvas: this.#canvas,
        type: 'bitmap',
        bitmapFont,
      }),
    );
    this.commands.execute();
  }

  /**
   * 克隆一组序列化节点：为每个节点生成新 id，并在本批次内重写 parentId，保持原有父子关系。
   * 不修改入参。若某节点的父 id 不在 `nodes` 中，则其 `parentId` 置为 undefined。
   */
  cloneNodes(nodes: readonly SerializedNode[]): SerializedNode[] {
    return cloneSerializedNodes(nodes);
  }

  async copyToClipboard(
    selectedNodes: SerializedNode[],
    clipboardEvent?: ClipboardEvent,
  ) {
    const text = JSON.stringify(selectedNodes);
    await copyTextToClipboard(text, clipboardEvent);
  }

  /**
   * Queue synchronous mutations and commit once before derived data/rendering.
   * Resolves true after the commit, false on cancellation/destruction; rejects
   * on failure. Neither completion nor rejection guarantees a rendered frame
   * or rollback. Nested edits are separate operations on the following tick.
   */
  edit(update: (api: this) => void, options: CanvasEditOptions = {}) {
    // Coalesce navigation only between edits, never across an ordered mutation.
    this.#pendingCameraView = undefined;
    const capture = options.capture ?? CaptureUpdateAction.IMMEDIATELY;
    return this.#edits.add(
      () => {
        // Reject native async callbacks before they can start work that resumes
        // outside this write phase. EditQueue also rejects returned thenables.
        if (
          Object.prototype.toString.call(update) === '[object AsyncFunction]'
        ) {
          throw new TypeError(
            'Canvas edits must be synchronous. Await work before edit().',
          );
        }
        this.#editing = true;
        try {
          return update(this);
        } finally {
          this.#editing = false;
        }
      },
      () => this.record(capture),
      options.signal,
    );
  }

  /**
   * Queue transient navigation in the Edit stage without recording history.
   * Consecutive calls coalesce to the latest copied view; edit() is an ordering
   * barrier. Resolves after application (not rendering), false on destruction.
   * Failure rejects without a rollback guarantee.
   * Work queued during this phase runs next tick. Initialized cameras derive
   * before rendering in the same execution; initial camera setup keeps its
   * existing deferred setAppState behavior.
   */
  setCameraView(view: CameraView): Promise<boolean> {
    if (this.#destroyed) return Promise.resolve(false);
    if (
      !view ||
      ![view.x, view.y, view.zoom, view.rotation ?? 0].every(Number.isFinite) ||
      view.zoom <= 0 ||
      ![view.x, view.y, view.rotation ?? 0, 1 / view.zoom]
        .map(Math.fround)
        .every(Number.isFinite) ||
      Math.fround(1 / view.zoom) <= 0
    )
      return Promise.reject(
        new TypeError(
          'Camera view must have finite coordinates and a positive representable zoom',
        ),
      );
    const next = {
      x: view.x,
      y: view.y,
      zoom: view.zoom,
      rotation: view.rotation,
    };
    if (this.#pendingCameraView) {
      next.rotation ??= this.#pendingCameraView.request.view.rotation;
      this.#pendingCameraView.request.view = next;
      return this.#pendingCameraView.result;
    }
    const request = { view: next };
    const result = this.#edits.add(
      () => {
        const { x, y, zoom, rotation } = request.view;
        this.cancelLandmarkAnimation();
        this.setAppState({
          cameraX: x,
          cameraY: y,
          cameraZoom: zoom,
          ...(rotation === undefined ? {} : { cameraRotation: rotation }),
        });
      },
      () => {},
    );
    this.#pendingCameraView = { request, result };
    return result;
  }

  runAtNextTick(fn: () => any) {
    // Edits used to run in the late queue. Keep callbacks they enqueue on the
    // following frame even though the edit itself now runs before rendering.
    this.#tasks.add(fn, this.#flushingEdits);
  }

  /** @internal Called in the owning world's Edit stage, before PreUpdate. */
  flushPendingEdits() {
    // Reentrant requests belong to the next drain, not a task in this batch.
    this.#pendingCameraView = undefined;
    this.#flushingEdits = true;
    try {
      this.#editTasks.flush();
    } finally {
      this.#flushingEdits = false;
    }
  }

  /** @internal Called by the owning world's Deleter system. */
  flushPendingTasks() {
    this.#tasks.flush();
  }

  /** @internal Called after entity deletion by the owning world. */
  flushAfterDeleteTasks() {
    this.#afterDeleteTasks.flush();
  }

  private async runImageTask<T>(
    message: string,
    task: () => Promise<T>,
  ): Promise<T> {
    if (this.#destroyed) throw new Error('Canvas has been destroyed');
    this.#activeImageTasks++;
    this.setAppState({ loading: true, loadingMessage: message });
    try {
      return await task();
    } finally {
      this.#activeImageTasks--;
      if (!this.#destroyed && !this.#activeImageTasks) {
        this.setAppState({ loading: false, loadingMessage: '' });
      }
    }
  }

  /**
   * 在当前帧实体删除（`ToBeDeleted` → `entity.delete()`）完成之后执行回调。
   */
  runAfterDeletedEntities(fn: () => any) {
    this.#afterDeleteTasks.add(fn);
  }

  /**
   * 导出为 `.ic` 互换文档（含 variables / themes / elements / appState）。
   * @see https://docs.excalidraw.com/docs/codebase/json-schema
   */
  exportIcDocument(source?: string) {
    return buildIcDocumentFromState(
      this.getAppState(),
      this.getNodes(),
      source,
    );
  }

  /**
   * 从 `.ic` 文档或 JSON 字符串恢复场景，在 Edit 阶段替换并提交一次。
   * 返回 true 表示提交完成，取消或销毁返回 false；输入在排队前校验并复制。
   */
  importIcDocument(
    doc: unknown,
    options?: { recordHistory?: boolean; signal?: AbortSignal },
  ): Promise<boolean> {
    const received = structuredClone(parseIcDocumentJson(doc));
    return this.edit((api) => applyIcDocumentToApi(api, received, options), {
      capture: options?.recordHistory === false ? 'NEVER' : 'IMMEDIATELY',
      signal: options?.signal,
    });
  }

  // AI APIs

  /**
   * Create or edit an image with a prompt.
   */
  async createOrEditImage(
    isEdit: boolean,
    prompt: string,
    image_urls: string[],
  ): Promise<{ images: Image[]; description: string }> {
    return this.runImageTask('Generating image...', () =>
      this.capabilities.get('createOrEditImage')(isEdit, prompt, image_urls),
    );
  }

  /**
   * Upload the file to CDN and return an URL.
   */
  async upload(file: File): Promise<string> {
    return this.runImageTask('Uploading image...', () =>
      this.capabilities.get('upload')(file),
    );
  }

  /**
   * Encode image before segmenting.
   */
  async encodeImage(image_url: string): Promise<void> {
    return this.runImageTask('Encoding image...', () =>
      this.capabilities.get('encodeImage')(image_url),
    );
  }

  /**
   * Segment the image into a mask.
   */
  async segmentImage(input: {
    image_url: string;
    prompt?: string;
    point_prompts?: PointPrompt[];
    box_prompts?: BoxPrompt[];
  }): Promise<{
    /**
     * Primary segmented mask preview
     */
    image: Image;
  }> {
    return this.runImageTask('Segmenting image...', () =>
      this.capabilities.get('segmentImage')(input),
    );
  }

  /**
   * Split the image into multiple layers.
   */
  async decomposeImage(input: {
    image_url: string;
    num_layers?: number;
  }): Promise<{
    images: Image[];
  }> {
    return this.runImageTask('Decomposing image...', () =>
      this.capabilities.get('decomposeImage')(input),
    );
  }

  /**
   * Upscale the image.
   */
  async upscaleImage(input: {
    image_url: string;
    scale_factor?: number;
  }): Promise<Image> {
    return this.runImageTask('Upscaling image...', () =>
      this.capabilities.get('upscaleImage')(input),
    );
  }

  async removeByMask(input: {
    image_url: string;
    mask: HTMLCanvasElement;
  }): Promise<Image> {
    return this.runImageTask('Removing by mask...', () =>
      this.capabilities.get('removeByMask')(input),
    );
  }
}

export interface Image {
  /**
   * The URL where the file can be downloaded from.
   */
  url?: string;

  /**
   * HTMLCanvasElement object.
   */
  canvas?: HTMLCanvasElement;
}

export interface PointPrompt {
  x: number;
  y: number;
  /**
   * 1 for foreground, 0 for background
   */
  label: number;
}

export interface BoxPrompt {
  x_min: number;
  y_min: number;
  x_max: number;
  y_max: number;
}
