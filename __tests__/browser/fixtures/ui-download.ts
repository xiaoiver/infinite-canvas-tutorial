import { createElement as h, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CanvasProvider,
  InfiniteCanvas,
  createCanvasRuntime,
} from '@infinite-canvas-tutorial/react';
import type { ExtendedAPI } from '@infinite-canvas-tutorial/webcomponents';
import { DocumentControls } from '../../../packages/site/docs/components/react/document-controls';

const owned = new Set<string>(),
  active = new Set<string>();
let created = 0,
  revoked = 0,
  faults = 0;
const create = URL.createObjectURL.bind(URL),
  revoke = URL.revokeObjectURL.bind(URL);
URL.createObjectURL = (blob) => {
  const url = create(blob);
  if (blob instanceof Blob && blob.type === 'application/json') {
    owned.add(url);
    active.add(url);
    created++;
  }
  return url;
};
URL.revokeObjectURL = (url) => {
  if (owned.has(url)) {
    active.delete(url);
    revoked++;
  }
  revoke(url);
};
let api: ExtendedAPI | null = null;
const runtime = createCanvasRuntime({ appOptions: { maxEntities: 16384 } });
const root = createRoot(document.querySelector('#root')!);
root.render(
  h(CanvasProvider, {
    children: h(
      Fragment,
      null,
      h(InfiniteCanvas, {
        runtime,
        initialAppState: { topbarVisible: true, penbarVisible: false },
        initialNodes: [
          {
            id: 'ui-shape',
            type: 'rect',
            zIndex: 0,
            x: 20,
            y: 20,
            width: 120,
            height: 80,
            fills: [{ type: 'solid', value: '#ff8400' }],
          },
        ],
        style: { width: 400, height: 300, display: 'block' },
        onAPIChange: (next) => {
          api = next;
        },
        onError: (error) => {
          throw error;
        },
      }),
      h(DocumentControls, {
        storageKey: 'ui-download-test',
        filename: 'exact-export.ic',
      }),
    ),
  }),
);
const harness = {
  state: () => ({
    active: active.size,
    created,
    revoked,
    anchors: document.querySelectorAll('a[download]').length,
    faults,
  }),
  async expected(format: 'ic' | 'figma') {
    if (!api) throw new Error('Canvas API is not ready');
    if (format === 'ic') return JSON.stringify(api.exportIcDocument(), null, 2);
    const { serializedNodesToFigmaScene } = await import(
      '@infinite-canvas-tutorial/figma'
    );
    const doc = api.exportIcDocument(window.location.origin);
    return JSON.stringify(
      serializedNodesToFigmaScene(doc.elements, doc.source),
      null,
      2,
    );
  },
  scene: () => api?.getNodes(),
  fail(mode: 'factory' | 'href' | 'click') {
    if (mode === 'factory') {
      const original = document.createElement;
      document.createElement = function (
        name: string,
        options?: ElementCreationOptions,
      ) {
        if (name === 'a') {
          document.createElement = original;
          faults++;
          throw new Error('injected anchor factory failure');
        }
        return original.call(document, name, options);
      } as typeof document.createElement;
    } else if (mode === 'href') {
      const descriptor = Object.getOwnPropertyDescriptor(
        HTMLAnchorElement.prototype,
        'href',
      )!;
      Object.defineProperty(HTMLAnchorElement.prototype, 'href', {
        ...descriptor,
        set() {
          Object.defineProperty(
            HTMLAnchorElement.prototype,
            'href',
            descriptor,
          );
          faults++;
          throw new Error('injected anchor href failure');
        },
      });
    } else {
      const descriptor = Object.getOwnPropertyDescriptor(
        HTMLAnchorElement.prototype,
        'click',
      );
      Object.defineProperty(HTMLAnchorElement.prototype, 'click', {
        configurable: true,
        value() {
          if (descriptor)
            Object.defineProperty(
              HTMLAnchorElement.prototype,
              'click',
              descriptor,
            );
          else
            delete (HTMLAnchorElement.prototype as Partial<HTMLAnchorElement>)
              .click;
          faults++;
          throw new Error('injected anchor activation failure');
        },
      });
    }
  },
  dispose: () => {
    root.unmount();
  },
};
Object.assign(window, { uiDownload: harness });
declare global {
  interface Window {
    uiDownload: typeof harness;
  }
}
