# Explicit source access for node writes

Following the [private prepared-record entry](private-prepared-record.md),
API.updateNode and API.updateNodes now enter runtime-private write methods with
an explicit node-list access parameter. It carries getNodes, setNodes,
getAppState and updateNode. The mutable entry now uses [private forwarding facets](private-mutation-facets.md),
which invoke current public methods on the original API instance. All existing
public getter/setter overrides and their receiver remain active.
The writer does not capture or bind those methods before executing user code:
a getter or earlier item can replace a method used by a later operation.

The private cores use that access for scene reads, source installation,
deserialization variables/theme, ref expansion, edge lookup and final inherited
scene assembly. Batch iteration still dispatches the current public updateNode
for existing elements. Creation still precedes those updates, preserves original
scene order and version generation, and installs the same shallow node list.
The previous batch guard is restored in finally, including nested operations and
failures. An empty batch performs no source reads. Render-only writes keep their
existing updateAppState=false behavior.

This is an internal write-entry prerequisite, not private construction or source
ownership. The same mutable source is used; there is no extra mirror, per-write facet
allocation, new copy pass, writer declaration, source revision, owner,
receipt, comparison shortcut, export or runtime switch. In particular,
mutation and presentation helpers now receive private forwarding facets; their
implementations still dispatch legacy APIs and asset/command routes. Those reads,
callbacks and delayed tasks are not closed by this refactor. No controlled caller is admitted yet. The
[controlled-source contract](controlled-workflow-source.md) still requires those
handoffs, one privately constructed authoritative source and retirement before
unreviewed operations. Merely passing an API as this access argument does not
satisfy that contract.

## Behavioral controls

The [ECS write suite](../__tests__/ecs/node-write-source.spec.ts) uses two real
canvases with the normal document/history systems and a no-op GPU fixture. It
checks dynamic single-writer replacement in a mixed existing/new batch,
creation-before-update order, setter replacement from a getter, nested batches,
original getter/writer/setter errors, completed Transform writes after failure,
restoration of descendant inherited paint, render-only writes, empty input,
undo/redo and isolation. Mutable nested paint aliases intentionally remain
observable on the legacy path. These are preservation controls, not ownership
certificates.

Core has actual mutable Shapes rather than the ECS API Store/write scheduler.
Its [existing boundary suite](../__tests__/unit/core-owned-snapshot.spec.ts) adds
real Circle setter controls: an earlier setter replaces the next Shape's setter,
and a setter performs actual writes before throwing the original error. Completed
writes survive, later writes are not executed, and previously serialized views
stay detached. No artificial Core queue or commit slot is introduced.

The new cases must also pass against the pre-refactor API. Native rendering,
interaction, collaboration, export and resource behavior continue to be checked
by the exact-head browser and packed-package CI. This refactor supplies no new
2400-node performance or ownership qualification result.

The subsequent [mutation/presentation access entries](element-mutation-access.md)
now accept their bounded dependencies internally. Compatibility wrappers still
pass the legacy API; private construction and closed handoffs remain necessary.
