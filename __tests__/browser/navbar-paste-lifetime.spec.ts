import { expect, type Page } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import {
  installPasteProbe,
  type PasteKind,
} from './fixtures/navbar-paste-probe';
import type {} from './fixtures/navbar-lifecycle';
type Id = 'left' | 'right';
type Retirement =
  | 'detach'
  | 'reconnect'
  | 'switch'
  | 'roundtrip'
  | 'queued'
  | 'destroy'
  | 'unmount';
async function paste(page: Page, side: Id = 'left') {
  const item = page
    .locator('ic-spectrum-canvas')
    .nth(side === 'left' ? 0 : 1)
    .locator('ic-spectrum-top-navbar sp-menu-item[value="paste"]');
  await expect(item).toBeEnabled();
  const trigger = await item.evaluateHandle((element) => {
    const button = document.createElement('button');
    button.textContent = 'Paste clipboard';
    button.onclick = () => {
      element.dispatchEvent(
        new Event('change', { bubbles: true, composed: true }),
      );
      button.remove();
    };
    document.body.append(button);
    return button;
  });
  await page.bringToFront();
  await trigger.asElement()!.click();
  await trigger.dispose();
}
async function enable(page: Page, side: Id = 'left') {
  await page
    .locator('ic-spectrum-canvas')
    .nth(side === 'left' ? 0 : 1)
    .locator('ic-spectrum-top-navbar sp-action-menu[label="Main menu"]')
    .evaluate((element) => element.dispatchEvent(new Event('sp-opened')));
  await expect(
    page
      .locator('ic-spectrum-canvas')
      .nth(side === 'left' ? 0 : 1)
      .locator('ic-spectrum-top-navbar sp-menu-item[value="paste"]'),
  ).toBeEnabled();
}
async function before(page: Page) {
  return page.evaluate(() => ({
    left: window.navbarLifecycle.document('left'),
    right: window.navbarLifecycle.document('right'),
    leftHistory: window.navbarLifecycle.history('left'),
    rightHistory: window.navbarLifecycle.history('right'),
  }));
}
async function retire(page: Page, mode: Retirement) {
  await page.evaluate(async (mode) => {
    if (mode === 'detach' || mode === 'reconnect') {
      await window.navbarLifecycle.detach('left', true);
      if (mode === 'reconnect') await window.navbarLifecycle.reconnect('left');
    } else if (mode === 'switch' || mode === 'roundtrip') {
      if (mode === 'switch') await window.navbarLifecycle.detach('right');
      await window.navbarLifecycle.provide('left', 'right');
      if (mode === 'roundtrip')
        await window.navbarLifecycle.provide('left', 'left');
    } else if (mode === 'queued') window.navbarPasteProbe.queuedDetach = true;
    else if (mode === 'destroy') await window.navbarLifecycle.destroy('left');
    else window.navbarLifecycle.dispose();
  }, mode);
}
function content(
  elements: {
    version?: number;
    versionNonce?: number;
    updated?: number;
    isDeleted?: boolean;
  }[],
) {
  return elements.map(
    ({ version: _v, versionNonce: _n, updated: _u, isDeleted, ...rest }) => ({
      ...rest,
      isDeleted: isDeleted ?? false,
    }),
  );
}
async function unchanged(
  page: Page,
  snapshot: Awaited<ReturnType<typeof before>>,
  destroyed = false,
) {
  for (const id of (destroyed ? ['right'] : ['left', 'right']) as Id[]) {
    expect(
      await page.evaluate((id) => window.navbarLifecycle.document(id), id),
    ).toEqual(snapshot[id]);
    expect(
      await page.evaluate((id) => window.navbarLifecycle.history(id), id),
    ).toEqual(snapshot[id === 'left' ? 'leftHistory' : 'rightHistory']);
  }
}
async function liveRetry(
  page: Page,
  kind: PasteKind,
  mode: Retirement,
  snapshot: Awaited<ReturnType<typeof before>>,
) {
  if (mode === 'detach' || mode === 'queued')
    await page.evaluate(() => window.navbarLifecycle.reconnect('left'));
  const side: Id = mode === 'destroy' ? 'right' : 'left';
  const owner: Id = mode === 'destroy' || mode === 'switch' ? 'right' : 'left';
  await enable(page, side);
  const completed = await page.evaluate(
    () => window.navbarPasteProbe.results.length,
  );
  await paste(page, side);
  await expect
    .poll(() => page.evaluate(() => window.navbarPasteProbe.results.length))
    .toBe(completed + 1);
  expect(
    await page.evaluate(() => window.navbarPasteProbe.results.at(-1)),
  ).toBe(true);
  const after = await page.evaluate(
    (id) => window.navbarLifecycle.document(id),
    owner,
  );
  const added = after.elements.filter(
    (n) => !snapshot[owner].elements.some((old) => old.id === n.id),
  );
  if (kind === 'mermaid') expect(added.length).toBeGreaterThan(2);
  else expect(added.length).toBe(kind === 'nodes' || kind === 'svg' ? 2 : 1);
  if (kind === 'text')
    expect(added.find((n) => n.type === 'text')?.content).toBe(
      'Owned text paste',
    );
  if (kind === 'html')
    expect(added.find((n) => n.type === 'html')?.html).toContain(
      'Owned HTML paste',
    );
  if (kind === 'nodes') {
    expect(added.every((n) => !n.id.startsWith('source-'))).toBe(true);
    expect(added.find((n) => n.type === 'rect')?.parentId).toBe(
      added.find((n) => n.type === 'g')?.id,
    );
  }
  if (kind === 'image')
    expect(added[0]).toMatchObject({ type: 'rect', width: 2, height: 2 });
  if (mode !== 'destroy') {
    const other: Id = owner === 'left' ? 'right' : 'left';
    expect(
      await page.evaluate((id) => window.navbarLifecycle.document(id), other),
    ).toEqual(snapshot[other]);
  }
  expect(
    await page.evaluate((id) => window.navbarLifecycle.focus(id), owner),
  ).toBe(true);
  await page.keyboard.press('Meta+z');
  await page.evaluate((id) => window.navbarLifecycle.settle(id), owner);
  expect(
    content(
      (await page.evaluate((id) => window.navbarLifecycle.document(id), owner))
        .elements,
    ),
  ).toEqual(content(snapshot[owner].elements));
  expect(
    await page.evaluate((id) => window.navbarLifecycle.history(id), owner),
  ).toEqual({ canUndo: false, canRedo: true });
  await page.keyboard.press('Meta+Shift+z');
  await page.evaluate((id) => window.navbarLifecycle.settle(id), owner);
  expect(
    content(
      (await page.evaluate((id) => window.navbarLifecycle.document(id), owner))
        .elements,
    ),
  ).toEqual(content(after.elements));
}
let errors: string[];
test.beforeEach(async ({ page, context, browserName }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'http://127.0.0.1:4175',
    });
  await page.addInitScript(installPasteProbe);
  await page.goto('/navbar-lifecycle.html');
  await page.waitForFunction(
    () =>
      window.navbarLifecycle?.state().listeners.left === 3 &&
      window.navbarLifecycle.state().listeners.right === 3,
  );
  await page.bringToFront();
  await page.evaluate(async (nativeOS) => {
    window.navbarPasteProbe.configure(nativeOS);
    await window.navbarLifecycle.provide('left', 'left');
    await window.navbarLifecycle.select('left');
    await window.navbarLifecycle.select('right');
    window.navbarPasteProbe.attach();
  }, browserName === 'chromium');
});
test.afterEach(async ({ page }) => {
  await page.evaluate(async () => {
    await window.navbarPasteProbe?.release();
    window.navbarLifecycle?.dispose();
  });
  expect(errors).toEqual([]);
});
const cases: [PasteKind, Retirement][] = [
  ...(['text', 'nodes'] as const).flatMap((kind) =>
    (
      [
        'detach',
        'reconnect',
        'switch',
        'roundtrip',
        'queued',
        'destroy',
        'unmount',
      ] as const
    ).map((retirement) => [kind, retirement] as [PasteKind, Retirement]),
  ),
  ...(['svg', 'html', 'image', 'mermaid'] as const).map(
    (kind) => [kind, 'queued'] as [PasteKind, Retirement],
  ),
];
for (const [kind, mode] of cases)
  test(`${kind} navbar paste cannot outlive ${mode}`, async ({ page }) => {
    await page.evaluate((kind) => window.navbarPasteProbe.source(kind), kind);
    await enable(page);
    const snapshot = await before(page);
    await page.evaluate(() => window.navbarPasteProbe.holdRead());
    await paste(page);
    await page.waitForFunction(() => window.navbarPasteProbe.pendingRead);
    await retire(page, mode);
    await page.evaluate(() => window.navbarPasteProbe.release());
    if (mode !== 'unmount')
      await page.evaluate(() => window.navbarLifecycle.settle('right'));
    if (mode === 'queued')
      await expect
        .poll(() => page.evaluate(() => window.navbarPasteProbe.results))
        .toEqual([false]);
    else
      expect(await page.evaluate(() => window.navbarPasteProbe.edits)).toEqual(
        [],
      );
    if (mode !== 'unmount') {
      await unchanged(page, snapshot, mode === 'destroy');
      await liveRetry(page, kind, mode, snapshot);
    }
  });
test('Mermaid module continuation cannot revive a reconnected navbar or fall back to text', async ({
  page,
}) => {
  await page.evaluate(() => window.navbarPasteProbe.source('mermaid'));
  await enable(page);
  const snapshot = await before(page);
  let start!: () => void,
    release!: () => void,
    url = '';
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    /\/packages\/plugin-mermaid\/src\/index\.ts(?:\?|$)/,
    async (route) => {
      url = route.request().url();
      const response = await route.fetch();
      start();
      await gate;
      await route.fulfill({ response });
    },
  );
  try {
    await paste(page);
    await started;
    await retire(page, 'reconnect');
    release();
    await page.evaluate(async (url) => {
      await import(url);
      for (let i = 0; i < 20; i++) await Promise.resolve();
    }, url);
    await unchanged(page, snapshot);
    await liveRetry(page, 'mermaid', 'reconnect', snapshot);
    expect(await page.evaluate(() => window.navbarPasteProbe.styles)).toEqual([
      'left',
    ]);
  } finally {
    release();
  }
});
test('decoded image upload completion cannot revive a reconnected navbar', async ({
  page,
}) => {
  await page.evaluate(() => window.navbarPasteProbe.source('image'));
  await enable(page);
  const snapshot = await before(page);
  await page.evaluate(() => window.navbarPasteProbe.holdImage());
  await paste(page);
  await page.waitForFunction(() => window.navbarPasteProbe.pendingImage);
  await retire(page, 'reconnect');
  await page.evaluate(() => window.navbarPasteProbe.release());
  await page.evaluate(() => window.navbarLifecycle.settle('right'));
  expect(await page.evaluate(() => window.navbarPasteProbe.edits)).toEqual([]);
  await unchanged(page, snapshot);
  await liveRetry(page, 'image', 'reconnect', snapshot);
});

test('clipboard permission failure disables Paste and permits a live retry', async ({
  page,
}) => {
  await page.evaluate(() => window.navbarPasteProbe.source('text'));
  await enable(page);
  const snapshot = await before(page);
  await page.evaluate(() => {
    window.navbarPasteProbe.denyReads = true;
  });
  await page
    .locator('ic-spectrum-canvas')
    .first()
    .locator('ic-spectrum-top-navbar sp-action-menu[label="Main menu"]')
    .evaluate((element) => element.dispatchEvent(new Event('sp-opened')));
  await expect(
    page
      .locator('ic-spectrum-canvas')
      .first()
      .locator('ic-spectrum-top-navbar sp-menu-item[value="paste"]'),
  ).toBeDisabled();
  await unchanged(page, snapshot);
  await page.evaluate(() => {
    window.navbarPasteProbe.denyReads = false;
  });
  await liveRetry(page, 'text', 'reconnect', snapshot);
});
