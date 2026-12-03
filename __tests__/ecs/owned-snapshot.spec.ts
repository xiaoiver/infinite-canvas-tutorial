import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
import { getDefaultAppState } from '../../packages/ecs/src/context';
import type {
  SerializedNode,
  RectSerializedNode,
} from '../../packages/ecs/src/types/serialized-node';
import type { ObservedAppState } from '../../packages/ecs/src/history/ObservedAppState';
import { ownedSnapshotContract } from '../helpers/owned-snapshot-contract';

describe('ECS owned snapshot shadow', () => {
  ownedSnapshotContract<string, SerializedNode, ObservedAppState, Snapshot>(
    {
      empty: () => Snapshot.empty(),
      compare: (s, nodes, state) => s.maybeClone(nodes, state),
      admits: (key, n) => Object.hasOwn(n, 'id') && n.id === key,
    },
    {
      keys: ['a', 'b', 'c'],
      node: (id): RectSerializedNode => ({
        id,
        type: 'rect',
        x: 10,
        y: 20,
        width: 40,
        height: 30,
        zIndex: 0,
        version: 1,
        versionNonce: 1,
        fills: [{ type: 'solid', value: 'red' }],
      }),
      mutate: (n, value) => {
        ((n as RectSerializedNode).fills[0] as { value: string }).value = value;
      },
      value: (n) =>
        ((n as RectSerializedNode).fills[0] as { value: string }).value,
      state: () => ({ ...getDefaultAppState(), filter: 'changed' }),
      unversionedChanges: true,
    },
  );
});
