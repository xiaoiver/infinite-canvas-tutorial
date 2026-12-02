import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';

const empty = () => ({
  calls: 0,
  identityHits: 0,
  objectIdentityHits: 0,
  keyEnumerations: 0,
  enumeratedKeys: 0,
  ownChecks: 0,
  missingOwn: 0,
});
/** Isolated structural probe; counters are never interpreted as engine timing. */
export function snapshotComparator(source, instrumented = false) {
  let totals = empty(),
    types = new Map(),
    stack = [],
    pendingKey = '',
    type = '';
  function record(key, count = 1) {
    totals[key] += count;
    const frame = stack.at(-1);
    if (frame) {
      frame.type.totals[key] += count;
      frame.bucket[key] += count;
    }
  }
  const trace = {
    enter(a, b) {
      const field =
        stack.length === 0
          ? '$root'
          : stack.length === 1
          ? pendingKey
          : stack.at(-1).field;
      if (!types.has(type))
        types.set(type, { totals: empty(), fields: new Map() });
      const group = types.get(type);
      if (!group.fields.has(field)) group.fields.set(field, empty());
      stack.push({ field, type: group, bucket: group.fields.get(field) });
      record('calls');
      if (a === b) {
        record('identityHits');
        if (a && typeof a === 'object') record('objectIdentityHits');
      }
    },
    leave() {
      assert(stack.length);
      stack.pop();
    },
  };
  let inserted = 0;
  const transformer = (context) => (root) => {
    function visit(node) {
      if (
        ts.isFunctionDeclaration(node) &&
        node.name?.text === 'documentValueEqual'
      ) {
        assert.equal(node.parameters[0].name.text, 'a');
        assert.equal(node.parameters[1].name.text, 'b');
        inserted++;
        const call = (method, args = []) =>
          ts.factory.createExpressionStatement(
            ts.factory.createCallExpression(
              ts.factory.createPropertyAccessExpression(
                ts.factory.createIdentifier('__snapshotTrace'),
                method,
              ),
              undefined,
              args,
            ),
          );
        return ts.factory.updateFunctionDeclaration(
          node,
          node.modifiers,
          node.asteriskToken,
          node.name,
          node.typeParameters,
          node.parameters,
          node.type,
          ts.factory.createBlock(
            [
              call('enter', [
                ts.factory.createIdentifier('a'),
                ts.factory.createIdentifier('b'),
              ]),
              ts.factory.createTryStatement(
                node.body,
                undefined,
                ts.factory.createBlock([call('leave')], true),
              ),
            ],
            true,
          ),
        );
      }
      return ts.visitEachChild(node, visit, context);
    }
    return ts.visitNode(root, visit);
  };
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
    transformers: instrumented ? { before: [transformer] } : undefined,
  });
  if (instrumented) assert.equal(inserted, 1);
  const contextObject = instrumented
    ? {
        defineProperty: Object.defineProperty,
        keys(value) {
          const keys = Object.keys(value);
          record('keyEnumerations');
          record('enumeratedKeys', keys.length);
          return keys;
        },
        prototype: {
          hasOwnProperty(key) {
            pendingKey = key;
            record('ownChecks');
            const own = Object.prototype.hasOwnProperty.call(this, key);
            if (!own) record('missingOwn');
            return own;
          },
        },
      }
    : Object;
  const exports = {};
  vm.runInNewContext(
    outputText,
    { exports, Object: contextObject, Array, __snapshotTrace: trace },
    { filename: 'captured-document-comparator.cjs' },
  );
  assert.equal(typeof exports.documentValueEqual, 'function');
  return {
    equal: exports.documentValueEqual,
    inspect(pairs) {
      assert(instrumented && stack.length === 0);
      totals = empty();
      types = new Map();
      const changedIds = [];
      for (const [id, previous, next] of pairs) {
        type = String(next.type ?? '<missing>');
        if (!exports.documentValueEqual(previous, next)) changedIds.push(id);
      }
      assert.equal(stack.length, 0);
      return {
        changedIds,
        totals,
        types: [...types].map(([name, data]) => ({
          type: name,
          totals: data.totals,
          fields: [...data.fields]
            .map(([field, counts]) => ({ field, ...counts }))
            .sort((a, b) => b.calls - a.calls),
        })),
      };
    },
  };
}
