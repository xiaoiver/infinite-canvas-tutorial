import { defineConfig } from '@playwright/test';
import base from './polyline-lod.config';
import webkit from './webkit.config';
export default defineConfig({
  ...base,
  use: webkit.use,
  timeout: webkit.timeout,
  outputDir: '../.test-results/polyline-lod-webkit',
});
