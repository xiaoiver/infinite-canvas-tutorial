import { defineConfig } from '@playwright/test';
import base from './playwright.workflow-bench.config';
export default defineConfig({
  ...base,
  testMatch: 'workflow-completed-drag.bench.spec.ts',
  outputDir: '.test-results/workflow-completed-drag-bench',
});
