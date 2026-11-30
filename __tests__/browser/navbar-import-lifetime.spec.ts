import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import { installImportProbe } from './fixtures/navbar-import-probe';
import type {} from './fixtures/navbar-lifecycle';
const fig = readFileSync(join(__dirname, '..', 'Untitled (2).fig'));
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
async function choose(
  page: Page,
  format: 'ic' | 'fig',
  buffer: Buffer,
  side: 'left' | 'right' = 'left',
) {
  const figItem = page
    .locator('ic-spectrum-canvas')
    .nth(side === 'left' ? 0 : 1)
    .locator('ic-spectrum-top-navbar sp-menu-item[value="figma"]')
    .filter({ hasText: 'Figma (.fig)' });
  const item =
    format === 'fig'
      ? figItem
      : figItem.locator('..').locator('sp-menu-item[value="ic"]');
  const picked = page.waitForEvent('filechooser');
  // WebKit requires a trusted gesture for the native input. Drive the real
  // rendered menu listener from a temporary native button's click callback.
  const trigger = await item.evaluateHandle((element) => {
    const button = document.createElement('button');
    button.textContent = 'Choose import file';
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
  await (
    await picked
  ).setFiles({
    name: `scene.${format}`,
    mimeType: format === 'ic' ? 'application/json' : 'application/octet-stream',
    buffer,
  });
}
async function flush(page: Page, format: 'ic' | 'fig', live = true) {
  await page.evaluate(
    async ({ format, live }) => {
      await window.navbarImportProbe.release();
      if (format === 'fig') await window.navbarLifecycle.joinFigModule();
      if (live) await window.navbarLifecycle.settle('right');
      for (let i = 0; i < 5; i++) await Promise.resolve();
    },
    { format, live },
  );
}
for (const format of ['ic', 'fig'] as const) {
  for (const retirement of [
    'detach',
    'reconnect',
    'switch',
    'roundtrip',
    'queued',
    'destroy',
    'unmount',
  ] as const) {
    test(`${format} import cannot outlive ${retirement}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(installImportProbe);
      await page.goto('/navbar-lifecycle.html');
      await page.waitForFunction(
        () =>
          window.navbarLifecycle?.state().listeners.left === 3 &&
          window.navbarLifecycle.state().listeners.right === 3,
      );
      await page.evaluate(async () => {
        await window.navbarLifecycle.provide('left', 'left');
        window.navbarImportProbe.attach();
      });
      const before = await page.evaluate(() => ({
        left: window.navbarLifecycle.document('left'),
        right: window.navbarLifecycle.document('right'),
        leftHistory: window.navbarLifecycle.history('left'),
        rightHistory: window.navbarLifecycle.history('right'),
      }));
      const input = structuredClone(before.left);
      input.elements[0].width = 260;
      const payload =
        format === 'ic' ? Buffer.from(JSON.stringify(input)) : fig;
      const expected =
        format === 'ic'
          ? input
          : await page.evaluate(
              (raw) => window.navbarLifecycle.figDocument(raw),
              [...fig],
            );
      try {
        await page.evaluate(() => window.navbarImportProbe.hold());
        await choose(page, format, payload);
        await page.waitForFunction(() => window.navbarImportProbe.pending);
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
            window.navbarImportProbe.queuedDetach = true;
          else if (retirement === 'destroy')
            await window.navbarLifecycle.destroy('left');
          else window.navbarLifecycle.dispose();
        }, retirement);
        await flush(page, format, retirement !== 'unmount');
        if (retirement === 'queued') {
          await expect
            .poll(() => page.evaluate(() => window.navbarImportProbe.results))
            .toEqual([false]);
        } else
          expect(
            await page.evaluate(() => window.navbarImportProbe.calls),
          ).toEqual([]);
        if (retirement !== 'unmount') {
          const surviving =
            retirement === 'destroy'
              ? (['right'] as const)
              : (['left', 'right'] as const);
          for (const id of surviving) {
            expect(
              await page.evaluate(
                (id) => window.navbarLifecycle.document(id),
                id,
              ),
            ).toEqual(before[id]);
            expect(
              await page.evaluate(
                (id) => window.navbarLifecycle.history(id),
                id,
              ),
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
          const old = before[owner];
          const completed = await page.evaluate(
            () => window.navbarImportProbe.results.length,
          );
          await choose(page, format, payload, side);
          await expect
            .poll(() =>
              page.evaluate(() => window.navbarImportProbe.results.length),
            )
            .toBe(completed + 1);
          expect(
            await page.evaluate(() => window.navbarImportProbe.results.at(-1)),
          ).toBe(true);
          if (retirement !== 'destroy') {
            const other: 'left' | 'right' = owner === 'left' ? 'right' : 'left';
            expect(
              await page.evaluate(
                (id) => window.navbarLifecycle.document(id),
                other,
              ),
            ).toEqual(before[other]);
          }
          const imported = await page.evaluate(
            (id) => window.navbarLifecycle.document(id),
            owner,
          );
          expect(imported.elements.map((n) => [n.id, n.type]).sort()).toEqual(
            expected.elements.map((n) => [n.id, n.type]).sort(),
          );
          if (format === 'ic')
            expect(imported.elements).toEqual(input.elements);
          expect(
            await page.evaluate(
              (id) => window.navbarLifecycle.focus(id),
              owner,
            ),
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
          ).toEqual(content(old.elements));
          await page.keyboard.press('Meta+Shift+z');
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
          ).toEqual(content(imported.elements));
        }
        expect(errors).toEqual([]);
      } finally {
        await page.evaluate(async () => {
          await window.navbarImportProbe?.release();
          window.navbarLifecycle?.dispose();
        });
      }
    });
  }
}
