import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const sum = (values) => values.reduce((total, value) => total + value, 0);
function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}
function distribution(values) {
  return {
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    max: Math.max(...values),
    total: sum(values),
  };
}

/** Synchronous nested scopes are accounted once through exclusive durations. */
export function summarizeCommitFrames(frames) {
  requireValue(
    Array.isArray(frames) && frames.length > 0,
    'No measured frames',
  );
  const names = new Set();
  const unscoped = frames.map((frame) => {
    requireValue(
      finite(frame.elapsed) && frame.elapsed >= 0,
      'Invalid frame elapsed time',
    );
    requireValue(
      frame.interval === undefined ||
        (finite(frame.interval) && frame.interval >= 0),
      'Invalid completion interval',
    );
    const timings = Object.entries(frame.phases ?? {});
    for (const [name, timing] of timings) {
      requireValue(
        Number.isInteger(timing.calls) &&
          timing.calls > 0 &&
          finite(timing.inclusiveMs) &&
          timing.inclusiveMs >= 0 &&
          finite(timing.exclusiveMs) &&
          timing.exclusiveMs >= -0.1 &&
          timing.exclusiveMs <= timing.inclusiveMs + 0.1,
        `Invalid phase: ${name}`,
      );
      names.add(name);
    }
    const remaining =
      frame.elapsed - sum(timings.map(([, t]) => t.exclusiveMs));
    requireValue(
      remaining >= -0.1,
      'Exclusive scopes exceed frame elapsed time',
    );
    // Keep timer-resolution roundoff visible instead of silently clamping it.
    return remaining;
  });
  const phases = [...names]
    .map((name) => {
      const active = frames.map((f) => f.phases?.[name]).filter(Boolean);
      const calls = sum(active.map((t) => t.calls));
      const inclusive = sum(active.map((t) => t.inclusiveMs));
      const exclusive = sum(active.map((t) => t.exclusiveMs));
      return {
        name,
        calls,
        activeFrames: active.length,
        inclusiveMs: inclusive,
        exclusiveMs: exclusive,
        inclusiveMsPerCall: inclusive / calls,
        exclusiveMsPerCall: exclusive / calls,
        frameExclusive: distribution(
          frames.map((f) => f.phases?.[name]?.exclusiveMs ?? 0),
        ),
        activeFrameExclusive: distribution(active.map((t) => t.exclusiveMs)),
      };
    })
    .sort((a, b) => b.exclusiveMs - a.exclusiveMs);
  return {
    frames: frames.length,
    completionIntervals: frames.some((f) => f.interval !== undefined)
      ? distribution(
          frames.filter((f) => f.interval !== undefined).map((f) => f.interval),
        )
      : undefined,
    frameElapsed: distribution(frames.map((f) => f.elapsed)),
    unscoped: distribution(unscoped),
    phases,
    slowFrames: frames
      .map((frame, index) => ({
        index,
        ...frame,
        unscopedMs: unscoped[index],
        phases: frame.phases ?? {},
      }))
      .sort((a, b) => b.elapsed - a.elapsed)
      .slice(0, 5),
  };
}

function source(row) {
  requireValue(
    ['commit', 'snapshot'].includes(row.phaseDetail),
    'Explicit commit/snapshot-phase capture required',
  );
  requireValue(
    row.dirty === false &&
      /^[a-f0-9]{40}$/.test(row.head ?? '') &&
      /^[a-f0-9]{40}$/.test(row.tree ?? ''),
    'Clean source provenance required',
  );
  requireValue(
    typeof row.browser === 'string' &&
      row.browser &&
      typeof row.node === 'string' &&
      row.node,
    'Browser and Node provenance required',
  );
  return {
    head: row.head,
    tree: row.tree,
    dirty: false,
    browser: row.browser,
    node: row.node,
  };
}

export function commitPhaseReport(capture) {
  const mixed = Array.isArray(capture);
  const provenance = source(mixed ? capture[0] ?? {} : capture);
  const phaseDetail = mixed ? capture[0].phaseDetail : capture.phaseDetail;
  const rows = mixed ? capture : capture.results;
  requireValue(
    Array.isArray(rows) && rows.length > 0,
    'No completed workloads',
  );
  if (mixed) {
    requireValue(
      rows.length === 4 &&
        new Set(rows.map((r) => `${r.backend}/${r.mode}`)).size === 4 &&
        rows.every(
          (r) =>
            ['core', 'ecs'].includes(r.backend) &&
            ['off', 'on'].includes(r.mode) &&
            r.teardownPassed === true,
        ),
      'Four completed Core/ECS batching pairs required',
    );
  } else {
    const operations = [
      'cold-overview-transition',
      'steady-overview',
      'time-driven-tour',
      'focused-native-pointer-drag',
    ];
    requireValue(
      capture.completed === true &&
        rows.length % 4 === 0 &&
        operations.every(
          (name) =>
            rows.filter((r) => r.operation === name).length === rows.length / 4,
        ),
      'Workflow capture is incomplete',
    );
  }
  return {
    schema: 1,
    source: provenance,
    phaseDetail,
    percentile: 'nearest-rank ceil(n*f)-1',
    boundary:
      'Frame wall time includes ECS waits; phase scopes are synchronous wall time. Inclusive scopes overlap. Completion intervals include outside-engine work and observer overhead. GPU/presentation time is unmeasured.',
    results: rows.map((row, index) => {
      if (mixed)
        requireValue(
          row.phaseDetail === phaseDetail &&
            JSON.stringify(source(row)) === JSON.stringify(provenance),
          'Mixed source provenance differs',
        );
      const frames = mixed
        ? row.profiled?.cpuSamplesMs?.map((elapsed, i) => ({
            elapsed,
            phases: row.profiled.phaseSamples[i],
            native: row.profiled.nativeFrames?.[i],
          }))
        : row.frames;
      if (mixed)
        requireValue(
          row.profiled?.phaseSamples?.length === frames?.length,
          'Phase/frame sample counts differ',
        );
      if (mixed || row.profiled)
        requireValue(
          frames?.every((f) => f.phases && Object.keys(f.phases).length > 0),
          'Profiled frames lack phase scopes',
        );
      return {
        index,
        backend: mixed ? row.backend : 'ecs-workflow',
        textBatching: mixed ? row.mode : undefined,
        imageBatching: mixed ? undefined : row.imageBatching,
        operation: mixed ? 'edit' : row.operation,
        profiled: mixed ? true : row.profiled,
        controlElapsed: mixed
          ? summarizeCommitFrames(
              row.control.cpuSamplesMs.map((elapsed) => ({ elapsed })),
            ).frameElapsed
          : undefined,
        work: mixed
          ? {
              visible: row.profiled.visible,
              native: row.profiled.native,
              resources: row.profiled.resources,
              allocatedBufferBytes: row.profiled.allocatedBufferBytes,
            }
          : row.start,
        summary: summarizeCommitFrames(frames),
      };
    }),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [input, output, ...extra] = process.argv.slice(2);
  requireValue(
    input && !extra.length,
    'Usage: node scripts/commit-phase-report.mjs <capture.json> [report.json]',
  );
  const bytes = readFileSync(input);
  const report = {
    inputSha256: createHash('sha256').update(bytes).digest('hex'),
    ...commitPhaseReport(JSON.parse(bytes)),
  };
  const text = JSON.stringify(report, null, 2) + '\n';
  if (output) {
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, text);
  } else process.stdout.write(text);
}
