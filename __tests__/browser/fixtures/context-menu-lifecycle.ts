import './navbar-lifecycle';
import { ContextProvider } from '../../../packages/webcomponents/node_modules/@lit/context';
import type { Overlay } from '../../../packages/webcomponents/node_modules/@spectrum-web-components/overlay';
import { apiContext } from '../../../packages/webcomponents/src/context';
import type { ContextMenu } from '../../../packages/webcomponents/src/spectrum/context-menu';
import type { ExtendedAPI } from '../../../packages/webcomponents/src/API';
type Id = 'left' | 'right';
class MenuContext extends HTMLElement {
  provider = new ContextProvider(this, { context: apiContext });
  connectedCallback() {
    this.provider.hostConnected();
  }
}
customElements.define('menu-api-context', MenuContext);
const apis = {} as Record<Id, ExtendedAPI>;
const canvases = {} as Record<Id, HTMLCanvasElement>;
const menus = {} as Record<Id, ContextMenu>;
const detached = new Map<Id, { parent: Node; next: Node | null }>();
const contexts = new Map<Id, MenuContext>();
const created: Overlay[] = [];
let held = false,
  releaseOverlay: (() => void) | undefined;
async function observeOverlayFactory() {
  // Warm the real overlay registration, then observe its public constructor.
  // Importing a second package entry can create a different Vite module identity.
  harness.open();
  await customElements.whenDefined('sp-overlay');
  let overlay: Overlay | null = null;
  while (
    !(overlay =
      menus.left.shadowRoot!.querySelector<Overlay>('sp-overlay[open]'))
  ) {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  }
  overlay.dispose();
  while (overlay.isConnected)
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  const SDKOverlay = customElements.get('sp-overlay') as typeof Overlay;
  const open = SDKOverlay.open;
  SDKOverlay.open = async function (...args: Parameters<typeof open>) {
    const isMenu = args[1] && 'trigger' in args[1] && args[1].type === 'modal';
    const wait = held && isMenu;
    if (wait) held = false;
    const result = await Reflect.apply(open, this, args);
    if (result instanceof SDKOverlay && isMenu) {
      created.push(result);
      if (wait)
        await new Promise<void>((resolve) => {
          releaseOverlay = resolve;
        });
    }
    return result;
  } as typeof open;
}
let releaseText: (() => void) | undefined,
  releaseUpload: (() => void) | undefined;
let imageURL = '',
  imageFile: File;
const harness = {
  queuedDetach: false,
  edits: [] as Id[],
  results: [] as boolean[],
  pendingText: false,
  pendingUpload: false,
  images: [] as string[],
  async boot() {
    for (const [index, id] of (['left', 'right'] as const).entries()) {
      const host = document.querySelectorAll('ic-spectrum-canvas')[index];
      menus[id] = host.shadowRoot!.querySelector<ContextMenu>(
        'ic-spectrum-context-menu',
      )!;
      apis[id] = menus[id].api;
      canvases[id] = apis[id].getCanvasElement();
      const image = apis[id].createImageFromFile;
      apis[id].createImageFromFile = function (file, options) {
        const result = image.call(this, file, options);
        void result.then(
          () => harness.images.push('inserted'),
          (error: unknown) =>
            harness.images.push(
              error instanceof DOMException ? error.name : 'error',
            ),
        );
        return result;
      };
      const edit = apis[id].edit;
      apis[id].edit = function (update, options) {
        const result = edit.call(this, update, options);
        if (options?.capture !== 'NEVER') {
          harness.edits.push(id);
          void result.then(
            (value) => harness.results.push(value),
            () => {},
          );
          if (harness.queuedDetach) {
            harness.queuedDetach = false;
            void harness.detach('left');
          }
        }
        return result;
      };
      await window.navbarLifecycle.select(id);
    }
    await this.provide('left', 'left');
    await observeOverlayFactory();
  },
  async provide(id: Id, owner: Id) {
    const menu = menus[id];
    let context = contexts.get(id);
    if (!context) {
      context = new MenuContext();
      context.provider.setValue(apis[id]);
      menu.parentNode!.insertBefore(context, menu);
      context.append(menu);
      contexts.set(id, context);
      await menu.updateComplete;
    }
    context.provider.setValue(apis[owner]);
    const immediate = this.counts();
    await menu.updateComplete;
    if (menu.api !== apis[owner])
      throw new Error('Context menu API did not update');
    return immediate;
  },
  counts() {
    return {
      left: window.menuListenerProbe.counts(canvases.left),
      right: window.menuListenerProbe.counts(canvases.right),
    };
  },
  resources() {
    return {
      document: window.menuListenerProbe.counts(document),
      window: window.menuListenerProbe.counts(window),
      root: window.menuListenerProbe.counts(menus.left.shadowRoot!),
      overflow: document.body.style.overflow,
    };
  },
  async detach(id: Id, pendingUpdate = true) {
    const menu = menus[id];
    detached.set(id, { parent: menu.parentNode!, next: menu.nextSibling });
    menu.remove();
    if (pendingUpdate) {
      menu.requestUpdate();
      await menu.updateComplete;
    }
  },
  async reconnect(id: Id) {
    const { parent, next } = detached.get(id)!;
    parent.insertBefore(menus[id], next);
    detached.delete(id);
    await menus[id].updateComplete;
  },
  async destroy(id: Id) {
    apis[id].destroy();
    menus[id].requestUpdate();
    await menus[id].updateComplete;
  },
  clipboard(kind: 'cut' | 'paste' | 'copy', id: Id = 'left') {
    apis[id].getCanvasElement().focus();
    const data = new DataTransfer();
    if (kind === 'paste') data.setData('text/plain', 'Owned context paste');
    const event = new ClipboardEvent(kind, {
      clipboardData: data,
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    canvases[id].dispatchEvent(event);
    const written = data.getData('text/plain');
    data.clearData(); // Native clipboard data is protected once dispatch returns.
    return { prevented: event.defaultPrevented, written };
  },
  open(id: Id = 'left') {
    const rect = canvases[id].getBoundingClientRect();
    canvases[id].dispatchEvent(
      new MouseEvent('contextmenu', {
        clientX: rect.left + 200,
        clientY: rect.top + 150,
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  },
  holdOverlay() {
    held = true;
  },
  overlayState() {
    return {
      pending: !!releaseOverlay,
      overlays: created.map((o) => ({
        connected: o.isConnected,
        open: o.open,
        disabled: o.disabled,
      })),
    };
  },
  releaseOverlay() {
    const release = releaseOverlay;
    releaseOverlay = undefined;
    release?.();
  },
  close() {
    created.forEach((o) => {
      if (o.isConnected) o.dispose();
    });
  },
  drop(kind: 'text' | 'svg' | 'image' | 'url', hold = false) {
    const data = new DataTransfer();
    if (kind === 'url') {
      data.setData(
        'text/uri-list',
        new URL('/context-owned.png', location.href).href,
      );
      data.setData('text/plain', 'Owned URL fallback');
    } else if (kind === 'text')
      data.setData('text/plain', 'Owned context drop');
    else if (kind === 'svg') {
      const file = new File(
        [
          '<svg xmlns="http://www.w3.org/2000/svg"><rect width="12" height="8" fill="red"/></svg>',
        ],
        'owned.svg',
        { type: 'image/svg+xml' },
      );
      if (hold) {
        const text = file.text.bind(file);
        file.text = async () => {
          const value = await text();
          await new Promise<void>((resolve) => {
            this.pendingText = true;
            releaseText = resolve;
          });
          return value;
        };
      }
      data.items.add(file);
    } else data.items.add(imageFile);
    const rect = canvases.left.getBoundingClientRect();
    canvases.left.dispatchEvent(
      new DragEvent('drop', {
        dataTransfer: data,
        clientX: rect.left + 180,
        clientY: rect.top + 160,
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    data.items.clear();
  },
  async imageBytes() {
    return Array.from(new Uint8Array(await imageFile.arrayBuffer()));
  },
  async prepareImage(hold: boolean) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    canvas.getContext('2d')!.fillRect(0, 0, 2, 2);
    imageURL = canvas.toDataURL();
    imageFile = new File(
      [await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!)))],
      'owned.png',
      { type: 'image/png' },
    );
    apis.left.upload = async () => {
      if (hold) {
        hold = false;
        await new Promise<void>((resolve) => {
          this.pendingUpload = true;
          releaseUpload = resolve;
        });
      }
      return imageURL;
    };
  },
  async release() {
    this.releaseOverlay();
    const text = releaseText,
      upload = releaseUpload;
    releaseText = releaseUpload = undefined;
    this.pendingText = this.pendingUpload = false;
    text?.();
    upload?.();
    for (let i = 0; i < 20; i++) await Promise.resolve();
  },
  dispose() {
    this.close();
    window.navbarLifecycle.dispose();
    for (const id of detached.keys()) menus[id].remove();
  },
};
Object.assign(window, { contextMenuLifecycle: harness });
declare global {
  interface Window {
    contextMenuLifecycle: typeof harness;
  }
}
