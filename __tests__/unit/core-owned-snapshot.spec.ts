import {
  Circle,
  Group,
  serializeNode,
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
