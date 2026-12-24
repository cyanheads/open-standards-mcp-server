/**
 * @fileoverview Compares the CPU time that two sizes of one job take, for tests that a cost grows with its input and not with the square of it.
 * @module tests/helpers/cpu-cost
 */

import { expect } from 'vitest';

/** The shortest time to measure, in microseconds. */
const LEAST_US = 1000;
const LEAST_ROUNDS = 3;
const MOST_ROUNDS = 12;

/** The CPU time of one call, in microseconds, as the mean of so many. */
function timed(job: () => unknown, calls: number): number {
  const before = process.cpuUsage();
  for (let i = 0; i < calls; i++) job();
  const { system, user } = process.cpuUsage(before);
  return (system + user) / calls;
}

/**
 * Expects `large` to take less than `most` times the CPU time of `small`.
 *
 * The least time of each counts, since a busy machine and a garbage collection only add to it. The two take turns, so that a warm-up or a slower core meets both. While the ratio is too high there are more rounds, up to twelve.
 */
export function expectCostRatio(most: number, small: () => unknown, large: () => unknown): void {
  const jobs = [small, large].map((job) => ({
    calls: Math.ceil(LEAST_US / Math.max(timed(job, 1), 1)),
    job,
    least: Number.POSITIVE_INFINITY,
  }));
  let ratio = Number.POSITIVE_INFINITY;
  for (let round = 1; round <= MOST_ROUNDS; round++) {
    for (const each of jobs) each.least = Math.min(each.least, timed(each.job, each.calls));
    const [{ least: once } = { least: 0 }, { least: more } = { least: 0 }] = jobs;
    ratio = more / once;
    if (round >= LEAST_ROUNDS && ratio < most) return;
  }
  expect(ratio).toBeLessThan(most);
}
