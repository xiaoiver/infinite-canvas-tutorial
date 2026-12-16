# Default-system scalar reads

## Scope and status

This migration introduces one internal read boundary for three AppState fields:
`penbarSelected`, `cameraZoomFactor` and `filter`. CameraControl uses it for the
current tool and 2D/3D zoom. MeshPipeline uses it for screen filtering and the
whole-canvas rain-effect decision during raster export. Per-node raster export
still consults the requested nodes, without borrowing a global canvas filter.

`api-system-state.ts` is package-private and absent from root/package exports.
Each API registers one lazy forwarding callback. Each migrated read selects a
fixed field; it allocates no AppState copy and retains no returned AppState
object in the consuming system. There is one WeakMap lookup/forwarding call per
read. This is a construction prerequisite, not a measured speedup.

The tool accessor is now named readActivePen because it is shared by camera,
selection, 3D picking, brush/point/arrow/vector drawing and transformer controls.
Twelve additional independent tool reads use the same existing field callback.
Repeated reads and short-circuit positions are preserved, including both Pick3D
checks and DrawBrush's deferred sample check. There is no cached tool value across
these call sites and no extra API callback allocated by this extension.

Mixed reads deliberately remain on their original single getAppState call:
DrawRect.execute builds its style table after reading the tool; DrawPencil.execute
reads freehand settings before its inactive-tool return; Select pointer handling
reads tool/cropping/lassoing together; transformer cursor handling reads rotation,
tool and vector edit mode together. Splitting these into a tool read and another
state read would duplicate getter calls and change observable accessor order.
Rect/pencil compatibility tests preserve those reads and original errors even
when the corresponding drawing tool is inactive.

The production callback still invokes the current public getAppState method
with its original API receiver on every read. Replacing that method or changing
a custom manager after construction remains observable. Field accessors and
errors propagate at their original read points. Structural legacy sources used
by renderer adapters take the same public-getter fallback. An undefined result
does not trigger a second getter read.

The interface is scalar for well-formed AppState. It does not validate or coerce
legacy values: unsupported object-valued fields are forwarded unchanged. Such
values do not become eligible private state through this interface. There is no
admission decision, ownership flag, Store receipt, clone, freeze or sanitized
replacement document here. API.d.ts and root exports remain unchanged.

The actual serialized source remains the existing mutable API manager. The
closed Workflow constructor in #801 still uses that source and public detached
observations. Other default systems, callbacks, normalization, Store preparation
and document export continue to have legacy state/node routes. Full comparisons
remain in place. These migrated reads do not qualify the producer or certify
the previous Snapshot. Further migration must follow
[the runtime qualification gate](workflow-owned-runtime-plan.md).

## Compatibility and evidence

The scalar-read unit tests cover lazy construction, late getter replacement,
API/property receivers, exact property reads without enumeration, undefined and
unsupported legacy values, original errors, instance isolation and absent root
exports. They also exercise the actual MeshPipeline filter read point and the
whole-canvas/per-node raster-export distinction.

Actual ECS 2D and 3D interaction tests temporarily inject a zero zoom factor
through the internal reader and verify the real camera systems consume it,
without rewriting public state or affecting a peer. A native browser filter
case injects a scalar filter into the actual renderer, checks the resulting
translucent pixels, verifies the stored canvas filter is unchanged, then restores
the ordinary forwarding reader and checks unfiltered pixels. These injections
are test diagnostics, not an owned source or an optimized production mode.
Additional real ECS tests verify selection clears through a canvas-local tool
read without changing the stored tool or its peer, and a private tool change
between DrawBrush execution and Last cancels queued samples before commitment.
Restoring ordinary forwarding resumes drawing. A native brush case similarly
suppresses and restores drawing through the reader while retaining the stored
tool. These remain diagnostic injections, not private-source qualification.
Existing wheel, camera, filter, raster, Workflow and resource-lifecycle suites
remain the compatibility controls in Chromium and WebKit.

Core has no ECS AppState reader in these paths.
[CameraControl](../packages/core/src/plugins/CameraControl.ts) already consumes
PluginContext.camera and the scalar getCanvasMode route. Core Selector and
Painter already use that scalar mode route too; this does not establish
private ownership of its publicly reachable Camera or Shapes. Its actual
[Canvas](../packages/core/src/Canvas.ts), renderer and snapshot routes remain
unchanged. Core camera navigation/replay, input lifecycle and snapshot tests
serve as controls; no artificial ECS-style manager or queue is added to Core.
