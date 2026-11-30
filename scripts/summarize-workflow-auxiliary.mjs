import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  summarizeWorkflowAuxiliaryPaint,
  compareWorkflowAuxiliaryPaint,
} from './workflow-continuous-tools.mjs';
const args = process.argv.slice(2);
assert(
  args.length === 1 || args.length === 2,
  'Usage: node scripts/summarize-workflow-auxiliary.mjs capture.json [freeze.json]',
);
const captures = args.map((p) => JSON.parse(readFileSync(p, 'utf8')));
console.log(
  JSON.stringify(
    captures.length === 1
      ? summarizeWorkflowAuxiliaryPaint(captures[0])
      : compareWorkflowAuxiliaryPaint(captures[0], captures[1]),
    null,
    2,
  ),
);
