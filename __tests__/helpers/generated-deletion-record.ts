import { isDeepStrictEqual } from 'node:util';
import { isPlainData } from './owned-snapshot-shadow';

/**
 * Reconstruct the expected payload from the owned previous record. Only the
 * baseline's generated nonce/time are observed; every resulting field is checked.
 * This is a Node-only value model, never an ownership/reuse certificate.
 */
export function reconstructDeletionRecord<N extends object>(
  previous: N,
  actual: N,
): N | undefined {
  if (!isPlainData(previous) || !isPlainData(actual)) return undefined;
  const before = Object.getOwnPropertyDescriptors(previous);
  const after = Object.getOwnPropertyDescriptors(actual);
  if (after.isDeleted?.value !== true) return undefined;
  if (before.isDeleted?.value === true) {
    return isDeepStrictEqual(structuredClone(previous), structuredClone(actual))
      ? structuredClone(previous)
      : undefined;
  }
  const previousVersion = before.version?.value;
  if (previousVersion !== undefined && typeof previousVersion !== 'number')
    return undefined;
  const version = (previousVersion || 0) + 1;
  if (
    !Number.isFinite(version) ||
    after.version?.value !== version ||
    !Number.isFinite(after.updated?.value) ||
    !Number.isSafeInteger(after.versionNonce?.value)
  )
    return undefined;
  const expected = {
    ...structuredClone(previous),
    isDeleted: true,
    version,
    updated: after.updated.value,
    versionNonce: after.versionNonce.value,
  } as N;
  return isDeepStrictEqual(structuredClone(expected), structuredClone(actual))
    ? expected
    : undefined;
}
