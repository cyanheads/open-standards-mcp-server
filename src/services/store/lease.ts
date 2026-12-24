/**
 * @fileoverview The one lease of a database file. Its holder runs the background fill, and every other process leaves that work alone.
 * @module src/services/store/lease
 */

import { randomUUID } from 'node:crypto';
import type { StatementSync } from 'node:sqlite';

/** How long a holder can be silent before another process may take over. */
export const LEASE_MS = 60_000;
const RENEW_EVERY_MS = 20_000;
/** An end further ahead than this was written before the clock was set back. */
const FURTHEST_END_MS = 120_000;

/** What the lease needs of the database it belongs to. */
export interface LeaseFile {
  prepare(sql: string): StatementSync;
  read<T>(work: () => T): T;
  write<T>(work: () => T, options?: { signal?: AbortSignal | undefined }): Promise<T>;
}

/** True when a lease that ends at `expiresAt`, in epoch milliseconds, no longer protects its holder. */
export function leaseHasEnded(expiresAt: number | null, now: number): boolean {
  return expiresAt === null || expiresAt < now || expiresAt > now + FURTHEST_END_MS;
}

/**
 * This process's side of the lease. `Database` makes the only one: `database.lease`.
 *
 * The row in the file decides who holds it. `held` is what this process last heard, and a process that slept can be wrong about it, so a write that depends on the lease asks the file: `database.write(work, { lease: true })`.
 */
export class Lease {
  readonly #file: LeaseFile;
  readonly #holder = randomUUID();
  #timer: NodeJS.Timeout | undefined;
  #renewal: Promise<void> | undefined;

  constructor(file: LeaseFile) {
    this.#file = file;
  }

  /** Whether this process held the lease when it last looked. */
  get held(): boolean {
    return this.#timer !== undefined;
  }

  /** Whether any process has held it since the file was made. Its row stays. */
  wasEverTaken(): boolean {
    return this.#file.read(() => this.#file.prepare('SELECT id FROM lease').get()) !== undefined;
  }

  /**
   * Takes the lease when it is free, has run out, or is already this process's, and then renews it every 20 seconds until `release()`.
   *
   * @returns False when another process holds it. Ask again after a while.
   */
  async take(signal?: AbortSignal): Promise<boolean> {
    const taken = await this.#file.write(
      () => {
        const now = Date.now();
        const row = this.#file.prepare('SELECT holder, expires_at FROM lease WHERE id = 1').get();
        const expiresAt = row?.expires_at == null ? null : Number(row.expires_at);
        if (row?.holder !== this.#holder && !leaseHasEnded(expiresAt, now)) return false;
        this.#file
          .prepare(
            'INSERT INTO lease (id, holder, expires_at) VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at',
          )
          .run(this.#holder, now + LEASE_MS);
        return true;
      },
      { signal },
    );
    if (taken) this.#keep();
    else this.#drop();
    return taken;
  }

  /**
   * Renews the lease inside the transaction that depends on it. A lease that ran out is still good while no other process has taken it since, because the write lock keeps the others out until this transaction ends.
   *
   * @returns False when another process has had the lease since. The transaction must not commit.
   */
  confirm(): boolean {
    const { changes } = this.#file
      .prepare('UPDATE lease SET expires_at = ? WHERE id = 1 AND holder = ?')
      .run(Date.now() + LEASE_MS, this.#holder);
    if (Number(changes) === 1) return true;
    this.#drop();
    return false;
  }

  /**
   * Gives the lease up, so that another process needn't wait for it to run out. Call it before `database.close()`, and close even when it throws: a lease that could not be given up ends by itself.
   */
  async release(): Promise<void> {
    this.#drop();
    await this.#renewal;
    await this.#file.write(() =>
      this.#file
        .prepare('UPDATE lease SET holder = NULL, expires_at = NULL WHERE id = 1 AND holder = ?')
        .run(this.#holder),
    );
  }

  #keep(): void {
    if (this.#timer !== undefined) return;
    this.#timer = setInterval(() => {
      this.#renewal ??= this.#renew().finally(() => {
        this.#renewal = undefined;
      });
    }, RENEW_EVERY_MS);
    this.#timer.unref();
  }

  #drop(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  /** The lease outlasts two renewals that fail, and a third failure means that the file can't be written at all: the holder's next write reports it. */
  async #renew(): Promise<void> {
    try {
      await this.#file.write(() => this.confirm());
    } catch {
      // The row still says who holds the lease, and the next write that needs it reads the row.
    }
  }
}
