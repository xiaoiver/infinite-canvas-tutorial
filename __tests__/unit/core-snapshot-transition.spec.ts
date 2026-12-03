import { Snapshot } from '../../packages/core/src/history/store';
import {
  getDefaultAppState,
  type AppState,
} from '../../packages/core/src/Canvas';
import type { OrderedSerializedNode } from '../../packages/core/src/history/elements-change';
import { fullSnapshotTransitionContract } from '../helpers/full-snapshot-transition-contract';

fullSnapshotTransitionContract<
  number,
  OrderedSerializedNode,
  AppState,
  Snapshot
>(
  {
    empty: () => Snapshot.empty(),
    compare: (previous, nodes, state) => previous.maybeClone(nodes, state),
    admits: (key, node) =>
      Object.hasOwn(node, 'uid') &&
      node.uid === key &&
      Object.hasOwn(node, 'versionNonce') &&
      Number.isFinite(node.versionNonce),
    // Trusted test-only adapter: execute the actual class constructor, with no new runtime factory API.
    createSnapshot: (elements, state, meta) =>
      Reflect.construct(Snapshot, [elements, state, meta]) as Snapshot,
  },
  {
    keys: [1, 2, 3],
    emptyReuses: true,
    node: (uid, value = 'red') =>
      ({
        uid,
        type: 'rect',
        version: 1,
        versionNonce: value === 'red' ? 1 : 2,
        attributes: { fill: value },
      } as OrderedSerializedNode),
    value: (node) => node.attributes.fill as string,
    state: (phase) => ({ ...getDefaultAppState(), zoom: phase + 1 }),
  },
);
