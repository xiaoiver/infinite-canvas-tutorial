import type { TopNavbar } from '../../../packages/webcomponents/src/spectrum/top-navbar';
import type {} from './navbar-lifecycle';
interface ImportProbe {
  pending: boolean;
  calls: string[];
  results: boolean[];
  queuedDetach: boolean;
  hold(): void;
  release(): Promise<void>;
  attach(): void;
}
declare global {
  interface Window {
    navbarImportProbe: ImportProbe;
  }
}
export function installImportProbe() {
  // Exercise the application's supported native input fallback in both engines.
  Reflect.deleteProperty(window, 'showOpenFilePicker');
  let hold = false,
    deliver: (() => void) | undefined;
  const text = FileReader.prototype.readAsText;
  FileReader.prototype.readAsText = function (file, encoding) {
    if (hold) {
      hold = false;
      const callback = this.onload;
      this.onload = (event) => {
        probe.pending = true;
        deliver = () => callback?.call(this, event);
      };
    }
    return text.call(this, file, encoding);
  };
  const buffer = File.prototype.arrayBuffer;
  File.prototype.arrayBuffer = function () {
    const result = buffer.call(this);
    if (!hold) return result;
    hold = false;
    return result.then(
      (bytes) =>
        new Promise<ArrayBuffer>((resolve) => {
          probe.pending = true;
          deliver = () => resolve(bytes);
        }),
    );
  };
  const probe: ImportProbe = {
    pending: false,
    calls: [],
    results: [],
    queuedDetach: false,
    hold() {
      hold = true;
    },
    async release() {
      const callback = deliver;
      deliver = undefined;
      probe.pending = false;
      callback?.();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    },
    attach() {
      document.querySelectorAll('ic-spectrum-canvas').forEach((host, index) => {
        const api = host.shadowRoot!.querySelector<TopNavbar>(
          'ic-spectrum-top-navbar',
        )!.api;
        const original = api.importIcDocument;
        api.importIcDocument = function (doc, options) {
          probe.calls.push(index === 0 ? 'left' : 'right');
          const result = original.call(this, doc, options);
          void result.then(
            (value) => {
              probe.results.push(value);
            },
            () => {},
          );
          if (probe.queuedDetach) {
            probe.queuedDetach = false;
            void window.navbarLifecycle.detach('left');
          }
          return result;
        };
      });
    },
  };
  window.navbarImportProbe = probe;
}
