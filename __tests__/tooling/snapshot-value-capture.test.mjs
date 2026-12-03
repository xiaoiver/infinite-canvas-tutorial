import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { snapshotComparator } from '../../scripts/snapshot-value-tools.mjs';
const file = new URL(
  '../browser/fixtures/snapshot-value-capture.ts',
  import.meta.url,
);
const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  },
});
const {
  encodeSnapshotValues: encode,
  decodeSnapshotValues: decode,
  observeSnapshotValues: observe,
} = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);
const comparatorSource = readFileSync(
  new URL('../../packages/ecs/src/document.ts', import.meta.url),
  'utf8',
);
test('graph round trip preserves own undefined, holes, special numbers, null prototypes, shared references and cycles', () => {
  const shared = { value: undefined },
    array = new Array(3);
  array[1] = undefined;
  array.label = shared;
  const root = Object.assign(Object.create(null), {
    array,
    shared,
    other: shared,
    values: [-0, NaN, Infinity, -Infinity],
    nullValue: null,
  });
  Object.defineProperty(root, '__proto__', { value: shared, enumerable: true });
  root.self = root;
  const result = decode(JSON.parse(JSON.stringify(encode(root))));
  assert.equal(Object.getPrototypeOf(result), null);
  assert.equal(result.nullValue, null);
  assert.equal(result.self, result);
  assert.equal(result.shared, result.other);
  assert.equal(result.__proto__, result.shared);
  assert.equal(result.array.label, result.shared);
  assert.equal(0 in result.array, false);
  assert.equal(1 in result.array, true);
  assert.equal(2 in result.array, false);
  assert.equal(Object.hasOwn(result.shared, 'value'), true);
  assert(Object.is(result.values[0], -0));
  assert(Number.isNaN(result.values[1]));
  assert.equal(result.values[2], Infinity);
  assert.equal(result.values[3], -Infinity);
});
test('graph rejects getters and unsupported values without invoking accessors', () => {
  let reads = 0;
  for (const value of [
    new Date(),
    () => {},
    Symbol('x'),
    { [Symbol('x')]: 1 },
    {
      get x() {
        reads++;
        return 1;
      },
    },
  ])
    assert.throws(() => encode(value));
  assert.equal(reads, 0);
  assert.deepEqual(
    decode(encode(Object.defineProperty({ x: 1 }, 'hidden', { value: 2 }))),
    { x: 1 },
  );
});
test('decoder rejects bad references, duplicate keys and array lengths without prototype pollution', () => {
  const graph = encode({ x: 1 });
  assert.throws(() => decode({ ...graph, root: ['ref', 100] }));
  graph.nodes[0].entries.push(['x', ['value', 2]]);
  assert.throws(() => decode(graph));
  assert.throws(() =>
    decode({
      schema: 1,
      root: ['ref', 0],
      nodes: [{ kind: 'array', length: 0, entries: [['2', ['value', 1]]] }],
    }),
  );
  const safe = decode(encode(JSON.parse('{"__proto__":{"polluted":true}}')));
  assert.equal(Object.getPrototypeOf(safe), Object.prototype);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(Object.hasOwn(safe, '__proto__'), true);
});
test('capture rejects nested observers and restores after original failure', () => {
  const failure = new Error('original');
  class S {
    constructor(elements) {
      this.elements = elements;
    }
    maybeClone() {
      throw failure;
    }
  }
  const original = S.prototype.maybeClone,
    s = new S(new Map());
  const observer = observe(S.prototype);
  assert.throws(() => observe(S.prototype), /already installed/);
  try {
    assert.throws(
      () => s.maybeClone(new Map(), undefined),
      (e) => e === failure,
    );
  } finally {
    assert.equal(observer.dispose(), true);
  }
  assert.equal(observer.captures.length, 0);
  assert.equal(S.prototype.maybeClone, original);
  assert.equal(observer.dispose(), true);
});
test('capture does not overwrite a later method owner on disposal', () => {
  class S {
    constructor() {
      this.elements = new Map();
    }
    maybeClone() {
      return this;
    }
  }
  const observer = observe(S.prototype),
    replacement = () => {};
  S.prototype.maybeClone = replacement;
  assert.equal(observer.dispose(), false);
  assert.equal(S.prototype.maybeClone, replacement);
});
test('isolated structural probe gives exact recursive/key counts and root-field attribution', () => {
  const a = { type: 'rect', fills: [{ value: 'red' }] },
    b = structuredClone(a);
  const probe = snapshotComparator(comparatorSource, true),
    keys = Object.keys;
  const stats = probe.inspect([['a', a, b]]);
  assert.deepEqual(stats.changedIds, []);
  assert.deepEqual(stats.totals, {
    calls: 5,
    identityHits: 2,
    objectIdentityHits: 0,
    keyEnumerations: 6,
    enumeratedKeys: 8,
    ownChecks: 4,
    missingOwn: 0,
  });
  assert.equal(stats.types[0].fields.find((x) => x.field === 'fills').calls, 3);
  assert.equal(Object.keys, keys);
});
test('structural probe preserves live own-key checks and ordinary results', () => {
  function pair() {
    const b = { first: 1, later: undefined };
    return [
      {
        get first() {
          delete b.later;
          return 1;
        },
        later: undefined,
      },
      b,
    ];
  }
  const ordinary = snapshotComparator(comparatorSource),
    diagnostic = snapshotComparator(comparatorSource, true);
  assert.equal(ordinary.equal(...pair()), false);
  const stats = diagnostic.inspect([['a', ...pair()]]);
  assert.deepEqual(stats.changedIds, ['a']);
  assert.equal(stats.totals.missingOwn, 1);
});
test('structural probe balances scope after original exceptions', () => {
  const failure = new Error('getter'),
    diagnostic = snapshotComparator(comparatorSource, true);
  assert.throws(
    () =>
      diagnostic.inspect([
        [
          'a',
          {
            get x() {
              throw failure;
            },
          },
          { x: 1 },
        ],
      ]),
    (e) => e === failure,
  );
  assert.deepEqual(
    diagnostic.inspect([['a', { x: 1 }, { x: 1 }]]).changedIds,
    [],
  );
});

test('graph accepts plain data and arrays from another realm but rejects foreign instances', () => {
  const foreign = vm.runInNewContext(
    '({ object: { x: undefined }, array: [1, 2] })',
  );
  const result = decode(encode(foreign));
  assert.deepEqual(result, { object: { x: undefined }, array: [1, 2] });
  assert.throws(() => encode(vm.runInNewContext('new Date()')));
  assert.throws(() =>
    encode(
      vm.runInNewContext(
        'new (class Custom { constructor() { this.x = 1; } })()',
      ),
    ),
  );
});
