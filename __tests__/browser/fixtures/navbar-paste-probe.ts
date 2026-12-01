import type { TopNavbar } from '../../../packages/webcomponents/src/spectrum/top-navbar';
import type {} from './navbar-lifecycle';
export type PasteKind = 'text' | 'nodes' | 'svg' | 'html' | 'image' | 'mermaid';
interface PasteProbe {
  denyReads: boolean;
  pendingRead: boolean;
  pendingImage: boolean;
  edits: string[];
  results: boolean[];
  styles: string[];
  queuedDetach: boolean;
  configure(nativeOS: boolean): void;
  source(kind: PasteKind): Promise<void>;
  holdRead(): void;
  holdImage(): void;
  release(): Promise<void>;
  attach(): void;
}
declare global {
  interface Window {
    navbarPasteProbe: PasteProbe;
  }
}
export function installPasteProbe() {
  const nativeRead = navigator.clipboard.read?.bind(navigator.clipboard);
  const nativeReadText = navigator.clipboard.readText?.bind(
    navigator.clipboard,
  );
  const nativeWrite = navigator.clipboard.write?.bind(navigator.clipboard);
  let nativeOS = false,
    source: Record<string, Blob> = {},
    imageURL = '';
  let heldRead = false,
    heldImage = false;
  let releaseRead: (() => void) | undefined,
    releaseImage: (() => void) | undefined;
  let readDone: Promise<void> = Promise.resolve();
  Object.defineProperty(navigator.clipboard, 'read', {
    configurable: true,
    value: async () => {
      if (probe.denyReads)
        throw new DOMException('test clipboard denied', 'NotAllowedError');
      const wait = heldRead;
      heldRead = false;
      const items = nativeOS
        ? await nativeRead!()
        : [new ClipboardItem(source)];
      let remaining = items.reduce(
        (n, item) =>
          n +
          item.types.filter((t) =>
            ['text/plain', 'text/html', 'image/png'].includes(t),
          ).length,
        0,
      );
      let done!: () => void;
      readDone = new Promise<void>((resolve) => {
        done = resolve;
      });
      if (!remaining) done();
      const consumed = () => {
        if (--remaining === 0) done();
      };
      // Observe genuine native data reads; neither bytes nor parser results change.
      items.forEach((item) => {
        const get = item.getType.bind(item);
        Object.defineProperty(item, 'getType', {
          configurable: true,
          value: async (type: string) => {
            const blob = await get(type);
            if (type === 'text/plain' || type === 'text/html') {
              const text = Blob.prototype.text.bind(blob);
              Object.defineProperty(blob, 'text', {
                configurable: true,
                value: async () => {
                  const result = await text();
                  consumed();
                  return result;
                },
              });
            } else if (type === 'image/png') consumed();
            return blob;
          },
        });
      });
      if (wait)
        await new Promise<void>((resolve) => {
          probe.pendingRead = true;
          releaseRead = resolve;
        });
      return items;
    },
  });
  Object.defineProperty(navigator.clipboard, 'readText', {
    configurable: true,
    value: async () => {
      if (probe.denyReads)
        throw new DOMException('test clipboard denied', 'NotAllowedError');
      return nativeReadText ? nativeReadText() : '';
    },
  });
  const probe: PasteProbe = {
    denyReads: false,
    pendingRead: false,
    pendingImage: false,
    edits: [],
    results: [],
    styles: [],
    queuedDetach: false,
    configure(value) {
      nativeOS = value;
    },
    async source(kind) {
      if (kind === 'image') {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 2;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#ff8400';
        ctx.fillRect(0, 0, 2, 2);
        imageURL = canvas.toDataURL();
        const png = await new Promise<Blob>((resolve) =>
          canvas.toBlob((blob) => resolve(blob!)),
        );
        source = { 'image/png': png };
      } else {
        const text =
          kind === 'nodes'
            ? JSON.stringify([
                { id: 'source-root', type: 'g', x: 10, y: 20, zIndex: 2 },
                {
                  id: 'source-child',
                  parentId: 'source-root',
                  type: 'rect',
                  x: 3,
                  y: 4,
                  width: 12,
                  height: 8,
                  zIndex: 3,
                  fills: [{ type: 'solid', value: 'red' }],
                },
              ])
            : kind === 'svg'
            ? '<svg xmlns="http://www.w3.org/2000/svg"><rect width="12" height="8" fill="red"/></svg>'
            : kind === 'html'
            ? '<p>Owned HTML paste</p>'
            : kind === 'mermaid'
            ? 'flowchart LR\nStart --> Finish'
            : 'Owned text paste';
        const type = kind === 'html' ? 'text/html' : 'text/plain';
        source = { [type]: new Blob([text], { type }) };
      }
      if (nativeOS) await nativeWrite!([new ClipboardItem(source)]);
    },
    holdRead() {
      heldRead = true;
    },
    holdImage() {
      heldImage = true;
    },
    async release() {
      const read = releaseRead,
        image = releaseImage;
      releaseRead = releaseImage = undefined;
      probe.pendingRead = probe.pendingImage = false;
      read?.();
      image?.();
      await readDone;
      for (let i = 0; i < 20; i++) await Promise.resolve();
    },
    attach() {
      document.querySelectorAll('ic-spectrum-canvas').forEach((host, index) => {
        const api = host.shadowRoot!.querySelector<TopNavbar>(
          'ic-spectrum-top-navbar',
        )!.api;
        const side = index === 0 ? 'left' : 'right';
        api.registerMermaidPasteStyler(() => probe.styles.push(side));
        // Host upload boundary: decoding/FileReader already finished and the
        // measuring bitmap was closed by the real image insertion API.
        api.upload = async () => {
          if (heldImage) {
            heldImage = false;
            await new Promise<void>((resolve) => {
              probe.pendingImage = true;
              releaseImage = resolve;
            });
          }
          return imageURL;
        };
        const edit = api.edit;
        api.edit = function (update, options) {
          const result = edit.call(this, update, options);
          if (options?.capture !== 'NEVER') {
            probe.edits.push(side);
            void result.then(
              (value) => probe.results.push(value),
              () => {},
            );
            if (probe.queuedDetach) {
              probe.queuedDetach = false;
              void window.navbarLifecycle.detach('left');
            }
          }
          return result;
        };
      });
    },
  };
  window.navbarPasteProbe = probe;
}
