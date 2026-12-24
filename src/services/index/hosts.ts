/**
 * @fileoverview The documents still to read, by the host they come from: which one is next, and which hosts are left alone for a while. A publisher that is down must not count as a thousand broken documents.
 * @module src/services/index/hosts
 */

import { logger, requestContextService } from '@cyanheads/mcp-ts-core/utils';
import type { BodyId } from '../../domain/model.js';
import type { Clock } from '../catalog/shared-loads.js';
import { Backoff } from './backoff.js';
import { inOrder, isDue, type Job } from './fill-plan.js';
import type { Blame, HostBlame } from './read-failure.js';

/** One host. Its documents are read one at a time, at the pace the HTTP client keeps. */
interface Host {
  /** Requests it has answered, right or wrong. */
  answers: number;
  /** Answers in a row that weren't the page they should be: an error page sent with status 200, say. */
  broken: Backoff;
  /** In order. */
  jobs: Job[];
  /** Epoch milliseconds. */
  lastStart: number;
  name: string;
  /** Failures in a row that say nothing certain about the documents. */
  outages: Backoff;
  reading: Job | undefined;
  /** Documents whose read failed when the host may have been at fault. They wait for its next answer. */
  setAside: Job[];
}

/** A document that is being read, with the time it began, in epoch milliseconds. */
export interface Reading {
  host: string;
  job: Job;
  startedAt: number;
}

/** Documents in memory at once, one for each host at most. */
const MOST_READS = 8;
/** Failures in a row before a host is left alone. */
const MOST_OUTAGES = 3;
const MOST_BROKEN = 10;
const HOST_WAITS_MS = [60_000, 300_000, 1_800_000, 7_200_000] as const;
/** Shorter at the end, since a laptop is usually back online before a publisher that is down. */
const OFFLINE_WAITS_MS = [60_000, 300_000, 900_000, 1_800_000] as const;
/** So many hosts that don't answer, and nobody who does, mean that the machine is offline. */
const SILENT_HOSTS = 3;
/** A document that fails so often although its host answers for others in between is at fault itself. */
const MOST_REPEATS = 2;
/** After a wait the host is asked for another document first, and this much later for the one that failed. */
const BEHIND_MS = 30_000;

function log(level: 'info' | 'warning', message: string, host?: string): void {
  logger[level](
    message,
    requestContextService.createRequestContext({
      operation: 'fillIndex',
      ...(host !== undefined && { additionalContext: { host } }),
    }),
  );
}

/** In memory alone: it is made anew from the store by whichever process fills. */
export class Hosts {
  readonly #clock: Clock;
  readonly #hosts = new Map<string, Host>();
  readonly #offline: Backoff;
  /** When the last failure was noted that said the machine is offline. */
  #offlineSince = 0;
  /** Hosts that didn't answer, since the last answer from any. */
  readonly #silent = new Set<string>();
  #wokeAt = 0;

  constructor(clock: Clock) {
    this.#clock = clock;
    this.#offline = new Backoff({ clock, patience: 1, waitsMs: OFFLINE_WAITS_MS });
  }

  /** Whether no publisher could be reached. Then one request at a time finds out when that is over. */
  get isOffline(): boolean {
    return this.#offline.isDown;
  }

  /** While the machine is offline: whether it is time to ask again. */
  get isTimeToProbe(): boolean {
    return this.#offline.isOpen;
  }

  /** How many documents are being read. */
  get readingCount(): number {
    return [...this.#hosts.values()].filter(({ reading }) => reading).length;
  }

  isReading(entry: number): boolean {
    return [...this.#hosts.values()].some(({ reading }) => reading?.entry === entry);
  }

  /** Whether any document could be read now, as far as its own schedule goes. */
  hasWork(): boolean {
    const now = this.#clock.now();
    return [...this.#hosts.values()].some(({ jobs }) => jobs.some((job) => isDue(job, now)));
  }

  /** Whether a document of a publisher is being read or can be. */
  isWorkingOn(body: BodyId): boolean {
    if (this.isOffline) return false;
    const now = this.#clock.now();
    return [...this.#hosts.values()].some(
      (host) =>
        host.reading?.body === body ||
        (isOpen(host) && host.jobs.some((job) => job.body === body && isDue(job, now))),
    );
  }

  /** Takes a new plan in place of the old one. What is being read goes on, and a document that is still in the plan keeps what is known of its failures: without that, one that its host refuses would come first again each time, and hold up the others for good. */
  adopt(plan: ReadonlyMap<string, readonly Job[]>): void {
    for (const name of new Set([...this.#hosts.keys(), ...plan.keys()])) {
      const host = this.#named(name);
      const known = new Map([...host.jobs, ...host.setAside].map((job) => [job.entry, job]));
      host.jobs = (plan.get(name) ?? [])
        .filter(({ entry }) => entry !== host.reading?.entry)
        .map((job) => withSetback(job, known.get(job.entry)))
        .sort(inOrder);
      host.setAside = [];
      if (!plan.has(name) && !host.reading && !isWaitedFor(host)) this.#hosts.delete(name);
    }
  }

  /** Forgets everything. */
  clear(): void {
    this.#hosts.clear();
    this.#silent.clear();
  }

  /** Puts a document where its priority says. One that is known already moves there. */
  add(name: string, job: Job): void {
    const host = this.#named(name);
    const at = host.jobs.findIndex(({ entry }) => entry === job.entry);
    if (at !== -1) host.jobs.splice(at, 1);
    insert(host, job);
  }

  /** Puts a document ahead of all that nobody has asked for. One that is there already keeps what is known of its failures. */
  hurry(name: string, job: Job): void {
    const host = this.#named(name);
    const known = [...host.jobs, ...host.setAside].find(({ entry }) => entry === job.entry);
    if (known?.priority === 0) return;
    const { setback } = known ?? {};
    host.setAside = host.setAside.filter((other) => other !== known);
    this.add(name, { ...job, priority: 0, ...(setback && { setback }) });
  }

  /** The next document to read, from the host that has waited longest. Undefined when nothing can be started now. */
  next(): Reading | undefined {
    const now = this.#clock.now();
    const hosts = [...this.#hosts.values()];
    const busy = hosts.filter(({ reading }) => reading);
    if (busy.length >= MOST_READS) return;
    if (this.isOffline && (busy.length > 0 || !this.isTimeToProbe)) return;
    const isLargeTaken = busy.some(({ reading }) => reading?.isLarge);
    const free = hosts
      .filter((host) => !host.reading && isOpen(host))
      .sort((a, b) => a.lastStart - b.lastStart);
    for (const host of free) {
      const at = host.jobs.findIndex((job) => isDue(job, now) && !(job.isLarge && isLargeTaken));
      const [job] = at === -1 ? [] : host.jobs.splice(at, 1);
      if (!job) continue;
      host.reading = job;
      host.lastStart = now;
      return { host: host.name, job, startedAt: now };
    }
    return;
  }

  /** Notes that nothing of a document is in memory any more. */
  end({ host: name, job }: Reading): void {
    const host = this.#hosts.get(name);
    if (host?.reading?.entry === job.entry) host.reading = undefined;
  }

  /** Notes that a host has answered. The documents that were set aside get another try. */
  answered(name: string, isGood: boolean): void {
    this.noteAnswer();
    const host = this.#named(name);
    host.answers += 1;
    host.outages.succeed();
    for (const job of host.setAside.splice(0)) insert(host, job);
    if (isGood) {
      host.broken.succeed();
      return;
    }
    const wasDown = host.broken.isDown;
    host.broken.fail();
    if (!wasDown && host.broken.isDown) {
      log(
        'warning',
        `${name} is left alone for a while: its last ${MOST_BROKEN} pages weren't what they should be.`,
        name,
      );
    }
  }

  /**
   * Notes a failure that may be the host's, and puts the document back or aside.
   *
   * @param why For the log.
   * @returns True when it is the document's own, since the host answers for others. Then the document isn't kept.
   */
  setBack(
    { host: name, job, startedAt }: Reading,
    blame: HostBlame | Extract<Blame, { on: 'memory' }>,
    why: string,
  ): boolean {
    const host = this.#named(name);
    // Every time limit runs out at once when the machine wakes up.
    if (startedAt <= this.#wokeAt) {
      insert(host, job);
      return false;
    }
    const how = blame.on === 'host' ? blame.how : 'failing';
    if (blame.on === 'host' && blame.how === 'silent') {
      this.noteSilence(blame.host ?? name, startedAt);
      if (this.isOffline) {
        insert(host, job);
        return false;
      }
    }

    const { answers } = host;
    const { answers: before, repeats = 0 } = job.setback ?? {};
    const setback = {
      answers,
      repeats: how !== 'busy' && before !== undefined && answers > before ? repeats + 1 : repeats,
    };
    const isOwn = setback.repeats >= MOST_REPEATS;
    if (!isOwn) host.setAside.push({ ...job, setback });

    const wasDown = host.outages.isDown;
    // With nothing else to ask the host for, only time can tell.
    const now = this.#clock.now();
    const isLast = !host.jobs.some((other) => isDue(other, now));
    const mustWait = how === 'busy' || how === 'refusing' || isLast;
    const askedMs = blame.on === 'host' && blame.how === 'busy' ? blame.waitMs : 0;
    host.outages.fail(mustWait ? askedMs : undefined);
    if (!host.outages.isDown) return isOwn;
    const nextTryAt = now + host.outages.waitMs + BEHIND_MS;
    for (const other of host.setAside.splice(0)) insert(host, { ...other, nextTryAt });
    if (!wasDown) {
      const held = `${host.jobs.length} documents wait`;
      log('warning', `${name} is left alone for a while, and ${held}: ${why}`, name);
    }
    return isOwn;
  }

  /** Notes that some publisher has answered. */
  noteAnswer(): void {
    this.#silent.clear();
    if (!this.isOffline) return;
    this.#offline.succeed();
    for (const host of this.#hosts.values()) {
      host.outages.succeed();
      host.jobs = host.jobs.map(withoutHostWait);
    }
    log('info', 'The publishers can be reached again.');
  }

  /** Notes that a host didn't answer a request that began at `startedAt`, in epoch milliseconds. */
  noteSilence(name: string, startedAt: number): void {
    this.#silent.add(name);
    const wasOffline = this.isOffline;
    if (!wasOffline && this.#silent.size < SILENT_HOSTS) return;
    // Requests that were under way when the machine went offline say nothing new.
    if (wasOffline && startedAt <= this.#offlineSince) return;
    this.#offlineSince = this.#clock.now();
    this.#offline.fail();
    if (wasOffline) return;
    this.#returnAll();
    log(
      'warning',
      'No publisher can be reached, so the index waits. One request now and then finds out when that is over.',
    );
  }

  /** Notes that the machine has been asleep. A failure that began before that says nothing. */
  noteSleep(): void {
    this.#wokeAt = this.#clock.now();
    this.#silent.clear();
    this.#returnAll();
  }

  #returnAll(): void {
    for (const host of this.#hosts.values()) {
      for (const job of host.setAside.splice(0)) insert(host, job);
    }
  }

  #named(name: string): Host {
    let host = this.#hosts.get(name);
    if (!host) {
      const clock = this.#clock;
      host = {
        answers: 0,
        broken: new Backoff({ clock, patience: MOST_BROKEN, waitsMs: HOST_WAITS_MS }),
        jobs: [],
        lastStart: 0,
        name,
        outages: new Backoff({ clock, patience: MOST_OUTAGES, waitsMs: HOST_WAITS_MS }),
        reading: undefined,
        setAside: [],
      };
      this.#hosts.set(name, host);
    }
    return host;
  }
}

const isOpen = ({ broken, outages }: Host): boolean => outages.isOpen && broken.isOpen;
const isWaitedFor = ({ broken, outages }: Host): boolean => outages.isDown || broken.isDown;

/** A document of a new plan, with what the old one knew of a failure that may have been the host's. */
function withSetback(job: Job, known: Job | undefined): Job {
  if (!known?.setback) return job;
  const { nextTryAt = job.nextTryAt, setback } = known;
  return { ...job, setback, ...(nextTryAt !== undefined && { nextTryAt }) };
}

/** A document that waits only because its host did. */
function withoutHostWait(job: Job): Job {
  if (!job.setback) return job;
  const { nextTryAt: _, ...rest } = job;
  return rest;
}

function insert({ jobs }: Host, job: Job): void {
  const at = jobs.findIndex((other) => inOrder(job, other) < 0);
  jobs.splice(at === -1 ? jobs.length : at, 0, job);
}
