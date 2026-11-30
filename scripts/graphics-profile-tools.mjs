import assert from 'node:assert/strict';

const software =
  /swiftshader|llvmpipe|lavapipe|softpipe|software|basic render|gdi generic|mesa offscreen|\bwarp\b/i;
const unknownIdentity =
  /^(unknown(?: gpu)?|webkit webgl|webgl|angle|masked|unavailable|null|undefined)$/i;
export function graphicsProfileMode(env = process.env) {
  const value = env.BENCH_GRAPHICS_PROFILE;
  if (value === undefined) {
    assert.equal(
      env.BENCH_GRAPHICS_HEADED,
      undefined,
      'Headed mode requires hardware profile',
    );
    return;
  }
  assert.equal(
    value,
    'hardware',
    'BENCH_GRAPHICS_PROFILE must be hardware or unset',
  );
  assert(
    env.BENCH_GRAPHICS_HEADED === undefined ||
      env.BENCH_GRAPHICS_HEADED === '1',
    'BENCH_GRAPHICS_HEADED must be 1 or unset',
  );
  assert(
    env.WORKFLOW_INPUT_BROWSER === undefined ||
      env.WORKFLOW_INPUT_BROWSER === 'chromium',
    'Hardware qualification requires Chromium CDP',
  );
  for (const key of [
    'WORKFLOW_AUXILIARY_PAINT',
    'WORKFLOW_COMPOSITION_CONDITION',
    'DRAWING_BUFFER_PRESERVE',
    'CAMERA_TIMELINE_DIR',
    'CAMERA_TIMELINE_MODE',
    'CAMERA_PHASES',
    'STROKE_UPLOAD_DIAGNOSTIC',
    'STROKE_TEXTURE_BENCH',
  ])
    assert.equal(
      env[key],
      undefined,
      'Hardware profile requires a separate ordinary capture',
    );
  return value;
}

/** Only the three qualified benchmark configs call this; defaults remain untouched. */
export function graphicsProfileUse(base, env = process.env) {
  if (!graphicsProfileMode(env)) return {};
  return {
    headless: env.BENCH_GRAPHICS_HEADED !== '1',
    launchOptions: {
      ...base?.launchOptions,
      args: (base?.launchOptions?.args ?? []).filter(
        (arg) =>
          !/^--use-(angle|gl)=/.test(arg) &&
          arg !== '--enable-unsafe-swiftshader',
      ),
    },
  };
}

/** Keep only graphics evidence, never the browser command line or host model. */
export async function readBrowserGPU(browser) {
  assert.equal(
    browser.browserType().name(),
    'chromium',
    'Hardware qualification requires Chromium CDP',
  );
  const session = await browser.newBrowserCDPSession();
  try {
    const { gpu } = await session.send('SystemInfo.getInfo');
    assert(gpu, 'Missing browser GPU information');
    const deviceKeys = [
      'vendorId',
      'deviceId',
      'vendorString',
      'deviceString',
      'driverVendor',
      'driverVersion',
    ];
    const auxiliaryKeys = [
      'glVendor',
      'glRenderer',
      'glVersion',
      'displayType',
      'passthroughCmdDecoder',
      'processCrashCount',
    ];
    const pick = (object, keys) =>
      Object.fromEntries(
        keys
          .filter((key) => object?.[key] !== undefined)
          .map((key) => [key, object[key]]),
      );
    return {
      devices: gpu.devices.map((device) => pick(device, deviceKeys)),
      featureStatus: gpu.featureStatus,
      auxAttributes: pick(gpu.auxAttributes, auxiliaryKeys),
    };
  } finally {
    await session.detach();
  }
}

export async function readHardwareGraphics(browser, readContext) {
  return { gpu: await readBrowserGPU(browser), context: await readContext() };
}
export function assertHardwareGraphics(s) {
  const context = s?.context,
    gpu = s?.gpu;
  assert(
    context && ['webgl', 'webgl2'].includes(context.api),
    'Hardware profile requires an actual WebGL context',
  );
  assert(
    context.attributes &&
      typeof context.attributes.preserveDrawingBuffer === 'boolean',
    'Missing actual context attributes',
  );
  assert.equal(
    context.overrideAttempts,
    undefined,
    'Unexpected context-creation override',
  );
  for (const key of [
    'renderer',
    'unmaskedRenderer',
    'version',
    'shadingLanguageVersion',
  ]) {
    assert(
      typeof context[key] === 'string' && context[key].trim(),
      'Missing actual graphics identity',
    );
    assert(
      !software.test(context[key]),
      'Software WebGL renderer is not hardware-qualified',
    );
  }
  assert(
    !unknownIdentity.test(context.unmaskedRenderer.trim()),
    'Masked or unknown context renderer',
  );
  assert(
    Array.isArray(gpu?.devices) && gpu.devices.length,
    'Missing browser GPU devices',
  );
  const primary = gpu.devices[0];
  assert(
    !unknownIdentity.test(String(primary.deviceString ?? '').trim()),
    'Unknown primary GPU',
  );
  assert(
    (Number.isSafeInteger(primary.vendorId) && primary.vendorId > 0) ||
      (typeof primary.deviceString === 'string' && primary.deviceString.trim()),
    'Unknown primary GPU',
  );
  assert(
    !software.test(JSON.stringify(primary)) &&
      !software.test(JSON.stringify(gpu.auxAttributes)),
    'Software browser GPU is not hardware-qualified',
  );
  // Newer Chromium reports one WebGL feature; older versions also expose webgl2.
  const features = ['gpu_compositing', 'webgl'];
  if (context.api === 'webgl2' && gpu.featureStatus?.webgl2 !== undefined)
    features.push('webgl2');
  for (const key of features)
    assert.equal(
      gpu.featureStatus?.[key],
      'enabled',
      'Hardware feature not enabled: ' + key,
    );
}
const groups = (c) => c.results ?? [c];
export function qualifyGraphicsProfile(c) {
  if (c.graphicsProfile === undefined) {
    assert.equal(
      c.hardwareGraphics,
      undefined,
      'Unlabelled hardware graphics evidence',
    );
    for (const g of groups(c))
      assert.equal(
        g.hardwareGraphics,
        undefined,
        'Unlabelled hardware graphics evidence',
      );
    return;
  }
  assert.equal(c.graphicsProfile, 'hardware', 'Unknown graphics profile');
  assert.equal(
    c.preserveDrawingBuffer,
    undefined,
    'Hardware profile cannot include context overrides',
  );
  assert(
    c.mode === undefined || c.mode === 'continuous-input',
    'Hardware profile cannot include diagnostic interventions',
  );
  assert(groups(c).length > 0, 'Missing graphics groups');
  for (const g of groups(c)) {
    assertHardwareGraphics(g.hardwareGraphics?.before);
    assertHardwareGraphics(g.hardwareGraphics?.after);
    assert.deepEqual(
      g.hardwareGraphics.before,
      g.hardwareGraphics.after,
      'Hardware graphics changed during capture',
    );
  }
}
export function sameGraphicsProfile(a, b) {
  qualifyGraphicsProfile(a);
  qualifyGraphicsProfile(b);
  assert.equal(
    a.graphicsProfile,
    b.graphicsProfile,
    'Graphics profiles differ',
  );
  if (a.graphicsProfile)
    assert.deepEqual(
      groups(a).map((g) => ({
        backend: g.backend ?? 'workflow',
        ...g.hardwareGraphics.before,
      })),
      groups(b).map((g) => ({
        backend: g.backend ?? 'workflow',
        ...g.hardwareGraphics.before,
      })),
      'Hardware graphics identity/settings differ',
    );
}
export function graphicsProfileSummary(c) {
  return c.graphicsProfile === undefined
    ? {}
    : {
        graphicsProfile: c.graphicsProfile,
        hardwareGraphics: groups(c).map((g) => ({
          backend: g.backend ?? 'workflow',
          ...g.hardwareGraphics.before,
        })),
      };
}
