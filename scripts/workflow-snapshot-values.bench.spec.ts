import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { acquireWorkflowSnapshot } from '../__tests__/browser/fixtures/workflow-snapshot-values';
test('acquire actual Workflow snapshot inputs without timing claims', async ({
  browser,
}) => {
  const count = Number(process.env.SNAPSHOT_VALUES_COUNT ?? 2400);
  if (count !== 24 && count !== 2400) throw new Error('Use 24 or 2400 nodes');
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const source = {
    head: git('rev-parse', 'HEAD'),
    tree: git('rev-parse', 'HEAD^{tree}'),
    dirty: !!git('status', '--porcelain'),
    lockfileSha256: createHash('sha256')
      .update(readFileSync('pnpm-lock.yaml'))
      .digest('hex'),
  };
  if (source.dirty) throw new Error('Commit acquisition source first');
  const destination = process.env.SNAPSHOT_VALUES_OUTPUT_DIR ?? '.test-results';
  mkdirSync(destination, { recursive: true });
  for (const change of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 1500, height: 980 },
      deviceScaleFactor: 1,
    });
    const file = join(
      destination,
      `snapshot-values-${change ? 'edit' : 'unchanged'}.json`,
    );
    const meta = {
      schema: 1,
      backend: 'ecs',
      count,
      timingEligible: false,
      source,
      browser: browser.version(),
      node: process.version,
    };
    let captured: unknown = { completed: false, teardownPassed: false };
    const save = (data: unknown) => {
      captured = data;
      writeFileSync(
        file,
        JSON.stringify({ ...meta, ...(data as object) }, null, 2) + '\n',
      );
    };
    save(captured);
    try {
      const result = await acquireWorkflowSnapshot(page, {
        count,
        change,
        url: '/?imageBatching=1',
        save,
      });
      console.log(
        JSON.stringify({
          change,
          records: result.acquisition.capture.incomingSize,
          changed: result.acquisition.capture.changedIds.length,
          visible: result.acquisition.before.visible,
          nodes: result.acquisition.capture.graph.nodes.length,
        }),
      );
    } catch (error) {
      save({ ...(captured as object), completed: false, error: String(error) });
      throw error;
    } finally {
      await page.close();
    }
  }
});
