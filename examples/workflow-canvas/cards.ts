import {
  appearances,
  nodeAccent,
  type Appearance,
  type CardTextures,
} from './appearance';
import { titles, type NodeKind } from './graph';
import { nodeIcons } from './icons';

const specs: [NodeKind, number, number][] = [
  ['prompt', 252, 242],
  ['reference', 252, 266],
  ['image', 280, 350],
  ['motion', 280, 350],
  ['grade', 280, 264],
  ['output', 294, 366],
];
const font = (size: number, weight = 400) =>
  `${weight} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
function rounded(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r = 9,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
// One local three-frame strip, decoded once before either palette is painted.
let film: HTMLImageElement;

export function paintLandscape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: NodeKind = 'motion',
) {
  const frame = kind === 'reference' ? 0 : kind === 'output' ? 2 : 1;
  const frameHeight = film.naturalHeight / 3;
  // Inset the crop to prevent sampling adjacent frames at the seams.
  const scale = Math.min((film.naturalWidth - 6) / w, (frameHeight - 6) / h);
  const sw = w * scale,
    sh = h * scale;
  ctx.save();
  rounded(ctx, x, y, w, h, 8);
  ctx.clip();
  ctx.drawImage(
    film,
    (film.naturalWidth - sw) / 2,
    (frame + 0.5) * frameHeight - sh / 2,
    sw,
    sh,
    x,
    y,
    w,
    h,
  );
  ctx.restore();
}

function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color = '#b4aabd',
  size = 12,
  weight = 400,
) {
  ctx.font = font(size, weight);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}
function pill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  w: number,
  color = '#bcb0ca',
) {
  rounded(ctx, x, y, w, 23, 5);
  ctx.fillStyle = '#80808012';
  ctx.fill();
  label(ctx, text, x + 9, y + 16, color, 13);
}
/** Six cached 2× PNG sources. Repeated cards share Blob URLs; GPU ownership belongs to the renderer. */
async function createPaletteTextures(
  appearance: Appearance,
  ownSource: (blob: Blob) => string,
): Promise<Record<NodeKind, string>> {
  const palette = appearances[appearance];
  return Object.fromEntries(
    await Promise.all(
      specs.map(async ([kind, width, height], index) => {
        const accent = nodeAccent(kind, appearance);
        const canvas = document.createElement('canvas');
        canvas.width = width * 2;
        canvas.height = height * 2;
        const ctx = canvas.getContext('2d')!;
        ctx.scale(2, 2);
        rounded(ctx, 1, 1, width - 2, height - 2, 11);
        ctx.fillStyle = palette.card;
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = accent;
        rounded(ctx, 15, 17, 25, 25, 6);
        ctx.globalAlpha = 0.12;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.translate(20, 22);
        ctx.scale(0.65, 0.65);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.8;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke(new Path2D(nodeIcons[kind]));
        ctx.restore();
        label(ctx, titles[kind], 49, 34, palette.text, 16, 600);
        label(
          ctx,
          String(index + 1).padStart(2, '0'),
          width - 35,
          33,
          palette.muted,
          12,
          500,
        );
        if (kind === 'prompt') {
          label(ctx, '荒野来信', 16, 89, palette.text, 22, 600);
          [
            '日落时分，一辆橙色老爷车',
            '驶过峡谷公路。低机位跟拍，',
            '让尘土在逆光里慢慢散开。',
          ].forEach((line, i) =>
            label(ctx, line, 16, 122 + i * 24, palette.muted, 15),
          );
          pill(ctx, 'Prompt', 16, height - 40, 71, accent);
          label(ctx, '35 mm', width - 67, height - 23, palette.muted, 13);
        } else if (kind === 'grade') {
          ['#233342', '#6f4843', '#ba5531', '#ee9549', '#ffdfad'].forEach(
            (color, i) => {
              ctx.fillStyle = color;
              rounded(ctx, 16 + i * 50, 62, 47, 78, 6);
              ctx.fill();
            },
          );
          label(ctx, 'Desert afterglow', 16, 171, palette.text, 17, 600);
          label(ctx, '色温', 16, 204, palette.muted, 14);
          label(ctx, '+24', 234, 204, accent, 14);
          rounded(ctx, 16, 221, width - 32, 5, 2);
          ctx.fillStyle = palette.soft;
          ctx.fill();
          rounded(ctx, 16, 221, 164, 5, 2);
          ctx.fillStyle = '#e69351';
          ctx.fill();
        } else {
          const previewH =
            kind === 'reference' ? 145 : kind === 'output' ? 220 : 202;
          paintLandscape(ctx, 12, 58, width - 24, previewH, kind);
          const base = 58 + previewH;
          if (kind === 'motion' || kind === 'output') {
            ctx.fillStyle = '#12131bc9';
            rounded(ctx, 22, base - 36, 69, 26, 6);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(32, base - 29);
            ctx.lineTo(41, base - 23);
            ctx.lineTo(32, base - 17);
            ctx.fillStyle = '#fff';
            ctx.fill();
            label(ctx, '00:08', 48, base - 18, '#fff', 13, 500);
          }
          if (kind === 'reference') {
            label(ctx, 'canyon.webp', 16, base + 36, palette.text, 15, 500);
            label(ctx, '参考图', width - 62, base + 36, palette.muted, 14);
          } else {
            label(
              ctx,
              kind === 'output'
                ? '荒野来信 · 终剪'
                : kind === 'image'
                ? '日落公路'
                : '跟车镜头',
              16,
              base + 31,
              palette.text,
              17,
              600,
            );
            label(
              ctx,
              kind === 'output'
                ? '4K  ·  24 fps'
                : kind === 'image'
                ? 'FLUX.1 pro'
                : 'Kling 2.1',
              16,
              base + 62,
              palette.muted,
              14,
            );
            label(ctx, '16:9', width - 50, base + 62, palette.muted, 14);
          }
        }
        // Reusable input/output ports share the card texture.
        for (const px of [
          ...(kind === 'prompt' || kind === 'reference' ? [] : [3]),
          ...(kind === 'output' ? [] : [width - 3]),
        ]) {
          ctx.beginPath();
          ctx.arc(px, 46, 3, 0, Math.PI * 2);
          ctx.fillStyle = palette.brand;
          ctx.fill();
        }
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((value) =>
            value
              ? resolve(value)
              : reject(new Error('Card texture encoding failed')),
          ),
        );
        return [kind, ownSource(blob)];
      }),
    ),
  ) as Record<NodeKind, string>;
}

/** Both fixed palettes are cached once. Only the active six sources are assigned to scene nodes. */
export async function createCardTextures(): Promise<CardTextures> {
  if (!film) {
    const { default: url } = await import('./road-trip.webp?url');
    film = new Image();
    film.src = url;
  }
  await film.decode();
  const owned = new Set<string>();
  let failed = false;
  const ownSource = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    // Other toBlob callbacks may finish after Promise.all has rejected.
    if (failed) URL.revokeObjectURL(url);
    else owned.add(url);
    return url;
  };
  try {
    const [light, dark] = await Promise.all([
      createPaletteTextures('light', ownSource),
      createPaletteTextures('dark', ownSource),
    ]);
    return { light, dark };
  } catch (error) {
    failed = true;
    owned.forEach((url) => URL.revokeObjectURL(url));
    owned.clear();
    throw error;
  }
}

/** Release only a complete palette set after its owner has stopped using it. */
export function releaseCardTextures(textures: CardTextures): void {
  Object.values(textures)
    .flatMap(Object.values)
    .forEach((url) => URL.revokeObjectURL(url));
}
