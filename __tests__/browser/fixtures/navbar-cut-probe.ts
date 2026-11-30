import type { TopNavbar } from '../../../packages/webcomponents/src/spectrum/top-navbar';
import type {} from './navbar-lifecycle';
interface CutProbe {
  pending: boolean;
  copies: string[];
  written: number;
  edits: string[];
  results: boolean[];
  queuedDetach: boolean;
  hold(): void;
  release(): Promise<void>;
  attach(): void;
}
declare global {
  interface Window {
    navbarCutProbe: CutProbe;
  }
}
export function installCutProbe() {
  let held = false,
    deliver: (() => void) | undefined;
  const write = navigator.clipboard.writeText.bind(navigator.clipboard);
  navigator.clipboard.writeText = function (text) {
    const wait = held;
    held = false;
    probe.copies.push(text);
    return write(text).then(() => {
      probe.written++;
      if (wait)
        return new Promise<void>((resolve) => {
          probe.pending = true;
          deliver = resolve;
        });
    });
  };
  const probe: CutProbe = {
    pending: false,
    copies: [],
    written: 0,
    edits: [],
    results: [],
    queuedDetach: false,
    hold() {
      held = true;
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
        const original = api.edit;
        api.edit = function (update, options) {
          const result = original.call(this, update, options);
          if (options?.capture !== 'NEVER') {
            probe.edits.push(index === 0 ? 'left' : 'right');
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
  window.navbarCutProbe = probe;
}
