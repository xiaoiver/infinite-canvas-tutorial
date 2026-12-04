import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** CI correctness smoke only; formal benchmarks retain their clean-source gate. */
export function smokeOwnedSnapshot(root = process.cwd()) {
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const head = git('rev-parse', 'HEAD').trim();
  const manifests = git('ls-tree', '-r', '--name-only', '-z', head)
    .split('\0')
    .filter((path) => basename(path) === 'package.json');
  if (!existsSync(join(root, 'node_modules')))
    throw new Error('Install workspace dependencies before the snapshot smoke');
  // A dirty image fixture is harmless to a separate checkout. Changed dependency
  // manifests would make the shared installation an unqualified prerequisite.
  git('diff', '--quiet', head, '--', 'pnpm-lock.yaml', ...manifests);
  const temporary = mkdtempSync(join(tmpdir(), 'owned-snapshot-smoke-'));
  const checkout = join(temporary, 'checkout');
  let added = false;
  let failed = false;
  let failure;
  try {
    git('worktree', 'add', '--detach', checkout, head);
    added = true;
    // Reuse the exact installation/native builds from this job. Never install,
    // rebuild or copy the earlier tests' modified source into the new checkout.
    const dependencyPaths = new Set([
      'node_modules',
      ...manifests.map((path) => join(dirname(path), 'node_modules')),
    ]);
    for (const path of dependencyPaths) {
      const source = join(root, path);
      if (existsSync(source))
        symlinkSync(
          realpathSync(source),
          join(checkout, path),
          process.platform === 'win32' ? 'junction' : 'dir',
        );
    }
    const output = join(
      resolve(root),
      '.test-results/owned-snapshot-smoke.json',
    );
    mkdirSync(dirname(output), { recursive: true });
    execFileSync('pnpm', ['bench:owned-snapshot'], {
      cwd: checkout,
      stdio: 'inherit',
      env: {
        ...process.env,
        IC_OWNED_REPLAY_SAMPLES: '2',
        IC_OWNED_REPLAY_WARMUPS: '0',
        IC_OWNED_REPLAY_IMPORT_SAMPLES: '1',
        IC_OWNED_REPLAY_OUTPUT: output,
      },
    });
  } catch (error) {
    failed = true;
    failure = error;
  } finally {
    try {
      if (added) git('worktree', 'remove', '--force', checkout);
      rmSync(temporary, { recursive: true, force: true });
    } catch (error) {
      // A cleanup problem must not replace the original test failure.
      if (failed) console.error('Snapshot smoke cleanup failed:', error);
      else {
        failed = true;
        failure = error;
      }
    }
  }
  if (failed) throw failure;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    smokeOwnedSnapshot();
  } catch (error) {
    console.error(error);
    process.exitCode = error.status || 1;
  }
}
