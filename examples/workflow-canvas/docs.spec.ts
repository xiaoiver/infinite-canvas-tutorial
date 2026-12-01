/// <reference types="vite/client" />
import { expect, test } from '@playwright/test';
import type {} from './main';

for (const locale of ['zh', 'en']) {
  test(`${locale} docs embed an interactive workflow and offer a standalone entry`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(
      locale === 'zh'
        ? '/zh/example/workflow-canvas'
        : '/example/workflow-canvas',
    );
    const frame = page.frameLocator('iframe[title^="FRAME "]');
    await expect(frame.locator('#loading')).toBeHidden({ timeout: 90000 });
    await expect(frame.locator('#node-count')).toHaveText('24');
    const iframe = page
      .frames()
      .find((item) =>
        // Production hosting canonicalizes index.html to the directory URL.
        /^\/workflow-canvas\/(?:index\.html)?$/.test(new URL(item.url()).pathname),
      )!;
    await iframe.waitForFunction(() => window.workflowDemo?.snapshot().ready);
    expect(
      await iframe.evaluate(() => window.workflowDemo.snapshot().renderedNodes),
    ).toBe(24);
    const before = await frame.locator('#zoom').textContent();
    await frame.locator('#zoom-in').click();
    await expect(frame.locator('#zoom')).not.toHaveText(before!);
    await frame.locator('#scale').selectOption('120');
    await iframe.waitForFunction(() => {
      const state = window.workflowDemo.snapshot();
      return state.ready && state.renderedNodes === 120;
    });
    await expect(frame.locator('#edge-count')).toHaveText('120');
    const state = await iframe.evaluate(() => window.workflowDemo.snapshot());
    const theme = await frame.locator('html').getAttribute('data-theme');
    await page
      .getByRole('button', {
        name: locale === 'zh' ? '切换外观' : 'Toggle appearance',
      })
      .click();
    await expect(frame.locator('html')).toHaveAttribute(
      'data-theme',
      theme === 'dark' ? 'light' : 'dark',
    );
    await iframe.waitForFunction(() => window.workflowDemo.snapshot().ready);
    const themed = await iframe.evaluate(() => window.workflowDemo.snapshot());
    expect(themed.nodes).toBe(120);
    expect(themed.positions).toEqual(state.positions);
    expect(themed.view).toEqual(state.view);
    expect(themed.selected).toEqual(state.selected);
    expect(themed.frames).toBeGreaterThan(state.frames);
    const standalone = page.getByRole('link', {
      name: locale === 'zh' ? '独立打开' : 'Open standalone',
    });
    await expect(standalone).toHaveAttribute(
      'href',
      /\/workflow-canvas\/index\.html\?theme=(light|dark)$/,
    );
    const response = await page.request.get('/workflow-canvas/index.html');
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('FRAME — 节点创作工作台');
    expect(errors).toEqual([]);
  });
}
