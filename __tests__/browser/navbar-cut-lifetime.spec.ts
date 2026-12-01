import { expect, type Page } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import { installCutProbe } from './fixtures/navbar-cut-probe';
import type {} from './fixtures/navbar-lifecycle';

async function cut(page: Page, side: 'left' | 'right' = 'left') {
  const item = page
    .locator('ic-spectrum-canvas')
    .nth(side === 'left' ? 0 : 1)
    .locator('ic-spectrum-top-navbar sp-menu-item[value="cut"]');
  await expect(item).toBeEnabled();
  const trigger = await item.evaluateHandle((element) => {
    const button = document.createElement('button');
    button.textContent = 'Cut selection';
    button.onclick = () => {
      element.dispatchEvent(
        new Event('change', { bubbles: true, composed: true }),
      );
      button.remove();
    };
    document.body.append(button);
    return button;
  });
  await trigger.asElement()!.click();
  await trigger.dispose();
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
    ({
      version: _version,
      versionNonce: _nonce,
      updated: _updated,
      isDeleted,
      ...data
    }) => ({ ...data, isDeleted: isDeleted ?? false }),
  );
}
for (const retirement of [
  'detach',
  'reconnect',
  'switch',
  'roundtrip',
  'queued',
  'destroy',
  'unmount',
] as const) {
  test(`pending navbar cut cannot outlive ${retirement}`, async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === 'chromium')
      await context.grantPermissions(['clipboard-write'], {
        origin: 'http://127.0.0.1:4175',
      });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(installCutProbe);
    await page.goto('/navbar-lifecycle.html');
    await page.waitForFunction(
      () =>
        window.navbarLifecycle?.state().listeners.left === 3 &&
        window.navbarLifecycle.state().listeners.right === 3,
    );
    await page.evaluate(async () => {
      await window.navbarLifecycle.provide('left', 'left');
      await window.navbarLifecycle.select('left');
      await window.navbarLifecycle.select('right');
      window.navbarCutProbe.attach();
    });
    const before = await page.evaluate(() => ({
      left: window.navbarLifecycle.document('left'),
      right: window.navbarLifecycle.document('right'),
      leftHistory: window.navbarLifecycle.history('left'),
      rightHistory: window.navbarLifecycle.history('right'),
    }));
    try {
      await page.evaluate(() => window.navbarCutProbe.hold());
      await cut(page);
      await expect
        .poll(() => page.evaluate(() => window.navbarCutProbe.copies.length))
        .toBe(1);
      await page.waitForFunction(() => window.navbarCutProbe.pending);
      expect(await page.evaluate(() => window.navbarCutProbe.written)).toBe(1);
      expect(
        JSON.parse(await page.evaluate(() => window.navbarCutProbe.copies[0])),
      ).toEqual(before.left.elements);
      await page.evaluate(async (retirement) => {
        if (retirement === 'detach' || retirement === 'reconnect') {
          await window.navbarLifecycle.detach('left', true);
          if (retirement === 'reconnect')
            await window.navbarLifecycle.reconnect('left');
        } else if (retirement === 'switch' || retirement === 'roundtrip') {
          if (retirement === 'switch')
            await window.navbarLifecycle.detach('right');
          await window.navbarLifecycle.provide('left', 'right');
          if (retirement === 'roundtrip')
            await window.navbarLifecycle.provide('left', 'left');
        } else if (retirement === 'queued')
          window.navbarCutProbe.queuedDetach = true;
        else if (retirement === 'destroy')
          await window.navbarLifecycle.destroy('left');
        else window.navbarLifecycle.dispose();
        await window.navbarCutProbe.release();
        if (retirement !== 'unmount')
          await window.navbarLifecycle.settle('right');
      }, retirement);
      if (retirement === 'queued')
        await expect
          .poll(() => page.evaluate(() => window.navbarCutProbe.results))
          .toEqual([false]);
      else
        expect(await page.evaluate(() => window.navbarCutProbe.edits)).toEqual(
          [],
        );
      if (retirement !== 'unmount') {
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
        if (retirement === 'detach' || retirement === 'queued')
          await page.evaluate(() => window.navbarLifecycle.reconnect('left'));
        const side: 'left' | 'right' =
          retirement === 'destroy' ? 'right' : 'left';
        const owner: 'left' | 'right' =
          retirement === 'switch' || retirement === 'destroy'
            ? 'right'
            : 'left';
        const completed = await page.evaluate(
          () => window.navbarCutProbe.results.length,
        );
        await cut(page, side);
        await expect
          .poll(() => page.evaluate(() => window.navbarCutProbe.results.length))
          .toBe(completed + 1);
        expect(
          await page.evaluate(() => window.navbarCutProbe.results.at(-1)),
        ).toBe(true);
        expect(await page.evaluate(() => window.navbarCutProbe.written)).toBe(
          2,
        );
        expect(
          JSON.parse(
            await page.evaluate(() => window.navbarCutProbe.copies.at(-1)!),
          ),
        ).toEqual(before[owner].elements);
        const after = await page.evaluate(
          (id) => window.navbarLifecycle.document(id),
          owner,
        );
        expect(after.elements).toEqual([]);
        if (retirement !== 'destroy') {
          const other: 'left' | 'right' = owner === 'left' ? 'right' : 'left';
          expect(
            await page.evaluate(
              (id) => window.navbarLifecycle.document(id),
              other,
            ),
          ).toEqual(before[other]);
        }
        expect(
          await page.evaluate((id) => window.navbarLifecycle.focus(id), owner),
        ).toBe(true);
        await page.keyboard.press('Meta+z');
        await page.evaluate((id) => window.navbarLifecycle.settle(id), owner);
        expect(
          content(
            (
              await page.evaluate(
                (id) => window.navbarLifecycle.document(id),
                owner,
              )
            ).elements,
          ),
        ).toEqual(content(before[owner].elements));
        expect(
          await page.evaluate(
            (id) => window.navbarLifecycle.history(id),
            owner,
          ),
        ).toEqual({ canUndo: false, canRedo: true });
        await page.keyboard.press('Meta+Shift+z');
        await page.evaluate((id) => window.navbarLifecycle.settle(id), owner);
        expect(
          (
            await page.evaluate(
              (id) => window.navbarLifecycle.document(id),
              owner,
            )
          ).elements,
        ).toEqual([]);
      }
      expect(errors).toEqual([]);
    } finally {
      await page.evaluate(async () => {
        await window.navbarCutProbe?.release();
        window.navbarLifecycle?.dispose();
      });
    }
  });
}
