import { expect, type Page } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import { installMenuProbe } from './fixtures/context-menu-probe';
import { installCutProbe } from './fixtures/navbar-cut-probe';
import { installPasteProbe } from './fixtures/navbar-paste-probe';
import type {} from './fixtures/context-menu-lifecycle';
type Id = 'left' | 'right';
type Retirement =
  | 'detach'
  | 'reconnect'
  | 'switch'
  | 'roundtrip'
  | 'queued'
  | 'destroy'
  | 'unmount';
const menu = (page: Page) =>
  page
    .locator('ic-spectrum-canvas')
    .first()
    .locator('ic-spectrum-context-menu');
async function snapshot(page: Page) {
  return page.evaluate(() => ({
    left: window.navbarLifecycle.document('left'),
    right: window.navbarLifecycle.document('right'),
    leftHistory: window.navbarLifecycle.history('left'),
    rightHistory: window.navbarLifecycle.history('right'),
  }));
}
async function retire(page: Page, mode: Retirement) {
  await page.evaluate(async (mode) => {
    const h = window.contextMenuLifecycle;
    if (mode === 'detach' || mode === 'reconnect') {
      await h.detach('left');
      if (mode === 'reconnect') await h.reconnect('left');
    } else if (mode === 'switch' || mode === 'roundtrip') {
      await h.detach('right');
      await h.provide('left', 'right');
      if (mode === 'roundtrip') await h.provide('left', 'left');
    } else if (mode === 'destroy') await h.destroy('left');
    else if (mode === 'unmount') h.dispose();
  }, mode);
}
async function unchanged(
  page: Page,
  before: Awaited<ReturnType<typeof snapshot>>,
  mode: Retirement,
) {
  if (mode === 'unmount') return;
  for (const id of (mode === 'destroy'
    ? ['right']
    : ['left', 'right']) as Id[]) {
    expect(
      await page.evaluate((id) => window.navbarLifecycle.document(id), id),
    ).toEqual(before[id]);
    expect(
      await page.evaluate((id) => window.navbarLifecycle.history(id), id),
    ).toEqual(before[id === 'left' ? 'leftHistory' : 'rightHistory']);
  }
}
function content(
  nodes: {
    version?: number;
    versionNonce?: number;
    updated?: number;
    isDeleted?: boolean;
  }[],
) {
  return nodes.map(
    ({ version: _v, versionNonce: _n, updated: _u, isDeleted, ...rest }) => ({
      ...rest,
      isDeleted: isDeleted ?? false,
    }),
  );
}
async function undoRedo(
  page: Page,
  id: Id,
  before: Awaited<ReturnType<typeof snapshot>>,
) {
  const after = await page.evaluate(
    (id) => window.navbarLifecycle.document(id),
    id,
  );
  await page.evaluate((id) => window.navbarLifecycle.focus(id), id);
  await page.keyboard.press('Meta+z');
  await page.evaluate((id) => window.navbarLifecycle.settle(id), id);
  expect(
    content(
      (await page.evaluate((id) => window.navbarLifecycle.document(id), id))
        .elements,
    ),
  ).toEqual(content(before[id].elements));
  expect(
    await page.evaluate((id) => window.navbarLifecycle.history(id), id),
  ).toEqual({ canUndo: false, canRedo: true });
  await page.keyboard.press('Meta+Shift+z');
  await page.evaluate((id) => window.navbarLifecycle.settle(id), id);
  expect(
    content(
      (await page.evaluate((id) => window.navbarLifecycle.document(id), id))
        .elements,
    ),
  ).toEqual(content(after.elements));
}
let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(installMenuProbe);
  await page.addInitScript(installPasteProbe);
  await page.goto('/context-menu-lifecycle.html');
  await page.waitForFunction(
    () =>
      window.navbarLifecycle?.state().listeners.left === 3 &&
      window.navbarLifecycle.state().listeners.right === 3,
  );
  await page.bringToFront();
  await page.evaluate(async () => {
    window.navbarPasteProbe.configure(false);
    await window.navbarPasteProbe.source('text');
    await window.contextMenuLifecycle.boot();
  });
});
test.afterEach(async ({ page }) => {
  await page.evaluate(async () => {
    await window.navbarCutProbe?.release();
    await window.navbarPasteProbe?.release();
    await window.contextMenuLifecycle?.release();
    window.contextMenuLifecycle?.dispose();
  });
  expect(errors).toEqual([]);
});
for (const kind of ['cut', 'paste'] as const)
  for (const mode of [
    'detach',
    'reconnect',
    'switch',
    'roundtrip',
    'queued',
    'destroy',
    'unmount',
  ] as const)
    test(`native ${kind} cannot outlive ${mode}`, async ({ page }) => {
      const before = await snapshot(page);
      // Cut queues synchronously after protected DataTransfer writes. Paste
      // snapshots its protected native data before awaiting parsing.
      const received = await page.evaluate(
        async ({ kind, mode }) => {
          window.contextMenuLifecycle.queuedDetach = mode === 'queued';
          const received = window.contextMenuLifecycle.clipboard(kind);
          if (mode !== 'queued') {
            // Retire in this dispatch turn, before the real ECS edit queue runs.
            const h = window.contextMenuLifecycle;
            if (mode === 'detach' || mode === 'reconnect') {
              await h.detach('left');
              if (mode === 'reconnect') await h.reconnect('left');
            } else if (mode === 'switch' || mode === 'roundtrip') {
              void h.detach('right');
              await h.provide('left', 'right');
              if (mode === 'roundtrip') await h.provide('left', 'left');
            } else if (mode === 'destroy') await h.destroy('left');
            else h.dispose();
          }
          return received;
        },
        { kind, mode },
      );
      expect(received.prevented).toBe(true);
      if (kind === 'cut')
        expect(JSON.parse(received.written)).toMatchObject([
          { id: 'left', type: 'rect' },
        ]);
      if (mode !== 'unmount')
        await page.evaluate(() => window.navbarLifecycle.settle('right'));
      if (kind === 'cut' || mode === 'queued')
        await expect
          .poll(() => page.evaluate(() => window.contextMenuLifecycle.results))
          .toEqual([false]);
      else
        expect(
          await page.evaluate(() => window.contextMenuLifecycle.edits),
        ).toEqual([]);
      await unchanged(page, before, mode);
      if (mode === 'unmount') return;
      if (mode === 'detach' || mode === 'queued')
        await page.evaluate(() =>
          window.contextMenuLifecycle.reconnect('left'),
        );
      const id: Id = mode === 'switch' || mode === 'destroy' ? 'right' : 'left';
      await page.evaluate(
        ({ kind, id }) => window.contextMenuLifecycle.clipboard(kind, id),
        { kind, id },
      );
      await expect
        .poll(() =>
          page.evaluate(() => window.contextMenuLifecycle.results.at(-1)),
        )
        .toBe(true);
      const after = await page.evaluate(
        (id) => window.navbarLifecycle.document(id),
        id,
      );
      if (kind === 'cut')
        expect(after.elements.find((n) => n.id === id)).toBeUndefined();
      else
        expect(after.elements.find((n) => n.type === 'text')?.content).toBe(
          'Owned context paste',
        );
      await undoRedo(page, id, before);
    });
test('native listeners retire synchronously on API change and reconnect once', async ({
  page,
}) => {
  const baseline = await page.evaluate(() =>
    window.contextMenuLifecycle.counts(),
  );
  const immediate = await page.evaluate(() =>
    window.contextMenuLifecycle.provide('left', 'right'),
  );
  for (const type of Object.keys(baseline.left)) {
    expect(immediate.left[type]).toBe(baseline.left[type] - 1);
    expect(immediate.right[type]).toBe(baseline.right[type]);
  }
  const rebound = await page.evaluate(() =>
    window.contextMenuLifecycle.counts(),
  );
  for (const type of Object.keys(baseline.left))
    expect(rebound.right[type]).toBe(baseline.right[type] + 1);
  await page.evaluate(() =>
    window.contextMenuLifecycle.provide('left', 'left'),
  );
  expect(
    await page.evaluate(() => window.contextMenuLifecycle.counts()),
  ).toEqual(baseline);
  await page.evaluate(() => window.contextMenuLifecycle.detach('left'));
  for (const [type, count] of Object.entries(
    (await page.evaluate(() => window.contextMenuLifecycle.counts())).left,
  ))
    expect(count).toBe(baseline.left[type] - 1);
  await page.evaluate(() => window.contextMenuLifecycle.reconnect('left'));
  expect(
    await page.evaluate(() => window.contextMenuLifecycle.counts()),
  ).toEqual(baseline);
});
for (const mode of ['reconnect', 'roundtrip', 'destroy', 'unmount'] as const)
  test(`delayed genuine overlay cannot revive ${mode}`, async ({ page }) => {
    await page.evaluate(() => {
      window.contextMenuLifecycle.holdOverlay();
      window.contextMenuLifecycle.open();
    });
    await page.waitForFunction(
      () => window.contextMenuLifecycle.overlayState().pending,
    );
    await retire(page, mode);
    await page.evaluate(() => window.contextMenuLifecycle.releaseOverlay());
    await expect
      .poll(() =>
        page.evaluate(
          () => window.contextMenuLifecycle.overlayState().overlays[0],
        ),
      )
      .toEqual({ connected: false, open: false, disabled: true });
    if (mode === 'reconnect' || mode === 'roundtrip') {
      await page.evaluate(() => window.contextMenuLifecycle.open());
      await expect(menu(page).locator(':scope > sp-overlay')).toHaveCount(1);
      await expect(menu(page).locator(':scope > sp-overlay')).toHaveAttribute(
        'open',
        '',
      );
    }
  });
test('native right click stays open, availability updates and active overlay closes on rebind', async ({
  page,
}) => {
  const canvas = page.locator('ic-spectrum-canvas').first().locator('canvas');
  await canvas.click({ button: 'right', position: { x: 200, y: 150 } });
  await expect(menu(page).locator('sp-menu-item[value="paste"]')).toBeEnabled();
  await expect(menu(page).locator(':scope > sp-overlay')).toHaveAttribute(
    'open',
    '',
  );
  const stale = await menu(page)
    .locator('sp-menu-item[value="cut"]')
    .elementHandle();
  const before = await snapshot(page);
  await page.evaluate(() =>
    window.contextMenuLifecycle.provide('left', 'right'),
  );
  await expect(menu(page).locator(':scope > sp-overlay')).toHaveCount(0);
  await stale!.evaluate((e) =>
    e.dispatchEvent(new Event('change', { bubbles: true, composed: true })),
  );
  await unchanged(page, before, 'switch');
  await stale!.dispose();
  await page.evaluate(() => {
    window.navbarPasteProbe.denyReads = true;
    window.contextMenuLifecycle.open('right');
  });
  await expect(
    menu(page).locator('sp-menu-item[value="paste"]'),
  ).toBeDisabled();
});
test('newest overlay wins while earlier public factory completion is held', async ({
  page,
}) => {
  await page.evaluate(() => {
    window.contextMenuLifecycle.holdOverlay();
    window.contextMenuLifecycle.open();
  });
  await page.waitForFunction(
    () => window.contextMenuLifecycle.overlayState().pending,
  );
  await page.evaluate(() => window.contextMenuLifecycle.open());
  await expect(menu(page).locator(':scope > sp-overlay')).toHaveCount(1);
  await page.evaluate(() => window.contextMenuLifecycle.releaseOverlay());
  await expect
    .poll(() =>
      page.evaluate(
        () => window.contextMenuLifecycle.overlayState().overlays[0],
      ),
    )
    .toEqual({ connected: false, open: false, disabled: true });
  await expect(menu(page).locator(':scope > sp-overlay')).toHaveCount(1);
});
test('menu paste read cannot survive detach and a genuine live retry remains undoable', async ({
  page,
}) => {
  await page.evaluate(() => window.contextMenuLifecycle.open());
  const paste = menu(page).locator('sp-menu-item[value="paste"]');
  await expect(paste).toBeEnabled();
  const before = await snapshot(page);
  await page.evaluate(() => window.navbarPasteProbe.holdRead());
  await paste.click();
  await page.waitForFunction(() => window.navbarPasteProbe.pendingRead);
  await retire(page, 'reconnect');
  await page.evaluate(() => window.navbarPasteProbe.release());
  await unchanged(page, before, 'reconnect');
  await page.evaluate(() => window.contextMenuLifecycle.open());
  await expect(paste).toBeEnabled();
  await paste.click();
  await expect
    .poll(() => page.evaluate(() => window.contextMenuLifecycle.results))
    .toEqual([true]);
  expect(
    (
      await page.evaluate(() => window.navbarLifecycle.document('left'))
    ).elements.find((n) => n.type === 'text')?.content,
  ).toBe('Owned text paste');
  await undoRedo(page, 'left', before);
});
for (const kind of ['text', 'svg', 'image'] as const)
  test(`${kind} drop cannot survive reconnect and remains undoable on retry`, async ({
    page,
  }) => {
    const before = await snapshot(page);
    await page.evaluate(async (kind) => {
      if (kind === 'image')
        await window.contextMenuLifecycle.prepareImage(true);
      if (kind === 'text') window.contextMenuLifecycle.queuedDetach = true;
      window.contextMenuLifecycle.drop(kind, true);
    }, kind);
    if (kind !== 'text') {
      await page.waitForFunction(
        (kind) =>
          kind === 'svg'
            ? window.contextMenuLifecycle.pendingText
            : window.contextMenuLifecycle.pendingUpload,
        kind,
      );
      await retire(page, 'reconnect');
    } else
      await page.evaluate(() => window.contextMenuLifecycle.reconnect('left'));
    await page.evaluate(() => window.contextMenuLifecycle.release());
    await page.evaluate(() => window.navbarLifecycle.settle('right'));
    await unchanged(page, before, 'reconnect');
    expect(
      await page.evaluate(() => window.contextMenuLifecycle.results),
    ).toEqual(kind === 'text' ? [false] : []);
    await page.evaluate((kind) => window.contextMenuLifecycle.drop(kind), kind);
    await expect
      .poll(() =>
        page.evaluate(() => window.contextMenuLifecycle.results.at(-1)),
      )
      .toBe(true);
    const after = await page.evaluate(() =>
      window.navbarLifecycle.document('left'),
    );
    const added = after.elements.filter(
      (n) => !before.left.elements.some((old) => old.id === n.id),
    );
    expect(added.length).toBe(kind === 'svg' ? 2 : 1);
    if (kind === 'text')
      expect(added.find((n) => n.type === 'text')?.content).toBe(
        'Owned context drop',
      );
    if (kind === 'image')
      expect(added[0]).toMatchObject({ width: 2, height: 2 });
    expect(
      await page.evaluate(() => window.navbarLifecycle.document('right')),
    ).toEqual(before.right);
    await undoRedo(page, 'left', before);
  });

test('closing live overlays releases focus/root and global subscriptions across repeated rebinds', async ({
  page,
}) => {
  await page.evaluate(() => window.contextMenuLifecycle.detach('right'));
  await page.evaluate(() => window.contextMenuLifecycle.open());
  await expect(menu(page).locator('sp-menu-item[value="paste"]')).toBeEnabled();
  await expect(menu(page).locator(':scope > sp-overlay')).toHaveAttribute(
    'open',
    '',
  );
  await page.evaluate(() => window.contextMenuLifecycle.close());
  await expect(menu(page).locator(':scope > sp-overlay')).toHaveCount(0);
  const baseline = await page.evaluate(() =>
    window.contextMenuLifecycle.resources(),
  );
  for (let i = 0; i < 3; i++) {
    await page.evaluate(
      (id: Id) => window.contextMenuLifecycle.open(id),
      i % 2 ? 'right' : 'left',
    );
    await expect(menu(page).locator(':scope > sp-overlay')).toHaveAttribute(
      'open',
      '',
    );
    await expect
      .poll(() =>
        page.evaluate(
          () => window.contextMenuLifecycle.resources().root.cancel,
        ),
      )
      .toBe(baseline.root.cancel + 1);
    await page.evaluate(
      (owner: Id) => window.contextMenuLifecycle.provide('left', owner),
      i % 2 ? 'left' : 'right',
    );
    await expect(menu(page).locator(':scope > sp-overlay')).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => window.contextMenuLifecycle.resources()))
      .toEqual(baseline);
  }
});

test('menu cut completion cannot delete after reconnect and live retry is one history entry', async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-write'], {
      origin: 'http://127.0.0.1:4175',
    });
  await page.evaluate(installCutProbe);
  await page.evaluate(() => {
    window.navbarCutProbe.attach();
    window.navbarCutProbe.hold();
    window.contextMenuLifecycle.open();
  });
  const cut = menu(page).locator('sp-menu-item[value="cut"]');
  await expect(cut).toBeEnabled();
  const before = await snapshot(page);
  await cut.click();
  await page.waitForFunction(() => window.navbarCutProbe.pending);
  expect(await page.evaluate(() => window.navbarCutProbe.written)).toBe(1);
  await retire(page, 'reconnect');
  await page.evaluate(() => window.navbarCutProbe.release());
  await page.evaluate(() => window.navbarLifecycle.settle('right'));
  await unchanged(page, before, 'reconnect');
  expect(await page.evaluate(() => window.contextMenuLifecycle.edits)).toEqual(
    [],
  );
  await page.evaluate(() => window.contextMenuLifecycle.open());
  await cut.click();
  await expect
    .poll(() => page.evaluate(() => window.contextMenuLifecycle.results))
    .toEqual([true]);
  expect(
    (await page.evaluate(() => window.navbarLifecycle.document('left')))
      .elements,
  ).toEqual([]);
  await undoRedo(page, 'left', before);
});

test('retired URL image does not insert or fall back to text after genuine decode', async ({
  page,
}) => {
  const bytes = await page.evaluate(async () => {
    await window.contextMenuLifecycle.prepareImage(false);
    return window.contextMenuLifecycle.imageBytes();
  });
  let started!: () => void, release!: () => void;
  const pending = new Promise<void>((resolve) => {
    started = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/context-owned.png', async (route) => {
    started();
    await gate;
    await route.fulfill({ contentType: 'image/png', body: Buffer.from(bytes) });
  });
  const before = await snapshot(page);
  try {
    await page.evaluate(() => window.contextMenuLifecycle.drop('url'));
    await pending;
    await retire(page, 'reconnect');
    release();
    await expect
      .poll(() => page.evaluate(() => window.contextMenuLifecycle.images))
      .toEqual(['AbortError']);
    expect(
      await page.evaluate(() => window.contextMenuLifecycle.edits),
    ).toEqual([]);
    await unchanged(page, before, 'reconnect');
    await page.evaluate(() => window.contextMenuLifecycle.drop('url'));
    await expect
      .poll(() => page.evaluate(() => window.contextMenuLifecycle.images))
      .toEqual(['AbortError', 'inserted']);
    const after = await page.evaluate(() =>
      window.navbarLifecycle.document('left'),
    );
    const added = after.elements.filter(
      (n) => !before.left.elements.some((old) => old.id === n.id),
    );
    expect(added).toMatchObject([{ type: 'rect', width: 2, height: 2 }]);
    await undoRedo(page, 'left', before);
  } finally {
    release();
  }
});
