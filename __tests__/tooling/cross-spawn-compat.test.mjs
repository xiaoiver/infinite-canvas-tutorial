import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
for (const consumer of ['npm-run-all', 'eslint']) {
  test(`${consumer} keeps spawn APIs and rejects Windows command separators`, async () => {
    const consumerRequire = createRequire(require.resolve(consumer));
    const spawn = consumerRequire('cross-spawn');
    const args = [
      'space here',
      'quote"inside',
      'trailing\\',
      '%VALUE%',
      '!VALUE!',
      '& | >',
    ];
    const command = [
      '-e',
      'process.stdout.write(JSON.stringify(process.argv.slice(1)))',
      '--',
      ...args,
    ];
    const sync = spawn.sync(process.execPath, command, { encoding: 'utf8' });
    assert.ifError(sync.error);
    assert.equal(sync.status, 0);
    assert.equal(sync.stderr, '');
    assert.deepEqual(JSON.parse(sync.stdout), args);

    const child = spawn(process.execPath, command);
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    assert.equal((await once(child, 'close'))[0], 0);
    assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString()), args);

    // Exercise the published Windows escaper on Linux too. This is a unit
    // contract, not a substitute for executing a .cmd file on Windows.
    const escape = consumerRequire('cross-spawn/lib/util/escape');
    for (const value of ['first\nsecond', 'first\rsecond']) {
      assert.throws(() => escape.command(value), TypeError);
      assert.throws(() => escape.argument(value), TypeError);
    }
    assert.equal(escape.batchArgument('quote"&inside'), '"quote""&inside"');
  });
}
