import {
  getDefaultAppState,
  type AppState,
} from '../../packages/core/src/Canvas';
import { Circle, serializeNode } from '../../packages/core/src';
import { OwnedWriteJournal } from '../helpers/owned-write-journal';
import { Snapshot } from '../../packages/core/src/history/store';
import type { OrderedSerializedNode } from '../../packages/core/src/history/elements-change';
import { writeJournalContract } from '../helpers/owned-write-journal-contract';

describe('Core controlled-write journal', () => {
  writeJournalContract(
    {
      empty: () => Snapshot.empty(),
      compare: (snapshot, nodes) => snapshot.maybeClone(nodes, undefined),
      admits: (key: number, node: OrderedSerializedNode) =>
        Object.hasOwn(node, 'uid') &&
        node.uid === key &&
        Object.hasOwn(node, 'versionNonce') &&
        Number.isFinite(node.versionNonce),
    },
    {
      keys: [1, 2],
      node: (uid, value = 'red', bump = false): OrderedSerializedNode =>
        ({
          uid,
          type: 'rect',
          versionNonce: bump ? 2 : 1,
          attributes: { x: 0, y: 0, width: 40, height: 30, fill: value },
        } as OrderedSerializedNode),
      change: (node) => {
        node.attributes.fill = 'external';
      },
      unversionedChanges: false,
    },
  );
});

it('keeps real Core Shape serialization unqualified without inventing a history nonce', () => {
  const circle = new Circle({ cx: 10, cy: 20, r: 5, fill: 'red' });
  const source = new Map([
    [circle.uid, serializeNode(circle) as OrderedSerializedNode],
  ]);
  const adapter = {
    empty: () => Snapshot.empty(),
    compare: (previous: Snapshot, nodes: Map<number, OrderedSerializedNode>) =>
      previous.maybeClone(nodes, undefined),
    admits: (key: number, node: OrderedSerializedNode) =>
      Object.hasOwn(node, 'uid') &&
      node.uid === key &&
      Object.hasOwn(node, 'versionNonce') &&
      Number.isFinite(node.versionNonce),
  };
  const journal = new OwnedWriteJournal(adapter, source);
  const actual = adapter.compare(adapter.empty(), source);
  expect(source.get(circle.uid)).not.toHaveProperty('versionNonce');
  expect(journal.observe(actual, source)).toMatchObject({
    runtimeEligible: false,
    mode: 'full-scan',
    reasons: expect.arrayContaining(['unsupported-source']),
  });
  circle.fill = 'blue';
  expect(serializeNode(circle).attributes.fill).toBe('blue');
  journal.dispose();
});

function stateJournal() {
  const source = new Map([
    [
      1,
      {
        uid: 1,
        type: 'rect',
        versionNonce: 1,
        attributes: { width: 40 },
      } as OrderedSerializedNode,
    ],
  ]);
  const adapter = {
    empty: () => Snapshot.empty(),
    compare: (
      previous: Snapshot,
      nodes: Map<number, OrderedSerializedNode>,
      state: AppState | undefined,
    ) => previous.maybeClone(nodes, state),
    admits: (key: number, node: OrderedSerializedNode) =>
      node.uid === key && Number.isFinite(node.versionNonce),
  };
  const state = getDefaultAppState();
  const journal = new OwnedWriteJournal(adapter, source, source, {
    previous: state,
  });
  let actual = adapter.compare(adapter.empty(), source, state);
  return {
    source,
    state,
    journal,
    baseline: () => (actual = adapter.compare(actual, source, state)),
  };
}

it('compares Core state values and document writes together while retaining the original helper eligibility', () => {
  const { source, state, journal, baseline } = stateJournal();
  state.zoom = 2;
  source.set(1, {
    ...source.get(1)!,
    versionNonce: 2,
    attributes: { ...source.get(1)!.attributes, width: 70 },
  } as OrderedSerializedNode);
  journal.setOwnedAppState(state);
  journal.write(new Map([[1, source.get(1)!]]));
  expect(journal.observe(baseline(), source)).toMatchObject({
    equivalent: true,
    appStateEquivalent: true,
    runtimeEligible: false,
  });
  expect(journal.observe(baseline(), source)).toMatchObject({
    equivalent: true,
    appStateEquivalent: true,
    proposal: 'reuse-candidate',
    reasons: expect.arrayContaining([
      'app-state-values-only',
      'whole-snapshot-flags-not-modelled',
    ]),
  });
  journal.dispose();
});

it('detects a missing Core state declaration independently of unchanged elements', () => {
  const { source, state, journal, baseline } = stateJournal();
  state.zoom = 2;
  expect(journal.observe(baseline(), source)).toMatchObject({
    appStateEquivalent: false,
    differingIds: [],
    runtimeEligible: false,
    reasons: expect.arrayContaining(['app-state-journal-divergence']),
  });
  journal.dispose();
});

it("does not treat the Core baseline's borrowed app-state input as an owned runtime previous snapshot", () => {
  const { source, state, journal, baseline } = stateJournal();
  state.zoom = 2;
  journal.setOwnedAppState(state);
  expect(journal.observe(baseline(), source).appStateEquivalent).toBe(true);
  state.zoom = 9;
  const actual = baseline();
  expect(actual.appState).toBe(state);
  expect(journal.observe(actual, source)).toMatchObject({
    appStateEquivalent: false,
    runtimeEligible: false,
  });
  expect(state.zoom).toBe(9);
  journal.dispose();
});
