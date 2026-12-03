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
