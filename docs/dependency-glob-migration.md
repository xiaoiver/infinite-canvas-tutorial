# Legacy glob consumer migration

This continues the independent dependency repair in
[#794](https://github.com/xiaoiver/infinite-canvas-tutorial/pull/794), based on
master dd3e196. It contains none of #793's history changes. The low-level audit
command and existing CVE exceptions remain unchanged. No vulnerability
reproduction or new adversarial fixture is part of this migration.

## Installed paths and candidates

The initial pnpm 9.15.9 inventory uses `pnpm why glob -r --depth 20 --json`, with
separate `--prod` and `--optional` captures. Old glob appears only in the private
root's devDependencies and its optional gl dependency. The particle workspace's
dev-only rimraf already uses the modern glob line. No public workspace production
dependency resolves glob 7/8.

| Direct old consumer     | Installed scope                                  | Chosen route                                                                                                                |
| ----------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| @jest/reporters 29.7.0  | Root Jest dev tooling                            | Scoped glob 14.0.6 binding; adapt the coverage reporter to named globSync.                                                  |
| jest-runtime 29.7.0     | Root Jest dev tooling                            | Scoped glob 14.0.6 binding; adapt missing-module sibling hints to named globSync.                                           |
| jest-config 29.7.0      | Root Jest dev tooling                            | Scoped glob 14.0.6 binding; retain its existing named sync alias and project discovery.                                     |
| test-exclude 6.0.0      | Jest/ts-jest through babel-plugin-istanbul 6.1.1 | Use upstream test-exclude 7.0.1, whose public class retains include/exclude and sync/async discovery and uses modern glob.  |
| markdownlint-cli 0.32.2 | Root direct dev dependency                       | Scoped glob 14.0.6 binding; its direct CommonJS sync calls retain the existing CLI/rules.                                   |
| node-gyp 9.4.1          | Root optional gl 6.0.2                           | Use upstream node-gyp 10.3.1 with modern promise glob and filesystem removal. Port the existing tar 8 streaming adaptation. |
| cacache 16.1.3          | gl → node-gyp 9 → make-fetch-happen 10           | Retire this old branch with the node-gyp migration.                                                                         |
| rimraf 3.0.2            | node-gyp 9, cacache 16 and its move-file helper  | Retire these old callback-based paths with the same upstream migration.                                                     |

Glob 7/8 have no published safe patch in the registry. The
[glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) lists 14.0.6.
The root keeps its existing modern-glob override and adds only four explicit
bindings for reviewed synchronous consumers. There is no unconditional override
of every old glob dependency and no replacement that merely changes a package
name/version while retaining its vulnerable implementation.

node-gyp 10 requires Node 16.14 or newer; test-exclude 7 requires Node 18 or newer.
The repository documents Node 24.11.1+ for development and its workflows use Node
22 or 24. Public Core/ECS runtime APIs and engine requirements do not change.
Jest remains version 29, ts-jest retains its version, and MarkdownLint retains
its current rules. This avoids combining a test-framework or lint-rule migration
with the dependency fix.

## Compatibility boundaries

Modern glob's CommonJS module has named exports. Jest's compiled default-import
interop cannot be assumed to produce a default object. The two pnpm patches
change only those consumers' import and synchronous call sites; they do not
replace Jest's loader, coverage implementation or assertions.

The previous verification checked that Jest's resolved glob module itself was
callable, although the reviewed callers use only synchronous discovery. That
assertion is replaced with real Jest child-process checks for missing-module
sibling hints, globbed coverage thresholds and project discovery. It is not
silenced: the actual modern interfaces and resulting behavior are checked.

The upstream node-gyp 10 installer is a public promise function instead of the
old test-only injected-filesystem entry. The existing download, filtering,
checksumming, local tarball and rollback controls call that function and supply
its promise-based removal command. Their content/integrity assertions remain.
The tar 8 streaming patch retains the existing pipeline cancellation, checksum
and rollback behavior and is removed from the retired node-gyp 9 association.

Ordinary Istanbul discovery and MarkdownLint directory/pattern/ignore smoke cases
cover the other changed consumers. Existing dependency verification, tooling,
native build and package/browser CI remain the acceptance gate. Optional gl is
still installed: audit/static/browser jobs use frozen installs with scripts
disabled, while unit, documentation and several build jobs enable install scripts.
Dropping optional dependencies would neither validate those paths nor resolve
an audit of the complete lockfile.

## Validation record

Results are recorded against the final published commit. Passing the audit alone
does not establish native addon or browser behavior; those normal checks must
also finish. Historical #794 results on 5311122 remain a partial cross-spawn-only
repair and must not be relabelled as results for this migration.

Local validation on Node 24.22.3 / pnpm 9.15.9 passes the final frozen install
with scripts disabled and `pnpm audit --audit-level=low` (exit 0). There are no
unignored findings; the summary retains one previously ignored high finding and
the existing exception list is byte-for-byte unchanged. Whole-workspace, prod
and optional why captures all resolve only glob 14.0.6. All 40 workspace importer
records are unchanged. The lock retires 38 old entries and adds 18 native-tooling
and Istanbul entries; remaining package metadata does not change.

The normal dependency verification passes 36 cases. Full tooling passes 281
cases, including those controls and actual browser discovery/grouping. Repository
ESLint, formatting/Markdown and diff checks pass. Ordinary Core regression passes
130 tests in five suites; ECS passes 64 in three. No #793 source/test change is
included. These ECS tests use real scene/history with no-op GPU systems and a
reused same-version Canvas 3.1.0 native build.

The actual gl-resolved node-gyp 10.3.1 CLI also downloads and checksums the matching
Node 24.22.3 headers, compiles a plain N-API addon and loads its value successfully.
That is a build-tool smoke, not a headless-gl/rendering result or Windows
execution. Exact-head normal CI still needs to validate the real headless-gl
build on Node 22, packed packages, documentation and browser shards. No audit
threshold, exception, renderer or export precision is changed.
