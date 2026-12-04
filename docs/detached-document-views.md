# Explicit detached document views

This follows [the controlled runtime plan](workflow-owned-runtime-plan.md) and
[#790](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/790). A first-party
controller needs a data-returning boundary that does not lend live records. The
new optional reads provide that boundary without changing existing mutable
getters, recording policy or default renderer behavior.

## ECS

```ts
const view = api.getNodesSnapshot();
view[0].fills[0].value = 'red'; // changes only this returned view
```

`API.getNodesSnapshot()` structured-clones the complete result of the public
getNodes getter in one operation. It preserves document order, IDs, metadata,
nested values and aliases within the returned graph while detaching them from
the live source. It returns current nodes only, not the Store's retained history
tombstones or app state. Each call returns a fresh mutable view, including for an
empty source. It does not emit notifications or record history.

Custom getter dispatch and its exceptions remain observable. Uncloneable values
raise the host structured-clone error; no partial view is returned or cached, and
the source is not silently normalized. The existing getNodes/getNodeById methods
still lend live records, including their existing nested-mutation behavior.

## Core

```ts
import { serializeNodeSnapshot } from '@infinite-canvas-tutorial/core';
const view = serializeNodeSnapshot(canvas.root);
```

The Core helper serializes the actual Shape/Group tree and structured-clones the
result. Non-serializable Shapes return undefined, matching serializeNode. Tree
order, numeric uids, transforms and serialized attributes keep their existing
representation; no history nonce is manufactured. A view is mutable and
independent of later Shape edits. Structured cloning preserves scalar values
rather than applying JSON normalization. The host must provide structuredClone.
Core's standalone history helper retains its separate nonce eligibility and JSON
clone semantics; this view does not change that contract.

Existing serializeNode behavior and output remain the normal serialization path.
One necessary source-side correction accompanies the helper: encoding a bitmap
pattern now creates the serialized fill object before returning it, instead of
writing width/height/data URL back into the live fill. The live image handle and
its ownership survive success, repeated serialization and encoding failure. The
returned data URL still contains the actual image at its original dimensions.
String-image pattern views are detached by the new helper; no raster cache or
simplified export representation is introduced.

## What the views do not prove

These are complete copies on explicit request, not constant-time revisions,
immutable document owners or atomic transactions. Serialization and getters may
execute user code, and existing errors propagate. Reading a view cannot revoke
an alias previously obtained from a mutable getter, callback, export or custom
StateManagement. No ownership flag is reset and no Snapshot comparison is skipped.
The normal Workflow page and its existing timing driver are unchanged.

A future closed command/internal-read adapter can choose detached observations
at its outward interface, but still needs private source and exact previous
commit ownership, full dirty coverage, queue/notification invalidation and
independent app state. No live producer eligibility, shortcut or speedup is
claimed here. Copy and image-encoding costs belong to these explicit read calls.

## Validation boundary

ECS controls use two real API scene/history owners with no-op GPU systems. They
check nested detachment, alias topology, stable fields/order, retained views,
real Rect edits and undo, unchanged borrowed getters, notifications/history,
source getter errors, clone failures, peer isolation and live-only deletion.
Core controls use real Circle/Group serialization and a native 2D bitmap pattern
for exact data URL/dimension checks, source-handle retention and encoding errors.
Existing ownership, transition and serialization controls remain separate.

No native interaction, heap/GPU-resource or 2400-node performance measurement is
inferred from these controls. A new helper does not establish that the normal
Workflow API can remove its full comparison, and Core Canvas still does not call
the standalone history Snapshot helper.

Local validation passes 65 ECS tests across three suites, 130 Core tests across
five suites, separate backend test typechecks, full repository ESLint, format and
Markdown/diff checks. Thirteen new cases cover the views and bitmap read boundary.
Restoring only the old bitmap assignment block makes both bitmap regressions fail;
the exact passing source is restored afterwards. Node 24.22.3 and pnpm 9.15.9 use
an unchanged frozen lockfile with install scripts disabled locally, plus an
existing same-version Canvas 3.1.0 native build. Native-GL/browser and packed-package
coverage remain exact-head CI; no new interaction benchmark was run.
