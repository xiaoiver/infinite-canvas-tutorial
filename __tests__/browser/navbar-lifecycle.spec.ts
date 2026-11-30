import { expect, type Page } from '@playwright/test';
import { test } from '../isolated-webkit-test';
import type {} from './fixtures/navbar-lifecycle';

async function width(page: Page, id: 'left' | 'right', value: number) {
  await expect
    .poll(() =>
      page.evaluate((id) => window.navbarLifecycle.state().widths[id], id),
    )
    .toBe(value);
}
async function shortcut(page: Page, id: 'left' | 'right', redo = false) {
  expect(
    await page.evaluate((id) => window.navbarLifecycle.focus(id), id),
  ).toBe(true);
  await page.keyboard.press(redo ? 'Meta+Shift+z' : 'Meta+z');
  await page.evaluate((id) => window.navbarLifecycle.settle(id), id);
}
let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/navbar-lifecycle.html');
  // Vite may reload a cold page while optimizing newly discovered UI deps.
  await page.waitForFunction(() => {
    const counts = window.navbarLifecycle?.state().listeners;
    return counts?.left === 3 && counts.right === 3;
  });
  await page.evaluate(async () => {
    for (const id of ['left', 'right'] as const) {
      await window.navbarLifecycle.edit(id, 140);
      await window.navbarLifecycle.edit(id, 180);
    }
  });
});
test.afterEach(async ({ page }) => {
  const counts = await page.evaluate(() => {
    const fixture = window.navbarLifecycle;
    if (!fixture) return;
    const initialized = fixture.state().ready;
    fixture.dispose();
    if (initialized) return fixture.state().listeners;
  });
  if (counts) expect(counts).toEqual({ left: 2, right: 2 });
  expect(errors).toEqual([]);
});
test('detaching a navbar releases its canvas shortcut through a queued update', async ({
  page,
}) => {
  await page.evaluate(() => window.navbarLifecycle.detach('left', true));
  await shortcut(page, 'left');
  await width(page, 'left', 180);
  expect(
    await page.evaluate(() => window.navbarLifecycle.state().listeners),
  ).toEqual({ left: 2, right: 3 });
});
test('API context replacement moves the shortcut to its current canvas', async ({
  page,
}) => {
  const immediate = await page.evaluate(async () => {
    await window.navbarLifecycle.detach('right');
    return window.navbarLifecycle.provide('left', 'right');
  });
  expect(immediate.left).toBe(2);
  expect(
    await page.evaluate(() => window.navbarLifecycle.state().listeners),
  ).toEqual({ left: 2, right: 3 });
  await shortcut(page, 'right');
  await width(page, 'right', 140);
  await width(page, 'left', 180);
  await shortcut(page, 'right', true);
  await width(page, 'right', 180);
  await page.evaluate(() => window.navbarLifecycle.provide('left', 'left'));
  expect(
    await page.evaluate(() => window.navbarLifecycle.state().listeners),
  ).toEqual({ left: 3, right: 2 });
  await shortcut(page, 'left');
  await width(page, 'left', 140);
  await width(page, 'right', 180);
});

test('reconnecting the same navbar keeps exactly one undo and redo handler', async ({
  page,
}) => {
  for (let cycle = 0; cycle < 3; cycle++) {
    await page.evaluate(() => window.navbarLifecycle.detach('left', true));
    expect(
      await page.evaluate(() => window.navbarLifecycle.state().listeners),
    ).toEqual({ left: 2, right: 3 });
    await page.evaluate(() => window.navbarLifecycle.reconnect('left'));
    expect(
      await page.evaluate(() => window.navbarLifecycle.state().listeners),
    ).toEqual({ left: 3, right: 3 });
    await shortcut(page, 'left');
    await width(page, 'left', 140);
    await width(page, 'right', 180);
    await shortcut(page, 'left', true);
    await width(page, 'left', 180);
  }
  await page.getByRole('textbox', { name: 'Outside canvas' }).fill('outside');
  await page.keyboard.press('Meta+z');
  await page.evaluate(async () => {
    await window.navbarLifecycle.settle('left');
    await window.navbarLifecycle.settle('right');
  });
  await width(page, 'left', 180);
  await width(page, 'right', 180);
});

test('destroying an API releases its navbar binding without affecting the other canvas', async ({
  page,
}) => {
  await page.evaluate(async () => {
    await window.navbarLifecycle.destroy('left');
    await window.navbarLifecycle.detach('left', true);
    await window.navbarLifecycle.reconnect('left');
  });
  expect(
    await page.evaluate(() => window.navbarLifecycle.state().listeners),
  ).toEqual({ left: 2, right: 3 });
  await shortcut(page, 'right');
  await width(page, 'right', 140);
  await shortcut(page, 'right', true);
  await width(page, 'right', 180);
});
