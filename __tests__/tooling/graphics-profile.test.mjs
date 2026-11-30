import test from 'node:test';
import assert from 'node:assert/strict';
import {
  graphicsProfileMode,
  graphicsProfileUse,
  readBrowserGPU,
  assertHardwareGraphics,
  qualifyGraphicsProfile,
  sameGraphicsProfile,
} from '../../scripts/graphics-profile-tools.mjs';
import { compareWorkflowInputs } from '../../scripts/workflow-input-tools.mjs';
import {
  compareReplays,
  summarizeReplay,
} from '../../scripts/camera-replay-tools.mjs';
import { summarizeWorkflowContinuous } from '../../scripts/workflow-continuous-tools.mjs';
import { makeCameraReplayCapture } from './helpers/camera-replay-fixture.mjs';
import { makeWorkflowInputCapture } from './helpers/workflow-input-fixture.mjs';
import { makeContinuousGesture } from './helpers/continuous-fixture.mjs';
// Synthetic classifier fixtures are not evidence of a hardware browser run.
const snapshot = () => ({
  context: {
    api: 'webgl2',
    renderer: 'WebKit WebGL',
    unmaskedRenderer: 'Synthetic test GPU',
    version: 'WebGL 2.0',
    shadingLanguageVersion: 'GLSL ES 3.0',
    attributes: { alpha: true, preserveDrawingBuffer: false },
  },
  gpu: {
    devices: [
      { vendorId: 123, deviceId: 456, deviceString: 'Synthetic test GPU' },
    ],
    featureStatus: {
      gpu_compositing: 'enabled',
      webgl: 'enabled',
      webgl2: 'enabled',
    },
    auxAttributes: { glRenderer: 'Synthetic test GPU' },
  },
});
function hardware(c) {
  c.graphicsProfile = 'hardware';
  for (const g of c.results ?? [c])
    g.hardwareGraphics = { before: snapshot(), after: snapshot() };
  return c;
}
const continuous = () => ({
  schema: 1,
  mode: 'continuous-input',
  workload: 'workflow-continuous-wheel',
  count: 24,
  commandCount: 8,
  cadenceMs: 16,
  browser: 'test',
  node: 'test',
  source: { head: 'a'.repeat(40), tree: 'b'.repeat(40), dirty: false },
  documentSame: true,
  teardown: 'passed',
  gestures: [
    [0, 'in'],
    [0, 'out'],
    [1, 'in'],
    [1, 'out'],
  ].map(([round, direction]) => ({
    ...makeContinuousGesture(direction === 'in' ? -20 : 20, 8),
    round,
    direction,
  })),
});

test('hardware launch is explicit, removes software overrides only in qualified configs and rejects mixed modes', () => {
  const base = {
    launchOptions: {
      executablePath: '/test/browser',
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--other',
      ],
    },
  };
  assert.deepEqual(graphicsProfileUse(base, {}), {});
  assert.equal(graphicsProfileMode({}), undefined);
  const env = {
    BENCH_GRAPHICS_PROFILE: 'hardware',
    BENCH_GRAPHICS_HEADED: '1',
  };
  assert.deepEqual(graphicsProfileUse(base, env), {
    headless: false,
    launchOptions: { executablePath: '/test/browser', args: ['--other'] },
  });
  assert.equal(base.launchOptions.args.length, 4);
  assert.throws(() => graphicsProfileMode({ BENCH_GRAPHICS_HEADED: '1' }));
  for (const value of ['', 'software', 'auto'])
    assert.throws(() => graphicsProfileMode({ BENCH_GRAPHICS_PROFILE: value }));
  for (const [key, value] of [
    ['BENCH_GRAPHICS_HEADED', '0'],
    ['WORKFLOW_INPUT_BROWSER', 'webkit'],
    ...[
      'WORKFLOW_AUXILIARY_PAINT',
      'WORKFLOW_COMPOSITION_CONDITION',
      'DRAWING_BUFFER_PRESERVE',
      'CAMERA_TIMELINE_DIR',
      'CAMERA_TIMELINE_MODE',
      'CAMERA_PHASES',
      'STROKE_UPLOAD_DIAGNOSTIC',
      'STROKE_TEXTURE_BENCH',
    ].map((key) => [key, '1']),
  ])
    assert.throws(() =>
      graphicsProfileMode({ BENCH_GRAPHICS_PROFILE: 'hardware', [key]: value }),
    );
});
test('hardware classifier fails closed on software, masked/unknown GPU and unavailable/readback features', () => {
  assertHardwareGraphics(snapshot());
  const unified = snapshot();
  delete unified.gpu.featureStatus.webgl2;
  assertHardwareGraphics(unified);
  const secondary = snapshot();
  secondary.gpu.devices.push({ deviceString: 'SwiftShader unused secondary' });
  assertHardwareGraphics(secondary);
  for (const change of [
    (s) => delete s.context,
    (s) => delete s.context.unmaskedRenderer,
    (s) => (s.context.unmaskedRenderer = 'WebKit WebGL'),
    (s) => (s.context.overrideAttempts = 1),
    (s) => (s.context.attributes = null),
    (s) => (s.context.unmaskedRenderer = 'ANGLE (SwiftShader Device)'),
    (s) => (s.context.unmaskedRenderer = 'llvmpipe'),
    (s) => (s.context.unmaskedRenderer = 'D3D11 WARP'),
    (s) => (s.gpu.devices = []),
    (s) => (s.gpu.devices[0] = { vendorId: 0, deviceId: 0 }),
    (s) =>
      (s.gpu.devices[0] = {
        vendorId: 0,
        deviceId: 0,
        deviceString: 'Unknown GPU',
      }),
    (s) => (s.gpu.devices[0].deviceString = 'Microsoft Basic Render Driver'),
    (s) => (s.gpu.auxAttributes.glRenderer = 'lavapipe'),
    (s) => (s.gpu.featureStatus.webgl2 = 'enabled_readback'),
    (s) => (s.gpu.featureStatus.gpu_compositing = 'disabled_software'),
    (s) => delete s.gpu.featureStatus,
    (s) => delete s.gpu.featureStatus.webgl,
  ]) {
    const s = snapshot();
    change(s);
    assert.throws(() => assertHardwareGraphics(s));
  }
});
test('browser CDP collection detaches on success and failure and excludes unrelated host fields', async () => {
  for (const fail of [false, true]) {
    let detached = 0;
    const browser = {
      browserType: () => ({ name: () => 'chromium' }),
      newBrowserCDPSession: async () => ({
        send: async (method) => {
          assert.equal(method, 'SystemInfo.getInfo');
          if (fail) throw new Error('transport failed');
          return {
            commandLine: 'must not persist',
            modelName: 'must not persist',
            gpu: {
              ...snapshot().gpu,
              auxAttributes: {
                ...snapshot().gpu.auxAttributes,
                privateField: 'must not persist',
              },
            },
          };
        },
        detach: async () => {
          detached++;
        },
      }),
    };
    if (fail) await assert.rejects(readBrowserGPU(browser), /transport failed/);
    else {
      const r = await readBrowserGPU(browser);
      assert.equal(JSON.stringify(r).includes('must not persist'), false);
    }
    assert.equal(detached, 1);
  }
  await assert.rejects(
    readBrowserGPU({ browserType: () => ({ name: () => 'webkit' }) }),
    /Chromium CDP/,
  );
});
test('hardware evidence and default captures cannot be mixed, stripped, or silently change settings', () => {
  const paired = hardware(makeCameraReplayCapture());
  paired.results.push({
    ...structuredClone(paired.results[0]),
    backend: 'ecs',
  });
  qualifyGraphicsProfile(paired);
  paired.results[1].hardwareGraphics.after.context.unmaskedRenderer =
    'SwiftShader';
  assert.throws(() => qualifyGraphicsProfile(paired));
  for (const make of [
    makeCameraReplayCapture,
    makeWorkflowInputCapture,
    continuous,
  ]) {
    const c = hardware(make());
    qualifyGraphicsProfile(c);
    sameGraphicsProfile(c, structuredClone(c));
    const stripped = structuredClone(c);
    delete stripped.graphicsProfile;
    assert.throws(() => qualifyGraphicsProfile(stripped));
    const changed = structuredClone(c);
    const g = (changed.results ?? [changed])[0];
    g.hardwareGraphics.after.context.attributes.alpha = false;
    assert.throws(() => qualifyGraphicsProfile(changed));
    assert.throws(() => sameGraphicsProfile(c, make()));
    const different = hardware(make());
    for (const g of different.results ?? [different])
      for (const s of [g.hardwareGraphics.before, g.hardwareGraphics.after])
        s.context.unmaskedRenderer = 'Different synthetic GPU';
    assert.throws(() => sameGraphicsProfile(c, different));
  }
});
test('original Core/ECS, Workflow and continuous qualifiers preserve hardware cohort and native/document gates', () => {
  const camera = hardware(makeCameraReplayCapture()),
    workflow = hardware(makeWorkflowInputCapture()),
    stream = hardware(continuous());
  assert.equal(summarizeReplay(camera)[0].graphicsProfile, 'hardware');
  assert.equal(
    compareReplays(camera, structuredClone(camera), {
      requireNativeParity: true,
    }).graphicsProfile.before.graphicsProfile,
    'hardware',
  );
  assert.equal(
    compareWorkflowInputs(workflow, structuredClone(workflow)).before
      .graphicsProfile,
    'hardware',
  );
  assert.equal(summarizeWorkflowContinuous(stream).graphicsProfile, 'hardware');
  assert.throws(() => compareReplays(makeCameraReplayCapture(), camera));
  assert.throws(() =>
    compareWorkflowInputs(makeWorkflowInputCapture(), workflow),
  );
  stream.documentSame = false;
  assert.throws(() => summarizeWorkflowContinuous(stream));
});
