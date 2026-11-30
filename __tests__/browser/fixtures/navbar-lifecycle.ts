import { createElement as h, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CanvasProvider,
  InfiniteCanvas,
  createCanvasRuntime,
} from '@infinite-canvas-tutorial/react';
import { Pen } from '@infinite-canvas-tutorial/ecs';
import type { ExtendedAPI } from '@infinite-canvas-tutorial/webcomponents';
import { ContextProvider } from '../../../packages/webcomponents/node_modules/@lit/context';
import { apiContext } from '../../../packages/webcomponents/src/context';
import type { TopNavbar } from '../../../packages/webcomponents/src/spectrum/top-navbar';

class NavbarContext extends HTMLElement {
  provider = new ContextProvider(this, { context: apiContext });
  connectedCallback() {
    this.provider.hostConnected();
  }
}
customElements.define('navbar-api-context', NavbarContext);
const contexts = new Map<Id, NavbarContext>();

type Id = 'left' | 'right';
const apis = {} as Record<Id, ExtendedAPI>;
const elements = {} as Record<Id, HTMLElement>;
const listeners = new Map<
  EventTarget,
  Set<EventListenerOrEventListenerObject>
>();
const add = EventTarget.prototype.addEventListener;
const remove = EventTarget.prototype.removeEventListener;
// Observe native host subscriptions without replacing input. React delegates
// keydown twice per host; the navbar contributes one additional listener.
EventTarget.prototype.addEventListener = function (type, listener, options) {
  if (
    type === 'keydown' &&
    listener &&
    this instanceof HTMLElement &&
    this.localName === 'ic-spectrum-canvas'
  ) {
    const set = listeners.get(this) ?? new Set();
    set.add(listener);
    listeners.set(this, set);
  }
  return add.call(this, type, listener, options);
} as typeof add;
EventTarget.prototype.removeEventListener = function (type, listener, options) {
  if (type === 'keydown' && listener) listeners.get(this)?.delete(listener);
  return remove.call(this, type, listener, options);
} as typeof remove;
const runtime = createCanvasRuntime({ appOptions: { maxEntities: 16384 } });
const root = createRoot(document.querySelector('#root')!);
root.render(
  h(
    Fragment,
    null,
    ...(['left', 'right'] as const).map((id) =>
      h(CanvasProvider, {
        key: id,
        children: h(InfiniteCanvas, {
          runtime,
          initialAppState: { topbarVisible: true, penbarVisible: false },
          initialNodes: [
            {
              id,
              type: 'rect',
              zIndex: 0,
              x: 20,
              y: 20,
              width: 100,
              height: 80,
              fills: [{ type: 'solid', value: '#ff8400' }],
            },
          ],
          style: { width: 400, height: 300, display: 'block' },
          onAPIChange: (api) => {
            if (api) {
              apis[id] = api;
              elements[id] = api.element;
            }
          },
          onError: (error) => {
            throw error;
          },
        }),
      }),
    ),
  ),
);
const detached = new Map<
  Id,
  { navbar: TopNavbar; parent: Node; next: Node | null }
>();
function navbar(id: Id) {
  const bar =
    detached.get(id)?.navbar ??
    elements[id]?.shadowRoot?.querySelector<TopNavbar>(
      'ic-spectrum-top-navbar',
    );
  if (!bar) throw new Error('Navbar is not ready');
  return bar;
}
let disposed = false;
const harness = {
  state: () => ({
    ready: !!apis.left && !!apis.right,
    listeners: {
      left: listeners.get(elements.left)?.size ?? 0,
      right: listeners.get(elements.right)?.size ?? 0,
    },
    widths: {
      left: apis.left?.getNodeById('left')?.width,
      right: apis.right?.getNodeById('right')?.width,
    },
  }),
  async figDocument(bytes: number[]) {
    const { parseFigFileToSerializedNodes } = await import(
      '@infinite-canvas-tutorial/figma'
    );
    return parseFigFileToSerializedNodes(new Uint8Array(bytes), {
      source: 'https://www.figma.com',
    });
  },
  async joinFigModule() {
    await import('@infinite-canvas-tutorial/figma');
  },
  document(id: Id) {
    return apis[id].exportIcDocument(window.location.origin);
  },
  history(id: Id) {
    return apis[id].getHistoryState();
  },
  async settle(id: Id) {
    await apis[id].edit(() => {}, { capture: 'NEVER' });
  },
  async select(id: Id) {
    await apis[id].edit(
      (editor) => editor.setAppState({ penbarSelected: Pen.SELECT }),
      { capture: 'NEVER' },
    );
    await apis[id].edit(
      (editor) => editor.selectNodes([editor.getNodeById(id)!]),
      { capture: 'NEVER' },
    );
  },
  async edit(id: Id, width: number) {
    await apis[id].edit((editor) =>
      editor.updateNode(editor.getNodeById(id)!, { width }),
    );
  },
  async detach(id: Id, pendingUpdate = false) {
    const bar = navbar(id);
    detached.set(id, {
      navbar: bar,
      parent: bar.parentNode!,
      next: bar.nextSibling,
    });
    bar.remove();
    if (pendingUpdate) {
      bar.requestUpdate();
      await bar.updateComplete;
    }
  },
  async reconnect(id: Id) {
    const { navbar: bar, parent, next } = detached.get(id)!;
    parent.insertBefore(bar, next);
    detached.delete(id);
    await bar.updateComplete;
  },
  async provide(id: Id, owner: Id) {
    const bar = navbar(id);
    let context = contexts.get(id);
    if (!context) {
      context = new NavbarContext();
      context.provider.setValue(apis[id]);
      bar.parentNode!.insertBefore(context, bar);
      context.append(bar);
      contexts.set(id, context);
      await bar.updateComplete;
    }
    context.provider.setValue(apis[owner]);
    const immediate = {
      left: listeners.get(elements.left)?.size ?? 0,
      right: listeners.get(elements.right)?.size ?? 0,
    };
    await bar.updateComplete;
    if (bar.api !== apis[owner]) throw new Error('API context did not update');
    return immediate;
  },
  focus(id: Id) {
    apis[id].getCanvasElement().focus();
    return document.activeElement === elements[id];
  },
  async destroy(id: Id) {
    apis[id].destroy();
    navbar(id).requestUpdate();
    await navbar(id).updateComplete;
  },
  dispose() {
    if (disposed) return;
    disposed = true;
    root.unmount();
    for (const { navbar } of detached.values()) navbar.remove();
  },
};
Object.assign(window, { navbarLifecycle: harness });
declare global {
  interface Window {
    navbarLifecycle: typeof harness;
  }
}
