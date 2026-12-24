/**
 * @fileoverview The turns of the requests to one host: who goes next, and when.
 * @module src/services/http/host-queue
 */

import type { CallScope } from '../sources/source-adapter.js';

/** Requests of both priorities together. */
const MOST_OPEN = 4;
const MOST_A_SECOND = 4;

/** A request's place among the others for its host. */
export interface Turn extends CallScope {
  /** Lower goes first within a priority. A retry and a redirect keep the number of the request they belong to, so that later requests don't overtake it. */
  order: number;
}

interface Waiter {
  leave(error: unknown): void;
  start(): void;
  turn: Turn;
}

/**
 * One host's queue. A `call` goes ahead of every `fill` that hasn't started, whichever came first, because the next request is chosen when one can start and not when it joins.
 *
 * At most four requests are open at once, and at most four start in a second. A `fill` also waits for the one before it to end and for the host's crawl delay, counted from the last request of either priority.
 */
export class HostQueue {
  readonly #crawlDelayMs: number;
  readonly #refusal: (until: number) => Error;
  /** In the order they go: every `call` before every `fill`. */
  readonly #waiting: Waiter[] = [];
  /** When the last four requests started, by `performance.now()`: a clock that is set back would hold everything up. */
  #starts: number[] = [];
  #open = 0;
  #isFilling = false;
  /** Epoch milliseconds. */
  #heldUntil = 0;
  #isSpent = false;
  #timer: NodeJS.Timeout | undefined;

  /** `refusal` makes the error for a request that can't wait until the host takes requests again, given that time in epoch milliseconds. */
  constructor(crawlDelayMs: number, refusal: (until: number) => Error) {
    this.#crawlDelayMs = crawlDelayMs;
    this.#refusal = refusal;
  }

  /**
   * Runs `request` when its turn comes. The turn lasts until its promise settles, so it includes reading the body.
   *
   * Rejects with the signal's reason when that fires first, and then `request` is never called.
   */
  async run<T>(turn: Turn, request: () => Promise<T>): Promise<T> {
    await this.#wait(turn);
    try {
      return await request();
    } finally {
      this.#open -= 1;
      if (turn.priority === 'fill') this.#isFilling = false;
      this.#next();
    }
  }

  /**
   * Starts nothing until `until`, in epoch milliseconds. A request whose deadline comes before that fails at once. With `isSpent` every request does, those already waiting too.
   */
  hold(until: number, isSpent: boolean): void {
    const now = Date.now();
    if (until <= now) return;
    const isHeld = now < this.#heldUntil;
    this.#isSpent = isSpent || (isHeld && this.#isSpent);
    this.#heldUntil = isHeld ? Math.max(until, this.#heldUntil) : until;
    for (const waiter of [...this.#waiting]) {
      if (this.#isShutTo(waiter.turn)) waiter.leave(this.#refusal(this.#heldUntil));
    }
    this.#next();
  }

  #isShutTo({ deadlineAt }: Turn): boolean {
    return Date.now() < this.#heldUntil && (this.#isSpent || deadlineAt <= this.#heldUntil);
  }

  #wait(turn: Turn): Promise<void> {
    const { signal } = turn;
    if (signal.aborted) return Promise.reject(signal.reason);
    if (this.#isShutTo(turn)) return Promise.reject(this.#refusal(this.#heldUntil));

    const { promise, reject, resolve } = Promise.withResolvers<void>();
    const onAbort = () => {
      waiter.leave(signal.reason);
      this.#next();
    };
    const waiter: Waiter = {
      turn,
      leave: (error) => {
        signal.removeEventListener('abort', onAbort);
        this.#waiting.splice(this.#waiting.indexOf(waiter), 1);
        reject(error);
      },
      start: () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      },
    };
    signal.addEventListener('abort', onAbort, { once: true });

    const behind = this.#waiting.findIndex(({ turn: other }) =>
      other.priority === turn.priority ? other.order > turn.order : other.priority === 'fill',
    );
    this.#waiting.splice(behind === -1 ? this.#waiting.length : behind, 0, waiter);
    this.#next();
    return promise;
  }

  /** Starts what may start, and sets the one timer for the request after that. */
  #next(): void {
    clearTimeout(this.#timer);
    for (;;) {
      const [first] = this.#waiting;
      if (first === undefined) return;
      const waitMs = this.#timeUntil(first.turn);
      if (waitMs === undefined) return;
      if (waitMs > 0) {
        this.#timer = setTimeout(() => this.#next(), Math.ceil(waitMs));
        return;
      }
      this.#waiting.shift();
      this.#open += 1;
      this.#starts = [...this.#starts, performance.now()].slice(-MOST_A_SECOND);
      if (first.turn.priority === 'fill') this.#isFilling = true;
      first.start();
    }
  }

  /** Milliseconds until the first in line may start. Undefined: not before a request ends, which calls `#next()` again. */
  #timeUntil({ priority }: Turn): number | undefined {
    const isFill = priority === 'fill';
    if (this.#open >= MOST_OPEN || (isFill && this.#isFilling)) return;
    const now = performance.now();
    const last = this.#starts.at(-1) ?? Number.NEGATIVE_INFINITY;
    const fourthLast = this.#starts.at(-MOST_A_SECOND) ?? Number.NEGATIVE_INFINITY;
    return Math.max(
      0,
      this.#heldUntil - Date.now(),
      fourthLast + 1000 - now,
      isFill ? last + this.#crawlDelayMs - now : 0,
    );
  }
}
