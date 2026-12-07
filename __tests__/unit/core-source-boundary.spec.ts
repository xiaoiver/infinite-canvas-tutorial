import { Circle, Group, serializeNodeSnapshot } from '../../packages/core/src';

it('captures a retained live Shape transform changed outside the declared shape while keeping earlier serialized views detached', () => {
  const root = new Group(),
    first = new Circle({ cx: 10, cy: 20, r: 5, fill: 'red' }),
    other = new Circle({ cx: 30, cy: 40, r: 8, fill: 'blue' });
  root.appendChild(first);
  root.appendChild(other);
  const retained = other.position;
  const previous = serializeNodeSnapshot(root);
  first.cx = 75;
  const intermediate = serializeNodeSnapshot(root);
  retained.x = 90;
  const next = serializeNodeSnapshot(root);
  expect(previous.children[0].attributes.cx).toBe(10);
  expect(intermediate.children[0].attributes.cx).toBe(75);
  expect(next.children[0]).toEqual(intermediate.children[0]);
  expect(previous.children[1].attributes.transform.position.x).toBe(0);
  expect(intermediate.children[1].attributes.transform.position.x).toBe(0);
  expect(next.children[1].attributes.transform.position.x).toBe(90);
  expect(other.position).toBe(retained);
  for (const view of [previous, intermediate, next]) {
    expect(view.children.map((node) => node.uid)).toEqual([
      first.uid,
      other.uid,
    ]);
    expect(view.children[0]).not.toHaveProperty('versionNonce');
    expect(view.children[1]).not.toHaveProperty('versionNonce');
  }
});

it('preserves real serialization getter dispatch when it writes another Shape, without treating a detached view as source ownership', () => {
  const root = new Group(),
    first = new Circle({ r: 5, fill: 'red' }),
    other = new Circle({ cy: 20, r: 8, fill: 'blue' });
  root.appendChild(first);
  root.appendChild(other);
  const previous = serializeNodeSnapshot(root);
  let reads = 0;
  Object.defineProperty(first, 'r', {
    configurable: true,
    get() {
      reads++;
      other.cy = 90;
      return 12;
    },
  });
  try {
    const next = serializeNodeSnapshot(root);
    expect(reads).toBeGreaterThan(0);
    expect(next.children[0].attributes.r).toBe(12);
    expect(next.children[1].attributes.cy).toBe(90);
    expect(other.cy).toBe(90);
    expect(previous.children[0].attributes.r).toBe(5);
    expect(previous.children[1].attributes.cy).toBe(20);
    expect(Object.isFrozen(first)).toBe(false);
    expect(next.children[0]).not.toHaveProperty('versionNonce');
  } finally {
    Reflect.deleteProperty(first, 'r');
  }
  expect(first.r).toBe(5);
  expect(serializeNodeSnapshot(root).children[1].attributes.cy).toBe(90);
});
