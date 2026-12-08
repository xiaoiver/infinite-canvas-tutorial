# Workflow closed caller constructor

## Status and scope

`examples/workflow-canvas/closed.ts` implements the caller-facing portion of
[the controlled source contract](controlled-workflow-source.md), using the actual
first-party factories and engine. It is an internal example entry, exercised by
`workflow-closed.html`, not a package export or a new mode on the shipped page.
The existing page keeps its current input scheduling and engine construction.

The constructor owns recipe construction and texture lifetime. Callers supply a
canvas, a supported primitive count (24, 120, 600 or 2400) and a primitive light
or dark appearance. Subsequent commands accept IDs and numeric coordinates,
view values or dimensions. They accept no Graph, SerializedNode packet, dirty
ID collection, API callback, World, manager or texture handle. Runtime validation
rejects objects without coercion, enumeration or getter evaluation, before
queueing work. Numeric values must remain finite in renderer float precision;
zoom and dimensions must be positive.

This closes the **caller boundary only**. The actual document remains the existing
API's mutable state manager. Default systems still borrow API state; document
observations still call the existing public detached getter. Neither this
constructor nor those getters establish private source ownership. No ownership
flag, Store receipt, previous-snapshot shortcut, comparison bypass or extra
serialized document mirror is introduced. The original full comparison path is
unchanged. There is no performance result or runtime qualification in this change.

## Commands and observations

-   `positionIntent(id, x, y)` updates private logical UI intent synchronously. It
    does not write the applied document. `move(id, x, y)` captures an event's values
    and sends the normal engine command. An older completion never writes its
    coordinates back into intent. Appearance refresh uses the engine's existing
    queued read of the latest intent. The caller remains responsible for issuing
    the final move; this facade does not add event coalescing.
-   `select(id?)`, `setAppearance(mode)`, `view(x, y, zoom)` and
    `resize(width, height)` use the existing engine routes. One appearance operation
    may be pending at a time. A second is rejected rather than interleaving palette
    refreshes; this is a bounded facade contract, not a change to the shipped UI.
-   `replace(count)` uses internally generated recipes and the existing 128-record
    load batches. It rejects while any facade command is pending. While replacing,
    other commands and position intent are rejected. An observation may see a
    partially applied document; replacement is not an atomic transaction or a
    rollback boundary. Engine failures retain their original errors.
-   `counts()` returns fresh scalars, `connections()` detached sampled geometry,
    and `documentSnapshot()` the complete applied document copy with original IDs
    and metadata. `graphSnapshot()` is a detached copy of logical UI intent, which
    can differ from the applied document while a move is pending. It is not a
    canonical serialized source or proof of ownership. No observation returns
    API, App, World, Entity, a live graph or an internal Map.
-   Async writes resolve true after their existing engine completion boundary,
    false when this constructor is retired, and reject on invalid or unsupported
    overlapping requests or engine failure. Completion is not presentation of a
    rendered frame. After disposal async commands return false, while synchronous
    observations and position intent throw. `dispose()` is idempotent and pagehide
    invokes it automatically. Startup cancellation releases late palettes or the
    late engine before exposing a facade. Initial failure is preserved even if
    cleanup also fails.

The logical graph is private UI intent used by the existing factory path. The
single applied serialized document still belongs to the API manager; there is
no duplicate document to certify. Arbitrary JSON admission and private reader,
writer, retirement and Store boundaries remain follow-up work under the
[qualification gate](workflow-owned-runtime-plan.md).

## Validation

`__tests__/ecs/workflow-closed.spec.ts` tests the adapter contract with mocked
engine and texture factories. It covers negative admission without proxy traps,
mutation of returned copies, intent/completion ordering, bounded concurrency,
original errors, cancellation and independent instances. These mocks do not
qualify an owner or validate a renderer.

`__tests__/ecs/workflow-engine-lifetime.spec.ts` additionally uses the actual
engine, Bootstrap, App, API, edit queue and scene systems with GPU setup replaced.
It verifies that a partially reduced 2400-node scene and queued camera navigation
settle on App exit without another frame or bulk-deletion overflow, and palettes
are released. API World-exit tests additionally cover unchanged legacy destroy,
retained document data, cancellation, per-instance isolation, cleanup errors and
absence of new root exports. These are lifecycle checks, not native rendering
or source ownership evidence.

`__tests__/browser/workflow-closed.spec.ts` uses the actual engine,
DefaultPlugins, API manager and document. Chromium and WebKit cover detached
observations, selection, appearance, movement and connection geometry, camera
and resize, 24/2400 replacement, and native GPU/URL/frame cleanup when pagehide
interrupts a real partial replacement. Existing shipped Workflow tests continue
to cover the original UI and its startup/encoding paths.

This example is an ECS application. Core has no corresponding API command queue
or Workflow document manager, so this entry does not fabricate one. The Core
Shape tree and snapshot helpers remain unchanged. Core Canvas.destroy already
retires its plugin hooks; core-input-lifecycle.spec.ts exercises its input teardown
and late completion handling. Those tests and the Core snapshot/serialization
controls remain the compatibility check. A future runtime optimization
must still satisfy both engines' applicable ownership and comparison contracts.
