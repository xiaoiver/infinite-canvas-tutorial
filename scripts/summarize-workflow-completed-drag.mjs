import { readFileSync } from 'node:fs';
import { summarizeCompletedDrag } from './workflow-completed-drag-tools.mjs';
if (!process.argv[2])
  throw new Error(
    'Usage: node scripts/summarize-workflow-completed-drag.mjs CAPTURE.json',
  );
console.log(
  JSON.stringify(
    summarizeCompletedDrag(JSON.parse(readFileSync(process.argv[2], 'utf8'))),
    null,
    2,
  ),
);
