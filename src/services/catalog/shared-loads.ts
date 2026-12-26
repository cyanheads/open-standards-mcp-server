/**
 * @fileoverview Loads that several callers wait for together: one load for a key, a deadline and a cancellation for each caller, and an owner for whatever goes on after they have gone.
 * @module src/services/catalog/shared-loads
 */

import {
  JsonRpcErrorCode,
  McpError,
  requestCancelled,
  serviceUnavailable,
} from '@cyanheads/mcp-ts-core/errors';
import { logger, requestContextService } from '@cyanheads/mcp-ts-core/utils';
import type { CallScope, HostClient, SourceIo } from '../sources/source-adapter.js';

/** What a timer can count to. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** Where the services take the time from. */
export interface Clock {
  /** Calls `wake` once, `ms` from now, unless the function it returns is called first. */
  after(ms: number, wake: () => void): () => void;
  /** Epoch milliseconds. */
  now(): number;
}

export const SYSTEM_CLOCK: Clock = {
  now: () => Date.now(),
  after(ms, wake) {
    const timer = setTimeout(wake, Math.min(Math.max(ms, 0), LONGEST_TIMER_MS));
    return () => clearTimeout(timer);
  },
};

/** The scope of a step that may take `ms` of its caller's time. */
export const within = (scope: CallScope, ms: number, clock = SYSTEM_CLOCK): CallScope => ({
  deadlineAt: Math.min(scope.deadlineAt, clock.now() + ms),
  priority: scope.priority,
  signal: scope.signal,
});

/** What an adapter works with. The priority is that of the scope at the time of each request, since a call can join what the fill began. */
export const sourceIo = (scope: CallScope, http: HostClient): SourceIo => ({
  deadlineAt: scope.deadlineAt,
  http,
  signal: scope.signal,
  get priority() {
    return scope.priority;
  },
});

const isTimeout = (reason: unknown): boolean =>
  typeof reason === 'object' &&
  reason !== null &&
  'name' in reason &&
  reason.name === 'TimeoutError';

/** Throws the caller's cancellation, as the signal has it. A signal that fired because the time is up throws nothing: `isTimeUp()` tells. */
export function throwIfCancelled({ signal }: Pick<CallScope, 'signal'>): void {
  if (signal.aborted && !isTimeout(signal.reason)) throw signal.reason;
}

/** Whether the caller's deadline has passed, by the clock or by its signal. */
export function isTimeUp({ deadlineAt, signal }: CallScope, clock: Clock): boolean {
  return clock.now() >= deadlineAt || (signal.aborted && isTimeout(signal.reason));
}

/** Whether an error is the server's own stop, which says nothing about a publisher. */
export function isStopping(error: unknown): boolean {
  return error instanceof McpError && error.code === JsonRpcErrorCode.RequestCancelled;
}

/** Whether an error is this server's own fault. A publisher's failure and the store's are `McpError`s, and a spent time limit is nobody's mistake. */
export const isMistake = (error: unknown): boolean =>
  !(error instanceof McpError) && !isTimeout(error);

/** What a caller gets. `late`: its deadline came first, and the load goes on without it. */
export type Arrival<T> = { state: 'arrived'; value: T } | { state: 'late' };

export interface LoadPolicy {
  /** Whether the load goes on once every caller has cancelled. After a caller has run out of time it always does, so that a second call finds what the first one asked for. */
  goesOnAlone: boolean;
  /** The longest it may take, whoever waits. */
  limitMs: number;
  /** For the log, and for the error at `limitMs`: `The list ietf-rfc`. */
  name: string;
}

/** What a load runs with. `signal` is the load's own and fires when it is to stop. `priority` is `call` from the first call that waits for it on. */
export interface LoadScope extends CallScope {
  /** Whether a call is waiting at this moment. */
  readonly isAwaited: boolean;
}

interface Waiter<T> {
  arrive(value: T): void;
  fail(error: unknown): void;
  isCall: boolean;
}

interface Load<T> {
  done: Promise<void>;
  goesOn: boolean;
  key: string;
  policy: LoadPolicy;
  scope: LoadScope;
  startedAt: number;
  stop: AbortController;
  waiting: Set<Waiter<T>>;
  wasCalled: boolean;
}

const stopping = () => requestCancelled('The server is stopping.');

/** The loads of one kind that are in progress, by key. */
export class SharedLoads<T> {
  readonly #clock: Clock;
  /** Those a new caller may join. One that was told to stop is in `#running` alone. */
  readonly #open = new Map<string, Load<T>>();
  readonly #running = new Set<Load<T>>();
  #isClosed = false;

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  /** How many are in progress, those told to stop included. */
  get size(): number {
    return this.#running.size;
  }

  /** When the load in progress for a key began, in epoch milliseconds. */
  startedAt(key: string): number | undefined {
    return this.#open.get(key)?.startedAt;
  }

  /**
   * Waits for the load of `key`, which `work` starts when none is in progress. With no time left, nothing is started.
   *
   * Rejects with the load's failure, or with the caller's own cancellation as its signal has it.
   */
  async join(
    key: string,
    scope: CallScope,
    policy: LoadPolicy,
    work: (scope: LoadScope) => Promise<T>,
  ): Promise<Arrival<T>> {
    throwIfCancelled(scope);
    if (this.#isClosed) throw stopping();
    if (isTimeUp(scope, this.#clock)) return { state: 'late' };
    return await this.#wait(this.#open.get(key) ?? this.#begin(key, policy, work), scope);
  }

  /** Starts a load that nobody waits for, unless one of that key is in progress. Its failure goes to the log. */
  start(key: string, policy: LoadPolicy, work: (scope: LoadScope) => Promise<T>): void {
    if (this.#isClosed || this.#open.has(key)) return;
    this.#begin(key, { ...policy, goesOnAlone: true }, work);
  }

  /** Stops every load, releases every caller, and waits until the loads have ended. Later calls fail as cancelled. */
  async close(): Promise<void> {
    this.#isClosed = true;
    const reason = stopping();
    const running = [...this.#running];
    for (const load of running) {
      load.stop.abort(reason);
      for (const waiter of [...load.waiting]) waiter.fail(reason);
    }
    await Promise.all(running.map(({ done }) => done));
  }

  #begin(key: string, policy: LoadPolicy, work: (scope: LoadScope) => Promise<T>): Load<T> {
    const stop = new AbortController();
    const startedAt = this.#clock.now();
    const load: Load<T> = {
      done: Promise.resolve(),
      goesOn: policy.goesOnAlone,
      key,
      policy,
      scope: {
        deadlineAt: startedAt + policy.limitMs,
        signal: stop.signal,
        get isAwaited() {
          return [...load.waiting].some(({ isCall }) => isCall);
        },
        get priority() {
          return load.wasCalled ? 'call' : 'fill';
        },
      },
      startedAt,
      stop,
      waiting: new Set(),
      wasCalled: false,
    };
    this.#open.set(key, load);
    this.#running.add(load);
    load.done = this.#run(load, work);
    return load;
  }

  /** Never rejects: a failure goes to the callers, and to the log when none is left. A mistake of this server goes to the log in any case, since an answer to a caller doesn't tell of it. */
  async #run(load: Load<T>, work: (scope: LoadScope) => Promise<T>): Promise<void> {
    const { policy, scope, stop, waiting } = load;
    const clearLimit = this.#clock.after(policy.limitMs, () => {
      this.#shut(load);
      stop.abort(new DOMException('The time for this load has run out.', 'TimeoutError'));
    });
    const settle = (tell: (waiter: Waiter<T>) => void) => {
      clearLimit();
      this.#shut(load);
      this.#running.delete(load);
      for (const waiter of [...waiting]) tell(waiter);
    };
    try {
      // The first caller is waiting by the time `work` runs, so its first request has the right priority.
      const value = await Promise.resolve(scope).then(work);
      settle((waiter) => waiter.arrive(value));
    } catch (error) {
      const isStopped = stop.signal.aborted && !isTimeout(stop.signal.reason);
      const failure = isTimeout(error) ? outOfTime(policy, error) : error;
      if (!isStopped && (waiting.size === 0 || isMistake(failure))) {
        logFailure(policy.name, failure);
      }
      settle((waiter) => waiter.fail(failure));
    }
  }

  #wait(load: Load<T>, { deadlineAt, priority, signal }: CallScope): Promise<Arrival<T>> {
    const { promise, reject, resolve } = Promise.withResolvers<Arrival<T>>();
    const leave = () => {
      clearDeadline();
      signal.removeEventListener('abort', onAbort);
      load.waiting.delete(waiter);
    };
    const waiter: Waiter<T> = {
      isCall: priority === 'call',
      arrive: (value) => {
        leave();
        resolve({ state: 'arrived', value });
      },
      fail: (error) => {
        leave();
        reject(error);
      },
    };
    const onLate = () => {
      leave();
      load.goesOn = true;
      resolve({ state: 'late' });
    };
    const onAbort = () => {
      if (isTimeout(signal.reason)) {
        onLate();
        return;
      }
      waiter.fail(signal.reason);
      if (load.waiting.size > 0 || load.goesOn) return;
      this.#shut(load);
      load.stop.abort(signal.reason);
    };
    const clearDeadline = this.#clock.after(deadlineAt - this.#clock.now(), onLate);
    signal.addEventListener('abort', onAbort, { once: true });
    load.waiting.add(waiter);
    if (waiter.isCall) load.wasCalled = true;
    return promise;
  }

  /** Lets nobody else join. */
  #shut(load: Load<T>): void {
    if (this.#open.get(load.key) === load) this.#open.delete(load.key);
  }
}

function outOfTime({ limitMs, name }: LoadPolicy, cause: unknown): McpError {
  return serviceUnavailable(
    `${name} could not be read within ${Math.round(limitMs / 60_000)} minutes.`,
    { reason: 'source_unavailable' },
    { cause },
  );
}

/** Mistakes that are in the log. One ends every load that it was part of: that of a page, and that of the text which needed the page. */
const logged = new WeakSet<Error>();

/** Notes a failure that no caller hears of, and any mistake of this server, once. */
export function logFailure(name: string, error: unknown): void {
  const message = `${name} could not be read: ${error instanceof Error ? error.message : String(error)}`;
  const isOwn = isMistake(error);
  if (isOwn && error instanceof Error) {
    if (logged.has(error)) return;
    logged.add(error);
  }
  const context = requestContextService.createRequestContext({
    operation: 'loadInBackground',
    additionalContext: { name, ...(isOwn && error instanceof Error && { stack: error.stack }) },
  });
  if (isOwn) logger.error(message, context);
  else logger.warning(message, context);
}
