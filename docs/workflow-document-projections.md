# Workflow document queries without borrowed records

The built-in Workflow engine needs an Entity for its batching hints and sampled
connection geometry, and scalar counts for its status. Previously these callers
read mutable serialized nodes first. Each `getNodeById(id)` scanned the document
array even though `API` already maintained an ID-to-Entity map.

## Contract

-   `API.getEntity(id)` directly reads that map. The existing SerializedNode form
    remains supported; missing or removed IDs return undefined. The map belongs to
    one API/canvas and follows existing insertion, deletion and history updates.
-   `API.getNodeIds()` returns a fresh string array in the current document order.
    Mutating or retaining that array cannot mutate or retain document records.
    It projects through the existing `getNodes()` dispatch, preserving custom views
    and StateManagement behavior. It still performs an O(N) scan/allocation.
-   Workflow uses direct Entity lookup after updates and for connection samples.
    Counts make one pass over projected IDs from the actual engine document.
    UI graph counts are not substituted for renderer/document validation.

This does not make the whole API immutable or owned. Live getters, observers,
shallow exports/duplication, input aliases and the diagnostic `replayDocument`
remain as audited in [the ownership audit](workflow-snapshot-boundary-audit.md).
The new projection still calls the existing getter internally. No escape tracker,
revision certificate, Snapshot reuse or comparison shortcut is enabled.

## Core and ECS

This lookup chain is specific to ECS's serialized document and Entity map.
[Core Canvas](../packages/core/src/Canvas.ts) exposes a Shape tree directly;
[Shape](../packages/core/src/shapes/Shape.ts) already carries a primitive numeric
uid. Core callers do not need ECS's serialized-node-to-Entity conversion. There
is no new unused Core API or change to either backend's snapshot semantics.
[Core controls](../__tests__/unit/core-owned-snapshot.spec.ts) continue to exercise
real Shape serialization, nested clone isolation and the absence of a certified
history nonce; [snapshot controls](../__tests__/unit/core-history-snapshot.spec.ts)
retain the existing comparison rules.

## Validation

The [ECS document tests](../__tests__/ecs/history-document.spec.ts) cover detached
ID arrays, current order, retained arrays, deletion, undo/redo, replacement/empty
documents, getter dispatch, string/object Entity lookup compatibility, missing
IDs and two-canvas isolation. A throwing getNodes spy proves direct Entity lookup
does not scan the document. Exported document values remain unchanged by reads.

The existing real Workflow browser regressions cover 24/2400 nodes, completed
trusted pointer drags with ordinary/profiled captures, rendered connection
endpoints, navigation, scene replacement, settings/export, palette ownership,
partial-load teardown and download cancellation. They retain native WebGL and
resource assertions.

Timing measurements use the existing completed-drag driver, separately from these
correctness controls. Fewer array scans alone do not demonstrate smoother zoom or
a frame-time improvement. Cloud software WebGL is not a hardware FPS result.
