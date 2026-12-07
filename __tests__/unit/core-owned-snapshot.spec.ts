import { createCanvas } from 'canvas';
import {
  Circle,
  Group,
  serializeNode,
  serializeNodeSnapshot,
  DOMAdapter,
  deepClone,
} from '../../packages/core/src';
import { OwnedSnapshotShadow } from '../helpers/owned-snapshot-shadow';
import { Snapshot } from '../../packages/core/src/history/store';
import {
  getDefaultAppState,
  type AppState,
} from '../../packages/core/src/Canvas';
import type { OrderedSerializedNode } from '../../packages/core/src/history/elements-change';
import { ownedSnapshotContract } from '../helpers/owned-snapshot-contract';

describe('Core owned snapshot shadow', () => {
  ownedSnapshotContract<number, OrderedSerializedNode, AppState, Snapshot>(
    {
      empty: () => Snapshot.empty(),
      compare: (s, nodes, state) => s.maybeClone(nodes, state),
      admits: (key, n) =>
        Object.hasOwn(n, 'uid') &&
        n.uid === key &&
        Object.hasOwn(n, 'versionNonce') &&
        Number.isFinite(n.versionNonce),
    },
    {
      keys: [1, 2, 3],
      node: (uid): OrderedSerializedNode =>
        ({
          uid,
          type: 'rect',
          version: 1,
          versionNonce: 1,
          attributes: { x: 10, y: 20, width: 40, height: 30, fill: 'red' },
        } as OrderedSerializedNode),
      mutate: (n, value) => {
        n.attributes.fill = value;
      },
      value: (n) => n.attributes.fill as string,
      state: () => ({ ...getDefaultAppState(), zoom: 2 }),
      unversionedChanges: false,
    },
  );
});

it('does not qualify real Core serialization as a nonce-certified document producer', () => {
  const circle = new Circle({ cx: 10, cy: 20, r: 5, fill: 'red' });
  const first = serializeNode(circle) as OrderedSerializedNode;
  expect(first).not.toHaveProperty('versionNonce');
  const shadow = new OwnedSnapshotShadow<
    number,
    OrderedSerializedNode,
    AppState,
    Snapshot
  >(
    {
      empty: () => Snapshot.empty(),
      compare: (previous, nodes, state) => previous.maybeClone(nodes, state),
      admits: (key, n) =>
        Object.hasOwn(n, 'uid') &&
        n.uid === key &&
        Object.hasOwn(n, 'versionNonce') &&
        Number.isFinite(n.versionNonce),
    },
    new Map([[first.uid, first]]),
  );
  try {
    expect(shadow.commit().reason).toBe('unsupported-source');
    circle.cx = 80;
    const next = serializeNode(circle) as OrderedSerializedNode;
    expect(next.attributes.cx).toBe(80);
    shadow.set(next.uid, next);
    // Existing history-helper eligibility is distinct from the live Shape model.
    expect(shadow.commit()).toMatchObject({
      mode: 'full-scan',
      changedIds: [],
    });
    expect(shadow.inspect().elements.get(first.uid).attributes.cx).toBe(10);
    expect(circle.cx).toBe(80);
  } finally {
    shadow.dispose();
  }
});

it('owns nested Core serialization clones without freezing or mutating live Shapes', () => {
  const root = new Group(),
    circle = new Circle({ cx: 10, cy: 20, r: 5, fill: 'red' });
  root.appendChild(circle);
  const source = serializeNode(root);
  const copy = deepClone(source);
  copy.children[0].attributes.cx = 99;
  copy.children[0].attributes.transform.position.x = 77;
  expect(source.children[0].attributes.cx).toBe(10);
  expect(source.children[0].attributes.transform.position.x).toBe(0);
  expect(circle.cx).toBe(10);
  expect(circle.position.x).toBe(0);
  circle.cx = 35;
  expect(serializeNode(root).children[0].attributes.cx).toBe(35);
  expect(source.children[0].attributes.cx).toBe(10);
  expect(copy.children[0].attributes.cx).toBe(99);
});

it('keeps real Shape getter dispatch visible during serialization without inventing history ownership', () => {
  const circle = new Circle({ cx: 10, cy: 20, r: 5, fill: 'red' });
  let reads = 0;
  Object.defineProperty(circle, 'r', {
    configurable: true,
    get() {
      reads++;
      return 12;
    },
  });
  try {
    const serialized = serializeNode(circle);
    expect(reads).toBeGreaterThan(0);
    expect(serialized.attributes.r).toBe(12);
    expect(serialized).not.toHaveProperty('versionNonce');
    expect(Object.isFrozen(circle)).toBe(false);
  } finally {
    Reflect.deleteProperty(circle, 'r');
  }
  expect(circle.r).toBe(5);
});

it('preserves a real Shape getter exception and permits serialization after restoration', () => {
  const circle = new Circle({ r: 5, fill: 'red' });
  const failure = new Error('shape read failed');
  Object.defineProperty(circle, 'r', {
    configurable: true,
    get() {
      throw failure;
    },
  });
  try {
    let caught: unknown;
    try {
      serializeNode(circle);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(failure);
  } finally {
    Reflect.deleteProperty(circle, 'r');
  }
  expect(serializeNode(circle).attributes.r).toBe(5);
});

it('returns a detached serialization graph with stable IDs, exact values and no manufactured nonce', () => {
  const root = new Group();
  const pattern = {
    image: 'data:image/png;base64,AA==',
    repetition: 'repeat' as const,
  };
  const circle = new Circle({ cx: 10.125, cy: 20, r: 5, fill: pattern });
  root.appendChild(circle);
  const ordinary = serializeNode(root);
  const view = serializeNodeSnapshot(root);
  expect(view).toEqual(ordinary);
  expect(view.uid).toBe(root.uid);
  expect(view.children[0]).not.toHaveProperty('versionNonce');
  expect(view.children[0].attributes.fill).not.toBe(pattern);
  (view.children[0].attributes.fill as typeof pattern).image = 'other';
  view.children[0].attributes.transform.position.x = 99;
  expect(pattern.image).toBe('data:image/png;base64,AA==');
  expect(circle.position.x).toBe(0);
  circle.cx = 30.25;
  expect(view.children[0].attributes.cx).toBe(10.125);
  expect(serializeNodeSnapshot(root).children[0].attributes.cx).toBe(30.25);
});
it('keeps non-serializable shapes absent and retains structured-clone scalar semantics', () => {
  expect(
    serializeNodeSnapshot(new Circle({ serializable: false })),
  ).toBeUndefined();
  const circle = new Circle({ cx: NaN, r: 5 });
  expect(Number.isNaN(serializeNodeSnapshot(circle).attributes.cx)).toBe(true);
});
it('propagates serialization getter errors before returning any view', () => {
  const circle = new Circle({ r: 5 });
  const failure = new Error('view getter');
  Object.defineProperty(circle, 'r', {
    configurable: true,
    get() {
      throw failure;
    },
  });
  let caught: unknown;
  try {
    serializeNodeSnapshot(circle);
  } catch (error) {
    caught = error;
  } finally {
    Reflect.deleteProperty(circle, 'r');
  }
  expect(caught).toBe(failure);
  expect(serializeNodeSnapshot(circle).attributes.r).toBe(5);
});
it('serializes a real bitmap pattern without replacing its live image, including repeated reads', () => {
  const previous = DOMAdapter.get();
  const image = createCanvas(2, 2);
  image.getContext('2d').fillRect(0, 0, 2, 2);
  const pattern = {
    image: image as unknown as HTMLCanvasElement,
    repetition: 'repeat' as const,
  };
  const circle = new Circle({ r: 5, fill: pattern });
  Object.freeze(pattern);
  DOMAdapter.set({
    ...previous,
    createCanvas: (w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement,
  });
  try {
    const ordinary = serializeNode(circle);
    expect(pattern.image).toBe(image);
    expect(pattern).not.toHaveProperty('width');
    const view = serializeNodeSnapshot(circle);
    expect(view).toEqual(ordinary);
    const encoded = view.attributes.fill as unknown as {
      image: string;
      width: number;
      height: number;
    };
    expect(encoded.image).toBe(image.toDataURL());
    expect(encoded).toMatchObject({ width: 2, height: 2 });
    expect(pattern.image).toBe(image);
    expect(pattern).not.toHaveProperty('width');
    expect(
      (serializeNode(circle).attributes.fill as unknown as { image: string })
        .image,
    ).toBe(encoded.image);
    expect(pattern.image).toBe(image);
  } finally {
    DOMAdapter.set(previous);
  }
});
it('keeps bitmap pattern data untouched when image serialization fails', () => {
  const previous = DOMAdapter.get();
  const image = createCanvas(2, 2);
  const pattern = {
    image: image as unknown as HTMLCanvasElement,
    repetition: 'repeat' as const,
  };
  const circle = new Circle({ r: 5, fill: pattern });
  const failure = new Error('encode failed');
  DOMAdapter.set({
    ...previous,
    createCanvas: () => {
      throw failure;
    },
  });
  let caught: unknown;
  try {
    serializeNode(circle);
  } catch (error) {
    caught = error;
  } finally {
    DOMAdapter.set(previous);
  }
  expect(caught).toBe(failure);
  expect(pattern.image).toBe(image);
  expect(pattern).not.toHaveProperty('width');
  expect(pattern).not.toHaveProperty('height');
});

it('rejects uncloneable serialized paint data without normalizing or retaining a view', () => {
  const pattern = { image: 'data:image/png;base64,AA==', custom: () => {} };
  const circle = new Circle({ r: 5, fill: pattern });
  expect(() => serializeNodeSnapshot(circle)).toThrow();
  expect((circle.fill as typeof pattern).custom).toBe(pattern.custom);
  expect(pattern.image).toBe('data:image/png;base64,AA==');
});

it('captures a retained live Shape transform changed outside the declared shape while keeping earlier serialized views detached', () => {
  const root = new Group(),
    first = new Circle({ cx: 10, cy: 20, r: 5, fill: 'red' }),
    other = new Circle({ cx: 30, cy: 40, r: 8, fill: 'blue' });
  root.appendChild(first);
  root.appendChild(other);
  const retained = other.position;
  const previous = serializeNodeSnapshot(root);
  first.cx = 75;
  const intermediate = serializeNodeSnapshot(root);
  retained.x = 90;
  const next = serializeNodeSnapshot(root);
  expect(previous.children[0].attributes.cx).toBe(10);
  expect(intermediate.children[0].attributes.cx).toBe(75);
  expect(next.children[0]).toEqual(intermediate.children[0]);
  expect(previous.children[1].attributes.transform.position.x).toBe(0);
  expect(intermediate.children[1].attributes.transform.position.x).toBe(0);
  expect(next.children[1].attributes.transform.position.x).toBe(90);
  expect(other.position).toBe(retained);
  for (const view of [previous, intermediate, next]) {
    expect(view.children.map((node) => node.uid)).toEqual([
      first.uid,
      other.uid,
    ]);
    expect(view.children[0]).not.toHaveProperty('versionNonce');
    expect(view.children[1]).not.toHaveProperty('versionNonce');
  }
});

it('preserves real serialization getter dispatch when it writes another Shape, without treating a detached view as source ownership', () => {
  const root = new Group(),
    first = new Circle({ r: 5, fill: 'red' }),
    other = new Circle({ cy: 20, r: 8, fill: 'blue' });
  root.appendChild(first);
  root.appendChild(other);
  const previous = serializeNodeSnapshot(root);
  let reads = 0;
  Object.defineProperty(first, 'r', {
    configurable: true,
    get() {
      reads++;
      other.cy = 90;
      return 12;
    },
  });
  try {
    const next = serializeNodeSnapshot(root);
    expect(reads).toBeGreaterThan(0);
    expect(next.children[0].attributes.r).toBe(12);
    expect(next.children[1].attributes.cy).toBe(90);
    expect(other.cy).toBe(90);
    expect(previous.children[0].attributes.r).toBe(5);
    expect(previous.children[1].attributes.cy).toBe(20);
    expect(Object.isFrozen(first)).toBe(false);
    expect(next.children[0]).not.toHaveProperty('versionNonce');
  } finally {
    Reflect.deleteProperty(first, 'r');
  }
  expect(first.r).toBe(5);
  expect(serializeNodeSnapshot(root).children[1].attributes.cy).toBe(90);
});

it('preserves nested serialization from a real getter and detaches both completed views', () => {
  const root = new Group(),
    first = new Circle({ r: 5, fill: 'red' }),
    other = new Circle({ cy: 20, r: 8, fill: 'blue' });
  root.appendChild(first);
  root.appendChild(other);
  let captured = false,
    readingNested = false;
  let nested: ReturnType<typeof serializeNodeSnapshot>;
  Object.defineProperty(first, 'r', {
    configurable: true,
    get() {
      if (readingNested) return 5;
      if (!captured) {
        captured = true;
        other.cy = 90;
        readingNested = true;
        try {
          nested = serializeNodeSnapshot(root);
        } finally {
          readingNested = false;
        }
      }
      return 12;
    },
  });
  try {
    const outer = serializeNodeSnapshot(root);
    expect(nested!.children[0].attributes.r).toBe(5);
    expect(outer.children[0].attributes.r).toBe(12);
    expect(nested!.children[1].attributes.cy).toBe(90);
    expect(outer.children[1].attributes.cy).toBe(90);
    nested!.children[1].attributes.transform.position.x = 123;
    expect(outer.children[1].attributes.transform.position.x).toBe(0);
    expect(other.position.x).toBe(0);
    expect(outer.children[0]).not.toHaveProperty('versionNonce');
  } finally {
    Reflect.deleteProperty(first, 'r');
  }
  expect(first.r).toBe(5);
});

it('keeps a completed nested view and partial Shape writes when an outer getter throws', () => {
  const root = new Group(),
    first = new Circle({ r: 5, fill: 'red' }),
    other = new Circle({ cy: 20, r: 8, fill: 'blue' });
  root.appendChild(first);
  root.appendChild(other);
  const failure = new Error('outer serialization failed');
  let armed = true;
  let nested: ReturnType<typeof serializeNodeSnapshot>;
  Object.defineProperty(first, 'r', {
    configurable: true,
    get() {
      if (!armed) return 5;
      armed = false;
      nested = serializeNodeSnapshot(root);
      other.cy = 90;
      throw failure;
    },
  });
  try {
    let caught: unknown;
    try {
      serializeNodeSnapshot(root);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(failure);
    expect(nested!.children[1].attributes.cy).toBe(20);
    expect(other.cy).toBe(90);
  } finally {
    Reflect.deleteProperty(first, 'r');
  }
  expect(serializeNodeSnapshot(root).children[1].attributes.cy).toBe(90);
  expect(nested!.children[1].attributes.cy).toBe(20);
});

it('uses current real Shape setters during successive writes and keeps previous views detached', () => {
  const root = new Group(),
    first = new Circle({ r: 5 }),
    other = new Circle({ r: 8 });
  root.appendChild(first);
  root.appendChild(other);
  const previous = serializeNodeSnapshot(root);
  const radius = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(Circle.prototype),
    'r',
  )!;
  const calls: string[] = [];
  Object.defineProperty(first, 'r', {
    configurable: true,
    get() {
      return radius.get!.call(this);
    },
    set(value: number) {
      calls.push('first');
      radius.set!.call(this, value);
      Object.defineProperty(other, 'r', {
        configurable: true,
        get() {
          return radius.get!.call(this);
        },
        set(next: number) {
          calls.push('replacement');
          radius.set!.call(this, next + 1);
        },
      });
    },
  });
  try {
    [first, other].forEach((shape) => {
      shape.r = 12;
    });
    const next = serializeNodeSnapshot(root);
    expect(calls).toEqual(['first', 'replacement']);
    expect(next.children.map((node) => node.attributes.r)).toEqual([12, 13]);
    expect(previous.children.map((node) => node.attributes.r)).toEqual([5, 8]);
    next.children[0].attributes.transform.position.x = 123;
    expect(first.position.x).toBe(0);
  } finally {
    Reflect.deleteProperty(first, 'r');
    Reflect.deleteProperty(other, 'r');
  }
  expect([first.r, other.r]).toEqual([12, 13]);
});

it('retains completed real Shape writes and original setter errors without applying later writes', () => {
  const root = new Group(),
    first = new Circle({ r: 5 }),
    other = new Circle({ cy: 20, r: 8 });
  root.appendChild(first);
  root.appendChild(other);
  const previous = serializeNodeSnapshot(root);
  const radius = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(Circle.prototype),
    'r',
  )!;
  const failure = new Error('original Shape setter error');
  Object.defineProperty(first, 'r', {
    configurable: true,
    get() {
      return radius.get!.call(this);
    },
    set(value: number) {
      radius.set!.call(this, value);
      other.cy = 90;
      throw failure;
    },
  });
  try {
    let caught: unknown;
    try {
      [first, other].forEach((shape) => {
        shape.r = 12;
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(failure);
    const partial = serializeNodeSnapshot(root);
    expect(partial.children.map((node) => node.attributes.r)).toEqual([12, 8]);
    expect(partial.children[1].attributes.cy).toBe(90);
    expect(previous.children.map((node) => node.attributes.r)).toEqual([5, 8]);
    expect(previous.children[1].attributes.cy).toBe(20);
  } finally {
    Reflect.deleteProperty(first, 'r');
  }
  first.r = 15;
  expect(serializeNodeSnapshot(root).children[0].attributes.r).toBe(15);
});

it.each([false, true])(
  'preserves bitmap encoding reentry and source paint when the outer handoff throws=%s',
  (shouldThrow) => {
    const previousAdapter = DOMAdapter.get(),
      image = createCanvas(2, 2);
    image.getContext('2d').fillRect(0, 0, 2, 2);
    const pattern = Object.freeze({
      image: image as unknown as HTMLCanvasElement,
      repetition: 'repeat' as const,
    });
    const root = new Group(),
      first = new Circle({ r: 5, fill: pattern }),
      other = new Circle({ r: 8, fill: 'red' });
    root.appendChild(first);
    root.appendChild(other);
    DOMAdapter.set({
      ...previousAdapter,
      createCanvas: (w, h) =>
        createCanvas(w, h) as unknown as HTMLCanvasElement,
    });
    try {
      const previous = serializeNodeSnapshot(root),
        failure = new Error('original outer bitmap handoff error');
      let entered = false;
      let inner: ReturnType<typeof serializeNodeSnapshot>;
      DOMAdapter.set({
        ...previousAdapter,
        createCanvas: (w, h) => {
          if (!entered) {
            entered = true;
            other.fill = 'green';
            inner = serializeNodeSnapshot(root);
            other.fill = 'blue';
            if (shouldThrow) throw failure;
          }
          return createCanvas(w, h) as unknown as HTMLCanvasElement;
        },
      });
      if (shouldThrow) {
        let caught: unknown;
        try {
          serializeNodeSnapshot(root);
        } catch (error) {
          caught = error;
        }
        expect(caught).toBe(failure);
      } else {
        const outer = serializeNodeSnapshot(root);
        expect(outer.children[1].attributes.fill).toBe('blue');
        expect(
          (outer.children[0].attributes.fill as unknown as { image: string })
            .image,
        ).toBe(image.toDataURL());
      }
      expect(previous.children[1].attributes.fill).toBe('red');
      expect(inner!.children[1].attributes.fill).toBe('green');
      expect(other.fill).toBe('blue');
      expect(pattern.image).toBe(image);
      expect(pattern).not.toHaveProperty('width');
      expect(pattern).not.toHaveProperty('height');
      expect(first.fill).toBe(pattern);
      DOMAdapter.set({
        ...previousAdapter,
        createCanvas: (w, h) =>
          createCanvas(w, h) as unknown as HTMLCanvasElement,
      });
      expect(serializeNodeSnapshot(root).children[1].attributes.fill).toBe(
        'blue',
      );
      expect(inner!.children[1].attributes.fill).toBe('green');
    } finally {
      DOMAdapter.set(previousAdapter);
    }
  },
);

it.each([false, true])(
  'keeps independent Shape roots isolated during a paint read that throws=%s',
  (shouldThrow) => {
    const root = new Group(),
      first = new Circle({ r: 5, fill: 'red' });
    const peerRoot = new Group(),
      peer = new Circle({ r: 8, fill: 'blue' });
    root.appendChild(first);
    peerRoot.appendChild(peer);
    const before = serializeNodeSnapshot(root),
      beforePeer = serializeNodeSnapshot(peerRoot);
    const failure = new Error('original outer paint read');
    let entered = false;
    let inner: ReturnType<typeof serializeNodeSnapshot>;
    Object.defineProperty(first, 'fill', {
      configurable: true,
      get() {
        if (!entered) {
          entered = true;
          peer.fill = 'green';
          inner = serializeNodeSnapshot(peerRoot);
          peer.fill = 'orange';
          if (shouldThrow) throw failure;
        }
        return 'purple';
      },
    });
    try {
      if (shouldThrow) {
        let caught: unknown;
        try {
          serializeNodeSnapshot(root);
        } catch (error) {
          caught = error;
        }
        expect(caught).toBe(failure);
      } else {
        const outer = serializeNodeSnapshot(root);
        expect(outer.uid).toBe(root.uid);
        expect(outer.children[0].attributes.fill).toBe('purple');
      }
      expect(inner!.uid).toBe(peerRoot.uid);
      expect(inner!.children[0].attributes.fill).toBe('green');
      expect(peer.fill).toBe('orange');
      expect(before.children[0].attributes.fill).toBe('red');
      expect(beforePeer.children[0].attributes.fill).toBe('blue');
      inner!.children[0].attributes.transform.position.x = 100;
      expect(first.position.x).toBe(0);
      expect(peer.position.x).toBe(0);
    } finally {
      Reflect.deleteProperty(first, 'fill');
    }
    expect(first.fill).toBe('red');
    expect(serializeNodeSnapshot(root).children[0].attributes.fill).toBe('red');
    expect(serializeNodeSnapshot(peerRoot).children[0].attributes.fill).toBe(
      'orange',
    );
  },
);
