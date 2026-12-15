# Playwright suites

Run commands from the repository root. The default `playwright.config.ts` runs
E2E tests. This directory contains the component template and the other suite
configs. Paths in a config, including `webServer.cwd`, resolve from this
directory. Keep Vite commands and test results relative to the repository root.

```sh
pnpm test:browser
pnpm test:react:browser:webkit
pnpm exec playwright test -c playwright/polyline-lod.config.ts
pnpm bench:workflow-input --list
node playwright/bench.mjs core-path-instancing --list
```

## Browser benchmarks

Each scenario selects one spec and one server before Playwright starts.
Some Vite fixtures listen on the same port with different entry points.
`bench.mjs` runs each scenario in a separate process and passes Playwright
flags through. `pnpm bench:camera-replay` runs both `camera-replay` and
`workflow-replay` in order. Use `node playwright/bench.mjs camera-replay`
to run only the first.

To add a scenario, create `scripts/<name>.bench.spec.ts` and add a case to
`benchmarkConfig` in [benchmarks.ts](benchmarks.ts). Choose the matching
fixture and use the default `.test-results/<name>-bench` directory unless an
existing consumer expects another path. Verify the selection with
`node playwright/bench.mjs <name> --list`.
