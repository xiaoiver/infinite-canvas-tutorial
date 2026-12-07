import { getDefaultAppState } from '../../packages/core/src/Canvas';
import { AppStateChange } from '../../packages/core/src/history/app-state-change';
import {
  observeSnapshotValues,
  decodeSnapshotValues,
} from '../browser/fixtures/snapshot-value-capture';
import { Snapshot } from '../../packages/core/src/history/store';
import type { OrderedSerializedNode } from '../../packages/core/src/history/elements-change';

const node = (uid: number, versionNonce = 1): OrderedSerializedNode =>
  ({
    uid,
    type: 'rect',
    version: 1,
    versionNonce,
    attributes: { x: 10, y: 20, width: 40, height: 30 },
  } as OrderedSerializedNode);
const map = (...nodes: OrderedSerializedNode[]) =>
  new Map(nodes.map((n) => [n.uid, n]));

it('retains Core version detection but avoids a second membership probe for 4801 known IDs', () => {
  const live = Array.from({ length: 4801 }, (_, i) => node(i));
  const previous = Snapshot.empty().maybeClone(map(...live), undefined);
  live[4800].versionNonce = 2;
  live[4800].attributes!.x = 99;
  const incoming = map(...live);
  const probe = jest.spyOn(incoming, 'get');
  const next = previous.maybeClone(incoming, undefined);
  // Core's existing right-to-left version check finds the final node once.
  expect(probe).toHaveBeenCalledTimes(1);
  expect(next.elements.get(0)).toBe(previous.elements.get(0));
  expect(next.elements.get(4800).attributes.x).toBe(99);
  expect(previous.elements.get(4800).attributes.x).toBe(10);
});

it('preserves Core version-based eligibility and JSON clone ownership', () => {
  const live = node(1);
  const previous = Snapshot.empty().maybeClone(map(live), undefined);
  live.attributes!.x = 80;
  expect(previous.maybeClone(map(live), undefined)).toBe(previous);
  live.versionNonce = 2;
  const next = previous.maybeClone(map(live), undefined);
  expect(next.elements.get(1).attributes.x).toBe(80);
  live.attributes!.x = 120;
  expect(next.elements.get(1).attributes.x).toBe(80);
});

it('retains omissions and old order when one new uid replaces another at equal size', () => {
  const a = node(1),
    b = node(2),
    c = node(3);
  const previous = Snapshot.empty().maybeClone(map(a, b), undefined);
  const next = previous.maybeClone(map(c, a), undefined);
  expect([...next.elements.keys()]).toEqual([1, 2, 3]);
  expect(next.elements.get(1)).toBe(previous.elements.get(1));
  expect(next.elements.get(2)).toMatchObject({
    uid: 2,
    isDeleted: true,
    version: 2,
  });
  expect(next.elements.get(3)).toEqual(c);
});

it('appends additions in input order without probing a complete previous key set', () => {
  const a = node(1),
    b = node(2),
    c = node(3),
    d = node(4);
  const previous = Snapshot.empty().maybeClone(map(a, b), undefined);
  const incoming = map(d, b, c, a);
  const probe = jest.spyOn(incoming, 'get');
  const next = previous.maybeClone(incoming, undefined);
  expect(probe).not.toHaveBeenCalled();
  expect([...next.elements.keys()]).toEqual([1, 2, 4, 3]);
  expect(next.elements.get(1)).toBe(previous.elements.get(1));
  expect(next.elements.get(2)).toBe(previous.elements.get(2));
});

it('keeps an omitted tombstone stable and retains the existing snapshot-change signal', () => {
  const a = node(1),
    deleted = { ...node(2), isDeleted: true };
  const previous = Snapshot.empty().maybeClone(map(a, deleted), undefined);
  const next = previous.maybeClone(map(a), undefined);
  expect(next).not.toBe(previous);
  expect(next.meta.didElementsChange).toBe(true);
  expect(next.elements.get(2)).toBe(previous.elements.get(2));
  const repeated = next.maybeClone(map(a), undefined);
  expect(repeated.elements.get(2)).toBe(next.elements.get(2));
  expect(repeated.meta.didElementsChange).toBe(true);
  const revived = repeated.maybeClone(
    map(a, { ...node(2, 2), isDeleted: false }),
    undefined,
  );
  expect(revived.elements.get(2).isDeleted).toBe(false);
});

it('reuses reordered equivalent app state and preserves element ownership when zoom changes', () => {
  const previous = Snapshot.empty().maybeClone(map(node(1)), undefined);
  const equivalent = {
    zoom: previous.appState.zoom,
    mode: previous.appState.mode,
  };
  expect(previous.maybeClone(undefined, equivalent)).toBe(previous);
  const state = { ...equivalent, zoom: 2 };
  const next = previous.maybeClone(undefined, state);
  expect(next).not.toBe(previous);
  expect(next.elements).toBe(previous.elements);
  expect(next.appState).toBe(state);
  expect(previous.appState.zoom).toBe(1);
  expect(next.meta).toMatchObject({
    didElementsChange: false,
    didAppStateChange: true,
  });
});

it('uses the incoming Map key while retaining clone ownership when a record uid differs', () => {
  const live = node(7);
  const previous = Snapshot.empty().maybeClone(
    new Map([[99, live]]),
    undefined,
  );
  live.versionNonce = 2;
  live.attributes!.x = 55;
  const next = previous.maybeClone(new Map([[99, live]]), undefined);
  expect([...next.elements.keys()]).toEqual([99]);
  expect(next.elements.get(99)).toMatchObject({
    uid: 7,
    attributes: { x: 55 },
  });
  expect(previous.elements.get(99).attributes.x).toBe(10);
  live.attributes!.x = 90;
  expect(next.elements.get(99).attributes.x).toBe(55);
});

it('acquires Core pre-comparison values and keeps numeric Map keys and ownership', () => {
  const live = node(7);
  const previous = Snapshot.empty().maybeClone(
    new Map([[99, live]]),
    undefined,
  );
  live.versionNonce = 2;
  live.attributes!.x = 55;
  const observer = observeSnapshotValues(Snapshot.prototype);
  try {
    previous.maybeClone(new Map([[99, live]]), undefined);
  } finally {
    expect(observer.dispose()).toBe(true);
  }
  expect(observer.captures).toHaveLength(1);
  const capture = observer.captures[0];
  const [old, incoming] = decodeSnapshotValues(capture.graph) as [
    Array<[number, OrderedSerializedNode]>,
    Array<[number, OrderedSerializedNode]>,
  ];
  live.attributes!.x = 90;
  expect(old[0][0]).toBe(99);
  expect(incoming[0][0]).toBe(99);
  expect(old[0][1].attributes.x).toBe(10);
  expect(incoming[0][1].attributes.x).toBe(55);
  expect(capture.changedIds).toEqual([99]);
});
it('acquisition retains shared Core snapshot identities', () => {
  const previous = Snapshot.empty().maybeClone(map(node(1)), undefined);
  const observer = observeSnapshotValues(Snapshot.prototype);
  try {
    expect(previous.maybeClone(previous.elements, undefined)).toBe(previous);
  } finally {
    expect(observer.dispose()).toBe(true);
  }
  const capture = observer.captures[0];
  const [old, incoming] = decodeSnapshotValues(capture.graph) as [
    Array<[number, OrderedSerializedNode]>,
    Array<[number, OrderedSerializedNode]>,
  ];
  expect(old[0][1]).toBe(incoming[0][1]);
  expect(capture.changedIds).toEqual([]);
  expect(capture.reusedElements).toBe(true);
});

it('acquisition records Core unversioned data without changing Core eligibility', () => {
  const live = node(1);
  const previous = Snapshot.empty().maybeClone(map(live), undefined);
  live.attributes!.x = 80;
  const observer = observeSnapshotValues(Snapshot.prototype);
  try {
    expect(previous.maybeClone(map(live), undefined)).toBe(previous);
  } finally {
    expect(observer.dispose()).toBe(true);
  }
  const capture = observer.captures[0];
  const [old, incoming] = decodeSnapshotValues(capture.graph) as [
    Array<[number, OrderedSerializedNode]>,
    Array<[number, OrderedSerializedNode]>,
  ];
  expect(old[0][1].attributes.x).toBe(10);
  expect(incoming[0][1].attributes.x).toBe(80);
  expect(capture.changedIds).toEqual([]);
});

it('compares against mutable previous Core snapshots even when the live source has not changed', () => {
  const live = node(1);
  const previous = Snapshot.empty().maybeClone(map(live), undefined);
  previous.elements.get(1).versionNonce = 99;
  const next = previous.maybeClone(map(live), undefined);
  expect(next).not.toBe(previous);
  expect(next.meta.didElementsChange).toBe(true);
  expect(next.elements.get(1)).toEqual(live);
  expect(next.elements.get(1)).not.toBe(live);
  expect(previous.elements.get(1).versionNonce).toBe(99);
});

it('retains Core JSON cloning and repeated change signals for a NaN nonce', () => {
  const live = node(1, NaN);
  const previous = Snapshot.empty().maybeClone(map(live), undefined);
  expect(previous.elements.get(1).versionNonce).toBeNull();
  const next = previous.maybeClone(map(live), undefined);
  const repeated = next.maybeClone(map(live), undefined);
  for (const [before, after] of [
    [previous, next],
    [next, repeated],
  ]) {
    expect(after).not.toBe(before);
    expect(after.meta.didElementsChange).toBe(true);
    expect(after.elements.get(1)).not.toBe(before.elements.get(1));
    expect(after.elements.get(1).versionNonce).toBeNull();
  }
  expect(live.versionNonce).toBeNaN();
});

it('keeps the previous Core snapshot when app-state reading fails after element preparation', () => {
  const source = node(1);
  const previous = Snapshot.empty().maybeClone(map(source), undefined);
  const owned = previous.elements.get(1);
  source.versionNonce = 2;
  source.attributes.x = 80;
  const failure = new Error('state preparation failed');
  const state = {
    ...previous.appState,
    get zoom(): number {
      throw failure;
    },
  };
  let caught: unknown;
  try {
    previous.maybeClone(map(source), state);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBe(failure);
  expect(previous.elements.get(1)).toBe(owned);
  expect(owned.attributes.x).toBe(10);
  const next = previous.maybeClone(map(source), undefined);
  expect(next.elements.get(1).attributes.x).toBe(80);
  expect(next.appState).toBe(previous.appState);
});

it('keeps the previous Core snapshot and exact clone error until a later successful preparation', () => {
  const source = node(1);
  const previous = Snapshot.empty().maybeClone(map(source), undefined);
  const owned = previous.elements.get(1);
  source.versionNonce = 2;
  const failure = new Error('element preparation failed');
  Object.defineProperty(source.attributes, 'x', {
    configurable: true,
    enumerable: true,
    get() {
      throw failure;
    },
  });
  let caught: unknown;
  try {
    previous.maybeClone(map(source), undefined);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBe(failure);
  expect(previous.elements.get(1)).toBe(owned);
  expect(owned.attributes.x).toBe(10);
  Object.defineProperty(source.attributes, 'x', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: 80,
  });
  expect(
    previous.maybeClone(map(source), undefined).elements.get(1).attributes.x,
  ).toBe(80);
});

it.each([false, true])(
  'keeps Core scalar state replays independent of returned results (inverse: %s)',
  (inverse) => {
    const before = getDefaultAppState(),
      after = { ...before, zoom: 2 };
    const change = AppStateChange.calculate(before, after);
    const applied = inverse ? change.inverse() : change;
    const current = inverse ? after : before,
      expected = inverse ? before : after;
    const [first, visible] = applied.applyTo(current, new Map());
    expect(visible).toBe(true);
    expect(first).toEqual(expected);
    expect(first).not.toBe(expected);
    first.zoom = 99;
    const [again, againVisible] = applied.applyTo(current, new Map());
    expect(againVisible).toBe(true);
    expect(again).toEqual(expected);
    expect(before.zoom).toBe(1);
    expect(after.zoom).toBe(2);
  },
);
