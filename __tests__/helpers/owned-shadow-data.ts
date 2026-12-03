import { types } from 'node:util';

function nativePrototype(
  proto: object | null,
  ctor: ObjectConstructor | ArrayConstructor | MapConstructor,
) {
  if (!proto || types.isProxy(proto)) return false;
  const value = Object.getOwnPropertyDescriptor(proto, 'constructor')?.value;
  return (
    typeof value === 'function' &&
    !types.isProxy(value) &&
    value.prototype === proto &&
    Function.prototype.toString.call(value) ===
      Function.prototype.toString.call(ctor)
  );
}
function objectPrototype(proto: object | null) {
  return (
    !!proto &&
    !types.isProxy(proto) &&
    Object.getPrototypeOf(proto) === null &&
    nativePrototype(proto, Object)
  );
}

export function isPlainMap(value: unknown): boolean {
  return (
    !types.isProxy(value) &&
    types.isMap(value) &&
    nativePrototype(Object.getPrototypeOf(value), Map) &&
    Reflect.ownKeys(value).length === 0
  );
}

// Admission never invokes a property getter. Proxies are rejected before traps.
// This deliberately narrow domain excludes non-reflexive/non-data values.
export function isPlainData(
  value: unknown,
  active = new Set<object>(),
): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value !== 'object' || types.isProxy(value)) return false;
  if (active.has(value)) return false;
  const array = Array.isArray(value),
    proto = Object.getPrototypeOf(value);
  if (
    array
      ? !nativePrototype(proto, Array) ||
        !objectPrototype(Object.getPrototypeOf(proto))
      : proto !== null && !objectPrototype(proto)
  )
    return false;
  active.add(value);
  try {
    return Reflect.ownKeys(value).every((key) => {
      const d = Object.getOwnPropertyDescriptor(value, key)!;
      return (
        typeof key === 'string' &&
        ((array && key === 'length') ||
          (d.enumerable && 'value' in d && isPlainData(d.value, active)))
      );
    });
  } finally {
    active.delete(value);
  }
}
export function protect(value: unknown, seen = new Set<object>()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  for (const key of Object.keys(value)) protect(value[key], seen);
  // Protect inherited lookups as well as own properties, without freezing globals.
  Object.setPrototypeOf(value, null);
  Object.freeze(value);
}
