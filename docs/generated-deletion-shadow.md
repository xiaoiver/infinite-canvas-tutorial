# Baseline-generated deletion records in the shadow

This extends [the private app-state shadow](owned-app-state-shadow.md) with an
optional Node-only deletion value model. Real Snapshot comparison still runs
first and remains authoritative. No runtime package, UI, history/collaboration
format, dependency or default changes.

## Declare intent, then validate the generated record

The write journal's optional `generatedDeletions` mode records explicit removals.
At observation it checks that the ID is absent from the actual live source and
reconstructs the expected deleted payload from its owned previous record. It
observes the real baseline's generated `updated` and `versionNonce` values, checks
an own `isDeleted: true`, the existing version increment, a finite timestamp and a
safe-integer nonce, then compares the complete record. Extra, omitted or changed
payload fields fail validation. Previous versions requiring coercion stay on
fallback. Existing deleted records must stay exactly equal,
including their metadata.

[The reconstruction helper](../__tests__/helpers/generated-deletion-record.ts)
never copies the entire actual record as its expected payload. It does not strip
metadata, normalize differences, stub the clock or replace randomness. Plain-data
admission rejects getters/proxies before reading them. Generated mode requires
ordinary Map containers; unsupported containers keep the existing baseline path.
The pure validation tests use synthetic metadata fixtures, while both backend
contracts generate real tombstones through their actual Snapshot implementations.

Accepted tombstones remain private to the mirror. The actual API document stays
live-only; the mirror does not write canonical data or mutate the real baseline's
snapshot. Previously retained tombstones can enter the mirror only through the
existing explicitly unchecked bootstrap. This does not verify their original
creation or establish runtime ownership.

## Values can agree while snapshot reuse does not

A repeated omission remains observable in the original implementations. Even
when an already deleted record's fields stay equal, the baseline creates another
Map and Snapshot, retaining its existing commit/change signal. The mirror's
complete private input can instead let its own baseline reuse the previous
snapshot. Matching element/state values does not prove those transitions equal.

The journal therefore compares both reuse decisions when the real previous
Snapshot is supplied. `snapshotReuseEquivalent: false` permanently selects
`snapshot-reuse-divergence`, independently of value `equivalent`. Shared Core/ECS
and real ECS tests exercise this with normal generated values. They preserve the
original result, including the stable record's exact nonce/timestamp.

Every report remains `runtimeEligible: false`. Generated-mode reports explicitly
include `generated-values-observed-after-baseline` and
`whole-snapshot-flags-not-modelled`: this is a post-baseline value check, not an
authoritative production writer or a complete Snapshot candidate. Caller-supplied
IDs or previous snapshots are never promoted to a runtime proof.

## Failed, superseded and missing declarations

A removal whose live ID remains present is stale. A missing ID is a no-op and
cannot fabricate a tombstone. A declared write of the same ID cancels its pending
deletion/retained tombstone, including a same-frame delete/resurrection. An
unreported live-node edit stays visible alongside a valid declared removal;
missing deletions cannot be inferred merely from the real result.

Replacement clears intent and retained-ID tracking. Explicit history, exception
and cancellation invalidations clear pending intents. The API fixture registers
capture inside the actual synchronous edit callback, so a cancelled callback
cannot register work. Partial-edit exception tests invalidate the failed journal
explicitly; there is no new rollback or automatic interception of every API path.
Diagnostic reconciliation never removes existing invalidation. Disposal releases
pending and retained IDs and rejects late commands. The ID/record counters are
private-slot checks, not a heap or native-resource measurement.

## Core/ECS controls and scope

[Sixteen shared cases per backend](../__tests__/helpers/generated-deletion-contract.ts)
cover exact metadata, repeated omission/reuse decisions, undeclared deletion,
changed payload, four invalid metadata fields, an unrelated unknown edit,
resurrection, stale intent, history/exception/cancel invalidation, replacement,
retained bootstrap and missing-ID/disposal. Core retains its numeric IDs,
nonce-based eligibility and JSON cloning; ECS keeps string IDs and full value
comparison. Existing state eligibility/alias controls still run unchanged.

[Ten real ECS API cases](../__tests__/ecs/history-generated-deletion.spec.ts)
cover selection removal, both resurrection timings, independent canvases,
undeclared concurrent edits, undo/redo, cancellation/partial failure, remote
replacement, retirement and the default observer mode. These use actual ECS
scene/history systems with no-op GPU systems. They do not establish normal
Workflow ownership, browser rendering or collaboration transport qualification.

[Nine pure helper controls](../__tests__/unit/generated-deletion-record.spec.ts)
check detached reconstruction, omitted payload fields, stable metadata,
getter/proxy admission and own metadata/container requirements. The complete
change adds 51 controls. No new browser, GPU, heap or performance benchmark is
reported for this test-only experiment.

The next gate is a complete candidate transition preserving Map/Snapshot reuse,
change flags, order, app state, generated records and the original commit signal.
The [full transition shadow](full-snapshot-transition-shadow.md) now covers the
unchanged-input subset, including stable omissions, with an independent candidate
and mandatory full-oracle validation. Dirty transitions remain on the baseline.
Runtime source and previous-snapshot ownership still require qualification before
any comparison can be skipped; value agreement in this mirror is insufficient.

Local verification passed 178 ECS tests across eight suites, 106 Core/pure-helper
tests across five suites, 267 tooling tests, full ESLint, separate backend-test
typechecks, existing browser-test typechecking and Markdown checks. Local Jest
used an existing Canvas 3 binary; the real API fixture uses no-op GPU systems.
The frozen lockfile is unchanged. These are correctness controls, not a runtime
performance result.

Focused reproduction after normal workspace installation:

```sh
pnpm exec jest -c jest.ecs.config.js --runInBand --coverage=false \
  --runTestsByPath __tests__/ecs/write-journal.spec.ts \
  __tests__/ecs/history-generated-deletion.spec.ts
pnpm exec jest -c jest.config.js --runInBand --coverage=false \
  --runTestsByPath __tests__/unit/core-write-journal.spec.ts \
  __tests__/unit/generated-deletion-record.spec.ts
```
