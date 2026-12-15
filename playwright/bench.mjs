// A separate Playwright invocation per scenario keeps its Vite server and output
// directory isolated. Forward CLI flags to both halves of the paired replay.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const cli = createRequire(import.meta.url).resolve('@playwright/test/cli');
const [scenario, ...args] = process.argv.slice(2);
const runs =
  scenario === 'camera-replay-pair'
    ? ['camera-replay', 'workflow-replay']
    : [scenario];

for (const name of runs) {
  const result = spawnSync(
    process.execPath,
    [cli, 'test', '-c', 'playwright/bench.config.ts', ...args],
    { stdio: 'inherit', env: { ...process.env, PW_BENCH: name } },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
