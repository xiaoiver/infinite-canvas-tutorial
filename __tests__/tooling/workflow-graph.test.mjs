import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const source = new URL(
  '../../examples/workflow-canvas/graph.ts',
  import.meta.url,
);
const { outputText } = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  },
});
const { indexGraph, makeGraph } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);

test('2400-node incident lookup equals the original ordered full scan without mutating the document', () => {
  const graph = makeGraph(2400);
  const original = structuredClone(graph);
  const index = indexGraph(graph);
  assert.equal(index.nodesById.size, 2400);
  for (const node of graph.nodes) {
    assert.equal(index.nodesById.get(node.id), node);
    assert.deepEqual(
      index.edgesByNode.get(node.id) ?? [],
      graph.edges.filter((e) => e.from === node.id || e.to === node.id),
    );
  }
  assert.deepEqual(graph, original);
});

test('self loops occur once and parallel incoming/outgoing edges retain their original order', () => {
  const graph = makeGraph(6);
  const id = graph.nodes[2].id;
  graph.edges = [
    { id: 'loop', from: id, to: id },
    { id: 'out', from: id, to: graph.nodes[3].id },
    { id: 'in', from: graph.nodes[0].id, to: id },
    { id: 'parallel', from: id, to: graph.nodes[3].id },
  ];
  const index = indexGraph(graph);
  assert.deepEqual(index.edgesByNode.get(id), graph.edges);
  assert.deepEqual(
    index.edgesByNode.get(graph.nodes[3].id).map((e) => e.id),
    ['out', 'parallel'],
  );
  assert.equal(index.edgesByNode.get(graph.nodes[5].id), undefined);
  assert.equal(index.edgesByNode.get('missing'), undefined);
});

test('position mutations stay live and a replacement graph with reused IDs owns a fresh topology', () => {
  const first = makeGraph(2400);
  const old = indexGraph(first);
  first.nodes[0].x += 123;
  assert.equal(old.nodesById.get(first.nodes[0].id).x, first.nodes[0].x);
  const next = makeGraph(24);
  next.edges.reverse();
  next.nodes[0].x = -50;
  const current = indexGraph(next);
  assert.notEqual(current.nodesById, old.nodesById);
  assert.notEqual(current.edgesByNode, old.edgesByNode);
  assert.equal(current.nodesById.get(first.nodes[0].id), next.nodes[0]);
  assert.notEqual(current.nodesById.get(first.nodes[0].id), first.nodes[0]);
  assert.equal(current.nodesById.has(first.nodes.at(-1).id), false);
  assert.deepEqual(
    current.edgesByNode.get(next.nodes[2].id),
    next.edges.filter(
      (e) => e.from === next.nodes[2].id || e.to === next.nodes[2].id,
    ),
  );
});
