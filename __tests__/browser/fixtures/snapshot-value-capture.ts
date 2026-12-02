/** Diagnostic graph encoding: preserve undefined, holes and aliases across both Maps. */
type Value =
  | ['value', null | boolean | string | number]
  | ['undefined']
  | ['number', string]
  | ['ref', number];
type Node = {
  kind: 'array' | 'object';
  length?: number;
  nullPrototype?: boolean;
  entries: [string, Value][];
};
export type SnapshotValueGraph = { schema: 1; root: Value; nodes: Node[] };
const valid = (
  condition: unknown,
  message = 'Invalid snapshot value graph',
) => {
  if (!condition) throw new Error(message);
};
function objectPrototype(proto: object | null) {
  if (!proto || Object.getPrototypeOf(proto) !== null) return false;
  const constructor = Object.getOwnPropertyDescriptor(
    proto,
    'constructor',
  )?.value;
  return (
    typeof constructor === 'function' &&
    Function.prototype.toString.call(constructor) ===
      Function.prototype.toString.call(Object)
  );
}
export function encodeSnapshotValues(input: unknown): SnapshotValueGraph {
  const ids = new Map<object, number>(),
    queue: object[] = [],
    nodes: Node[] = [];
  function encode(value: unknown): Value {
    if (value === undefined) return ['undefined'];
    if (typeof value === 'number') {
      if (Object.is(value, -0)) return ['number', '-0'];
      if (!Number.isFinite(value)) return ['number', String(value)];
      return ['value', value];
    }
    if (value === null) return ['value', null];
    if (typeof value === 'string' || typeof value === 'boolean')
      return ['value', value];
    valid(typeof value === 'object', 'Unsupported snapshot value');
    const object = value as object;
    let id = ids.get(object);
    if (id !== undefined) return ['ref', id];
    const array = Array.isArray(object),
      proto = Object.getPrototypeOf(object);
    valid(
      array
        ? proto === Array.prototype ||
            (Array.isArray(proto) &&
              objectPrototype(Object.getPrototypeOf(proto)))
        : proto === Object.prototype ||
            proto === null ||
            objectPrototype(proto),
      'Unsupported snapshot prototype',
    );
    id = nodes.length;
    ids.set(object, id);
    queue.push(object);
    nodes.push({
      kind: array ? 'array' : 'object',
      ...(array
        ? { length: (object as unknown[]).length }
        : { nullPrototype: proto === null }),
      entries: [],
    });
    return ['ref', id];
  }
  const root = encode(input);
  for (let i = 0; i < queue.length; i++) {
    const object = queue[i];
    valid(
      !Object.getOwnPropertySymbols(object).some(
        (key) => Object.getOwnPropertyDescriptor(object, key)!.enumerable,
      ),
      'Unsupported snapshot symbol key',
    );
    nodes[i].entries = Object.keys(object).map((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(object, key)!;
      valid(
        'value' in descriptor,
        'Snapshot acquisition does not invoke getters',
      );
      return [key, encode(descriptor.value)];
    });
  }
  return { schema: 1, root, nodes };
}
export function decodeSnapshotValues(graph: SnapshotValueGraph): unknown {
  valid(graph?.schema === 1 && Array.isArray(graph.nodes));
  const objects = graph.nodes.map((node) => {
    valid(node && Array.isArray(node.entries));
    if (node.kind === 'array') {
      valid(
        Number.isSafeInteger(node.length) &&
          node.length! >= 0 &&
          node.length! < 2 ** 32,
      );
      return new Array(node.length);
    }
    valid(node.kind === 'object' && typeof node.nullPrototype === 'boolean');
    return node.nullPrototype ? Object.create(null) : {};
  });
  function decode(value: Value): unknown {
    valid(Array.isArray(value));
    if (value[0] === 'undefined') {
      valid(value.length === 1);
      return undefined;
    }
    valid(value.length === 2);
    if (value[0] === 'value') {
      valid(
        value[1] === null ||
          ['string', 'boolean'].includes(typeof value[1]) ||
          (typeof value[1] === 'number' && Number.isFinite(value[1])),
      );
      return value[1];
    }
    if (value[0] === 'number') {
      valid(['-0', 'NaN', 'Infinity', '-Infinity'].includes(value[1]));
      return value[1] === '-0' ? -0 : Number(value[1]);
    }
    valid(
      value[0] === 'ref' &&
        Number.isSafeInteger(value[1]) &&
        value[1] >= 0 &&
        value[1] < objects.length,
    );
    return objects[value[1] as number];
  }
  graph.nodes.forEach((node, i) => {
    const keys = new Set<string>();
    for (const pair of node.entries) {
      valid(
        Array.isArray(pair) &&
          pair.length === 2 &&
          typeof pair[0] === 'string' &&
          !keys.has(pair[0]),
      );
      keys.add(pair[0]);
      Object.defineProperty(objects[i], pair[0], {
        value: decode(pair[1]),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    if (node.kind === 'array') valid(objects[i].length === node.length);
  });
  return decode(graph.root);
}

type Snapshot<K, V> = {
  elements: Map<K, V>;
  maybeClone(elements: Map<K, V> | undefined, state: any): Snapshot<K, V>;
};
const observers = new WeakSet<object>();
/** Acquisition copies data before comparison; never use its execution as timing evidence. */
export function observeSnapshotValues<K, V>(prototype: Snapshot<K, V>) {
  valid(!observers.has(prototype), 'Snapshot acquisition is already installed');
  const original = prototype.maybeClone;
  const captures: {
    graph: SnapshotValueGraph;
    previousSize: number;
    incomingSize: number;
    nextSize: number;
    changedIds: K[];
    reusedSnapshot: boolean;
    reusedElements: boolean;
  }[] = [];
  function wrapped(
    this: Snapshot<K, V>,
    elements: Map<K, V> | undefined,
    state: any,
  ) {
    valid(
      elements instanceof Map,
      'Snapshot acquisition requires an input Map',
    );
    const graph = encodeSnapshotValues([[...this.elements], [...elements]]);
    const next = original.call(this, elements, state);
    captures.push({
      graph,
      previousSize: this.elements.size,
      incomingSize: elements.size,
      nextSize: next.elements.size,
      changedIds: [...next.elements]
        .filter(([id, node]) => this.elements.get(id) !== node)
        .map(([id]) => id),
      reusedSnapshot: next === this,
      reusedElements: next.elements === this.elements,
    });
    return next;
  }
  observers.add(prototype);
  prototype.maybeClone = wrapped;
  let disposed = false;
  return {
    captures,
    dispose() {
      if (!disposed) {
        disposed = true;
        observers.delete(prototype);
        if (prototype.maybeClone === wrapped) prototype.maybeClone = original;
      }
      return prototype.maybeClone === original;
    },
  };
}
