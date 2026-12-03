import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(resolve('package.json'));
const script = fileURLToPath(import.meta.url);

function probe() {
  try {
    require('gl');
    return 0;
  } catch (error) {
    console.error(error);
    // bindings exposes tries only after exhausting native binary locations.
    // A missing package, JS error, or another native module must fail directly.
    return Array.isArray(error.tries) &&
      error.tries.some(
        (file) => typeof file === 'string' && basename(file) === 'webgl.node',
      )
      ? 2
      : 1;
  }
}
function resultStatus(result) {
  if (result.error) console.error(result.error);
  if (result.signal)
    console.error(`Native verification terminated by ${result.signal}`);
  return result.status ?? 1;
}
function verify() {
  // Fresh processes prevent a failed require or stale module cache certifying recovery.
  return resultStatus(
    spawnSync(process.execPath, [script, '--probe'], { stdio: 'inherit' }),
  );
}
function reportMakefile() {
  try {
    const root = dirname(require.resolve('gl/package.json'));
    const lines = readFileSync(join(root, 'build/Makefile'), 'utf8').split(
      '\n',
    );
    console.log(`headless-gl Makefile context; Node ${process.version}`);
    for (let i = 374; i < Math.min(lines.length, 420); i++) {
      console.log(`${i + 1}: ${JSON.stringify(lines[i])}`);
    }
  } catch (error) {
    console.error('Cannot read headless-gl build diagnostics:', error.message);
  }
}
function ensureNativeGl() {
  const initial = verify();
  if (initial !== 2) return initial;
  reportMakefile();
  console.log('Missing webgl.node: rebuilding the locked gl package once');
  const rebuilt = resultStatus(
    spawnSync('pnpm', ['rebuild', 'gl'], { stdio: 'inherit' }),
  );
  if (rebuilt !== 0) return rebuilt;
  // pnpm install can tolerate optional build failures. Never tolerate a missing
  // binding here, even if the rebuild command itself reports success.
  return verify();
}
process.exitCode = process.argv[2] === '--probe' ? probe() : ensureNativeGl();
