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
