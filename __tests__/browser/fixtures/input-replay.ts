import type { completedStateReplay, ReplayView } from './camera-replay';

/** Time one trusted input through its real handler and a completed state. */
export function inputReplay<
  T,
  I extends { isTrusted: boolean },
  S extends object = ReplayView,
>(
  replay: ReturnType<typeof completedStateReplay<S, T>>,
  target: () => S,
  now = () => performance.now(),
) {
  type Step = Awaited<ReturnType<typeof replay.step>>;
  type Result = Step & {
    input: I;
    receivedAt: number;
    inputToFrameMs: number;
    inputToResultMs: number;
  };
  type Pending = {
    result: Promise<Result>;
    resolve: (value: Result) => void;
    reject: (error: unknown) => void;
    events: number;
    taken: boolean;
    received?: { input: I; at: number };
    prearmed?: ReturnType<typeof replay.armFromInput>;
  };
  let disposed = false;
  let pending: Pending | undefined;
  function arm() {
    if (disposed || pending) throw new Error('Input replay busy or disposed');
    let resolve!: (value: Result) => void, reject!: (error: unknown) => void;
    const result = new Promise<Result>((a, b) => {
      resolve = a;
      reject = b;
    });
    void result.catch(() => {});
    pending = { result, resolve, reject, events: 0, taken: false };
    return pending;
  }
  function finish(request: Pending, step: Step, input: I, receivedAt: number) {
    if (request.events !== 1)
      throw new Error('Multiple inputs during one capture');
    request.resolve({
      ...step,
      input,
      receivedAt,
      inputToFrameMs: step.frames.at(-1)!.completedAt - receivedAt,
      inputToResultMs: now() - receivedAt,
    });
  }
  return {
    get busy() {
      return !!pending;
    },
    arm() {
      arm();
    },
    async armBeforeInput() {
      const request = arm();
      request.prearmed = replay.armFromInput(() =>
        request.received ? target() : undefined,
      );
      void request.prearmed.result
        .then((step) => {
          if (disposed || pending !== request) return;
          if (!request.received) throw new Error('Input was not received');
          finish(request, step, request.received.input, request.received.at);
        })
        .catch(request.reject);
      try {
        await request.prearmed.ready;
      } catch (error) {
        request.reject(error);
        if (pending === request) pending = undefined;
        throw error;
      }
    },
    observe(input: I) {
      const request = pending;
      if (!request || disposed) return;
      request.events++;
      if (request.prearmed) {
        const error = !input.isTrusted
          ? new Error('Trusted input required')
          : request.events > 1
          ? new Error('Multiple inputs during one capture')
          : undefined;
        if (error) {
          request.prearmed.cancel(error);
          return;
        }
        request.received = { input, at: now() };
        return;
      }
      if (request.events > 1) return;
      const receivedAt = now();
      void Promise.resolve()
        .then(async () => {
          if (disposed || pending !== request) return;
          if (!input.isTrusted) throw new Error('Trusted input required');
          const step = await replay.stepFromInput(target);
          if (disposed || pending !== request) return;
          finish(request, step, input, receivedAt);
        })
        .catch(request.reject);
    },
    take() {
      const request = pending;
      if (!request || request.taken) throw new Error('No unread input replay');
      request.taken = true;
      return request.result.finally(() => {
        if (pending === request) pending = undefined;
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const request = pending;
      pending = undefined;
      replay.dispose();
      request?.reject(new Error('Input replay disposed'));
    },
  };
}
/** ECS camera translations use float32; retain the UI target separately. */
export function float32ReplayTarget(view: ReplayView): ReplayView {
  return { x: Math.fround(view.x), y: Math.fround(view.y), zoom: view.zoom };
}
