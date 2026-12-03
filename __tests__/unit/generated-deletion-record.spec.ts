import { isPlainMap } from '../helpers/owned-snapshot-shadow';
import { reconstructDeletionRecord } from '../helpers/generated-deletion-record';

const previous = () => ({
  id: 'a',
  version: 3,
  width: 40,
  extra: undefined,
  nested: { color: 'red' },
});
const generated = () => ({
  ...previous(),
  isDeleted: true,
  version: 4,
  updated: 1234,
  versionNonce: 456,
});

it('reconstructs owned payload plus exact observed generated values', () => {
  const before = previous(),
    actual = generated();
  const result = reconstructDeletionRecord<object>(
    before,
    actual,
  ) as ReturnType<typeof generated>;
  expect(result).toEqual(actual);
  expect(result).not.toBe(actual);
  expect(result.nested).not.toBe(before.nested);
  actual.nested.color = 'external';
  expect(result.nested.color).toBe('red');
});
it.each(['width', 'extra', 'nested'])(
  'rejects omitted or changed %s payload fields',
  (field) => {
    const actual: Record<string, unknown> = generated();
    delete actual[field];
    expect(
      reconstructDeletionRecord<object>(previous(), actual),
    ).toBeUndefined();
  },
);
it('retains stable tombstone metadata exactly instead of issuing a new nonce or time', () => {
  const before = generated();
  expect(reconstructDeletionRecord<object>(before, generated())).toEqual(
    before,
  );
  expect(
    reconstructDeletionRecord<object>(before, {
      ...generated(),
      updated: 9999,
    }),
  ).toBeUndefined();
});
it('rejects accessors and proxies without invoking them', () => {
  const read = jest.fn(() => {
    throw new Error('must not read');
  });
  const actual = generated();
  Object.defineProperty(actual, 'width', { enumerable: true, get: read });
  expect(reconstructDeletionRecord<object>(previous(), actual)).toBeUndefined();
  const proxy = new Proxy(generated(), { ownKeys: read, get: read });
  expect(reconstructDeletionRecord<object>(previous(), proxy)).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
});
it('requires own generated metadata fields', () => {
  const actual: Record<string, unknown> = generated();
  delete actual.version;
  expect(reconstructDeletionRecord<object>(previous(), actual)).toBeUndefined();
});

it('rejects custom/proxy Map containers before inspecting their iteration', () => {
  const read = jest.fn(() => {
    throw new Error('must not iterate');
  });
  const map = new Map();
  Object.defineProperty(map, Symbol.iterator, { get: read });
  expect(isPlainMap(map)).toBe(false);
  expect(isPlainMap(new Proxy(new Map(), { ownKeys: read }))).toBe(false);
  expect(read).not.toHaveBeenCalled();
});

it('keeps previous versions requiring coercion on fallback', () => {
  for (const version of [null, '3', {}]) {
    expect(
      reconstructDeletionRecord<object>(
        { ...previous(), version },
        generated(),
      ),
    ).toBeUndefined();
  }
});
