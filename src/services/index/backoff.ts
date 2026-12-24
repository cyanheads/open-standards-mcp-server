/**
 * @fileoverview When to ask again after failures: at once while they are few, then after a wait that grows.
 * @module src/services/index/backoff
 */

import type { Clock } from '../catalog/shared-loads.js';

export interface BackoffOptions {
  clock: Clock;
  /** Failures in a row before the first wait. */
  patience: number;
  /** The waits, one after the other. The last one is repeated. */
  waitsMs: readonly [number, ...number[]];
}

/** The failures in a row of one thing that is asked for again and again. */
export class Backoff {
  readonly #options: BackoffOptions;
  #failures = 0;
  #since = 0;
  #waitMs = 0;

  constructor(options: BackoffOptions) {
    this.#options = options;
  }

  /** Whether it may be asked now. */
  get isOpen(): boolean {
    // A time ahead of the clock is as old as it is far off, since the clock has been set back.
    return Math.abs(this.#options.clock.now() - this.#since) >= this.#waitMs;
  }

  /** Whether it has failed often enough to be waited for, until it succeeds. */
  get isDown(): boolean {
    return this.#waitMs > 0;
  }

  /** The present wait, from its beginning. 0 while there is none. */
  get waitMs(): number {
    return this.#waitMs;
  }

  /** @param atLeastMs How long it has to be left alone, whatever the number of failures. Then patience is over at once, and the next wait is the second one. */
  fail(atLeastMs?: number): void {
    const { clock, patience, waitsMs } = this.#options;
    this.#failures = Math.max(this.#failures + 1, atLeastMs === undefined ? 0 : patience);
    if (this.#failures < patience) return;
    const step = Math.min(this.#failures - patience, waitsMs.length - 1);
    const wait = waitsMs[step] ?? waitsMs[0];
    this.#since = clock.now();
    this.#waitMs = Math.max(wait, atLeastMs ?? 0);
  }

  succeed(): void {
    this.#failures = 0;
    this.#waitMs = 0;
  }
}
