# Workflow command packet boundary

Following [#791](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/791),
the normal [Workflow engine](../examples/workflow-canvas/engine.ts) now submits
writes through an example-private
[command adapter](../examples/workflow-canvas/commands.ts). The engine no longer
passes arbitrary API-receiving mutation callbacks through its local helper.
This is a prerequisite boundary change, with the original full recorder still
running after every command. It introduces no owned mode, proof, dirty journal,
comparison bypass or performance claim.

## Commands and timing

| Engine route                      | Command | Data and ordering                                                                                                 |
| --------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| Load, move, selection             | update  | Structured-clone the complete packet before enqueueing. Card, attached edges and selection stay one edit.         |
| Theme card/edge/selection refresh | refresh | Invoke the engine-private zero-argument factory inside the existing edit phase; clone its result before adoption. |
| Scene replacement omissions       | remove  | Copy IDs before enqueueing; preserve batch order and existing deletion metadata.                                  |
| Appearance state                  | state   | Structured-clone the input patch before enqueueing.                                                               |
| Resize                            | resize  | Capture primitive dimensions and retain the existing queued write phase.                                          |

The distinction between update and refresh is intentional. A submitted drag or
selection packet describes that event and cannot change while it waits. A theme
refresh must read the UI's latest positions at execution; capturing them earlier
could overwrite a later drag. A refresh factory receives no API argument. Its
retained result cannot mutate the adopted document afterwards. These factories
are reviewed first-party closures, not an admission mechanism for arbitrary code.

All commands use the existing API.edit queue with capture NEVER. Empty packets
still reach the ordinary record boundary. Existing batching hints for node rects
and edge paths remain ECS Renderable fields, outside serialized data/history.
Creation still normalizes paths through the existing API. The 128-record load
batches, transient camera queue and late loading view ordering are unchanged.
The adapter adds no scheduler or queue of its own.

API destruction retires the adapter and cancels its pending edits through the
existing queue. Canceled factories never execute; future calls resolve false.
A factory or clone error preserves the original exception and does not adopt a
partial packet. Failures after a real API mutation retain the existing no-rollback
contract. Nested commands remain separate edits on the following tick.

## Remaining ownership gaps

A detached packet only removes its caller's aliases into that packet. The engine
still indexes the UI's mutable Graph, retains its private API, and uses the
normal default systems. Public API getters, custom StateManagement, subscribers,
exports, Store/history and reentrant continuations retain their existing mutable
contracts. The adapter neither revokes those aliases nor owns the exact previous
Snapshot. Even a zero-argument refresh can close over arbitrary external data;
its origin alone never certifies a source revision.

The existing scalar/copied engine observations and logical JSON export remain
unchanged. Detached document views are available for explicitly requested reads;
the engine does not add a full document copy to frame/navigation observations.
No ownership eligibility percentage or performance result is inferred here.
Packet copy cost belongs to each explicit command and must be included in any
future exact-commit interaction comparison. Existing benchmark data remains
historical; no new baseline is substituted.

The next qualification still requires a producer with private normalized source,
exact previous-commit isolation, explicit app-state ownership, complete dirty
coverage and conservative invalidation. The
[controlled runtime plan](workflow-owned-runtime-plan.md) remains the acceptance
criterion. Stop rather than granting authority to API.edit callbacks or to this
adapter's copied inputs.

## Core and ECS validation

The shipped Workflow is ECS-backed. This change uses its real scene/history
systems in two-canvas controls, covering caller/result aliases, execution-time
refresh positions, compound packets and rendering hints, copied deletion IDs,
resurrection/order, state/resize, errors, nested queueing, borrowed subscriber
writes observed by the next full record, and destruction. Existing full history,
source getter/error and detached-view suites remain relevant.

Core has no matching queued Workflow command API. Its live Shape tree and
serializeNodeSnapshot boundary are kept separate; real Group/Circle serialization,
bitmap-handle and standalone history controls are rerun. No artificial Core queue
or nonce is added. Renderer defaults, export precision, package APIs and document
formats are unchanged in both packages.

Native browser coverage belongs to the existing actual Workflow interaction
suite, including 2400-card dragging/connections, scene replacement, selection,
export, appearance changes and palette disposal. Unit fixtures use no-op GPU
systems and cannot establish frame smoothness, native resources or presentation
latency. No performance benchmark is claimed for this boundary refactor.

Local validation passes 89 ECS tests across five suites (including ten new
command cases), 130 Core tests across five suites, three graph tooling tests,
separate backend test typechecks, both example/benchmark typechecks, full
repository ESLint, the actual Workflow production build, formatting/Markdown and
17 local-link checks. Removing only the packet clones makes all three selected
alias controls fail; the exact passing source is restored afterwards. The seven
other cases are excluded only by that negative-control CLI filter, with no
persisted skips.

Node 24.22.3 and pnpm 9.15.9 use an unchanged frozen lockfile, scripts disabled
locally, and a reused same-version Canvas 3.1.0 native build. Chromium installation
fails with HTTP 403 from the browser CDN, so native browser/packed-package suites
are not run locally; exact-head CI remains required. The Workflow build emits its
existing large-chunk warning. No interaction or resource benchmark was run.

The next [source qualification](workflow-source-qualification.md) observes this
actual adapter's record inputs and exact prior Store commit without introducing
a mirror or replacing the baseline result. It records why source capabilities,
observed state and stable omissions still prevent granting a comparison bypass.
