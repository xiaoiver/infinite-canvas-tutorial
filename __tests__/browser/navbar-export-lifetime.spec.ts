import { Buffer } from 'node:buffer';
import { expect, type Download, type Page } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import type {} from './fixtures/navbar-lifecycle';

declare global {
  interface Window {
    navbarExportProbe: {
      state(): {
        active: number;
        created: number;
        revoked: number;
        anchors: number;
      };
    };
  }
}
function installDownloads() {
  const owned = new Set<string>(),
    active = new Set<string>();
  let created = 0,
    revoked = 0;
  const create = URL.createObjectURL.bind(URL),
    revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (blob) => {
    const url = create(blob);
    if (blob instanceof Blob && blob.type === 'application/json') {
      owned.add(url);
      active.add(url);
      created++;
    }
    return url;
  };
  URL.revokeObjectURL = (url) => {
    if (owned.has(url)) {
      active.delete(url);
      revoked++;
    }
    revoke(url);
  };
  window.navbarExportProbe = {
    state: () => ({
      active: active.size,
      created,
      revoked,
      anchors: document.querySelectorAll('a[download]').length,
    }),
  };
}
async function activate(page: Page, owner: 'left' | 'right') {
  const item = page
    .locator('ic-spectrum-canvas')
    .nth(owner === 'left' ? 0 : 1)
    .locator('ic-spectrum-top-navbar sp-menu-item[value="figma"]')
    .filter({ hasText: 'Figma (.json)' });
  await expect(item).toHaveCount(1);
  await item.evaluate((element) =>
    element.dispatchEvent(
      new Event('change', { bubbles: true, composed: true }),
    ),
  );
}
async function bytes(download: Download) {
  const stream = await download.createReadStream();
  if (!stream) throw new Error('Download has no body');
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}
const retirements = [
  'detach',
  'reconnect',
  'switch',
  'roundtrip',
  'destroy',
  'unmount',
] as const;
for (const retirement of retirements) {
  test(`pending Figma export stays retired after ${retirement}`, async ({
    page,
  }) => {
    const errors: string[] = [],
      downloads: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('download', (download) =>
      downloads.push(download.suggestedFilename()),
    );
    await page.addInitScript(installDownloads);
    await page.goto('/navbar-lifecycle.html');
    await page.waitForFunction(() => {
      const counts = window.navbarLifecycle?.state().listeners;
      return counts?.left === 3 && counts.right === 3;
    });
    // Install the real context bridge before starting the request, so switching
    // APIs below does not also disconnect the navbar.
    await page.evaluate(() => window.navbarLifecycle.provide('left', 'left'));
    const before = await page.evaluate(() => ({
      left: window.navbarLifecycle.document('left'),
      right: window.navbarLifecycle.document('right'),
      leftHistory: window.navbarLifecycle.history('left'),
      rightHistory: window.navbarLifecycle.history('right'),
    }));
    let signalStarted!: () => void,
      release!: () => void,
      moduleURL = '';
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      /\/packages\/plugin-figma\/src\/index\.ts(?:\?|$)/,
      async (route) => {
        moduleURL = route.request().url();
        const response = await route.fetch();
        signalStarted();
        await gate;
        await route.fulfill({ response });
      },
    );
    try {
      await activate(page, 'left');
      await started;
      await page.evaluate(async (retirement) => {
        if (retirement === 'detach' || retirement === 'reconnect') {
          await window.navbarLifecycle.detach('left', true);
          if (retirement === 'reconnect')
            await window.navbarLifecycle.reconnect('left');
        } else if (retirement === 'switch' || retirement === 'roundtrip') {
          await window.navbarLifecycle.provide('left', 'right');
          if (retirement === 'roundtrip')
            await window.navbarLifecycle.provide('left', 'left');
        } else if (retirement === 'destroy')
          await window.navbarLifecycle.destroy('left');
        else window.navbarLifecycle.dispose();
      }, retirement);
      release();
      // Join the same native module promise after the UI's continuation. No
      // private handler is called, and no timeout guesses when cancellation ends.
      await page.evaluate(async (url) => {
        await import(url);
        await Promise.resolve();
      }, moduleURL);
      expect(
        await page.evaluate(() => window.navbarExportProbe.state()),
      ).toEqual({ active: 0, created: 0, revoked: 0, anchors: 0 });
      expect(downloads).toEqual([]);
      if (retirement !== 'unmount') {
        const target = retirement === 'destroy' ? 'right' : 'left';
        const source =
          retirement === 'switch' || retirement === 'destroy'
            ? 'right'
            : 'left';
        if (retirement === 'detach')
          await page.evaluate(() => window.navbarLifecycle.reconnect('left'));
        const expected = await page.evaluate(
          async ({ url, doc }) => {
            const { serializedNodesToFigmaScene } = await import(url);
            return JSON.stringify(
              serializedNodesToFigmaScene(doc.elements, doc.source),
              null,
              2,
            );
          },
          { url: moduleURL, doc: before[source] },
        );
        for (let index = 0; index < 2; index++) {
          const pending = page.waitForEvent('download');
          await activate(page, target);
          const download = await pending;
          expect(download.suggestedFilename()).toBe('my-scene.figma.json');
          expect(await bytes(download)).toBe(expected);
          await expect
            .poll(() => page.evaluate(() => window.navbarExportProbe.state()))
            .toEqual({
              active: 0,
              created: index + 1,
              revoked: index + 1,
              anchors: 0,
            });
        }
        for (const id of (retirement === 'destroy'
          ? ['right']
          : ['left', 'right']) as ('left' | 'right')[]) {
          expect(
            await page.evaluate(
              (id) => window.navbarLifecycle.document(id),
              id,
            ),
          ).toEqual(before[id]);
          expect(
            await page.evaluate((id) => window.navbarLifecycle.history(id), id),
          ).toEqual(id === 'left' ? before.leftHistory : before.rightHistory);
        }
      }
      expect(errors).toEqual([]);
    } finally {
      release();
      await page.evaluate(() => window.navbarLifecycle?.dispose());
    }
  });
}

for (const owner of ['live', 'retired'] as const) {
  test(`Figma module failure respects ${owner} ownership`, async ({ page }) => {
    const warnings: string[] = [],
      errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'warning') warnings.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(installDownloads);
    await page.goto('/navbar-lifecycle.html');
    await page.waitForFunction(() => {
      const counts = window.navbarLifecycle?.state().listeners;
      return counts?.left === 3 && counts.right === 3;
    });
    warnings.length = 0;
    const before = await page.evaluate(() => [
      window.navbarLifecycle.document('left'),
      window.navbarLifecycle.document('right'),
    ]);
    let signalStarted!: () => void,
      release!: () => void,
      moduleURL = '';
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      /\/packages\/plugin-figma\/src\/index\.ts(?:\?|$)/,
      async (route) => {
        moduleURL = route.request().url();
        signalStarted();
        await gate;
        await route.abort('failed');
      },
    );
    try {
      await activate(page, 'left');
      await started;
      if (owner === 'retired')
        await page.evaluate(() => window.navbarLifecycle.detach('left', true));
      release();
      await page.evaluate(async (url) => {
        await import(url).catch(() => {});
        await Promise.resolve();
      }, moduleURL);
      if (owner === 'live') await expect.poll(() => warnings.length).toBe(1);
      else expect(warnings).toEqual([]);
      expect(
        await page.evaluate(() => window.navbarExportProbe.state()),
      ).toEqual({ active: 0, created: 0, revoked: 0, anchors: 0 });
      expect(
        await page.evaluate(() => [
          window.navbarLifecycle.document('left'),
          window.navbarLifecycle.document('right'),
        ]),
      ).toEqual(before);
      await page.evaluate(() => window.navbarLifecycle.edit('right', 170));
      expect(
        await page.evaluate(() => window.navbarLifecycle.focus('right')),
      ).toBe(true);
      await page.keyboard.press('Meta+z');
      await page.evaluate(() => window.navbarLifecycle.settle('right'));
      expect(
        await page.evaluate(() => window.navbarLifecycle.state().widths.right),
      ).toBe(100);
      expect(errors).toEqual([]);
    } finally {
      release();
      await page.evaluate(() => window.navbarLifecycle?.dispose());
    }
  });
}
