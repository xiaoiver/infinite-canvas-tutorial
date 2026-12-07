import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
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
const mermaidRequire = createRequire(
  new URL('../../packages/plugin-mermaid/package.json', import.meta.url),
);
const purifierConsumers = [
  ['canvas Mermaid', mermaidRequire, ['mermaid']],
  [
    'Mermaid-to-Excalidraw',
    mermaidRequire,
    ['@excalidraw/mermaid-to-excalidraw', 'mermaid'],
  ],
  ['Streamdown Mermaid', appRequire, ['@streamdown/mermaid', 'mermaid']],
];
for (const [name, base, chain] of purifierConsumers) {
  const consumerRequire = chain.reduce(requireFrom, base);
  const withPurifier = (check) => {
    // Only the isolated DOM process disables jsdom's optional native Canvas.
    // Exercise the real sanitizer/parser while keeping --ignore-scripts viable.
    execFileSync(
      process.execPath,
      [
        '--require',
        require.resolve('../react/no-canvas.cjs'),
        '--eval',
        `
        const assert = require('node:assert/strict');
        const { JSDOM } = require(${JSON.stringify(require.resolve('jsdom'))});
        const { window } = new JSDOM('<!doctype html>');
        const sanitize = require(${JSON.stringify(
          consumerRequire.resolve('dompurify'),
        )})(window).sanitize;
        try { (${check.toString()})({ window, sanitize }); }
        finally { window.close(); }
      `,
      ],
      { timeout: 15000 },
    );
  };
  test(`${name} prevents template markers reassembling on HTML reparse`, () =>
    withPurifier(({ window, sanitize }) => {
      const document = window.document;
      const marker = '{{DOMPURIFY_AUDIT_PROBE}}';
      const source = '<form><div>{</form><form>{DOMPURIFY_AUDIT_PROBE}</form>}';
      const parse = (html) => {
        const node = document.createElement('div');
        node.innerHTML = html;
        return node;
      };
      const hasMarker = (root) => {
        const walker = document.createTreeWalker(
          root,
          window.NodeFilter.SHOW_TEXT,
        );
        for (let node = walker.nextNode(); node; node = walker.nextNode())
          if (node.nodeValue.includes(marker)) return true;
        return false;
      };
      const original = parse(source);
      // The inert probe must really reassemble without sanitization. This checks
      // parser behavior instead of allowing a vacuously safe fixture to pass.
      assert.equal(hasMarker(original), false);
      assert.equal(hasMarker(parse(original.innerHTML)), true);
      for (const input of [source, original.cloneNode(true)]) {
        const output = sanitize(input, { SAFE_FOR_TEMPLATES: true });
        assert.equal(typeof output, 'string');
        const parsed = parse(output);
        assert.equal(hasMarker(parsed), false, output);
        assert.equal(hasMarker(parse(parsed.innerHTML)), false, output);
      }
    }));
  test(`${name} retains SVG geometry and HTML labels while removing executable markup`, () =>
    withPurifier(({ sanitize }) => {
      const node = sanitize(
        '<svg xmlns="http://www.w3.org/2000/svg" onload="DOMPURIFY_AUDIT_PROBE">' +
          '<defs><marker id="arrow"><path d="M0 0L4 2L0 4Z"/></marker></defs>' +
          '<g class="node"><rect width="80" height="24"/><text dominant-baseline="middle">Flow</text></g>' +
          '<foreignObject width="80" height="24"><div xmlns="http://www.w3.org/1999/xhtml">HTML label</div></foreignObject>' +
          '<a href="javascript:DOMPURIFY_AUDIT_PROBE"><text>link</text></a>' +
          '<script>DOMPURIFY_AUDIT_PROBE</script></svg>',
        {
          ADD_TAGS: ['foreignobject'],
          ADD_ATTR: ['dominant-baseline'],
          // Match Mermaid's explicit SVG-to-HTML integration point.
          HTML_INTEGRATION_POINTS: { foreignobject: true },
          RETURN_DOM: true,
        },
      );
      assert.equal(
        node.querySelector('g.node rect').getAttribute('width'),
        '80',
      );
      assert.equal(node.querySelector('g.node text').textContent, 'Flow');
      assert.equal(
        node.querySelector('g.node text').getAttribute('dominant-baseline'),
        'middle',
      );
      assert.equal(
        node.querySelector('marker path').getAttribute('d'),
        'M0 0L4 2L0 4Z',
      );
      assert.equal(
        node.querySelector('foreignObject div').textContent,
        'HTML label',
      );
      assert.equal(node.querySelector('script'), null);
      assert.equal(node.querySelector('[onload]'), null);
      assert.equal(node.querySelector('a').hasAttribute('href'), false);
    }));
}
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

test('older ESLint keeps its callable minimatch API', () => {
  const eslintRequire = requireFrom(require, 'eslint');
  const minimatch = eslintRequire('minimatch');
  assert.equal(typeof minimatch, 'function');
  assert.equal(minimatch('src/example.js', '**/*.js'), true);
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
const install = gypRequire('./lib/install.js');
const gypMetadata = gypRequire('./package.json');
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
    version: gypMetadata.version,
    package: { installVersion: 9 },
    commands: {
      async remove([version]) {
        rollbacks++;
        fs.rmSync(path.join(devDir, version), { recursive: true, force: true });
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
    await install(f.gyp, [nodeVersion]);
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
    await install(f.gyp, [nodeVersion]);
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
    await assert.rejects(install(f.gyp, [nodeVersion]), error);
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

test('Jest consumers resolve modern synchronous glob interfaces and keep error hints and coverage globs', (t) => {
  const cwd = fixture(t),
    source = path.join(cwd, 'src');
  fs.mkdirSync(source);
  fs.writeFileSync(
    path.join(source, 'add.js'),
    'module.exports = n => n + 1;\n',
  );
  fs.writeFileSync(path.join(source, 'sibling.ts'), 'export {};\n');
  fs.writeFileSync(
    path.join(cwd, 'sample.test.js'),
    `
    test('adds', () => expect(require('./src/add')(1)).toBe(2));
    test('suggests an unconfigured sibling extension', () => {
      expect(() => require('./src/sibling')).toThrow(/sibling\\.ts/);
    });
  `,
  );
  const jestRequire = requireFrom(requireFrom(require, 'jest'), '@jest/core');
  for (const consumer of ['jest-runtime', 'jest-config', '@jest/reporters']) {
    const consumerRequire = requireFrom(jestRequire, consumer);
    assert.equal(consumerRequire('glob/package.json').version, '14.0.6');
    assert.equal(typeof consumerRequire('glob').globSync, 'function');
    assert.deepEqual(consumerRequire('glob').globSync('src/*.js', { cwd }), [
      'src/add.js',
    ]);
  }
  const cli = path.join(
    path.dirname(require.resolve('jest/package.json')),
    'bin/jest.js',
  );
  const config = {
    rootDir: cwd,
    testEnvironment: 'node',
    transform: {},
    moduleFileExtensions: ['js', 'json', 'node'],
    testMatch: ['**/*.test.js'],
    collectCoverageFrom: ['src/*.js'],
    coverageProvider: 'babel',
    coverageReporters: ['json-summary'],
    coverageDirectory: path.join(cwd, 'coverage'),
    coverageThreshold: {
      './src/*.js': {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
      },
    },
  };
  execFileSync(
    process.execPath,
    [cli, '--runInBand', '--coverage', '--config', JSON.stringify(config)],
    { cwd, stdio: 'pipe', timeout: 20000 },
  );
  const coverage = JSON.parse(
    fs.readFileSync(path.join(cwd, 'coverage/coverage-summary.json')),
  );
  assert.equal(coverage.total.lines.pct, 100);
  const project = path.join(cwd, 'project-one');
  fs.mkdirSync(project);
  fs.writeFileSync(
    path.join(project, 'jest.config.cjs'),
    'module.exports = { rootDir: __dirname, testMatch: ["**/*.test.js"] };',
  );
  fs.writeFileSync(
    path.join(project, 'project.test.js'),
    'test("project", () => {});',
  );
  fs.writeFileSync(
    path.join(cwd, 'jest.config.cjs'),
    'module.exports = { projects: ["<rootDir>/project-*"] };',
  );
  const listed = execFileSync(
    process.execPath,
    [cli, '--runInBand', '--listTests', '--json'],
    { cwd, encoding: 'utf8', timeout: 20000 },
  );
  assert.deepEqual(JSON.parse(listed), [path.join(project, 'project.test.js')]);
});

test('Istanbul keeps include/exclude and synchronous/asynchronous file discovery', async (t) => {
  const cwd = fixture(t);
  fs.mkdirSync(path.join(cwd, 'src'));
  fs.mkdirSync(path.join(cwd, 'skip'));
  fs.writeFileSync(path.join(cwd, 'src/add.js'), 'module.exports = 1;');
  fs.writeFileSync(path.join(cwd, 'skip/ignored.js'), 'module.exports = 2;');
  const jestRequire = requireFrom(requireFrom(require, 'jest'), '@jest/core');
  const transformRequire = requireFrom(jestRequire, '@jest/transform');
  const pluginRequire = requireFrom(transformRequire, 'babel-plugin-istanbul');
  assert.equal(pluginRequire('test-exclude/package.json').version, '7.0.1');
  const TestExclude = pluginRequire('test-exclude');
  const filter = new TestExclude({
    cwd,
    include: ['src/**'],
    exclude: ['skip/**'],
    extension: ['.js'],
  });
  assert.equal(filter.shouldInstrument(path.join(cwd, 'src/add.js')), true);
  assert.equal(
    filter.shouldInstrument(path.join(cwd, 'skip/ignored.js')),
    false,
  );
  assert.deepEqual(filter.globSync(), ['src/add.js']);
  assert.deepEqual(await filter.glob(), ['src/add.js']);
});

test('Markdownlint retains directory/pattern discovery and ordinary ignore handling', (t) => {
  const cwd = fixture(t);
  fs.mkdirSync(path.join(cwd, 'docs'));
  fs.writeFileSync(
    path.join(cwd, 'docs/good.md'),
    '# Title\n\nA normal paragraph.\n',
  );
  fs.writeFileSync(path.join(cwd, 'docs/skip.md'), '#Missing heading space\n');
  const cli = require.resolve('markdownlint-cli/markdownlint.js');
  for (const input of ['docs', 'docs/**/*.md'])
    execFileSync(process.execPath, [cli, input, '--ignore', 'docs/skip.md'], {
      cwd,
      stdio: 'pipe',
      timeout: 10000,
    });
});
