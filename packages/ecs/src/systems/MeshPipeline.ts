import { readCanvasFilter } from '../api-system-state';
import { mat3 } from 'gl-matrix';
import { co, Entity, System } from '@lastolivegames/becsy';
import {
  Buffer,
  BufferFrequencyHint,
  BufferUsage,
  SwapChain,
  TransparentWhite,
} from '@infinite-canvas-tutorial/device-api';
import {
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
  ComputedRough,
  ComputedTextMetrics,
  ComputedLOD,
  AnimationExportOutput,
  Culled,
  DropShadow,
  Ellipse,
  FillLayers,
  StrokeLayers,
  FillTexture,
  FillTextureLive,
  FractionalIndex,
  GlobalRenderOrder,
  GlobalTransform,
  GPUResource,
  Grid,
  InnerShadow,
  Line,
  Opacity,
  Path,
  Polyline,
  RasterAnimationExportRequest,
  RasterScreenshotRequest,
  Rect,
  Renderable,
  Rough,
  Screenshot,
  SizeAttenuation,
  StrokeAttenuation,
  Stroke,
  Text,
  Theme,
  ToBeDeleted,
  Wireframe,
  MaterialDirty,
  GeometryDirty,
  TextDecoration,
  Parent,
  UI,
  ZIndex,
  Brush,
  Marker,
  VectorNetwork,
  Filter,
  NodeLayerBlendMode,
  Transform,
  Mat3,
  Locked,
  ClipMode,
  Flex,
  IconFont,
  IconFontEllipseStrokeRasterPlaceholder,
  Extrude3D,
  Mesh3D,
  Material3D,
  Transform3D,
  Selected3D,
  Selected,
  Highlighted,
  Editable,
  Light3D,
} from '../components';
import {
  collectRainDropTextureUrlsFromFilterValue,
  Effect,
  filterStringUsesEngineTimePost,
  isRainFxEffect,
  paddingMat3,
  parseColor,
  parseEffect,
  preloadRaindropSprites,
} from '../utils';
import {
  createPostProcessingRenderer,
  type PostProcessingRendererLike,
  setPostEffectEngineTimeSeconds,
} from '../filter/api';
import {
  clearRainFxExportContext,
  setRainFxExportContext,
} from '../utils/rain-fx/rain-fx-export-context';
import { preloadRainDropTextures } from '../utils/rain-drop-texture-cache';
import type { SerializedNode } from '../types/serialized-node';
import { GridRenderer } from '../render-graph/GridRenderer';
import { BatchManager } from './BatchManager';
import { shouldSuppress2DShapeRender } from '../utils/extrude3d';
import { getSceneRoot } from './Transform';
import {
  pickWebmMimeType,
  recordWebMFromCanvas,
  encodeGifFromCanvas,
  maxColorsForAnimationGifQuality,
} from '../utils/animationExportCodec';
import { safeAddComponent, safeRemoveComponent } from '../history';
import { SetupDevice } from './SetupDevice';
import { getMeshPipeline3D } from './mesh3d-bridge';
import { API } from '../API';
import { RGAttachmentSlot } from '../render-graph/interface';
import {
  AntialiasingMode,
  makeAttachmentClearDescriptor,
  makeBackbufferDescSimple,
  opaqueWhiteFullClearRenderPassDescriptor,
} from '../render-graph/utils';
import {
  getEnabledFillLayers,
  getFirstGradientFillLayerValue,
} from '../utils/fillLayers';
import { isLikelySvgResourceUrl } from '../utils/fillImageSvgReraster';
import { svgFillImageZoomBucket } from '../utils/fillImageTextureSize';
import { getFirstGradientStrokeLayerValue } from '../utils/strokeLayers';

type GPURenderer = {
  uniformBuffer: Buffer;
  uniformLegacyObject: Record<string, unknown>;
  gridRenderer: GridRenderer;
  batchManager: BatchManager;
  filters: Record<Effect['type'], PostProcessingRendererLike>;
  dispose: () => void;
};

/**
 * 动画栅格导出或覆盖引擎时间时传入 {@link MeshPipeline.renderCamera}。
 */
export type MeshRenderCameraOptions = {
  postEffectTimeSec?: number;
  rasterForExport?: {
    grid: boolean;
    nodes: SerializedNode[];
    scale: number;
  };
};

/**
 * 与 {@link BatchManager} / `getDrawcallCtors` 中参与批次的图元类型一致；用于判断实体是否本帧应加入局部导出批次。
 * iconfont 等组合节点在父级无 Path/Rect 等，图元在子实体上，仅 add 根节点时不会生成任何 drawcall。
 */
function entityHasPartialExportGeometry(e: Entity): boolean {
  return (
    e.has(Circle) ||
    e.has(Ellipse) ||
    e.has(Rect) ||
    e.has(Line) ||
    e.has(Polyline) ||
    e.has(Path) ||
    e.has(Text) ||
    e.has(Brush) ||
    e.has(VectorNetwork)
  );
}

/**
 * 自根节点 DFS，收集子树中所有带可栅格化几何的实体（含根自身若具备几何）。
 */
function collectDescendantsWithPartialExportGeometry(root: Entity): Entity[] {
  const out: Entity[] = [];
  const visit = (e: Entity) => {
    if (entityHasPartialExportGeometry(e)) {
      out.push(e);
    }
    if (e.has(Parent)) {
      for (const c of e.read(Parent).children) {
        visit(c);
      }
    }
  };
  visit(root);
  return out;
}

/** Mirrors {@link MeshPipeline}'s renderables query `withAny` filter. */
function entityMatchesRenderableQuery(entity: Entity): boolean {
  return (
    entity.has(Renderable) &&
    (entity.has(Circle) ||
      entity.has(Ellipse) ||
      entity.has(Rect) ||
      entity.has(Line) ||
      entity.has(Polyline) ||
      entity.has(Path) ||
      entity.has(Text) ||
      entity.has(Brush) ||
      entity.has(VectorNetwork) ||
      entity.has(Transform))
  );
}

export class MeshPipeline extends System {
  private setupDevice = this.attach(SetupDevice);

  private canvases = this.query((q) => q.current.with(Canvas).read);
  private canvasSettings = this.query(
    (q) => q.addedOrChanged.with(Canvas).trackWrites,
  );
  private polylineInteractions = [Selected, Highlighted, Editable].map((type) =>
    this.query((q) => q.addedChangedOrRemoved.with(type).trackWrites),
  );

  /** Canvas gained {@link GPUResource} this frame (async SetupDevice). */
  private gpuReadyCanvases = this.query(
    (q) => q.added.current.with(Canvas, GPUResource).read,
  );

  private cameras = this.query(
    (q) => q.addedOrChanged.with(ComputedCamera).trackWrites,
  );

  private renderables = this.query(
    (q) =>
      q.added.and.changed.and.removed
        .with(Renderable)
        .withAny(
          Circle,
          Ellipse,
          Rect,
          Line,
          Polyline,
          Path,
          Text,
          Brush,
          VectorNetwork,
          Transform,
        ).trackWrites,
  );

  private batchingFlags = this.query(
    (q) => q.addedOrChanged.with(Renderable).trackWrites,
  );
  private batchTransforms = this.query(
    (q) => q.addedOrChanged.with(GlobalTransform).trackWrites,
  );
  private batchOrders = this.query(
    (q) => q.addedOrChanged.with(GlobalRenderOrder).trackWrites,
  );

  private lines = this.query((q) => q.added.and.removed.with(Line));
  private polylines = this.query((q) => q.added.and.removed.with(Polyline));
  private paths = this.query(
    (q) => q.addedOrChanged.and.removed.with(Path).trackWrites,
  );
  private vectorNetworks = this.query((q) =>
    q.added.and.removed.with(VectorNetwork),
  );

  private toBeDeleted = this.query(
    (q) => q.addedOrChanged.with(ToBeDeleted).trackWrites,
  );

  private screenRedraw = new WeakSet<Entity>();

  private renderableCameras = new WeakMap<Entity, Entity>();

  private textMetrics = this.query(
    (q) => q.addedOrChanged.with(ComputedTextMetrics).trackWrites,
  );

  private lodHierarchy = this.query(
    (q) => q.changed.with(Children).trackWrites,
  );

  private lods = this.query(
    (q) => q.addedChangedOrRemoved.with(ComputedLOD).trackWrites,
  );

  private culleds = this.query(
    (q) => q.addedOrChanged.and.removed.with(Culled).trackWrites,
  );

  private grids = this.query(
    (q) => q.addedChangedOrRemoved.with(Grid).trackWrites,
  );
  private themes = this.query(
    (q) => q.addedChangedOrRemoved.with(Theme).trackWrites,
  );

  private rasterScreenshotRequests = this.query(
    (q) => q.addedChangedOrRemoved.with(RasterScreenshotRequest).trackWrites,
  );

  private rasterAnimationExportRequests = this.query(
    (q) =>
      q.addedChangedOrRemoved.with(RasterAnimationExportRequest).trackWrites,
  );

  private fillLayers = this.query(
    (q) => q.addedChangedOrRemoved.with(FillLayers).trackWrites,
  );
  // Image decoding can invalidate a material after the scene is otherwise idle.
  // A dirty texture must request a frame, not wait for a camera or node edit.
  private dirtyMaterials = this.query((q) =>
    q.added.with(Renderable, MaterialDirty),
  );
  private strokeLayers = this.query(
    (q) => q.addedChangedOrRemoved.with(StrokeLayers).trackWrites,
  );
  private fillTextures = this.query(
    (q) => q.addedChangedOrRemoved.with(FillTexture).trackWrites,
  );
  private strokes = this.query(
    (q) => q.addedChangedOrRemoved.with(Stroke).trackWrites,
  );
  private rectsStrokeGradientBounds = this.query(
    (q) => q.addedChangedOrRemoved.with(Rect).trackWrites,
  );
  private ellipsesStrokeGradientBounds = this.query(
    (q) => q.addedChangedOrRemoved.with(Ellipse).trackWrites,
  );
  private circlesStrokeGradientBounds = this.query(
    (q) => q.addedChangedOrRemoved.with(Circle).trackWrites,
  );
  private opacities = this.query(
    (q) => q.addedChangedOrRemoved.with(Opacity).trackWrites,
  );
  private innerShadows = this.query(
    (q) => q.addedChangedOrRemoved.with(InnerShadow).trackWrites,
  );
  private dropShadows = this.query(
    (q) => q.addedChangedOrRemoved.with(DropShadow).trackWrites,
  );
  private wireframes = this.query(
    (q) => q.addedChangedOrRemoved.with(Wireframe).trackWrites,
  );
  private roughs = this.query(
    (q) => q.addedChangedOrRemoved.with(Rough).trackWrites,
  );
  private fractionalIndexes = this.query(
    (q) => q.addedChangedOrRemoved.with(FractionalIndex).trackWrites,
  );
  private textDecorations = this.query(
    (q) => q.addedChangedOrRemoved.with(TextDecoration).trackWrites,
  );
  private sizeAttenuations = this.query(
    (q) => q.addedChangedOrRemoved.with(SizeAttenuation).trackWrites,
  );
  private strokeAttenuations = this.query(
    (q) => q.addedChangedOrRemoved.with(StrokeAttenuation).trackWrites,
  );
  private markers = this.query(
    (q) => q.addedChangedOrRemoved.with(Marker).trackWrites,
  );
  private filters = this.query(
    (q) => q.addedChangedOrRemoved.with(Filter).trackWrites,
  );
  private nodeLayerBlendModes = this.query(
    (q) => q.addedChangedOrRemoved.with(NodeLayerBlendMode).trackWrites,
  );
  /** Used to force continuous frames when CRT `useEngineTime` animates without component churn. */
  private filtersCurrent = this.query((q) => q.current.with(Filter).read);
  /** External GPU fills (e.g. spectrum particles) update every frame; keep compositing. */
  private fillTextureLiveCurrent = this.query(
    (q) => q.current.with(FillTextureLive).read,
  );
  private clipModes = this.query(
    (q) => q.addedChangedOrRemoved.with(ClipMode).trackWrites,
  );
  /** 3D mesh / material / transform churn → redraw (e.g. animated Transform3D). */
  private meshes3DChanged = this.query(
    (q) =>
      q.addedOrChanged.and.current.with(Mesh3D, Material3D, Transform3D)
        .trackWrites,
  );
  private extrude3DChanged = this.query(
    (q) => q.addedOrChanged.and.removed.with(Extrude3D).trackWrites,
  );
  private cameras3DChanged = this.query(
    (q) => q.addedOrChanged.and.current.with(Camera3D).trackWrites,
  );

  renderers: Map<Entity, GPURenderer> = new Map();

  /** Reused across partial (layer) raster export frames so rain-fx sim/GPU state persists. */
  private partialRasterRenderers: Map<Entity, GPURenderer> = new Map();

  private pendingRenderables: WeakMap<
    Entity,
    {
      type: 'add' | 'remove';
      entity: Entity;
    }[]
  > = new WeakMap();
  private svgFillRasterZoomBuckets = new WeakMap<Entity, number>();

  /** Recreate SVG fill textures only when camera zoom needs a larger raster bucket. */
  private updateSvgFillRasterZoom(camera: Entity) {
    const bucket = svgFillImageZoomBucket(camera.read(ComputedCamera).zoom);
    const previous = this.svgFillRasterZoomBuckets.get(camera);
    if (previous === bucket) return;
    this.svgFillRasterZoomBuckets.set(camera, bucket);
    // The shared SVG bitmap cache retains its larger raster when zoom falls.
    if (previous === undefined || bucket < previous || !camera.has(Parent))
      return;
    const visit = (entity: Entity) => {
      if (
        entity.has(Renderable) &&
        entity.has(FillLayers) &&
        (entity.has(Rect) ||
          entity.has(Circle) ||
          entity.has(Ellipse) ||
          entity.has(Path) ||
          entity.has(Polyline) ||
          entity.has(VectorNetwork)) &&
        getEnabledFillLayers(entity).some(
          (fill) =>
            (fill.type === 'image' || fill.type === 'pattern') &&
            typeof fill.value === 'string' &&
            isLikelySvgResourceUrl(fill.value),
        )
      )
        safeAddComponent(entity, MaterialDirty);
      if (entity.has(Parent))
        for (const child of entity.read(Parent).children) visit(child);
    };
    for (const child of camera.read(Parent).children) visit(child);
  }

  constructor() {
    super();
    this.query(
      (q) =>
        q
          .using(Canvas3DScope, Extrude3D)
          .read.and.current.with(
            Theme,
            Grid,
            GPUResource,
            Camera,
            Camera3D,
            ComputedCamera,
            Parent,
            Children,
            Circle,
            Ellipse,
            Rect,
            Line,
            Polyline,
            Path,
            ComputedPoints,
            ComputedBounds,
            GlobalTransform,
            Opacity,
            Stroke,
            InnerShadow,
            DropShadow,
            Wireframe,
            GlobalRenderOrder,
            Rough,
            ComputedRough,
            Text,
            ComputedTextMetrics,
            ComputedLOD,
            FillLayers,
            FillTexture,
            FractionalIndex,
            SizeAttenuation,
            StrokeAttenuation,
            TextDecoration,
            UI,
            ZIndex,
            Marker,
            Locked,
            ClipMode,
            Flex,
            IconFont,
            IconFontEllipseStrokeRasterPlaceholder,
            Mesh3D,
            Material3D,
            Selected3D,
            Light3D,
          )
          .read.and.using(
            RasterScreenshotRequest,
            RasterAnimationExportRequest,
            AnimationExportOutput,
            Screenshot,
            GeometryDirty,
            MaterialDirty,
            ComputedTextMetrics,
            Transform3D,
          ).write,
    );
  }

  private collectRainUrlsForRasterExport(
    api: { getNodes: () => SerializedNode[] },
    nodes: SerializedNode[],
  ): string[] {
    const set = new Set<string>();
    const list = nodes.length > 0 ? nodes : api.getNodes();
    for (const n of list) {
      const filterValue =
        'filter' in n && typeof n.filter === 'string' ? n.filter : undefined;
      for (const u of collectRainDropTextureUrlsFromFilterValue(filterValue)) {
        set.add(u);
      }
    }
    return [...set];
  }

  private rasterExportHasRainFx(
    api: { getAppState: () => { filter?: string } },
    nodes: SerializedNode[],
  ): boolean {
    const hasRainFx = (filterValue?: string) => {
      if (!filterValue?.trim()) {
        return false;
      }
      return parseEffect(filterValue).some(
        (e) => e.type === 'rain' && isRainFxEffect(e),
      );
    };
    if (nodes.length > 0) {
      for (const n of nodes) {
        if (
          'filter' in n &&
          typeof n.filter === 'string' &&
          hasRainFx(n.filter)
        ) {
          return true;
        }
      }
      return false;
    }
    return hasRainFx(readCanvasFilter(api));
  }

  private async runRasterScreenshotExport(
    canvas: Entity,
    camera: Entity,
  ): Promise<void> {
    if (!canvas.has(RasterScreenshotRequest)) {
      return;
    }
    // Component views are transient; rendering and async preload may rebind them.
    const { nodes, rainWarmupSec, rainCaptureTimeSec } = canvas.read(
      RasterScreenshotRequest,
    );
    const { api } = canvas.read(Canvas);
    const rainUrls = this.collectRainUrlsForRasterExport(api, nodes);
    if (rainUrls.length > 0) {
      try {
        await Promise.all([
          preloadRaindropSprites(rainUrls),
          preloadRainDropTextures(rainUrls),
        ]);
      } catch (err) {
        console.warn('rain: preload drop textures before export failed', err);
      }
    }
    const warmupSec = Math.max(0, rainWarmupSec ?? 0);
    const captureRaw = rainCaptureTimeSec ?? 0;
    const captureTimeSec =
      captureRaw > 0 && Number.isFinite(captureRaw) ? captureRaw : warmupSec;
    const useRainWarmup =
      warmupSec > 0 && this.rasterExportHasRainFx(api, nodes);
    if (useRainWarmup) {
      setRainFxExportContext({
        kind: 'png',
        warmupSec,
        captureTimeSec: captureTimeSec > 0 ? captureTimeSec : warmupSec,
      });
    }
    try {
      this.renderCamera(canvas, camera, true, {
        ...(useRainWarmup
          ? {
              postEffectTimeSec:
                captureTimeSec > 0 ? captureTimeSec : warmupSec,
            }
          : {}),
      });
    } catch (error) {
      console.error('Raster screenshot export failed', error);
      this.clearFailedScreenshotRequest(canvas);
    } finally {
      if (useRainWarmup) {
        clearRainFxExportContext();
      }
      if (nodes.length > 0) {
        this.releasePartialRasterRenderer(canvas);
      }
    }
  }

  @co private *clearFailedScreenshotRequest(canvas: Entity): Generator {
    safeRemoveComponent(canvas, RasterScreenshotRequest);
    yield;
  }

  @co private *setScreenshotTrigger(
    canvas: Entity,
    dataURL: string,
    download: boolean,
  ): Generator {
    safeAddComponent(canvas, Screenshot);
    const screenshot = canvas.write(Screenshot);

    Object.assign(screenshot, { dataURL, canvas, download });
    yield;

    safeRemoveComponent(canvas, Screenshot);
    safeRemoveComponent(canvas, RasterScreenshotRequest);
  }

  private getOrCreatePartialRasterRenderer(
    canvas: Entity,
    gpuResource: GPUResource,
    api: API,
  ): GPURenderer {
    let renderer = this.partialRasterRenderers.get(canvas);
    if (!renderer) {
      renderer = this.createRenderer(gpuResource, api);
      this.partialRasterRenderers.set(canvas, renderer);
      renderer.dispose = canvas.read(GPUResource).scope.add(renderer.dispose);
    }
    return renderer;
  }

  private releasePartialRasterRenderer(canvas: Entity): void {
    const renderer = this.partialRasterRenderers.get(canvas);
    if (!renderer) {
      return;
    }
    renderer.dispose();
    this.partialRasterRenderers.delete(canvas);
  }

  private createRenderer(gpuResource: GPUResource, api: API): GPURenderer {
    const { device, swapChain, renderCache, texturePool, scope } = gpuResource;
    const renderer: GPURenderer = {
      uniformBuffer: device.createBuffer({
        viewOrSize: (16 * 3 + 4 * 5) * Float32Array.BYTES_PER_ELEMENT,
        usage: BufferUsage.UNIFORM,
        hint: BufferFrequencyHint.DYNAMIC,
      }),
      uniformLegacyObject: null,
      gridRenderer: new GridRenderer(),
      filters: {} as Record<Effect['type'], PostProcessingRendererLike>,
      batchManager: new BatchManager(
        device,
        swapChain,
        renderCache,
        texturePool,
        api,
      ),
      dispose: () => {},
    };
    renderer.dispose = scope.add(() => {
      renderer.gridRenderer.destroy();
      Object.values(renderer.filters).forEach((filter) => filter.destroy());
      renderer.batchManager.destroy();
      renderer.uniformBuffer.destroy();
      this.renderers.forEach((value, camera) => {
        if (value === renderer) {
          this.renderers.delete(camera);
          this.pendingRenderables.delete(camera);
        }
      });
      this.partialRasterRenderers.forEach((value, canvas) => {
        if (value === renderer) this.partialRasterRenderers.delete(canvas);
      });
    });
    return renderer;
  }

  private renderCamera(
    canvas: Entity,
    camera: Entity,
    sort = false,
    renderOpts?: MeshRenderCameraOptions,
  ) {
    if (!canvas.has(GPUResource)) {
      return;
    }

    if (renderOpts?.postEffectTimeSec != null) {
      setPostEffectEngineTimeSeconds(renderOpts.postEffectTimeSec);
    }

    let renderer: GPURenderer;
    let gpuResource = canvas.read(GPUResource);

    const { api } = canvas.read(Canvas);
    const filter = readCanvasFilter(api);

    const request = canvas.has(RasterScreenshotRequest)
      ? canvas.read(RasterScreenshotRequest)
      : null;
    const raster = request
      ? request
      : renderOpts?.rasterForExport
      ? {
          type: 'image/png' as const,
          encoderOptions: 0.92,
          grid: renderOpts.rasterForExport.grid,
          download: false,
          nodes: renderOpts.rasterForExport.nodes,
          scale: renderOpts.rasterForExport.scale,
        }
      : null;
    const {
      type,
      encoderOptions,
      grid,
      download,
      nodes,
      scale: rasterScale = 1,
    } = raster ?? {
      type: 'image/png' as const,
      encoderOptions: 1,
      grid: false,
      nodes: [],
      scale: 1,
    };
    const shouldRenderGrid = !raster || grid;
    const shouldRenderPartially = nodes.length > 0;

    const PADDING = 0;
    let exportViewOverride: {
      projectionMatrix: Mat3;
      viewMatrix: Mat3;
      viewProjectionMatrixInv: Mat3;
      zoom: number;
    } | null = null;

    if (shouldRenderPartially) {
      const bounds = api.getBounds(nodes);
      const exportLogicalWidth = bounds.maxX - bounds.minX + 2 * PADDING;
      const exportLogicalHeight = bounds.maxY - bounds.minY + 2 * PADDING;
      if (
        bounds.minX <= bounds.maxX &&
        bounds.minY <= bounds.maxY &&
        exportLogicalWidth > 0 &&
        exportLogicalHeight > 0
      ) {
        const s = Math.max(
          0.25,
          Math.min(8, Number.isFinite(rasterScale) ? rasterScale : 1),
        );
        // 与主画布一致：投影用「逻辑」选区宽高，离屏 buffer 为 逻辑×s 像素，使 1 个世界单位在图像上占 s 个像素。
        // 若投影也乘 s，则正交范围变成 0..(逻辑×s)，而节点仍在 0..逻辑 内，内容只会占图像的 1/s 区域。
        const exportPixelWidth = Math.max(1, Math.ceil(exportLogicalWidth * s));
        const exportPixelHeight = Math.max(
          1,
          Math.ceil(exportLogicalHeight * s),
        );
        this.setupDevice.resizeOffscreen(exportPixelWidth, exportPixelHeight);

        const viewMatrixGL = mat3.create();
        mat3.translate(viewMatrixGL, viewMatrixGL, [
          -(bounds.minX - PADDING),
          -(bounds.minY - PADDING),
        ]);
        const projectionMatrixGL = mat3.projection(
          mat3.create(),
          exportLogicalWidth,
          exportLogicalHeight,
        );
        const viewProjectionMatrix = mat3.multiply(
          mat3.create(),
          projectionMatrixGL,
          viewMatrixGL,
        );
        const viewProjectionMatrixInv = mat3.invert(
          mat3.create(),
          viewProjectionMatrix,
        );
        exportViewOverride = {
          projectionMatrix: Mat3.fromGLMat3(projectionMatrixGL),
          viewMatrix: Mat3.fromGLMat3(viewMatrixGL),
          viewProjectionMatrixInv: viewProjectionMatrixInv
            ? Mat3.fromGLMat3(viewProjectionMatrixInv)
            : Mat3.IDENTITY,
          zoom: 1,
        };
      }
    }

    if (shouldRenderPartially) {
      // Render to offscreen canvas (reuse renderer across animation frames).
      gpuResource = this.setupDevice.getOffscreenGPUResource();
      if (!gpuResource) return;
      renderer = this.getOrCreatePartialRasterRenderer(
        canvas,
        gpuResource,
        api,
      );
    } else {
      if (!this.renderers.get(camera)) {
        this.renderers.set(camera, this.createRenderer(gpuResource, api));
      }
      renderer = this.renderers.get(camera);
    }

    const { swapChain, device, renderCache, renderGraph } = gpuResource;
    const { uniformBuffer, gridRenderer, filters } = renderer;
    const batchManager = raster
      ? new BatchManager(
          device,
          swapChain,
          renderCache,
          gpuResource.texturePool,
          api,
          'export',
        )
      : renderer.batchManager;

    try {
      batchManager.setTextBatchingEnabled(
        !raster && canvas.read(Canvas).textBatching,
      );
      batchManager.setImageBatchingEnabled(
        !raster && canvas.read(Canvas).imageBatching,
      );
      batchManager.setPathInstancingEnabled(
        !raster && canvas.read(Canvas).pathInstancing,
      );
      if (raster) batchManager.hideUIs();
      const { width, height } = swapChain.getCanvas();
      if (width <= 0 || height <= 0) {
        return;
      }
      const onscreenTexture = swapChain.getOnscreenTexture();

      const [buffer, legacyObject] = this.updateUniform(
        canvas,
        camera,
        shouldRenderGrid,
        swapChain,
        exportViewOverride,
      );
      // Render precision is pass-local: both whole and partial raster exports stay full.
      legacyObject.u_PolylineLOD = !raster && canvas.read(Canvas).polylineLOD;
      legacyObject.u_PolylineLODDPR = canvas.read(Canvas).devicePixelRatio;
      renderer.uniformLegacyObject = legacyObject;

      uniformBuffer.setSubData(0, new Uint8Array(buffer.buffer));

      const renderInput = {
        backbufferWidth: width,
        backbufferHeight: height,
        antialiasingMode: AntialiasingMode.None,
      };

      const mesh3d = getMeshPipeline3D(canvas);
      mesh3d?.prepareForComposite(canvas);
      const composite3D = mesh3d?.shouldComposite(canvas) ?? false;

      const mainColorDesc = makeBackbufferDescSimple(
        RGAttachmentSlot.Color0,
        renderInput,
        composite3D
          ? mesh3d!.getColorClearDescriptor(canvas) ??
              makeAttachmentClearDescriptor(TransparentWhite)
          : makeAttachmentClearDescriptor(TransparentWhite),
      );
      const mainDepthDesc = makeBackbufferDescSimple(
        RGAttachmentSlot.DepthStencil,
        renderInput,
        opaqueWhiteFullClearRenderPassDescriptor,
      );

      const builder = renderGraph.newGraphBuilder();

      const mainColorTargetID = builder.createRenderTargetID(
        mainColorDesc,
        'Main Color',
      );
      const mainDepthTargetID = builder.createRenderTargetID(
        mainDepthDesc,
        'Main Depth',
      );

      const mainPassDebugName = composite3D
        ? 'Main Render Pass (3D + 2D)'
        : 'Main Render Pass';

      if (raster && !shouldRenderPartially) {
        for (const entity of collectDescendantsWithPartialExportGeometry(
          camera,
        )) {
          if (!entity.has(Culled) && !entity.has(ToBeDeleted))
            batchManager.add(entity);
        }
      } else if (shouldRenderPartially) {
        const { api } = canvas.read(Canvas);
        const clipParents = new Set<Entity>();
        nodes.forEach((node: SerializedNode) => {
          const parentNode = node.parentId && api.getNodeById(node.parentId);
          const parentEntity = parentNode && api.getEntity(parentNode);
          const needRenderClipParent =
            parentNode &&
            !nodes.includes(parentNode) &&
            parentNode.clipMode &&
            !clipParents.has(parentEntity);
          if (needRenderClipParent) {
            clipParents.add(parentEntity);
            batchManager.add(parentEntity);
          }

          const rootEntity = api.getEntity(node);
          const withGeometry =
            collectDescendantsWithPartialExportGeometry(rootEntity);
          const toBatch = withGeometry.length > 0 ? withGeometry : [rootEntity];
          for (const e of toBatch) {
            batchManager.add(e);
          }
        });
      } else {
        if (this.pendingRenderables.has(camera)) {
          this.pendingRenderables.get(camera).forEach(({ type, entity }) => {
            // Geometry/style refreshes can enqueue an add after removal in the
            // same frame. Never resurrect a hidden or retiring shape.
            const retiring = entity.has(ToBeDeleted);
            const culled = entity.has(Culled);
            const moved = getSceneRoot(entity) !== camera;
            if (type === 'remove' || culled || retiring || moved) {
              batchManager.remove(entity, retiring || moved || !culled);
            } else {
              batchManager.add(entity);
            }
          });
          this.pendingRenderables.delete(camera);
        }
      }

      if (raster) batchManager.hideUIs();

      const shadowFrames = composite3D
        ? mesh3d!.scheduleShadowPass(builder, canvas)
        : [];

      batchManager.scheduleFlush(
        builder,
        mainColorTargetID,
        mainDepthTargetID,
        uniformBuffer,
        legacyObject,
        width,
        height,
        (renderPass, shadowTextures) => {
          gridRenderer.render(device, renderPass, uniformBuffer, legacyObject);
          if (composite3D) {
            mesh3d!.drawMeshes(
              renderPass,
              canvas,
              width,
              height,
              shadowTextures,
              shadowFrames,
            );
          }
        },
        sort,
        mainPassDebugName,
        shadowFrames.map((frame) => frame.resolveID),
      );

      const filterEffects = parseEffect(filter);
      filterEffects.forEach((effect) => {
        builder.pushPass((pass) => {
          pass.setDebugName(effect.type.toUpperCase());
          // Resolve *before* attaching this pass as an RT user so we snapshot the
          // previous pass output, not this pass itself.
          const mainColorResolveTextureID =
            builder.resolveRenderTarget(mainColorTargetID);
          pass.attachRenderTargetID(RGAttachmentSlot.Color0, mainColorTargetID);
          pass.attachResolveTexture(mainColorResolveTextureID);
          pass.exec((passRenderer, scope) => {
            if (!filters[effect.type]) {
              filters[effect.type] = createPostProcessingRenderer(
                device,
                swapChain,
                renderCache,
              );
            }
            filters[effect.type].render(
              passRenderer,
              scope.getResolveTextureForID(mainColorResolveTextureID),
              effect,
            );
          });
        });
      });

      builder.resolveRenderTargetToExternalTexture(
        mainColorTargetID,
        onscreenTexture,
      );
      renderGraph.execute();

      if (request) {
        const dataURL = (swapChain.getCanvas() as HTMLCanvasElement).toDataURL(
          type,
          encoderOptions,
        );
        this.setScreenshotTrigger(canvas, dataURL, download);
      }
    } finally {
      if (raster) {
        batchManager.destroy();
        this.screenRedraw.add(camera);
      } else {
        this.screenRedraw.delete(camera);
      }
      // Animation exporters retain this renderer for subsequent frames and release in their own finally.
      if (shouldRenderPartially && request)
        this.releasePartialRasterRenderer(canvas);
    }
  }

  private async runRasterAnimationExport(
    canvas: Entity,
    camera: Entity,
    req: {
      download: boolean;
      format: 'webm' | 'gif';
      durationSec: number;
      fps: number;
      grid: boolean;
      nodes: SerializedNode[];
      scale: number;
      timeStart: number;
      rainWarmupSec: number;
      gifQuality: 'high' | 'medium' | 'low';
    },
  ): Promise<void> {
    const { durationSec, fps, timeStart, rainWarmupSec, download } = req;
    let { format } = req;
    const totalFrames = Math.max(
      1,
      Math.min(450, Math.ceil(Math.max(0, durationSec) * Math.max(1, fps))),
    );
    const invFps = 1 / Math.max(1, fps);
    const animExport = {
      kind: 'animation' as const,
      timeStart,
      invFps,
      frameIndex: 0,
      rainWarmupSec: Math.max(0, rainWarmupSec),
      warmupApplied: false,
    };
    setRainFxExportContext(animExport);
    const renderFrame = (frameIndex: number) => {
      animExport.frameIndex = frameIndex;
      this.renderCamera(canvas, camera, true, {
        postEffectTimeSec:
          animExport.rainWarmupSec + timeStart + frameIndex * invFps,
        rasterForExport: {
          grid: req.grid,
          nodes: req.nodes,
          scale: req.scale,
        },
      });
    };
    if (!canvas.has(GPUResource)) {
      clearRainFxExportContext();
      return;
    }
    if (format === 'webm' && !pickWebmMimeType()) {
      format = 'gif';
    }
    const usePartial = req.nodes.length > 0;
    const getExportCanvas = (): HTMLCanvasElement => {
      if (usePartial) {
        return this.setupDevice
          .getOffscreenGPUResource()
          .swapChain.getCanvas() as HTMLCanvasElement;
      }
      return canvas
        .read(GPUResource)
        .swapChain.getCanvas() as HTMLCanvasElement;
    };
    try {
      let blob: Blob;
      if (format === 'webm') {
        blob = await recordWebMFromCanvas(
          getExportCanvas,
          totalFrames,
          renderFrame,
        );
      } else {
        blob = await encodeGifFromCanvas(
          getExportCanvas,
          totalFrames,
          fps,
          renderFrame,
          0.92,
          maxColorsForAnimationGifQuality(req.gifQuality),
        );
      }
      const ext = format === 'webm' ? 'webm' : 'gif';
      safeAddComponent(canvas, AnimationExportOutput, {
        canvas,
        download,
        blob,
        fileName: `infinite-canvas-animation.${ext}`,
      });
    } catch (e) {
      console.error('Raster animation export failed', e);
    } finally {
      clearRainFxExportContext();
      if (req.nodes.length > 0) {
        this.releasePartialRasterRenderer(canvas);
      }
    }
  }

  private anyFilterUsesEngineTimePost(): boolean {
    for (const entity of this.filtersCurrent.current) {
      const { value } = entity.read(Filter);
      if (filterStringUsesEngineTimePost(value)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Scene nodes may exist before {@link GPUResource} (tests, Event.READY). Re-queue so the
   * first render after GPU init batches shapes that were added too early.
   */
  private queueSceneRenderable(camera: Entity, entity: Entity) {
    if (!entityMatchesRenderableQuery(entity)) {
      return;
    }
    if (!this.pendingRenderables.has(camera)) {
      this.pendingRenderables.set(camera, []);
    }
    this.pendingRenderables.get(camera)!.push({ type: 'add', entity });
    safeAddComponent(entity, GeometryDirty);
    safeAddComponent(entity, MaterialDirty);
  }

  private queueAllSceneRenderablesUnderCamera(camera: Entity) {
    if (!camera.has(Parent)) {
      return;
    }
    const visit = (entity: Entity) => {
      this.queueSceneRenderable(camera, entity);
      if (entity.has(Parent)) {
        for (const child of entity.read(Parent).children) {
          visit(child);
        }
      }
    };
    for (const child of camera.read(Parent).children) {
      visit(child);
    }
  }

  execute() {
    // A queued resize runs in Edit, after SetupDevice. Size the drawing buffer
    // before rendering this frame, or the next SetupDevice pass clears the
    // newly painted canvas and an idle scene stays blank until the next edit.
    this.canvasSettings.addedOrChanged.forEach((canvas) => {
      if (!canvas.has(GPUResource)) return;
      const { width, height, devicePixelRatio } = canvas.read(Canvas);
      const { swapChain } = canvas.read(GPUResource);
      const target = swapChain.getCanvas();
      const w = Math.floor(width * devicePixelRatio);
      const h = Math.floor(height * devicePixelRatio);
      if (target.width !== w || target.height !== h)
        swapChain.configureSwapChain(w, h);
    });

    this.gpuReadyCanvases.added.forEach((canvas) => {
      for (const camera of canvas.read(Canvas).cameras) {
        // The first ready frame must paint the background even with no nodes.
        this.screenRedraw.add(camera);
        this.queueAllSceneRenderablesUnderCamera(camera);
      }
    });

    new Set([
      ...this.renderables.added,
      ...this.renderables.changed,
      ...this.polylines.added,
      ...this.lines.added,
      ...this.paths.addedOrChanged,
      ...this.vectorNetworks.added,
      ...this.culleds.removed,
      ...this.lods.addedChangedOrRemoved,
      ...this.textMetrics.addedOrChanged,
      ...this.lodHierarchy.changed.filter(
        (e) => e.has(ComputedLOD) || e.has(Path),
      ),
      ...this.batchingFlags.addedOrChanged,
      ...this.batchTransforms.addedOrChanged.filter((e) =>
        entityMatchesRenderableQuery(e),
      ),
      ...this.batchOrders.addedOrChanged.filter((e) =>
        entityMatchesRenderableQuery(e),
      ),
    ]).forEach((entity) => {
      const camera = getSceneRoot(entity);

      const oldCamera = this.renderableCameras.get(entity);
      if (oldCamera && oldCamera !== camera) {
        if (!this.pendingRenderables.has(oldCamera))
          this.pendingRenderables.set(oldCamera, []);
        this.pendingRenderables
          .get(oldCamera)!
          .push({ type: 'remove', entity });
      }
      this.renderableCameras.set(entity, camera);

      if (this.paths.addedOrChanged.includes(entity)) {
        safeAddComponent(entity, GeometryDirty);
      }

      if (this.textMetrics.addedOrChanged.includes(entity)) {
        safeAddComponent(entity, GeometryDirty);
        safeAddComponent(entity, MaterialDirty);
      }

      // TODO: batchable

      if (this.renderables.added.includes(entity)) {
        safeAddComponent(entity, GeometryDirty);
        safeAddComponent(entity, MaterialDirty);
      }

      if (this.renderables.changed.includes(entity)) {
        if (
          entity.has(Line) ||
          entity.has(Polyline) ||
          entity.has(Path) ||
          entity.has(Text) ||
          entity.has(Rough) ||
          entity.has(Brush)
        ) {
          safeAddComponent(entity, GeometryDirty);
        }
        if (entity.has(Text)) {
          safeAddComponent(entity, MaterialDirty);
        }
      }

      if (
        getFirstGradientFillLayerValue(entity) != null ||
        getFirstGradientStrokeLayerValue(entity) != null
      ) {
        safeAddComponent(entity, MaterialDirty);
      }

      // The gpu resources is not ready for the camera.
      if (!this.pendingRenderables.has(camera)) {
        this.pendingRenderables.set(camera, []);
      }
      this.pendingRenderables.get(camera).push({
        type: 'add',
        entity,
      });
    });

    new Set([
      ...this.toBeDeleted.addedOrChanged,
      ...this.renderables.removed,
      ...this.polylines.removed,
      ...this.lines.removed,
      ...this.paths.removed,
      ...this.vectorNetworks.removed,
      ...this.culleds.addedOrChanged,
    ]).forEach((entity) => {
      const camera = getSceneRoot(entity);

      // The gpu resources is not ready for the camera.
      if (!this.pendingRenderables.has(camera)) {
        this.pendingRenderables.set(camera, []);
      }
      this.pendingRenderables.get(camera).push({
        type: 'remove',
        entity,
      });
    });

    // Style changes can keep the same renderer constructor but change batch eligibility.
    const reassigned = new Set<Entity>([
      ...this.fillLayers.addedChangedOrRemoved,
      ...this.strokeLayers.addedChangedOrRemoved,
      ...this.fillTextures.addedChangedOrRemoved,
      ...this.strokes.addedChangedOrRemoved,
      ...this.opacities.addedChangedOrRemoved,
      ...this.sizeAttenuations.addedChangedOrRemoved,
      ...this.strokeAttenuations.addedChangedOrRemoved,
      ...this.dropShadows.addedChangedOrRemoved,
      ...this.innerShadows.addedChangedOrRemoved,
      ...this.wireframes.addedChangedOrRemoved,
      ...this.roughs.addedChangedOrRemoved,
      ...this.filters.addedChangedOrRemoved,
      ...this.nodeLayerBlendModes.addedChangedOrRemoved,
      ...this.clipModes.addedChangedOrRemoved,
    ]);
    const queue = (entity: Entity) => {
      if (entityMatchesRenderableQuery(entity)) {
        const camera = getSceneRoot(entity);
        if (!this.pendingRenderables.has(camera))
          this.pendingRenderables.set(camera, []);
        this.pendingRenderables.get(camera)!.push({ type: 'add', entity });
      }
      // Effect/clip ancestors can change eligibility of otherwise untouched children.
      if (entity.has(Parent))
        for (const child of entity.read(Parent).children) queue(child);
    };
    reassigned.forEach(queue);

    // Handle some special cases.
    [
      ...this.strokes.addedChangedOrRemoved,
      ...this.markers.addedChangedOrRemoved,
    ].forEach((entity) => {
      if (
        entity.has(Polyline) ||
        entity.has(Path) ||
        entity.has(Line) ||
        entity.has(Ellipse) ||
        entity.has(Rect) ||
        entity.has(Circle)
      ) {
        safeAddComponent(entity, GeometryDirty);
      }
      // 圆角矩形 / 椭圆 / 圆：实色描边与渐变、虚线等会改变 `SmoothPolyline` 是否参与，
      // 需重新走 BatchManager.add 以按 ctor 重建缓存（仅 MaterialDirty 不够）。
      if (
        entity.has(Renderable) &&
        !entity.has(Rough) &&
        (entity.has(Ellipse) || entity.has(Rect) || entity.has(Circle))
      ) {
        const camera = getSceneRoot(entity);
        if (!this.pendingRenderables.has(camera)) {
          this.pendingRenderables.set(camera, []);
        }
        this.pendingRenderables.get(camera)!.push({
          type: 'add',
          entity,
        });
      }
    });

    new Set([
      ...this.strokeLayers.addedChangedOrRemoved,
      ...this.rectsStrokeGradientBounds.addedChangedOrRemoved,
      ...this.ellipsesStrokeGradientBounds.addedChangedOrRemoved,
      ...this.circlesStrokeGradientBounds.addedChangedOrRemoved,
    ]).forEach((entity) => {
      if (
        entity.has(Renderable) &&
        !entity.has(Rough) &&
        (entity.has(Ellipse) || entity.has(Rect) || entity.has(Circle))
      ) {
        const camera = getSceneRoot(entity);
        if (!this.pendingRenderables.has(camera)) {
          this.pendingRenderables.set(camera, []);
        }
        this.pendingRenderables.get(camera)!.push({
          type: 'add',
          entity,
        });
        safeAddComponent(entity, MaterialDirty);
      }
      if (getFirstGradientStrokeLayerValue(entity) != null) {
        safeAddComponent(entity, GeometryDirty);
      }
    });

    this.filters.addedChangedOrRemoved.forEach((entity) => {
      if (entity.has(Text)) {
        safeAddComponent(entity, MaterialDirty);
      }
    });

    new Set([
      ...this.extrude3DChanged.addedOrChanged,
      ...this.extrude3DChanged.removed,
    ]).forEach((entity) => {
      if (!entity.has(Renderable)) {
        return;
      }
      const camera = getSceneRoot(entity);
      if (!this.pendingRenderables.has(camera)) {
        this.pendingRenderables.set(camera, []);
      }
      const pending = this.pendingRenderables.get(camera)!;
      pending.push({ type: 'remove', entity });
      if (!shouldSuppress2DShapeRender(entity)) {
        pending.push({ type: 'add', entity });
      }
    });

    const engineTimeNeedsContinuousRender = this.anyFilterUsesEngineTimePost();
    const fillTextureLiveNeedsContinuousRender =
      this.fillTextureLiveCurrent.current.length > 0;
    const mesh3dNeedsRender =
      this.meshes3DChanged.addedOrChanged.length > 0 ||
      this.cameras3DChanged.addedOrChanged.length > 0 ||
      this.extrude3DChanged.addedOrChanged.length > 0;

    this.canvases.current.forEach((canvas) => {
      if (
        this.rasterScreenshotRequests.addedChangedOrRemoved.includes(canvas) &&
        canvas.has(RasterScreenshotRequest)
      ) {
        const { cameras } = canvas.read(Canvas);
        const firstCamera = cameras[0];
        if (firstCamera) {
          void this.runRasterScreenshotExport(canvas, firstCamera);
        }
        return;
      }

      if (
        this.rasterAnimationExportRequests.addedChangedOrRemoved.includes(
          canvas,
        ) &&
        canvas.has(RasterAnimationExportRequest)
      ) {
        const r = canvas.read(RasterAnimationExportRequest);
        const snapshot = {
          download: r.download,
          format: r.format,
          durationSec: r.durationSec,
          fps: r.fps,
          grid: r.grid,
          nodes: r.nodes,
          scale: r.scale,
          timeStart: r.timeStart,
          rainWarmupSec: r.rainWarmupSec ?? 0,
          gifQuality: r.gifQuality,
        };
        safeRemoveComponent(canvas, RasterAnimationExportRequest);
        const { cameras } = canvas.read(Canvas);
        const firstCamera = cameras[0];
        if (firstCamera) {
          void this.runRasterAnimationExport(canvas, firstCamera, snapshot);
        }
        return;
      }
      let toRender =
        this.canvasSettings.addedOrChanged.includes(canvas) ||
        (canvas.read(Canvas).polylineLOD &&
          this.polylineInteractions.some(
            (q) => q.addedChangedOrRemoved.length > 0,
          )) ||
        this.grids.addedChangedOrRemoved.includes(canvas) ||
        this.themes.addedChangedOrRemoved.includes(canvas) ||
        this.dirtyMaterials.added.length > 0 ||
        engineTimeNeedsContinuousRender ||
        fillTextureLiveNeedsContinuousRender ||
        mesh3dNeedsRender ||
        (getMeshPipeline3D(canvas)?.has3DContent(canvas) ?? false);

      const { cameras } = canvas.read(Canvas);
      cameras.forEach((camera) => {
        if (this.cameras.addedOrChanged.includes(camera))
          this.updateSvgFillRasterZoom(camera);
        if (this.screenRedraw.has(camera)) toRender = true;
        if (!toRender && this.pendingRenderables.get(camera)) {
          const pendingRenderables = this.pendingRenderables.get(camera);
          toRender = !!pendingRenderables.length;
        }

        if (!toRender && this.cameras.addedOrChanged.includes(camera)) {
          toRender = true;
        }

        if (this.fillLayers.addedChangedOrRemoved.length > 0) {
          for (const entity of this.fillLayers.addedChangedOrRemoved) {
            if (entity.has(Renderable)) {
              safeAddComponent(entity, MaterialDirty);
            }
          }
        }

        if (
          !toRender &&
          (!!this.fillLayers.addedChangedOrRemoved.length ||
            !!this.strokeLayers.addedChangedOrRemoved.length ||
            !!this.fillTextures.addedChangedOrRemoved.length ||
            !!this.strokes.addedChangedOrRemoved.length ||
            !!this.opacities.addedChangedOrRemoved.length ||
            !!this.innerShadows.addedChangedOrRemoved.length ||
            !!this.dropShadows.addedChangedOrRemoved.length ||
            !!this.wireframes.addedChangedOrRemoved.length ||
            !!this.roughs.addedChangedOrRemoved.length ||
            !!this.fractionalIndexes.addedChangedOrRemoved.length ||
            !!this.textDecorations.addedChangedOrRemoved.length ||
            !!this.sizeAttenuations.addedChangedOrRemoved.length ||
            !!this.strokeAttenuations.addedChangedOrRemoved.length ||
            !!this.markers.addedChangedOrRemoved.length ||
            !!this.filters.addedChangedOrRemoved.length ||
            !!this.nodeLayerBlendModes.addedChangedOrRemoved.length ||
            !!this.clipModes.addedChangedOrRemoved.length)
        ) {
          toRender = true;
        }

        if (toRender) {
          this.renderCamera(canvas, camera, true);
        }
      });
    });
  }

  finalize() {
    this.renderers.forEach((renderer) => renderer.dispose());
    this.partialRasterRenderers.forEach((renderer) => renderer.dispose());
    this.renderers.clear();
    this.partialRasterRenderers.clear();
  }

  private updateUniform(
    canvas: Entity,
    camera: Entity,
    shouldRenderGrid: boolean,
    swapChain: SwapChain,
    viewOverride?: {
      projectionMatrix: Mat3;
      viewMatrix: Mat3;
      viewProjectionMatrixInv: Mat3;
      zoom: number;
    } | null,
  ): [Float32Array, Record<string, unknown>] {
    const { mode, colors } = canvas.read(Theme);
    const { checkboardStyle } = canvas.read(Grid);
    const computedCamera = camera.read(ComputedCamera);

    const { width, height } = swapChain.getCanvas();

    const backgroundColor = colors[mode].background;
    const gridColor = colors[mode].grid;

    const { r: br, g: bg, b: bb, opacity: bo } = parseColor(backgroundColor);
    const { r: gr, g: gg, b: gb, opacity: go } = parseColor(gridColor);

    const { projectionMatrix, viewMatrix, viewProjectionMatrixInv, zoom } =
      viewOverride ?? computedCamera;

    const u_ProjectionMatrix = projectionMatrix;
    const u_ViewMatrix = viewMatrix;
    const u_ViewProjectionInvMatrix = viewProjectionMatrixInv;
    const u_BackgroundColor = [br / 255, bg / 255, bb / 255, bo];
    const u_GridColor = [gr / 255, gg / 255, gb / 255, go];
    const u_ZoomScale = zoom;
    const u_CheckboardStyle = shouldRenderGrid
      ? [
          CheckboardStyle.NONE,
          CheckboardStyle.GRID,
          CheckboardStyle.DOTS,
        ].indexOf(checkboardStyle)
      : 0;
    const u_Viewport = [width, height];

    const buffer = new Float32Array([
      ...paddingMat3(u_ProjectionMatrix),
      ...paddingMat3(u_ViewMatrix),
      ...paddingMat3(u_ViewProjectionInvMatrix),
      ...u_BackgroundColor,
      ...u_GridColor,
      u_ZoomScale,
      u_CheckboardStyle,
      ...u_Viewport,
    ]);
    const legacyObject = {
      u_ProjectionMatrix: Mat3.toGLMat3(u_ProjectionMatrix),
      u_ViewMatrix: Mat3.toGLMat3(u_ViewMatrix),
      u_ViewProjectionInvMatrix: Mat3.toGLMat3(u_ViewProjectionInvMatrix),
      u_BackgroundColor,
      u_GridColor,
      u_ZoomScale,
      u_CheckboardStyle,
      u_Viewport,
    };
    return [buffer, legacyObject];
  }
}
