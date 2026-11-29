export type AuxiliaryPaintCondition = 'normal' | 'freeze';
export type AuxiliaryPaintSnapshot = {
  condition: AuxiliaryPaintCondition;
  disposed: boolean;
  targets: {
    id: string;
    width: number;
    height: number;
    restored: boolean;
    methods: Record<
      string,
      { observed: number; forwarded: number; blocked: number }
    >;
  }[];
};
declare global {
  interface Window {
    auxiliaryPaint?: {
      snapshot(): AuxiliaryPaintSnapshot;
      dispose(): AuxiliaryPaintSnapshot;
    };
  }
}

/** Benchmark-only, target-local paint interception; serializable by Playwright. */
export function installAuxiliaryPaint(condition: AuxiliaryPaintCondition) {
  if (condition !== 'normal' && condition !== 'freeze')
    throw new Error('Unknown auxiliary paint condition');
  if (Object.hasOwn(window, 'auxiliaryPaint'))
    throw new Error('Auxiliary paint already owned');
  const methods = ['clearRect', 'fillRect', 'strokeRect', 'stroke'] as const;
  const states: AuxiliaryPaintSnapshot['targets'] = [];
  const owners: {
    canvas: HTMLCanvasElement;
    state: (typeof states)[number];
  }[] = [];
  const records: {
    owner: CanvasRenderingContext2D;
    key: string;
    before?: PropertyDescriptor;
    wrapper: (...args: any[]) => any;
    state: (typeof states)[number];
  }[] = [];
  let active = true;
  let controller: Window['auxiliaryPaint'];
  const same = (a?: PropertyDescriptor, b?: PropertyDescriptor) =>
    !a || !b
      ? a === b
      : ['value', 'get', 'set', 'writable', 'enumerable', 'configurable'].every(
          (key) =>
            a[key as keyof PropertyDescriptor] ===
            b[key as keyof PropertyDescriptor],
        );
  const snapshot = (): AuxiliaryPaintSnapshot => {
    for (const { canvas, state } of owners) {
      state.width = canvas.width;
      state.height = canvas.height;
    }
    return {
      condition,
      disposed: !active,
      targets: states.map((s) => ({
        ...s,
        methods: Object.fromEntries(
          Object.entries(s.methods).map(([key, value]) => [key, { ...value }]),
        ),
      })),
    };
  };
  const dispose = () => {
    if (!active) return snapshot();
    snapshot();
    active = false;
    const errors: unknown[] = [];
    for (const r of [...records].reverse()) {
      try {
        if (
          Object.getOwnPropertyDescriptor(r.owner, r.key)?.value !== r.wrapper
        )
          throw new Error('Auxiliary paint ownership changed');
        if (r.before) Object.defineProperty(r.owner, r.key, r.before);
        else delete (r.owner as any)[r.key];
        if (!same(Object.getOwnPropertyDescriptor(r.owner, r.key), r.before))
          throw new Error('Auxiliary paint descriptor not restored');
      } catch (error) {
        errors.push(error);
      }
    }
    for (const state of states) state.restored = errors.length === 0;
    records.length = owners.length = 0;
    if (controller && window.auxiliaryPaint === controller)
      delete window.auxiliaryPaint;
    else if (controller)
      errors.push(new Error('Auxiliary global ownership changed'));
    if (errors.length)
      throw new AggregateError(errors, 'Auxiliary paint cleanup failed');
    return snapshot();
  };
  try {
    for (const id of ['minimap', 'sparkline']) {
      const canvas = document.getElementById(id);
      if (!(canvas instanceof HTMLCanvasElement))
        throw new Error('Missing auxiliary canvas');
      const context = canvas.getContext('2d');
      if (!context || canvas.width <= 0 || canvas.height <= 0)
        throw new Error('Unavailable auxiliary canvas');
      const state = {
        id,
        width: canvas.width,
        height: canvas.height,
        restored: false,
        methods: Object.fromEntries(
          methods.map((key) => [
            key,
            { observed: 0, forwarded: 0, blocked: 0 },
          ]),
        ),
      };
      states.push(state);
      owners.push({ canvas, state });
      for (const key of methods) {
        const before = Object.getOwnPropertyDescriptor(context, key);
        const original = context[key] as (...args: any[]) => any;
        const wrapper = function (
          this: CanvasRenderingContext2D,
          ...args: any[]
        ) {
          if (!active) return original.apply(this, args);
          const count = state.methods[key];
          count.observed++;
          if (condition === 'freeze') {
            count.blocked++;
            return;
          }
          count.forwarded++;
          return original.apply(this, args);
        };
        Object.defineProperty(context, key, {
          value: wrapper,
          writable: true,
          configurable: true,
          enumerable: before?.enumerable ?? false,
        });
        records.push({ owner: context, key, before, wrapper, state });
      }
    }
    controller = { snapshot, dispose };
    window.auxiliaryPaint = controller;
    return snapshot();
  } catch (error) {
    try {
      dispose();
    } catch (cleanup) {
      throw new AggregateError(
        [error, cleanup],
        'Auxiliary paint installation failed',
      );
    }
    throw error;
  }
}
