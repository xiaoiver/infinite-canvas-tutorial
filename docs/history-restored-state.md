# Restored design variables must not lend history values

The previous-commit audit following
[#792](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/792) found a
specific ECS history escape. Committed Snapshots already copy observed variables,
and AppStateChange.calculate copies them again into its delta. However,
AppStateChange.applyTo spread the inserted partial directly into live app state.
API.setAppState copies or merges the variables table, retaining the nested
variable definitions. A getter or notification can therefore retain a definition
that is also held by the inverse history entry.

A concrete failure needs no mutation of the current source:

1. Start with a red variable and record a change to blue.
2. Undo to red and retain its live definition through getAppState or subscribe.
3. Redo to blue, so the retained red definition is no longer live.
4. Change that inactive definition to green, or change a nested theme condition.
5. Undo again: the old implementation restores the corrupted definition.

The symmetric redo sequence and an undone variable deletion have the same issue.
The current live state and the committed Snapshot copies can stay unchanged
through step 4; testing only those copies misses the retained history delta.

## Minimal restore boundary

[AppStateChange.applyTo](../packages/ecs/src/history/AppStateChange.ts) now copies
the inserted partial's root and structured-clones its variables field **only when
that field is present**. This detaches the whole restored variables graph,
including themed value arrays and shared definitions, before passing it to the
ordinary setter. Cloning uses the same host facility already required by observed
state calculation; no dependency or normalization is added.

Filter-only or selection-only entries do not copy the current variables table.
Unrelated remote definitions and their existing borrowed identity remain intact.
Selection filtering, binding refresh, history visibility, deletion/replacement,
metadata, public getter/notification dispatch and capture policy are unchanged.
Every original Snapshot comparison still runs. The copy belongs to variable
history restoration, not every frame, camera update or ordinary record.

This closes one restoration escape. It does not make the legacy source, previous
Snapshot, history or notifications a certified owner. Existing public references
remain mutable, and earlier aliases cannot be revoked. The controlled producer
still needs the full qualification in the
[runtime plan](workflow-owned-runtime-plan.md); no comparison bypass, dirty-ID
shortcut or interaction speedup is claimed.

## Core and ECS controls

[ECS runtime cases](../__tests__/ecs/history-restored-state.spec.ts) use the real
scene, Store, history and variable-binding systems with two canvases and no-op GPU
systems. Both undo and redo retain definitions through getters and real
notifications, traverse away, mutate the inactive values/theme conditions, then
repeat the traversal. The cases check actual FillLayers colors, untouched wire
bindings, Rect geometry, stable history availability, peer isolation and already
detached committed Snapshots. Deletion and filter-only identity controls cover
empty tables and selective copying.

[Direct delta cases](../__tests__/ecs/history-delta.spec.ts) repeat application
in both directions after mutating a previously returned nested definition. Seven
new controls fail on the old restore implementation; the positive filter-only
control and prior cases pass. The minimal fix makes all seven pass.

Core's current AppState contains only mode and zoom. Its standalone
AppStateChange already returns a fresh root with scalar values, so it has no
matching variable-definition escape. Two added
[Core replay controls](../__tests__/unit/core-history-snapshot.spec.ts) mutate a
returned state and repeat forward/inverse application. They pass before the ECS
fix. Existing incoming-AppState identity, numeric UID/nonce detection, real Shape
serialization and bitmap controls remain unchanged. Core Canvas still does not
call this standalone history helper; no ECS variable model or artificial queue
is introduced into Core.

Two actual-browser cases extend the existing
[group inheritance suite](../__tests__/browser/group-inheritance.spec.ts), already
included in Chromium and WebKit. They retain a real notification definition,
mutate it while inactive, repeat undo/redo and compare the rendered red/blue
pixels, full nodes, variables and history state. No renderer, converter or history
operation is replaced, and no timeouts or CI shards are relaxed.

## Separate audit blocker

The unchanged master lockfile now fails the dependency audit after #792's merge.
The failure lists cross-spawn 6.0.7/7.1.0 and legacy glob 7.2.3, 8.0.3 and 8.1.0. The upstream
[cross-spawn advisory](https://github.com/advisories/GHSA-w3gc-668g-rf8f) identifies
fixed 6.0.8 and 7.1.1 releases; the
[glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) lists 14.0.6.
The existing override already updates newer glob branches, while callback-era
consumers including node-gyp/rimraf, markdownlint-cli and cacache still resolve
glob 7/8. A blanket major override
would require compatibility validation of those consumers and native builds.

This history fix changes no manifests, lockfile or audit ignores. Its dependency
CI remains blocked until that separate prerequisite is safely resolved. The
failure is retained explicitly, not reclassified as a passing check. It is not
an effect of the restoration patch or the Workflow command refactor. No browser
performance measurement is inferred from this correctness work.

## Actual validation

Local Node 24.22.3 / pnpm 9.15.9 validation uses the unchanged frozen lockfile,
install scripts disabled, and a reused same-version Canvas 3.1.0 native build:

-   ECS: 187/187 tests in nine suites, including all seven failing-before controls,
    existing inheritance/binding, runtime reentry, ownership and Workflow cases.
-   Core: 132/132 tests in five suites; its two added scalar controls pass before
    the ECS fix as well.
-   Tooling: 278/278, including actual Chromium/WebKit discovery and grouping.
-   Focused Core/ECS test typechecks, the full browser typecheck, repository ESLint,
    format/Markdown, 17 local links and diff checks pass.

An additional wider ECS test typecheck reports two existing union-property errors
in the unchanged history-inheritance-sync.spec.ts (lines 562 and 805). The failed
log is retained separately; that suite's runtime tests pass. The focused type
check covers the modified tests and production imports, without modifying or
suppressing those older errors.

Native Chromium installation fails with CDN HTTP 403; the browser/packed-package
suites have not run locally. The new real pixel cases require exact-head CI.
Dependency audit still fails for the unchanged versions documented above. No
interaction, CPU-frame, heap or GPU-resource benchmark was run for this fix.
