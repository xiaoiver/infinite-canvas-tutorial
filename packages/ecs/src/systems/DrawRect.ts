import { readActivePen } from '../api-system-state';
import { System } from '@lastolivegames/becsy';
import { v4 as uuidv4 } from 'uuid';
import {
  Camera,
  Canvas,
  Children,
  Circle,
  ComputedBounds,
  ComputedCamera,
  Cursor,
  Ellipse,
  FillLayers,
  Flex,
  GlobalTransform,
  Highlighted,
  Input,
  InputPoint,
  Opacity,
  Parent,
  Path,
  Pen,
  Polyline,
  Rect,
  Renderable,
  Selected,
  Stroke,
  StrokeAttenuation,
  Transform,
  Transformable,
  UI,
  UIType,
  Visibility,
  ZIndex,
  ComputedCameraControl,
  Name,
  SizeAttenuation,
  Marker,
} from '../components';
import { API } from '../API';
import {
  distanceBetweenPoints,
  isBrowser,
  regularPolygonInRect,
  regularPolygonPathInRect,
  snapToGrid,
} from '../utils';
import type {
  EllipseSerializedNode,
  FillAttributes,
  IconFontSerializedNode,
  PathSerializedNode,
  PolylineSerializedNode,
  RectSerializedNode,
  RoughAttributes,
  RoughEllipseSerializedNode,
  RoughPolylineSerializedNode,
  RoughRectSerializedNode,
  StrokeAttributes,
} from '../types/serialized-node';
import { DRAW_RECT_Z_INDEX } from '../context';
import { DOMAdapter, TRANSFORMER_ANCHOR_STROKE_COLOR } from '..';

const PEN_TO_TYPE = {
  [Pen.DRAW_RECT]: 'rect',
  [Pen.DRAW_TRIANGLE]: 'path',
  [Pen.DRAW_PENTAGON]: 'path',
  [Pen.DRAW_HEXAGON]: 'path',
  [Pen.DRAW_ELLIPSE]: 'ellipse',
  [Pen.DRAW_LINE]: 'polyline',
  [Pen.DRAW_ARROW]: 'polyline',
  [Pen.DRAW_ROUGH_RECT]: 'rough-rect',
  [Pen.DRAW_ROUGH_ELLIPSE]: 'rough-ellipse',
  [Pen.DRAW_ROUGH_LINE]: 'rough-polyline',
  [Pen.DRAW_ICONFONT]: 'iconfont',
} as const;

interface DrawRectSelection {
  activePen?: Pen;
  pointerDownViewportX: number;
  pointerDownViewportY: number;
  pointerDownCanvasX: number;
  pointerDownCanvasY: number;
  rectBrush: RectSerializedNode;
  triangleBrush: PathSerializedNode;
  pentagonBrush: PathSerializedNode;
  hexagonBrush: PathSerializedNode;
  ellipseBrush: EllipseSerializedNode;
  lineBrush: PolylineSerializedNode;
  arrowBrush: PolylineSerializedNode;
  roughRectBrush: RoughRectSerializedNode;
  roughEllipseBrush: RoughEllipseSerializedNode;
  roughLineBrush: RoughPolylineSerializedNode;
  iconFontBrush: RectSerializedNode;
  label: HTMLDivElement;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Draw a rectangle, ellipse, line with dragging.
 */
export class DrawRect extends System {
  private readonly cameras = this.query((q) => q.current.with(Camera).read);

  private selections = new Map<number, DrawRectSelection>();

  constructor() {
    super();
    this.query(
      (q) =>
        q
          .using(ComputedBounds, ComputedCamera, ComputedCameraControl)
          .read.update.and.using(
            Canvas,
            GlobalTransform,
            InputPoint,
            Input,
            Cursor,
            Camera,
            UI,
            Selected,
            Highlighted,
            Transform,
            Parent,
            Children,
            Renderable,
            FillLayers,
            Flex,
            Opacity,
            Stroke,
            Rect,
            Circle,
            Ellipse,
            Path,
            Polyline,
            Visibility,
            ZIndex,
            StrokeAttenuation,
            SizeAttenuation,
            Transformable,
            Name,
            Marker,
          ).write,
    );
  }

  execute() {
    this.cameras.current.forEach((camera) => {
      if (!camera.has(Camera)) {
        return;
      }

      const { canvas } = camera.read(Camera);
      if (!canvas) {
        return;
      }

      const { inputPoints, api } = canvas.read(Canvas);
      const appState = api.getAppState();
      const pen = appState.penbarSelected;
      const defaultDrawParams: Record<
        | Pen.DRAW_RECT
        | Pen.DRAW_TRIANGLE
        | Pen.DRAW_PENTAGON
        | Pen.DRAW_HEXAGON
        | Pen.DRAW_ELLIPSE
        | Pen.DRAW_LINE
        | Pen.DRAW_ROUGH_RECT
        | Pen.DRAW_ROUGH_ELLIPSE
        | Pen.DRAW_ROUGH_LINE
        | Pen.DRAW_ICONFONT,
        Partial<RoughAttributes & StrokeAttributes & FillAttributes>
      > = {
        [Pen.DRAW_RECT]: appState.penbarDrawRect,
        [Pen.DRAW_TRIANGLE]: appState.penbarDrawTriangle,
        [Pen.DRAW_PENTAGON]: appState.penbarDrawPentagon,
        [Pen.DRAW_HEXAGON]: appState.penbarDrawHexagon,
        [Pen.DRAW_ELLIPSE]: appState.penbarDrawEllipse,
        [Pen.DRAW_LINE]: appState.penbarDrawLine,
        [Pen.DRAW_ROUGH_RECT]: appState.penbarDrawRoughRect,
        [Pen.DRAW_ROUGH_ELLIPSE]: appState.penbarDrawRoughEllipse,
        [Pen.DRAW_ROUGH_LINE]: appState.penbarDrawRoughLine,
        [Pen.DRAW_ICONFONT]: appState.penbarDrawIconfont,
      };

      const previousSelection = this.selections.get(camera.__id);
      if (
        previousSelection?.activePen !== undefined &&
        previousSelection.activePen !== pen
      ) {
        this.hideBrush(api, previousSelection);
      }

      if (pen === Pen.DRAW_ARROW) {
        return;
      }

      if (
        pen !== Pen.DRAW_RECT &&
        pen !== Pen.DRAW_TRIANGLE &&
        pen !== Pen.DRAW_PENTAGON &&
        pen !== Pen.DRAW_HEXAGON &&
        pen !== Pen.DRAW_ELLIPSE &&
        pen !== Pen.DRAW_LINE &&
        pen !== Pen.DRAW_ROUGH_RECT &&
        pen !== Pen.DRAW_ROUGH_ELLIPSE &&
        pen !== Pen.DRAW_ROUGH_LINE &&
        pen !== Pen.DRAW_ICONFONT
      ) {
        return;
      }

      const input = canvas.write(Input);
      const cursor = canvas.write(Cursor);

      cursor.value = 'crosshair';

      let selection = this.selections.get(camera.__id);
      if (!selection) {
        selection = {
          activePen: undefined,
          pointerDownViewportX: 0,
          pointerDownViewportY: 0,
          pointerDownCanvasX: 0,
          pointerDownCanvasY: 0,
          rectBrush: undefined,
          triangleBrush: undefined,
          pentagonBrush: undefined,
          hexagonBrush: undefined,
          ellipseBrush: undefined,
          lineBrush: undefined,
          arrowBrush: undefined,
          roughRectBrush: undefined,
          roughEllipseBrush: undefined,
          roughLineBrush: undefined,
          iconFontBrush: undefined,
          label: DOMAdapter.get().getDocument().createElement('div'),
          x: 0,
          y: 0,
          width: 0,
          height: 0,
        };
        this.selections.set(camera.__id, selection);

        if (isBrowser) {
          const { label } = selection;
          initLabel(label);
          api.getSvgLayer().appendChild(selection.label);
        }
      }

      if (input.key === 'Escape' || input.pointerCancelled) {
        this.hideBrush(api, selection);
        return;
      }

      if (input.pointerDownTrigger) {
        selection.activePen = pen;
        [selection.pointerDownViewportX, selection.pointerDownViewportY] =
          input.pointerDownViewport;
        const origin = api.viewport2Canvas({
          x: selection.pointerDownViewportX,
          y: selection.pointerDownViewportY,
        });
        selection.pointerDownCanvasX = origin.x;
        selection.pointerDownCanvasY = origin.y;
      }

      if (selection.activePen !== pen) {
        return;
      }

      // Dragging
      inputPoints.forEach((point) => {
        const inputPoint = point.write(InputPoint);
        const {
          prevPoint: [prevX, prevY],
        } = inputPoint;
        const [x, y] = input.pointerViewport;

        // Prev and current point are the same, do nothing
        if (prevX === x && prevY === y) {
          return;
        }

        const isSquare = input.shiftKey || pen === Pen.DRAW_ICONFONT;
        api.runAtNextTick(() => {
          this.handleBrushing(
            api,
            pen,
            x,
            y,
            defaultDrawParams[pen === Pen.DRAW_ICONFONT ? Pen.DRAW_RECT : pen],
            isSquare,
          );
        });
      });

      if (input.pointerUpTrigger) {
        const [releaseX, releaseY] = input.pointerViewport;
        const isSquare = input.shiftKey || pen === Pen.DRAW_ICONFONT;
        api.runAtNextTick(() => {
          if (
            selection.activePen !== pen ||
            readActivePen(api) !== pen
          ) {
            return;
          }
          // The move and release can arrive in the same frame. Resolve the final
          // geometry after all queued preview updates, using the release point.
          this.handleBrushing(
            api,
            pen,
            releaseX,
            releaseY,
            defaultDrawParams[pen === Pen.DRAW_ICONFONT ? Pen.DRAW_RECT : pen],
            isSquare,
          );
          const { x, y, width, height } = selection;
          const brush = this.getBrush(selection, pen);
          this.hideBrush(api, selection);

          // A click never created a preview brush.
          if (!brush || (width === 0 && height === 0)) {
            return;
          }

          const maxZIndex = api
            .getNodes()
            .reduce((max, node) => Math.max(max, node.zIndex ?? 0), 0);
          const node:
            | RectSerializedNode
            | PathSerializedNode
            | EllipseSerializedNode
            | PolylineSerializedNode
            | RoughEllipseSerializedNode
            | RoughRectSerializedNode
            | RoughPolylineSerializedNode
            | IconFontSerializedNode = Object.assign(
            {
              id: uuidv4(),
              type: PEN_TO_TYPE[pen],
              version: 0,
              zIndex: maxZIndex + 1,
            },
            defaultDrawParams[pen],
            pen === Pen.DRAW_LINE || pen === Pen.DRAW_ROUGH_LINE
              ? {
                  points: `${x},${y} ${x + width},${y + height}`,
                }
              : pen === Pen.DRAW_TRIANGLE ||
                pen === Pen.DRAW_PENTAGON ||
                pen === Pen.DRAW_HEXAGON
              ? (() => {
                  const sides =
                    pen === Pen.DRAW_TRIANGLE
                      ? 3
                      : pen === Pen.DRAW_PENTAGON
                      ? 5
                      : 6;
                  // Normalize the polygon geometry so its bounding box starts
                  // at the local origin and x/y/width/height describe that box.
                  // Otherwise the very first Transformer resize is incorrect.
                  const polygon = regularPolygonInRect(sides, width, height);
                  return polygon
                    ? {
                        x: x + polygon.offsetX,
                        y: y + polygon.offsetY,
                        width: polygon.width,
                        height: polygon.height,
                        d: polygon.d,
                      }
                    : {
                        x,
                        y,
                        width,
                        height,
                        d: regularPolygonPathInRect(sides, width, height),
                      };
                })()
              : pen === Pen.DRAW_ICONFONT
              ? {
                  x,
                  y,
                  width,
                  height,
                  lockAspectRatio: true,
                }
              : {
                  x,
                  y,
                  width,
                  height,
                },
          );
          api.setAppState({
            penbarSelected: Pen.SELECT,
          });

          api.updateNode(node);
          api.selectNodes([node]);
          api.record();

          if (isBrowser) {
            // FIXME: Use the correct event name
            // @ts-ignore
            api.element.dispatchEvent(
              new CustomEvent('ic-rect-drawn', {
                detail: {
                  node,
                },
              }),
            );
          }
        });
      }
    });
  }

  finalize(): void {
    this.selections.forEach((selection) => {
      selection.label.remove();
    });
    this.selections.clear();
  }

  private handleBrushing(
    api: API,
    pen: Pen,
    viewportX: number,
    viewportY: number,
    defaultDrawParams: Partial<
      RoughAttributes & StrokeAttributes & FillAttributes
    >,
    isSquare = false,
  ) {
    const camera = api.getCamera();
    const selection = this.selections.get(camera.__id);

    const {
      pointerDownViewportX,
      pointerDownViewportY,
      pointerDownCanvasX,
      pointerDownCanvasY,
    } = selection;

    // Use a threshold to avoid showing the selection brush when the pointer is moved a little.
    const shouldShowSelectionBrush =
      distanceBetweenPoints(
        viewportX,
        viewportY,
        pointerDownViewportX,
        pointerDownViewportY,
      ) > 10;

    if (shouldShowSelectionBrush) {
      let brush =
        pen === Pen.DRAW_RECT
          ? selection.rectBrush
          : pen === Pen.DRAW_TRIANGLE
          ? selection.triangleBrush
          : pen === Pen.DRAW_PENTAGON
          ? selection.pentagonBrush
          : pen === Pen.DRAW_HEXAGON
          ? selection.hexagonBrush
          : pen === Pen.DRAW_ROUGH_RECT
          ? selection.roughRectBrush
          : pen === Pen.DRAW_ELLIPSE
          ? selection.ellipseBrush
          : pen === Pen.DRAW_LINE
          ? selection.lineBrush
          : pen === Pen.DRAW_ROUGH_ELLIPSE
          ? selection.roughEllipseBrush
          : pen === Pen.DRAW_ROUGH_LINE
          ? selection.roughLineBrush
          : pen === Pen.DRAW_ICONFONT
          ? selection.iconFontBrush
          : selection.arrowBrush;
      if (!brush) {
        // @ts-expect-error
        brush = Object.assign(
          {
            id: uuidv4(),
            type: PEN_TO_TYPE[pen === Pen.DRAW_ICONFONT ? Pen.DRAW_RECT : pen],
            visibility: 'hidden',
            zIndex: DRAW_RECT_Z_INDEX,
            strokeAttenuation: true,
          },
          pen === Pen.DRAW_LINE || pen === Pen.DRAW_ROUGH_LINE
            ? {
                points: '0,0 0,0',
              }
            : pen === Pen.DRAW_TRIANGLE ||
              pen === Pen.DRAW_PENTAGON ||
              pen === Pen.DRAW_HEXAGON
            ? {
                x: 0,
                y: 0,
                width: 0,
                height: 0,
                d: '',
              }
            : {
                x: 0,
                y: 0,
                width: 0,
                height: 0,
              },
        );
        api.updateNode(brush, undefined, false);
        if (pen === Pen.DRAW_RECT) {
          selection.rectBrush = brush as RectSerializedNode;
        } else if (pen === Pen.DRAW_ROUGH_RECT) {
          selection.roughRectBrush = brush as RoughRectSerializedNode;
        } else if (pen === Pen.DRAW_TRIANGLE) {
          selection.triangleBrush = brush as PathSerializedNode;
        } else if (pen === Pen.DRAW_PENTAGON) {
          selection.pentagonBrush = brush as PathSerializedNode;
        } else if (pen === Pen.DRAW_HEXAGON) {
          selection.hexagonBrush = brush as PathSerializedNode;
        } else if (pen === Pen.DRAW_ELLIPSE) {
          selection.ellipseBrush = brush as EllipseSerializedNode;
        } else if (pen === Pen.DRAW_LINE) {
          selection.lineBrush = brush as PolylineSerializedNode;
        } else if (pen === Pen.DRAW_ROUGH_ELLIPSE) {
          selection.roughEllipseBrush = brush as RoughEllipseSerializedNode;
        } else if (pen === Pen.DRAW_ROUGH_LINE) {
          selection.roughLineBrush = brush as RoughPolylineSerializedNode;
        } else if (pen === Pen.DRAW_ICONFONT) {
          selection.iconFontBrush = brush as RectSerializedNode;
        } else {
          selection.arrowBrush = brush as PolylineSerializedNode;
        }
        api.getEntity(brush).add(UI, { type: UIType.BRUSH });
      }

      let { x: cx, y: cy } = api.viewport2Canvas({
        x: viewportX,
        y: viewportY,
      });
      let x = pointerDownCanvasX;
      let y = pointerDownCanvasY;

      const { snapToPixelGridEnabled, snapToPixelGridSize } = api.getAppState();
      if (snapToPixelGridEnabled) {
        x = snapToGrid(x, snapToPixelGridSize);
        y = snapToGrid(y, snapToPixelGridSize);
        cx = snapToGrid(cx, snapToPixelGridSize);
        cy = snapToGrid(cy, snapToPixelGridSize);
      }

      let width = cx - x;
      let height = cy - y;

      const isLine = pen === Pen.DRAW_LINE || pen === Pen.DRAW_ROUGH_LINE;
      const isPolygon =
        pen === Pen.DRAW_TRIANGLE ||
        pen === Pen.DRAW_PENTAGON ||
        pen === Pen.DRAW_HEXAGON;
      const isIconFont = pen === Pen.DRAW_ICONFONT;

      if (!isLine) {
        if (isSquare || isIconFont) {
          if (Math.abs(width) > Math.abs(height)) {
            width = Math.sign(width) * Math.abs(height);
          } else {
            height = Math.sign(height) * Math.abs(width);
          }
        }
        // when width or height is negative, change the x or y to the opposite side
        if (width < 0) {
          x += width;
          width = -width;
        }
        if (height < 0) {
          y += height;
          height = -height;
        }
      }

      api.updateNode(
        brush,
        pen === Pen.DRAW_LINE || pen === Pen.DRAW_ROUGH_LINE
          ? {
              ...defaultDrawParams,
              visibility: 'visible',
              points: `${x},${y} ${cx},${cy}`,
            }
          : isPolygon
          ? {
              ...defaultDrawParams,
              visibility: 'visible',
              x,
              y,
              width,
              height,
              d: regularPolygonPathInRect(
                pen === Pen.DRAW_TRIANGLE
                  ? 3
                  : pen === Pen.DRAW_PENTAGON
                  ? 5
                  : 6,
                width,
                height,
              ),
            }
          : {
              ...defaultDrawParams,
              visibility: 'visible',
              x,
              y,
              width,
              height,
            },
        false,
      );

      const { label } = selection;

      showLabel(label, api, { x, y, width, height, rotate: isLine });

      // Update the selection state
      selection.x = x;
      selection.y = y;
      selection.width = width;
      selection.height = height;
    }
  }

  private hideBrush(api: API, selection: DrawRectSelection) {
    const brush =
      selection.activePen === undefined
        ? undefined
        : this.getBrush(selection, selection.activePen);
    if (brush) {
      api.updateNode(brush, { visibility: 'hidden' }, false);
    }
    hideLabel(selection.label);
    selection.activePen = undefined;
    selection.x = 0;
    selection.y = 0;
    selection.width = 0;
    selection.height = 0;
  }

  private getBrush(selection: DrawRectSelection, pen: Pen) {
    const {
      rectBrush,
      triangleBrush,
      pentagonBrush,
      hexagonBrush,
      roughRectBrush,
      roughEllipseBrush,
      ellipseBrush,
      lineBrush,
      roughLineBrush,
      arrowBrush,
      iconFontBrush,
    } = selection;
    const brush =
      pen === Pen.DRAW_RECT
        ? rectBrush
        : pen === Pen.DRAW_TRIANGLE
        ? triangleBrush
        : pen === Pen.DRAW_PENTAGON
        ? pentagonBrush
        : pen === Pen.DRAW_HEXAGON
        ? hexagonBrush
        : pen === Pen.DRAW_ROUGH_RECT
        ? roughRectBrush
        : pen === Pen.DRAW_ROUGH_ELLIPSE
        ? roughEllipseBrush
        : pen === Pen.DRAW_ELLIPSE
        ? ellipseBrush
        : pen === Pen.DRAW_LINE
        ? lineBrush
        : pen === Pen.DRAW_ROUGH_LINE
        ? roughLineBrush
        : pen === Pen.DRAW_ICONFONT
        ? iconFontBrush
        : arrowBrush;
    return brush;
  }
}

export function initLabel(
  label: HTMLDivElement,
  style: Partial<CSSStyleDeclaration> = {},
) {
  if (isBrowser) {
    label.style.position = 'absolute';
    label.style.top = '0';
    label.style.left = '0';
    label.style.display = 'flex';
    label.style.alignItems = 'center';
    label.style.justifyContent = 'center';
    label.style.padding = '4px';
    label.style.borderRadius = '4px';
    label.style.backgroundColor = TRANSFORMER_ANCHOR_STROKE_COLOR;
    label.style.color = 'white';
    label.style.visibility = 'hidden';
    Object.assign(label.style, style);
  }
}

export function hideLabel(label: HTMLDivElement) {
  if (isBrowser) {
    label.style.visibility = 'hidden';
  }
}

export function showLabel(
  label: HTMLDivElement,
  api: API,
  {
    x,
    y,
    width,
    height,
    rotate,
    rotation,
    scaleX = 1,
    scaleY = 1,
  }: {
    x: number;
    y: number;
    width: number;
    height: number;
    rotate?: boolean;
    rotation?: number;
    scaleX?: number;
    scaleY?: number;
  },
) {
  if (isBrowser) {
    if (api.getAppState().penbarDrawSizeLabelVisible) {
      label.style.visibility = 'visible';
    }

    // Existing reflections and parent/node scale live on the pointer-down OBB.
    width *= scaleX;
    height *= scaleY;
    label.innerText = `${Math.round(Math.abs(width))} × ${Math.round(
      Math.abs(height),
    )}`;

    if (rotate) {
      const start = api.canvas2Viewport({ x, y });
      const end = api.canvas2Viewport({ x: x + width, y: y + height });
      const { x: viewportX2, y: viewportY2 } = api.canvas2Viewport({
        x: x + width / 2,
        y: y + height / 2,
      });
      label.style.top = `${viewportY2}px`;
      label.style.left = `${viewportX2}px`;
      const rad = Math.atan2(end.y - start.y, end.x - start.x);
      let deg = rad * (180 / Math.PI);
      if (deg >= 90 && deg <= 180) {
        deg = deg - 180;
      } else if (deg <= -90 && deg >= -180) {
        deg = deg + 180;
      }
      // Rotate the label to the direction of the line
      label.style.transformOrigin = '50% 50%';
      label.style.transform = `translate(-50%, -50%) rotate(${deg}deg)`;
    } else {
      // Resize keeps signed dimensions across a flip. Normalize the local bounds
      // before assigning outward normals; the old bottom edge may now be on top.
      const minX = Math.min(0, width);
      const maxX = Math.max(0, width);
      const minY = Math.min(0, height);
      const maxY = Math.max(0, height);
      const cos = Math.cos(rotation ?? 0);
      const sin = Math.sin(rotation ?? 0);
      const project = (lx: number, ly: number) =>
        api.canvas2Viewport({
          x: x + lx * cos - ly * sin,
          y: y + lx * sin + ly * cos,
        });
      const origin = project(0, 0);
      const axisX = project(1, 0);
      const axisY = project(0, 1);
      const edges = [
        { mx: width / 2, my: maxY, nx: 0, ny: 1 },
        { mx: width / 2, my: minY, nx: 0, ny: -1 },
        { mx: maxX, my: height / 2, nx: 1, ny: 0 },
        { mx: minX, my: height / 2, nx: -1, ny: 0 },
      ];
      let best = edges[0];
      let normalX = 0;
      let normalY = -Infinity;
      for (const edge of edges) {
        // Compare normals in viewport space, including camera rotation/zoom.
        const nx =
          edge.nx * (axisX.x - origin.x) + edge.ny * (axisY.x - origin.x);
        const ny =
          edge.nx * (axisX.y - origin.y) + edge.ny * (axisY.y - origin.y);
        const length = Math.hypot(nx, ny);
        if (length > 0 && ny / length > normalY) {
          normalX = nx / length;
          normalY = ny / length;
          best = edge;
        }
      }
      const midpoint = project(best.mx, best.my);
      label.style.top = `${midpoint.y}px`;
      label.style.left = `${midpoint.x}px`;
      const deg = Math.atan2(-normalX, normalY) * (180 / Math.PI);
      // Rotate the local centering and gap about the edge anchor. A screen-Y
      // offset or the default center origin can put label corners inside the OBB.
      label.style.transformOrigin = '0 0';
      label.style.transform = `rotate(${deg}deg) translate(-50%, 8px)`;
    }
  }
}

/**
 * 在包围盒左上角（画布坐标 (x,y) 对应 OBB 锚点，略作内边距）显示 {@link Name} 文本，样式与 {@link initLabel} 一致。
 */
export function showNameLabel(
  label: HTMLDivElement,
  api: API,
  {
    x,
    y,
    text,
    viewportYOffset = 0,
  }: { x: number; y: number; text: string; viewportYOffset?: number },
) {
  if (isBrowser) {
    if (!api.getAppState().penbarNameLabelVisible) {
      label.style.visibility = 'hidden';
      return;
    }
    label.style.visibility = 'visible';
    label.style.pointerEvents = 'none';
    label.innerText = text;
    const { x: viewportX, y: viewportY } = api.canvas2Viewport({ x, y });
    label.style.top = `${viewportY + viewportYOffset}px`;
    label.style.left = `${viewportX}px`;
    label.style.transform = 'translate(4px, 4px)';
  }
}
