import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

async function fixture(path) {
  const { outputText } = ts.transpileModule(
    readFileSync(new URL(path, import.meta.url), 'utf8'),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
    },
  );
  return import(
    `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
  );
}
const { framePhaseProbe } = await fixture(
  '../browser/fixtures/frame-phase-probe.ts',
);
const { installSnapshotCosts } = await fixture(
  '../browser/fixtures/snapshot-cost-probe.ts',
);

test('snapshot scopes separate native work once and leave scan/bookkeeping as residual', () => {
  let time = 0;
  const probe = framePhaseProbe(() => time);
  class FakeMap extends Map {
    constructor(...args) {
      super(...args);
      time += 4;
    }
  }
  const host = {
    Map: FakeMap,
    structuredClone(value) {
      time += 5;
      return { ...value };
    },
  };
  const original = Object.getOwnPropertyDescriptors(host);
  installSnapshotCosts(probe, host);
  probe.begin();
  new host.Map();
  host.structuredClone({ outside: true });
  probe.run('history.elements', () => {
    time += 3;
    assert.equal(new host.Map([['id', 42]]).get('id'), 42);
    assert.deepEqual(host.structuredClone({ inside: true }), { inside: true });
  });
  assert.deepEqual(probe.end(), {
    'history.mapCopy': { calls: 1, inclusiveMs: 4, exclusiveMs: 4 },
    'history.clone': { calls: 1, inclusiveMs: 5, exclusiveMs: 5 },
    'history.elements': { calls: 1, inclusiveMs: 12, exclusiveMs: 3 },
  });
  probe.begin();
  host.structuredClone({ outside: true });
  new host.Map();
  assert.deepEqual(probe.end(), {});
  probe.dispose();
  probe.dispose();
  assert.deepEqual(Object.getOwnPropertyDescriptors(host), original);
});

test('constructor probe preserves Map iterators, instanceof, derived new.target and native errors', () => {
  const probe = framePhaseProbe();
  const host = { Map, structuredClone };
  installSnapshotCosts(probe, host);
  class Derived extends host.Map {}
  const input = new Map([
    ['a', 1],
    ['b', 2],
  ]);
  probe.begin();
  const copy = probe.run('history.elements', () => new Derived(input));
  assert.ok(copy instanceof Map);
  assert.ok(copy instanceof Derived);
  assert.equal(copy.constructor, Derived);
  assert.deepEqual([...copy], [...input]);
  copy.set('a', 3);
  assert.equal(input.get('a'), 1);
  assert.throws(() => host.Map(), TypeError);
  assert.throws(
    () => probe.run('history.elements', () => new host.Map([3])),
    TypeError,
  );
  assert.equal(probe.end()['history.mapCopy'].calls, 2);
  probe.begin();
  new host.Map(input);
  assert.deepEqual(probe.end(), {});
  probe.dispose();
  assert.equal(host.Map, Map);
});

test('clone probe preserves owned values, transfer options and exceptions without retaining a parent', () => {
  const probe = framePhaseProbe();
  const host = { Map, structuredClone };
  installSnapshotCosts(probe, host);
  const value = { nested: { x: 2 } };
  const buffer = new ArrayBuffer(8);
  probe.begin();
  const copied = probe.run('history.elements', () =>
    host.structuredClone(value),
  );
  copied.nested.x = 7;
  assert.equal(value.nested.x, 2);
  const moved = probe.run('history.elements', () =>
    host.structuredClone(buffer, { transfer: [buffer] }),
  );
  assert.equal(buffer.byteLength, 0);
  assert.equal(moved.byteLength, 8);
  assert.throws(
    () => probe.run('history.elements', () => host.structuredClone(() => {})),
    { name: 'DataCloneError' },
  );
  assert.deepEqual(host.structuredClone([1, 2]), [1, 2]);
  assert.equal(probe.end()['history.clone'].calls, 3);
  probe.dispose();
  assert.equal(host.structuredClone, structuredClone);
});

test('partial native installation rolls back exact descriptors and prior stage methods', () => {
  const probe = framePhaseProbe();
  const host = { Map, structuredClone };
  Object.defineProperty(host, 'structuredClone', {
    configurable: false,
    writable: false,
  });
  const stages = {
    execute() {
      return 42;
    },
  };
  const before = Object.getOwnPropertyDescriptors(host);
  const execute = stages.execute;
  probe.wrap(stages, 'execute', 'edit.apply');
  assert.throws(() => installSnapshotCosts(probe, host), TypeError);
  assert.deepEqual(Object.getOwnPropertyDescriptors(host), before);
  assert.equal(stages.execute, execute);
});

test('inherited constructor ownership is restored and a missing constructor fails clearly', () => {
  const probe = framePhaseProbe();
  const parent = { Map, structuredClone };
  const host = Object.create(parent);
  installSnapshotCosts(probe, host);
  assert.ok(Object.hasOwn(host, 'Map'));
  assert.throws(
    () => probe.wrapConstructor(host, 'missing', 'missing', 'history.elements'),
    /constructor/,
  );
  probe.dispose();
  assert.equal(Object.hasOwn(host, 'Map'), false);
  assert.equal(Object.hasOwn(host, 'structuredClone'), false);
  assert.equal(host.Map, Map);
});
