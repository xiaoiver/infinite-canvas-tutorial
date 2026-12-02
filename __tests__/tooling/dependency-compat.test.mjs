import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const requireFrom = (parent, name) => createRequire(parent.resolve(name));
const rimrafRequire = requireFrom(require, 'rimraf');
const { rimraf, rimrafSync } = require('rimraf');
const { glob } = rimrafRequire('glob');

const fixture = (t) => {
  const cwd = fs.mkdtempSync(path.join(tmpdir(), 'dependency-compat-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  return cwd;
};

test('rimraf retains asynchronous and synchronous glob deletion', async (t) => {
  const cwd = fixture(t);
  for (const name of ['async/a.txt', 'sync/b.txt', 'keep.txt']) {
    const file = path.join(cwd, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'fixture');
  }
  assert.equal(await rimraf('async/*.txt', { glob: { cwd } }), true);
  assert.equal(rimrafSync('sync/*.txt', { glob: { cwd } }), true);
  assert.equal(fs.existsSync(path.join(cwd, 'async/a.txt')), false);
  assert.equal(fs.existsSync(path.join(cwd, 'sync/b.txt')), false);
  assert.equal(fs.readFileSync(path.join(cwd, 'keep.txt'), 'utf8'), 'fixture');
});

test('aborted glob traversal does not keep reading descendant directories', async (t) => {
  const cwd = fixture(t);
  for (let i = 0; i < 8; i++) {
    fs.mkdirSync(path.join(cwd, `child-${i}`, 'nested'), { recursive: true });
  }
  const controller = new AbortController();
  const reason = new Error('stop traversal');
  let reads = 0;
  const instrumentedFs = {
    ...fs,
    readdir(...args) {
      reads++;
      const callback = args.pop();
      fs.readdir(...args, (error, entries) => {
        // Abort after the root read, before the walker receives its children.
        if (!controller.signal.aborted) controller.abort(reason);
        callback(error, entries);
      });
    },
  };
  await assert.rejects(
    glob('**/*', { cwd, fs: instrumentedFs, signal: controller.signal }),
    (error) => error === reason,
  );
  // Allow any incorrectly scheduled background recursion to become observable.
  await delay(50);
  assert.equal(reads, 1, 'the aborted walker must not read child directories');
});

test('glob ignore preprocessing honors the same explicit expansion budget', async (t) => {
  const cwd = fixture(t);
  fs.writeFileSync(path.join(cwd, 'keep.txt'), 'keep');
  fs.writeFileSync(path.join(cwd, 'skip.txt'), 'skip');
  const ignore = Array.from(
    { length: 8 },
    (_, i) => `**/../part${i}/leaf${i}`,
  ).join('/');
  const options = {
    cwd,
    ignore: [ignore],
    braceExpandMax: 16,
    platform: 'linux',
  };
  assert.throws(() => glob.sync('*', options), RangeError);
  await assert.rejects(glob('*', options), RangeError);
  assert.deepEqual(glob.sync('*.txt', { cwd, ignore: ['skip*.txt'] }), [
    'keep.txt',
  ]);
  assert.deepEqual(await glob('*.txt', { cwd, ignore: ['skip*.txt'] }), [
    'keep.txt',
  ]);
  const root = path.join(cwd, 'root{7,8}');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'keep.txt'), 'keep');
  fs.writeFileSync(path.join(root, 'skip.txt'), 'skip');
  const literal = { cwd: root, root, ignore: ['/skip.txt'], platform: 'linux' };
  assert.deepEqual(glob.sync('*.txt', literal), ['keep.txt']);
  assert.deepEqual(await glob('*.txt', literal), ['keep.txt']);
});

const siteRequire = createRequire(
  new URL('../../packages/site/package.json', import.meta.url),
);
const appRequire = createRequire(
  new URL('../../packages/app/package.json', import.meta.url),
);
const consumers = [
  [
    'typescript-eslint',
    require,
    ['@typescript-eslint/parser', '@typescript-eslint/typescript-estree'],
  ],
  [
    'Vue language tools',
    siteRequire,
    ['unplugin-vue-macros', '@vue-macros/volar', '@vue/language-core'],
  ],
  ['ts-morph', appRequire, ['shadcn', 'ts-morph', '@ts-morph/common']],
];

for (const [name, base, chain] of consumers) {
  test(`${name} retains named minimatch APIs with bounded preprocessing`, () => {
    const consumerRequire = chain.reduce(requireFrom, base);
    const { minimatch, Minimatch, escape } = consumerRequire('minimatch');
    for (const literal of ['!config.ts', '#config.ts', 'a[b].ts']) {
      const pattern = escape(literal);
      assert.equal(minimatch(literal, pattern), true);
      assert.equal(minimatch('other.ts', pattern), false);
    }
    assert.equal(minimatch('src/example.ts', '**/*.ts', { dot: true }), true);
    assert.equal(minimatch('src/example.js', '**/*.ts'), false);
    assert.equal(minimatch('data-id', 'data-*'), true);
    assert.equal(new Minimatch('**/*.{ts,tsx}').match('src/example.tsx'), true);
    // The patched matcher rejects an exceeded budget instead of returning
    // a silently truncated set of patterns.
    assert.throws(
      () =>
        new Minimatch(`a/${'**/../b/c/'.repeat(8)}z`, {
          optimizationLevel: 2,
          braceExpandMax: 16,
        }),
      { name: 'RangeError', message: /too many patterns/ },
    );
  });
}

test('older ESLint and glob consumers keep callable minimatch APIs', () => {
  const eslintRequire = requireFrom(require, 'eslint');
  const minimatch = eslintRequire('minimatch');
  assert.equal(typeof minimatch, 'function');
  assert.equal(minimatch('src/example.js', '**/*.js'), true);
  // Jest still uses callback-era glob; the upgrade must not replace that API.
  const jestRequire = requireFrom(requireFrom(require, 'jest'), '@jest/core');
  const runtimeRequire = requireFrom(jestRequire, 'jest-runtime');
  const legacyGlob = runtimeRequire('glob');
  assert.equal(typeof legacyGlob, 'function');
  assert.equal(typeof legacyGlob.sync, 'function');
});

test('Vite blocks denied files even with raw/import query parameters', async (t) => {
  const { createServer } = await import('vite');
  const cwd = fixture(t);
  const sentinel = 'DEPENDENCY_TEST_SECRET=must-not-be-served';
  fs.writeFileSync(path.join(cwd, '.env'), sentinel);
  fs.writeFileSync(
    path.join(cwd, 'index.html'),
    '<!doctype html><title>fixture</title>',
  );
  const server = await createServer({
    configFile: false,
    root: cwd,
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: {
      host: '127.0.0.1',
      port: 0,
      fs: { strict: true, allow: [cwd], deny: ['.env'] },
    },
  });
  t.after(() => server.close());
  await server.listen();
  const address = server.httpServer.address();
  for (const query of ['', '?raw', '?import&raw', '?import&url&inline']) {
    const response = await fetch(
      `http://127.0.0.1:${address.port}/.env${query}`,
    );
    assert.equal(
      response.status,
      403,
      `denied file leaked via ${query || 'plain request'}`,
    );
    assert.equal((await response.text()).includes(sentinel), false);
  }
});

test('the SDK Hono CSRF middleware rejects cross-origin text/ping', async () => {
  const shadcnRequire = requireFrom(appRequire, 'shadcn');
  const sdkRequire = createRequire(
    shadcnRequire.resolve('@modelcontextprotocol/sdk/package.json'),
  );
  const { Hono } = sdkRequire('hono');
  const { csrf } = sdkRequire('hono/csrf');
  const app = new Hono();
  app.use('*', csrf());
  app.post('/ping', (c) => c.text('accepted'));
  const send = (origin) =>
    app.request('https://trusted.example/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'text/ping', Origin: origin },
      body: 'PING',
    });
  assert.equal((await send('https://untrusted.example')).status, 403);
  assert.equal((await send('https://trusted.example')).status, 200);
});

// Resolve through headless-gl without loading its platform-specific binding.
const glRequire = requireFrom(require, 'gl');
const gypRequire = createRequire(glRequire.resolve('node-gyp/package.json'));
const { install } = gypRequire('./lib/install.js').test;
const { Header } = gypRequire('tar/raw');

const archiveEntry = (name, content) => {
  const body = Buffer.from(content);
  const header = new Header({
    path: name,
    type: 'File',
    mode: 0o644,
    size: body.length,
  });
  header.encode();
  return Buffer.concat([
    header.block,
    body,
    Buffer.alloc((512 - (body.length % 512)) % 512),
  ]);
};

const headersArchive = (...entries) =>
  gzipSync(
    Buffer.concat([
      ...entries.map(([name, content]) => archiveEntry(name, content)),
      Buffer.alloc(1024),
    ]),
  );

const nodeVersion = '22.1.0';
const nodeLib = Buffer.from('Windows import library fixture');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const archiveName = `node-v${nodeVersion}-headers.tar.gz`;
const normalHeaders = headersArchive(
  [`node-v${nodeVersion}/include/node/node.h`, 'header fixture'],
  [`node-v${nodeVersion}/include/node/common.gypi`, '{}'],
  [`node-v${nodeVersion}/README.md`, 'must be filtered out'],
);

const nodeGypFixture = async (
  t,
  archive,
  { checksum, truncate = false } = {},
) => {
  const cwd = fixture(t);
  const server = createServer((req, res) => {
    if (req.url === `/v${nodeVersion}/${archiveName}`) {
      res.writeHead(200, { 'Content-Length': archive.length });
      if (truncate) {
        res.write(archive.subarray(0, Math.floor(archive.length / 2)));
        res.end();
      } else {
        res.end(archive);
      }
    } else if (req.url === `/v${nodeVersion}/SHASUMS256.txt`) {
      res.end(
        [
          `${checksum ?? sha256(archive)}  ${archiveName}`,
          ...['x86', 'x64', 'arm64'].map(
            (arch) => `${sha256(nodeLib)}  win-${arch}/node.lib`,
          ),
          '',
        ].join('\n'),
      );
    } else if (/\/win-(x86|x64|arm64)\/node\.lib$/.test(req.url)) {
      res.end(nodeLib);
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const devDir = path.join(cwd, 'headers');
  let rollbacks = 0;
  const gyp = {
    opts: {
      disturl: `http://127.0.0.1:${server.address().port}`,
      noproxy: '127.0.0.1,localhost',
    },
    devDir,
    version: '9.4.1',
    package: { installVersion: 9 },
    commands: {
      remove([version], callback) {
        rollbacks++;
        fs.rmSync(path.join(devDir, version), { recursive: true, force: true });
        callback(null);
      },
    },
  };
  return {
    cwd,
    gyp,
    installed: path.join(devDir, nodeVersion),
    rollbacks: () => rollbacks,
  };
};

test(
  'node-gyp installs downloaded headers with checksum and file filtering',
  { timeout: 10000 },
  async (t) => {
    const f = await nodeGypFixture(t, normalHeaders);
    await install(fs, f.gyp, [nodeVersion]);
    assert.equal(
      fs.readFileSync(path.join(f.installed, 'include/node/node.h'), 'utf8'),
      'header fixture',
    );
    assert.equal(
      fs.readFileSync(
        path.join(f.installed, 'include/node/common.gypi'),
        'utf8',
      ),
      '{}',
    );
    assert.equal(
      fs.readFileSync(path.join(f.installed, 'installVersion'), 'utf8'),
      '9\n',
    );
    assert.equal(fs.existsSync(path.join(f.installed, 'README.md')), false);
    assert.equal(f.rollbacks(), 0);
  },
);

test(
  'node-gyp retains local tarball extraction',
  { timeout: 10000 },
  async (t) => {
    const f = await nodeGypFixture(t, normalHeaders);
    f.gyp.opts.tarball = path.join(f.cwd, archiveName);
    fs.writeFileSync(f.gyp.opts.tarball, normalHeaders);
    // Windows still needs its separate import library and checksum file.
    if (process.platform !== 'win32') f.gyp.opts.disturl = 'http://127.0.0.1:1';
    await install(fs, f.gyp, [nodeVersion]);
    assert.equal(
      fs.readFileSync(path.join(f.installed, 'include/node/node.h'), 'utf8'),
      'header fixture',
    );
    assert.equal(f.rollbacks(), 0);
  },
);

for (const [name, archive, options, error] of [
  [
    'checksum mismatch',
    normalHeaders,
    { checksum: '0'.repeat(64) },
    /checksum/,
  ],
  [
    'truncated download',
    normalHeaders,
    { truncate: true },
    /premature|aborted|closed/i,
  ],
  [
    'invalid gzip',
    Buffer.from([0x1f, 0x8b, 0, 0, 0, 0]),
    {},
    /gzip|compression|unexpected|invalid/i,
  ],
  [
    'no eligible headers',
    headersArchive(['node/README.md', 'ignored']),
    {},
    /fatal problem/,
  ],
  [
    'unsafe archive path',
    headersArchive(['node/../../escape.h', 'escape']),
    {},
    /fatal problem|path|traversal/i,
  ],
]) {
  test(`node-gyp rolls back ${name}`, { timeout: 10000 }, async (t) => {
    const f = await nodeGypFixture(t, archive, options);
    await assert.rejects(install(fs, f.gyp, [nodeVersion]), error);
    assert.equal(fs.existsSync(f.installed), false);
    assert.equal(fs.existsSync(path.join(f.cwd, 'escape.h')), false);
    assert.equal(f.rollbacks(), 1);
  });
}

test('node-gyp download cache retains content and integrity checks', async (t) => {
  const fetchRequire = requireFrom(gypRequire, 'make-fetch-happen');
  const cacache = fetchRequire('cacache');
  const cwd = fixture(t);
  const content = Buffer.from('header cache fixture');
  const integrity = await cacache.put(cwd, archiveName, content);
  assert.deepEqual((await cacache.get(cwd, archiveName)).data, content);
  assert.deepEqual(await cacache.get.byDigest(cwd, integrity), content);
  const info = await cacache.get.info(cwd, archiveName);
  assert.equal(info.size, content.length);
  assert.equal((await cacache.verify(cwd)).badContentCount, 0);
});

test(
  'jsdom retains WebSocket messages and automatic pong responses',
  { timeout: 10000 },
  async (t) => {
    const jsdomRequire = requireFrom(require, 'jsdom');
    const { WebSocket, WebSocketServer } = jsdomRequire('ws');
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    t.after(() => {
      for (const peer of server.clients) peer.terminate();
      return new Promise((resolve) => server.close(resolve));
    });
    await once(server, 'listening');
    const connected = once(server, 'connection');
    const client = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
    t.after(() => client.terminate());
    await once(client, 'open');
    const [peer] = await connected;
    const message = once(peer, 'message');
    client.send('fixture');
    assert.equal((await message)[0].toString(), 'fixture');
    const pong = once(peer, 'pong');
    peer.ping('heartbeat');
    assert.equal((await pong)[0].toString(), 'heartbeat');
  },
);
