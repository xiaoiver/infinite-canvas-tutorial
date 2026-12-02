import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { summarizeCompletedDrag } from './workflow-completed-drag-tools.mjs';
import { join } from 'node:path';
import { runCompletedWorkflowDrag } from '../__tests__/browser/fixtures/workflow-completed-drag';
test('completed trusted Workflow pointer trajectory', async ({ browser }) => {
  const count = Number(process.env.WORKFLOW_DRAG_COUNT ?? 2400);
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
  const output = process.env.WORKFLOW_DRAG_OUTPUT_DIR ?? '.test-results';
  mkdirSync(output, { recursive: true });
  for (const profiled of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 1500, height: 980 },
      deviceScaleFactor: 1,
    });
    try {
      const filename = join(
        output,
        `workflow-completed-drag-${profiled ? 'profiled' : 'ordinary'}.json`,
      );
      const meta = {
        schema: 1,
        source,
        browser: browser.version(),
        node: process.version,
      };
      const capture = await runCompletedWorkflowDrag(page, {
        count,
        profiled,
        url: '/?completedDrag=1&imageBatching=1',
        save: (capture) =>
          writeFileSync(
            filename,
            JSON.stringify({ ...meta, qualified: false, capture }, null, 2) +
              '\n',
          ),
      });
      const summary = summarizeCompletedDrag({ ...meta, capture });
      writeFileSync(
        filename,
        JSON.stringify({ ...meta, qualified: true, capture }, null, 2) + '\n',
      );
      writeFileSync(
        filename.replace('.json', '.summary.json'),
        JSON.stringify({ ...meta, summary }, null, 2) + '\n',
      );
      console.log(
        JSON.stringify({
          profiled,
          commands: summary.commands,
          visible: summary.actualVisible,
          frames: summary.frames,
          preInputFrames: summary.preInputFrames,
          straddledFrames: summary.straddledFrames,
          engine: summary.postReceiptEngineMs,
          snapshot: summary.snapshotMs,
        }),
      );
    } finally {
      await page.close();
    }
  }
});
