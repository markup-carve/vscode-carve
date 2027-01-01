import assert from 'node:assert/strict'

/** Below this a run is timer noise, so it counts as this long. */
const FLOOR_MS = 2
/** For eight times the input: linear work takes about 8 times as long, quadratic work 64 times. */
const GROWTH_LIMIT = 24

/**
 * Asserts that the time of `work(size)` grows linearly. It compares two sizes on the machine it
 * runs on, as any fixed limit is too short for some machine. Load only ever adds time, so the best run counts.
 */
export function assertLinearGrowth(work: (size: number) => void, size: number): void {
  const time = (n: number): number => {
    const started = performance.now()
    work(n)
    return performance.now() - started
  }
  let small = Infinity
  let large = Infinity
  for (let run = 0; run < 4; run++) {
    small = Math.min(small, time(size / 8))
    large = Math.min(large, time(size))
    if (large < GROWTH_LIMIT * Math.max(small, FLOOR_MS)) return
  }
  assert.fail(`${small.toFixed(1)} ms for ${size / 8}, ${large.toFixed(1)} ms for ${size}`)
}
