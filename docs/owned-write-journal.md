# Controlled-write journal against real record boundaries

This is the next executable ownership gate after
[#782](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/782)'s primitive
queries. A Node-only owned mirror receives the complete normalized records for
explicitly declared command IDs. A separate, already executed baseline remains
the authority. The journal checks whether the command declarations reproduced
that baseline's element values and ordered keys.

The implementation lives under `__tests__`. Production packages, Workflow UI,
history/collaboration format, defaults and dependencies are unchanged.

## What the observation proves

[OwnedWriteJournal](../__tests__/helpers/owned-write-journal.ts) extends the
[existing isolated producer](owned-snapshot-prototype.md) with a comparison to an
independent real result, rather than comparing only against its own source.
Admitted finite plain-data writes detach their input records; unsupported inputs
retain the existing baseline fallback. Deletions invalidate the owned revision. Every
observation still runs the candidate's complete baseline, even for an unchanged
reuse proposal, and compares its detached inspection to the real baseline.
Both inspections use structured cloning into the same realm before strict value
comparison, avoiding Jest/host prototype differences. Ordered Map keys are checked
separately. Record metadata is included, without removing nonce/timestamp fields.

A mismatch reports `differingIds` and `orderMismatch`. Diagnostic values can then
be synchronized from the actual source, but `write-journal-divergence` remains
permanent for that journal. Synchronization is not an ownership certificate and
does not authorize a later clean proposal.

Every report has `runtimeEligible: false`. Its explicit reasons include the
legacy mutable source, a runtime previous snapshot not protected by this journal,
and, by default, unmodelled app state. The optional state-value extension below
keeps runtime ownership and whole-snapshot flags unqualified. This is an enforced
limit, not a measured 0% eligibility
rate for the normal Workflow engine. Element-value agreement does not certify
whole-snapshot app state, metadata flags, alias topology or runtime ownership.

## Real ECS integration controls

[The observer](../__tests__/helpers/ecs-write-journal.ts) wraps real API.record and
Snapshot.maybeClone only while the fixture owns it. The original comparator runs
first, and its exact returned result is retained. The mirror never replaces the
real snapshot. Baseline exceptions are rethrown, including the same error object
from a throwing document getter. The observer checks only the watched API;
provided fixture canvases have independent record scopes, including nested record
callbacks. Overlapping installations are rejected, and teardown restores the
original method descriptors and comparator and removes its history listener.

The first explicitly executed no-op observation bootstraps the previous side from
the real snapshot. It is reported as `unchecked-baseline-bootstrap`, never as a
verified write. Command capture is rejected until that observation occurs. This
matters because Store can retain tombstones from an earlier document even when
getNodes returns only the current live records. Tests prime this boundary before
checking any command, so a first omitted command cannot hide in bootstrap.

A command explicitly captures its declared IDs after the API has normalized the
write, before recording. The observer does not scan the source to discover all
changed IDs and then call that a complete journal. Negative controls deliberately
omit an edited ID, mutate retained nested aliases after unrelated/no-op commits,
and mutate aliased submitted input. Those changes reach the real recorder and
must disagree with the mirror.

[Real API tests](../__tests__/ecs/history-write-journal.spec.ts) also cover update
and insertion, no-op records, deletion/resurrection, undo/redo, complete remote
replacement, independent canvases, app-state-only work, cancelled commands,
partial writes followed by exceptions, baseline clone/getter errors and observer
retirement. A history operation can cause multiple record boundaries; the test
checks the complete observed sequence and the actual restored ECS component.
These use the real ECS scene/history systems with the existing no-op GPU fixture;
they are not browser rendering or collaboration transport tests.

## Generated tombstones are an explicit fallback

Omitting a record can make the baseline generate deletion metadata, including a
random nonce and timestamp. Independently running the same algorithm on a mirror
does not guarantee identical generated values. Store also retains omitted
previous records and their ordering. A command-ID list alone does not model this
previous side or those generated values.

In the default mode, any omitted source record therefore adds permanent
`omitted-source-records` fallback. Exact metadata differences remain visible in `differingIds`; they are
not silently classified as proof of a missing application write. Replacement and
history also retain explicit invalidation reasons. Before qualifying these paths,
a future producer must model authoritative generated records and the previous
snapshot, with the existing semantics preserved.

## Core and ECS keep their own eligibility

[The shared contract](../__tests__/helpers/owned-write-journal-contract.ts) runs
nine controls against each actual snapshot implementation: declared/omitted
writes, deletion/resurrection, retained inputs, key order, mutable previous
snapshots, retirement and disposal. Core's unversioned nested edit remains ignored
when its nonce does not change. ECS's complete value comparator still detects the
same edit. There is no conversion to a shared eligibility rule.

[A real Core Circle](../__tests__/unit/core-write-journal.spec.ts) additionally
shows that serialization supplies no certified history nonce and stays on
`unsupported-source` fallback. Core Canvas still uses its Shape model and does
not invoke this history helper. These controls do not create a Core Canvas or
browser-owned producer.

## Validation and next gate

Run the focused tests with the normal repository Jest configurations:

```sh
pnpm exec jest -c jest.ecs.config.js --runInBand --coverage=false \
  --runTestsByPath __tests__/ecs/write-journal.spec.ts \
  __tests__/ecs/history-write-journal.spec.ts __tests__/ecs/owned-snapshot.spec.ts
pnpm exec jest -c jest.config.js --runInBand --coverage=false \
  --runTestsByPath __tests__/unit/core-write-journal.spec.ts \
  __tests__/unit/core-owned-snapshot.spec.ts
```

This adds 30 controls: nine shared cases per backend, eleven real ECS API cases,
and one real Core Shape case. Local verification passed 133 ECS tests across six suites, 69 Core tests across
four suites, 267 tooling tests, full lint, separate backend test typechecks,
existing browser-test typechecking and Markdown checks. The local Jest configs
used an existing Canvas 3 binary; the real API fixture uses no-op GPU systems. There is no new browser/heap/native-resource measurement or speedup
result: no runtime path uses the journal, and it intentionally adds full scans,
clones and checks. The prior
[2400-node Workflow pilot](workflow-document-projections.md#2400-node-completed-drag-pilot)
is evidence for that earlier change only.

The next implementation gate remains an explicit owned producer with controlled
reads/writes, authoritative normalized/generated records, protected previous
snapshots and separately modelled app state. The real Workflow's texture-backed
card/edge pipeline, queues, exports, observer reentrancy, remote updates and
retirement still need qualification before an unchanged Snapshot reuse can run
outside this diagnostic experiment.

The [optional private app-state shadow](owned-app-state-shadow.md) adds explicit
state declarations and independent state-value checks. Default observations stay
element-only, and enabled observations still cannot certify runtime ownership or
whole-snapshot flags. Generated deletion records remain on fallback.

The [optional generated-deletion value model](generated-deletion-shadow.md)
validates explicitly declared removals against the original payload and generated
metadata. It also reports stable-omission Snapshot reuse differences separately
from value agreement. Default observation remains unchanged and every runtime
report stays unqualified.
