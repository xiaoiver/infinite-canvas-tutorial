# Dependency audit refresh

The audit on renderer PR #772 reported 25 findings (21 high, 4 moderate) on
2026-12-02. Its dependency files are identical to master `47a7710`; these findings
are separate from the SDF buffer change.

## Scope

-   `ws` 8.x consumers move from 8.21.3 to 8.23.1. This includes jsdom and the
    application Supabase realtime dependency. Older major versions are not replaced.
-   Modern `minimatch` consumers move from 11.0.1 / 11.0.5 to 11.0.10. The existing
    major-version boundary stays at 7: legacy callable minimatch APIs used by
    ESLint and Jest's callback-era glob remain intact.
-   `tar` moves from 7.5.22 to 8.0.5. The installed consumers are headless-gl's
    node-gyp 9.4.1 and its download cache. The renderer packages do not import tar.

The existing audit exceptions and their four security patches are unchanged.
No finding is newly ignored.

## Why tar needs a caller patch

[tar 8](https://github.com/isaacs/node-tar/releases/tag/v8.0.0) removes the writable
Node stream returned by `extract()` and requires Node 22 or newer. Merely changing
the override breaks node-gyp's streamed header installation.

The pinned `node-gyp@9.4.1` patch changes only the destination of its existing
pipeline to an async function that awaits `tar.extract({ input, ... })`. The input
is the pipeline's async iterable. Download errors, extractor errors and
cancellation stay inside `stream.pipeline`; header filtering, strip, warning
handling, SHA-256 checks and rollback remain in node-gyp. Local `file` extraction
already uses tar 8's supported promise API.

CI jobs previously running Node 20 move to Node 22 so installation and tests use a
supported tar runtime. The development recommendation remains Node 24.11.1 or
newer. The published Core/ECS runtime requirements do not change. This patch can
be removed when node-gyp's upstream tar 8 migration is adopted and the same
compatibility tests pass.

## Reproduction

Use pnpm 9.15.9 and the committed lockfile:

```sh
pnpm install --frozen-lockfile --ignore-scripts
node --test __tests__/tooling/security-patches.test.mjs __tests__/tooling/dependency-compat.test.mjs
pnpm audit --audit-level=low
```

The compatibility tests use the dependencies resolved through actual consumers.
They cover streamed and local header extraction, file filtering and install
markers, checksum rejection, truncated downloads, invalid gzip, archives without
headers, unsafe paths and rollback. Download-cache content/integrity, WebSocket
messages and automatic pong, modern minimatch escaping and legacy APIs are also
checked. These tests use a local HTTP fixture and require no registry downloads.

Native headless-gl compilation, Core/ECS visual tests, installed React 18/19
package checks and the site build remain required CI checks. A passing audit by
itself does not establish compatibility, and this maintenance change makes no
rendering performance claim.

## Local validation

With the frozen candidate lockfile, the focused security/compatibility suite
passes 27/27 on both Node 22.23.5 and Node 24.22.3. The complete tooling suite
passes 242/242 on Node 24.22.3.

`pnpm audit --audit-level=low` exits 0: the only remaining count is the existing
ignored Zod finding, with no unignored advisories. pnpm 9's `--json` mode returns
an empty `advisories` object but still exits 1 for that ignored finding. CI uses
the plain command above; this PR does not change its policy or exception list.

Relevant upstream advisories:

-   [ws automatic-pong memory exhaustion](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)
-   [minimatch literal escaping](https://github.com/advisories/GHSA-c859-jr93-m5j4)
-   [minimatch pattern-cache memory exhaustion](https://github.com/advisories/GHSA-hqmv-qgp3-jx75)
-   [tar path-reservation memory/CPU exhaustion](https://github.com/advisories/GHSA-7c32-79xj-j3jp)
