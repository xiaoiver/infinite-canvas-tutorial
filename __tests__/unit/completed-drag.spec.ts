import { completedStateReplay } from '../browser/fixtures/camera-replay';
import { inputReplay } from '../browser/fixtures/input-replay';
import {
  completedDragTarget,
  sameDragPose,
  validateDragPose,
  type DragPose,
} from '../browser/fixtures/completed-drag-target';
const tick = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const pose = (x: number): DragPose => ({
  x,
  y: 20,
  cameraX: 3,
  cameraY: 4,
  zoom: 2,
});
function setup(maxFrames = 8) {
  let view = pose(0),
    wanted = pose(10),
    time = 0;
  const target = jest.fn(() => wanted);
  const replay = completedStateReplay(
    { view: () => view, snapshot: () => 7, now: () => time, maxFrames },
    {
      validate: validateDragPose,
      same: sameDragPose,
      budgetError: 'Drag budget',
    },
  );
  const input = inputReplay(replay, target, () => time);
  return {
    replay,
    input,
    target,
    view: (value: DragPose) => {
      view = value;
    },
    wanted: (value: DragPose) => {
      wanted = value;
    },
    advance: (n: number) => {
      time += n;
    },
  };
}
it('derives a float32 target from native deltas without reading document state', () => {
  const input = {
    isTrusted: true,
    pointerId: 7,
    buttons: 1,
    clientX: 100.5,
    clientY: 200.25,
  };
  const origin = {
    input,
    position: { x: 17440, y: 9068 },
    camera: { x: 10.25, y: 20.5, zoom: 0.65 },
  };
  const result = completedDragTarget(origin, {
    ...input,
    clientX: 106.5,
    clientY: 202.25,
  });
  expect(result).toEqual({
    x: Math.fround(17440 + 6 / 0.65),
    y: Math.fround(9068 + 2 / 0.65),
    cameraX: 10.25,
    cameraY: 20.5,
    zoom: 0.65,
  });
  expect(() =>
    completedDragTarget(origin, { ...input, isTrusted: false }),
  ).toThrow('Trusted');
  expect(() => completedDragTarget(origin, { ...input, pointerId: 8 })).toThrow(
    'pointer',
  );
  expect(() => completedDragTarget(origin, { ...input, buttons: 0 })).toThrow(
    'buttons',
  );
  expect(() => validateDragPose({ ...result, x: NaN })).toThrow();
  expect(() => validateDragPose({ ...result, zoom: 0 })).toThrow();
  expect(() => validateDragPose({} as DragPose)).toThrow();
});
it('does not complete from an updated document while the derived render state is old', async () => {
  const s = setup();
  await s.input.armBeforeInput();
  const result = s.input.take();
  let settled = false;
  void result.then(() => {
    settled = true;
  });
  await s.replay.run(async () => {
    s.advance(2);
  });
  expect(s.target).not.toHaveBeenCalled();
  s.input.observe({ isTrusted: true });
  s.wanted(pose(30));
  await s.replay.run(async () => {
    s.advance(3);
  });
  await tick();
  expect(settled).toBe(false);
  await s.replay.run(async () => {
    s.advance(5);
    s.view(pose(30));
  });
  const row = await result;
  expect(row.frames.map((f) => f.view.x)).toEqual([0, 0, 30]);
  expect(row.frames.map((f) => f.elapsed)).toEqual([2, 3, 5]);
  expect(row.inputToFrameMs).toBe(8);
});
it('retains an execution straddling native input instead of dropping its edit cost', async () => {
  const s = setup();
  await s.input.armBeforeInput();
  const result = s.input.take();
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const running = s.replay.run(async () => {
    s.advance(3);
    await gate;
    s.view(pose(10));
    s.advance(7);
  });
  s.input.observe({ isTrusted: true });
  release();
  await running;
  const row = await result;
  expect(row.frames).toHaveLength(1);
  expect(row.frames[0].startedAt).toBe(0);
  expect(row.receivedAt).toBe(3);
  expect(row.frames[0].elapsed).toBe(10);
  expect(row.inputToFrameMs).toBe(7);
});
it.each(['synthetic', 'duplicate'] as const)(
  'rejects %s input, releases the replay and permits another arm',
  async (kind) => {
    const s = setup();
    await s.input.armBeforeInput();
    const result = s.input.take();
    const failed = expect(result).rejects.toThrow(
      kind === 'synthetic' ? 'Trusted' : 'Multiple',
    );
    s.input.observe({ isTrusted: kind !== 'synthetic' });
    if (kind === 'duplicate') s.input.observe({ isTrusted: true });
    await failed;
    expect(s.input.busy).toBe(false);
    expect(s.replay.busy).toBe(false);
    await s.input.armBeforeInput();
    const cancelled = s.input.take();
    const rejected = expect(cancelled).rejects.toThrow('disposed');
    s.input.dispose();
    await rejected;
  },
);
it('enforces a post-input frame budget and propagates pending disposal', async () => {
  const s = setup(1);
  await s.input.armBeforeInput();
  const result = s.input.take();
  const failed = expect(result).rejects.toThrow('Drag budget');
  s.input.observe({ isTrusted: true });
  await s.replay.run(async () => {});
  await failed;
  await s.input.armBeforeInput();
  const cancelled = s.input.take();
  const rejected = expect(cancelled).rejects.toThrow('disposed');
  s.input.dispose();
  await rejected;
});
it('a retired arm controller cannot cancel a later request', async () => {
  const s = setup();
  const old = s.replay.armFromInput(() => pose(10));
  await old.ready;
  await s.replay.run(async () => {
    s.view(pose(10));
  });
  await old.result;
  const next = s.replay.armFromInput(() => pose(20));
  await next.ready;
  old.cancel(new Error('stale'));
  await s.replay.run(async () => {
    s.view(pose(20));
  });
  expect((await next.result).requested.x).toBe(20);
});

it('does not accept node position alone while the derived camera is stale', async () => {
  const s = setup();
  await s.input.armBeforeInput();
  const result = s.input.take();
  let settled = false;
  void result.then(() => {
    settled = true;
  });
  s.input.observe({ isTrusted: true });
  await s.replay.run(async () => {
    s.view({ ...pose(10), zoom: 1 });
  });
  await tick();
  expect(settled).toBe(false);
  await s.replay.run(async () => {
    s.view(pose(10));
  });
  expect((await result).frames).toHaveLength(2);
});
it('rejects a disposed arm that is still waiting for an older execution', async () => {
  const s = setup();
  let release!: () => void;
  const running = s.replay.run(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const arming = s.input.armBeforeInput();
  const armedFailure = expect(arming).rejects.toThrow('disposed');
  const result = s.input.take();
  const resultFailure = expect(result).rejects.toThrow('disposed');
  s.input.dispose();
  await armedFailure;
  await resultFailure;
  release();
  await running;
  expect(s.target).not.toHaveBeenCalled();
  expect(s.input.busy).toBe(false);
});
it('bounds a prearmed request that never receives native input', async () => {
  const replay = completedStateReplay(
    { view: () => pose(0), snapshot: () => 0, maxArmedFrames: 2 },
    { validate: validateDragPose, same: sameDragPose, budgetError: 'No input' },
  );
  const armed = replay.armFromInput(() => undefined);
  await armed.ready;
  const failed = expect(armed.result).rejects.toThrow('No input');
  await replay.run(async () => {});
  await replay.run(async () => {});
  await failed;
  expect(replay.busy).toBe(false);
});
