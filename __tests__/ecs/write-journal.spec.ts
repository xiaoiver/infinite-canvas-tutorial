import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
import type {
  SerializedNode,
  RectSerializedNode,
} from '../../packages/ecs/src';
import { writeJournalContract } from '../helpers/owned-write-journal-contract';

describe('ECS controlled-write journal', () => {
  writeJournalContract(
    {
      empty: () => Snapshot.empty(),
      compare: (snapshot, nodes) => snapshot.maybeClone(nodes, undefined),
      admits: (key: string, node: SerializedNode) =>
        Object.hasOwn(node, 'id') && node.id === key,
    },
    {
      keys: ['a', 'b'],
      node: (id, value = 'red', bump = false): RectSerializedNode => ({
        id,
        type: 'rect',
        x: 0,
        y: 0,
        width: 40,
        height: 30,
        zIndex: 0,
        versionNonce: bump ? 2 : 1,
        fills: [{ type: 'solid', value }],
      }),
      change: (node) => {
        (node as RectSerializedNode).fills = [
          { type: 'solid', value: 'external' },
        ];
      },
      unversionedChanges: true,
    },
  );
});
