# Controlled Workflow snapshots: runtime integration decision

## Decision

After [#787](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/787), do not
ship the unchanged-only shadow as a Workflow drag optimization. The retained
[replay](owned-snapshot-replay.md) shows no benefit while it executes the full
oracle; its dirty transitions propose no unchanged candidates. A moving card and
its connected edges are dirty input. Owning that input would not make this
unchanged-only shortcut applicable to those commits.

The next implementation is a bounded **qualification of the normal Workflow
producer**, followed by a go/no-go decision on sparse dirty commits. Ownership
migration and skipping comparisons are separate changes. The first integration
must retain every original comparison, use a closed command boundary, and expose
no new shortcut or default. Do not add another independent mirror and describe
its eligibility as the application's eligibility.

This is a design change only. Runtime packages, document formats, dependencies, UI and
performance samples remain unchanged. Source references describe master
`64cdc8dec23c38194ecf86f4df890bf2862ed1fd`. This document does not qualify an owned
runtime producer or claim an interaction speedup.

## Evidence and the missing boundary

[API.record](../packages/ecs/src/API.ts) currently builds a Map from public
`getNodes()`. [DefaultStateManagement](../packages/ecs/src/API.ts) lends live
arrays and records; API getters and notifications can retain them. `setNodes`
only slices the input array. IC export and node duplication do not deeply detach
all nested values. These are observed existing behaviors, not permission to
change the legacy mutable interface silently. The complete
[boundary audit](workflow-snapshot-boundary-audit.md) and its negative controls
remain authoritative.

The private API Store does not by itself certify its previous Snapshot:
[Snapshot](../packages/ecs/src/history/Snapshot.ts) exposes a mutable Map when
used directly, [Delta.calculate](../packages/ecs/src/history/Delta.ts) copies
selected property values into deltas without generally deep-cloning them, and
[History](../packages/ecs/src/history/History.ts) retains inverse entries. The
integration must trace delta construction, notification and restoration as well
as source getters. A protected source plus a mutable previous side is insufficient.

The existing Node owner rejects proxies using `node:util`, protects inherited
lookups and supports only a narrow finite plain-data graph. It cannot be imported
into a browser or replaced with a browser check that claims to detect arbitrary
proxies. The browser producer needs a construction boundary of its own.

## First implementation boundary

Start with the normal first-party
[Workflow engine](../examples/workflow-canvas/engine.ts), which already exposes
scalar/copied observations instead of its API. Keep the diagnostic entry and
custom StateManagement on the mutable fallback path. Do not enable the mode on
the shipped page while qualifying it.

The implementation should introduce one package-private producer and an
explicitly controlled command adapter. Names and public configuration are not
committed by this plan. Its authority must come from closure-private capabilities,
not a serialized flag, caller-supplied dirty-ID list, API subclass check, or stack
inspection. A callback passed through public `API.edit` is arbitrary user code;
it cannot obtain authority merely by originating in the example.

Migrate internal reads explicitly in that adapter. Enumerate and review the
actual first-entry read/write call sites before changing API dispatch. Internal
borrowed reads must not escape or mutate records, and do not pass through the
public mutable getter as a trust exception. Preserve public getter overrides and
custom StateManagement dispatch on the legacy path. If the initial integration
cannot meet this separation narrowly, stop and report that result rather than
migrating the whole API in the same PR.

### Owned data and previous commits

The producer holds both the document graph and the exact previously committed
snapshot privately. No external callback, history payload or renderer mutation
may retain writable aliases into either side. A readonly TypeScript type or
`Object.freeze(map)` does not protect Map slots.

Construct admitted values from reviewed first-party factories or explicit parsed
JSON input. Copy at ingress before retaining values. Arbitrary runtime objects,
accessors, proxies, unsupported prototypes, cycles and non-reflexive values such
as NaN remain on the existing baseline without being normalized into eligibility.
Do not replace the old input with a sanitized input on fallback or suppress its
existing errors. If admission can invoke user code, invalidate the in-progress
command before that code runs; an exception cannot leave a clean certificate.

The narrow owned interface returns primitive projections or detached data. It
must not return the API, records, Maps, previous Snapshot or nested delta values.
Detach inputs to explicit writes as well. Existing public callbacks/exports keep
their current behavior on the mutable path. Any intentional new detached
interface needs its own documented contract and tests; changing clone IDs is not
a substitute for detaching a same-ID view.

For previous snapshots, bind proofs to the exact Store commit, not an equal
mirror. Audit all places that can receive snapshot-derived values, including
history restoration and reentrant notifications. Do not freeze the legacy
Snapshot in place: its observable descriptor shape and callers' current mutation
semantics are part of the differential controls. If previous-side isolation
requires a wider history migration, make that a separate prerequisite PR.

### Revisions and generated values

A private one-use proof binds owner identity, document epoch, source revision,
previous commit identity and observed app-state revision. Use opaque stamps; do
not trust public nonces, timestamps, hashes or render dirty flags. Replacement,
retirement or an actual mutable escape retires every outstanding proof.

For a controlled mutation, capture the **authoritative normalized records** for
its declared IDs before committing. Track additions, changed records and
membership/order changes separately. Deletion metadata must come from the same
authoritative operation, exactly once; a second shadow deletion must not invent
another timestamp or nonce. Retain Store tombstones and stable-omission signals.
Unknown or missed writes must be detected by the original comparator and
permanently disqualify the epoch.

Observed ECS state remains filter, selection and variables, using the actual
[ObservedAppState projection](../packages/ecs/src/history/ObservedAppState.ts).
Own it separately. Camera changes do not prove document stability. An element
proof alone cannot authorize reusing a whole Snapshot after a state change.

## State machine and fallback

Start in mutable baseline mode. Admission may create a new, detached epoch; it
must not clear the taint of an old epoch with retained aliases. Qualification
commits always execute the full comparator and adopt only its original result.
The initial implementation has no branch that skips that call.

| Event                                                              | Required handling during qualification                                                     |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Closed, declared command                                           | Update the private revision; compare the independent proposal with the full result.        |
| Unchanged closed command                                           | Check exact reuse, including cached metadata and app-state identity.                       |
| Dirty card/edge command                                            | Record explicit dirty IDs; baseline remains authoritative; never label it unchanged.       |
| Stable omission                                                    | Require a fresh Map/Snapshot and preserved tombstone records/order when the baseline does. |
| Public getter/callback/diagnostic alias, custom manager            | Use mutable baseline; exposure permanently disqualifies that epoch.                        |
| Unmodelled API edit, system write, undo/redo or remote replacement | Invalidate before execution; keep the current full-comparison behavior.                    |
| Exception after partial mutation                                   | Invalidate; preserve current error and no-rollback semantics.                              |
| Canceled queued operation                                          | Never apply it; discard its proof without reviving an older source.                        |
| Reentrant callback, superseding command or destruction             | Discard stale completion; no old Snapshot or authority may be reinstalled.                 |

Undo/redo, remote replacement and imported documents may start a **new** owned
epoch only after independent detachment and admission, with its cost reported.
During the first qualification, conservative permanent fallback is acceptable;
quietly resetting an escape bit is not. Disposal releases graphs, proof tables,
observers and queued continuations. Counters are not heap-retention measurements.

## Measurements that decide whether to continue

First run deterministic correctness and actual native interaction controls; then
collect ordinary and separately observed captures on clean exact commits with
identical lockfiles, browser versions and workloads. Retain failed qualification
results and complete samples. Do not time a different diagnostic entry and call
it the normal producer.

Report three distinct counts for each operation: all record boundaries,
owned-qualified boundaries, and proposed shortcut boundaries. Include the full
fallback-reason distribution. An exact value match is neither an ownership proof
nor a shortcut. Report unchanged and dirty commits separately; do not hide a zero
dirty hit rate in an overall percentage inflated by no-op calls.

Use the existing 2400-card/2400-edge workload and
[completed native drag protocol](workflow-completed-drag.md), plus continuous
zoom/pan. Record actual visible cards/edges, complete engine wall-time p50/p95,
input-receipt-to-completion, ordinary/probed mode, full sample counts, drawcalls,
indices, uploads, allocated buffer bytes and teardown counters. Scope CPU profiling
separately; engine elapsed is not sampled CPU usage, GPU duration or presentation
latency. Report heap evidence only if actually collected.

Keep admission, per-write copying/protection, comparison, delta/notification and
history costs separate. Repeat several clean serial processes per source and
retain their run order. The old Node/Jest results are historical inputs to this
decision, not a browser performance baseline for the new dependency tree.

Stop an unchanged-only runtime proposal if useful interaction commits remain
ineligible or ownership costs erase a repeatable benefit. Proceed to a bounded
sparse-dirty candidate only if the exact real producer proves complete dirty
coverage, previous-side ownership, generated metadata and order. That candidate
needs independent differential acceptance before removing any full scan. A
smaller allocation count or a passing mirror is not an acceptance criterion.

## Core and ECS acceptance

| Backend | Initial integration                                                                    | Required control                                                                                                                 |
| ------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| ECS     | Qualify one closed Workflow producer while all baseline comparisons remain enabled.    | Actual Store notifications, history, cancellation, collaboration, export, two-canvas isolation, native interaction and disposal. |
| Core    | Keep actual Shape mutation/serialization and nonce-based standalone history semantics. | Run real serialized Shape controls plus matched native navigation/edit/export/lifecycle workloads; report them separately.       |

[Core Canvas](../packages/core/src/Canvas.ts) owns a mutable Shape tree and does
not call its standalone history helper. Do not invent nonces for serialized
Shapes, attach an ECS owner to Core, or claim Core benefits from ECS helper
changes. A later Core shortcut requires its own controlled Shape mutation and
serialization producer. Rendering changes still require both backend paths;
shared semantics do not require making different live models identical.

A first implementation PR is reviewable only with a complete call-site/alias
inventory for its closed boundary, executable retained-alias negative controls,
exact full-transition differential checks, source/previous-side invalidation and
cleanup tests, and explicit eligibility/fallback results. Dirty and state edits,
addition/deletion/resurrection, order, stable omissions, exceptions, nested queues,
undo/redo, remote replacement, exports and disposal must keep existing behavior.
Reuse the established Core/ECS correctness suites rather than replacing their
backend-specific rules with a shared weaker comparison.

This plan permits an integration to fail qualification. That outcome should keep
the baseline and identify the unmet boundary; it must not be converted into a
production optimization claim. Default changes and a full-scan bypass belong in
a later PR after real correctness and performance evidence.

## First boundary implementation

The [runtime boundary controls](workflow-runtime-boundaries.md) now trace the
engine/API continuations and exercise actual getter dispatch, post-comparison
subscriber writes, history restoration detachment, and Core Shape serialization.
They narrow the required migration but do not yet qualify an owned runtime epoch.

## Source interface contract

Following the first-entry qualification, the
[controlled-source contract](controlled-workflow-source.md) specifies private
construction, a closed primitive-command facade, one authoritative source and
binding to the exact Store commit. It defines default-system/UI migration,
legacy retirement and separate Core acceptance. Its implementation slices retain
the full comparator and do not enable the mode on the shipped page.
