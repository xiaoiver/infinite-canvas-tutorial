import { Snapshot } from '../../packages/ecs/src/history/Snapshot';
import {
  getDefaultAppState,
  type SerializedNode,
  type RectSerializedNode,
} from '../../packages/ecs/src';
import {
  observeAppState,
  type ObservedAppState,
} from '../../packages/ecs/src/history/ObservedAppState';
import { fullSnapshotTransitionContract } from '../helpers/full-snapshot-transition-contract';

fullSnapshotTransitionContract<
  string,
  SerializedNode,
  ObservedAppState,
  Snapshot
>(
  {
    empty: () => Snapshot.empty(),
    compare: (previous, nodes, state) => previous.maybeClone(nodes, state),
    admits: (key, node) => Object.hasOwn(node, 'id') && node.id === key,
    createSnapshot: (elements, state, meta) =>
      Reflect.construct(Snapshot, [elements, state, meta]) as Snapshot,
  },
  {
    keys: ['a', 'b', 'c'],
    emptyReuses: false,
    node: (id, value = 'red') => ({
      id,
      type: 'rect',
      x: 0,
      y: 0,
      width: 40,
      height: 30,
      zIndex: 0,
      version: 1,
      versionNonce: value === 'red' ? 1 : 2,
      fills: [{ type: 'solid', value }],
    }),
    value: (node) =>
      ((node as RectSerializedNode).fills[0] as { value: string }).value,
    state: (phase) =>
      observeAppState({ ...getDefaultAppState(), filter: `blur(${phase}px)` }),
  },
);
