/**
 * @fileoverview The one way out to the publishers: every request's turn, time limit, retries, redirects, and headers, and what each host asks of a crawler.
 * @module src/services/http/host-client
 */

import { McpError, requestCancelled, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import {
  defaultIsTransient,
  logger,
  requestContextService,
  withRetry,
} from '@cyanheads/mcp-ts-core/utils';
import type { SourceStamp } from '../../domain/model.js';
import type {
  CallScope,
  HostClient,
  HttpBody,
  HttpRequest,
  HttpResult,
} from '../sources/source-adapter.js';
import { decodeText } from './decode-text.js';
import { HostQueue } from './host-queue.js';

/** A host this server reads from, and what it asks of background requests. */
export interface HostRule {
  /** Milliseconds between background requests: the host's `Crawl-delay`, or a pace known to stay below its limit. Absent: it publishes none, and half a second is kept. */
  crawlDelayMs?: number;
  /** `Disallow` lines of its `robots.txt`. `*` stands for any text. Only `fill` requests are held to them. */
  disallow?: readonly string[];
  /** Takes `GITHUB_TOKEN`, and counts requests in `x-ratelimit-*` headers. */
  isGitHubApi?: boolean;
  /** `https://www.w3.org`. `*` in place of the first label stands for any one label. */
  origin: string;
}

/** Every host the adapters read, and the only ones a redirect may lead to. The delays and paths are those of each `robots.txt`, but for the delay of `www.w3.org`, whose `robots.txt` gives none: that one is this server's own. */
const PUBLISHER_HOSTS: readonly HostRule[] = [
  {
    origin: 'https://www.rfc-editor.org',
    disallow: ['/rfc/authors/', '/rfc/rerendered/', '/rfc/v3test/'],
  },
  { origin: 'https://www.ietf.org', disallow: ['/admin/', '/search/'] },
  { origin: 'https://datatracker.ietf.org', disallow: ['/doc/pdf/'] },
  // Its other lines are for blogs, wikis, and services. The delay stays below a limit it doesn't publish: it answers two requests a second with 429 after a minute.
  {
    origin: 'https://www.w3.org',
    crawlDelayMs: 3000,
    disallow: ['/TR/?', '/WAI/drafts/', '/Member/', '/Team/', '/*,*'],
  },
  { origin: 'https://api.w3.org' },
  // Only some of these hosts have branch snapshots, and those disallow them.
  {
    origin: 'https://*.spec.whatwg.org',
    disallow: ['/commit-snapshots/', '/review-drafts/', '/branch-snapshots/'],
  },
  { origin: 'https://262.ecma-international.org', crawlDelayMs: 10_000 },
  { origin: 'https://402.ecma-international.org', crawlDelayMs: 10_000 },
  { origin: 'https://tc39.es' },
  { origin: 'https://openid.net', disallow: ['/wp-admin/'] },
  { origin: 'https://spec.openapis.org' },
  { origin: 'https://json-schema.org' },
  { origin: 'https://spec.graphql.org' },
  {
    origin: 'https://csrc.nist.gov',
    crawlDelayMs: 10_000,
    disallow: [
      '/csrc/media/images/',
      '/csrc/media/CyberHistoryTimeline/',
      '/search',
      '/publications/search',
      '/projects?keywords',
      '/events?keywords',
      '/news?keywords',
      '/glossary?keywords',
      '*?keywords=*',
      '*&keywords=*',
    ],
  },
  { origin: 'https://nvlpubs.nist.gov' },
  { origin: 'https://pages.nist.gov' },
  {
    origin: 'https://www.oasis-open.org',
    crawlDelayMs: 5000,
    disallow: [
      '/committees/*/repository/temporary',
      '/committees/*/repository/workdrafts/archive/',
      '/committees/download.php',
      '/committees/documents.php',
      '/apps/org/workgroup/*/download.php',
      '/wp-json/',
      '/wp-admin/',
      '/wp-login.php',
      '/xmlrpc.php',
      '/?s=',
      '/search',
      '/*?*replytocom=',
    ],
  },
  { origin: 'https://docs.oasis-open.org' },
  { origin: 'https://docs.oasis-open-projects.org' },
  { origin: 'https://spec.commonmark.org' },
  { origin: 'https://raw.githubusercontent.com' },
  { origin: 'https://codeload.github.com' },
  { origin: 'https://api.github.com', isGitHubApi: true },
];

const DEFAULT_CRAWL_DELAY_MS = 500;
/** From sending a request to the end of its body. In a download it is the longest silence instead. */
const REQUEST_LIMIT_MS = 20_000;
const MOST_RETRIES = 2;
const MOST_REDIRECTS = 5;
const DEFAULT_LIMIT_BYTES = 32_000_000;
/** A `Retry-After` up to this long is waited out. Past it, the host is closed to every request until then. */
const LONGEST_PAUSE_MS = 30_000;
/** How long a 429 closes a host when it doesn't say until when. */
const UNSTATED_CLOSURE_MS = 60_000;
/** After a day the host is asked again, whatever it said. */
const LONGEST_CLOSURE_MS = 86_400_000;
/** What a timer can count to. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
const RETRIED_STATUSES: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);

/** Any result, before the caller's request says which of them can occur. */
type Answer<T> = HttpResult<T, Required<HttpRequest>>;

interface Host {
  queue: HostQueue;
  rule: HostRule;
}

/** One call of a method, with its retries and redirects. */
interface Job {
  /** Attempts that sent something. */
  attempts: number;
  /** The last thing that went wrong at the publisher's end. It is what gets reported when the time runs out later. */
  failure: McpError | undefined;
  order: number;
  /** What a download has so far, when a retry can continue it. */
  part: Part | undefined;
  request: HttpRequest;
  scope: CallScope;
  /** Fires with the caller's signal, and when the client closes. */
  stop: AbortController;
}

/** A body as it comes in. */
interface Part {
  address: string;
  chunks: Uint8Array[];
  contentType: string | undefined;
  /** The response's validators. */
  marks: Pick<SourceStamp, 'etag' | 'lastModified'>;
  size: number;
  /** The size of the whole, when the host gave one that can be compared with `size`. */
  total: number | undefined;
  /** For `If-Range`. Undefined: a retry starts again from the first byte. */
  validator: string | undefined;
}

/** One request of a job, and where it goes. */
interface Hop {
  /** As the caller wrote it, until a redirect replaces it. */
  address: string;
  host: Host;
  /** False from the first redirect to another origin on. */
  isTrusted: boolean;
  redirects: number;
  url: URL;
}

export interface HostClientOptions {
  /** Sent to `api.github.com` and nowhere else. */
  githubToken?: string | undefined;
  /** Replaces the publishers' table, so that a test can read from a loopback address. */
  hosts?: readonly HostRule[];
  /** The server's own version, for `User-Agent`. */
  version: string;
}

/**
 * The `HostClient` of the running server. One instance serves the whole process, since the pace of a host is kept in it.
 *
 * It asks nothing of a host that isn't in its table. A `fill` request for a path the host's `robots.txt` disallows is refused before anything is sent, and so is a redirect to one.
 */
export class PacedHostClient implements HostClient {
  readonly #githubToken: string | undefined;
  readonly #hosts = new Map<string, Host>();
  readonly #rules: ReadonlyMap<string, HostRule>;
  readonly #running = new Set<AbortController>();
  readonly #userAgent: string;
  #isClosed = false;
  #jobs = 0;

  constructor({ githubToken, hosts = PUBLISHER_HOSTS, version }: HostClientOptions) {
    this.#githubToken = githubToken;
    this.#rules = new Map(hosts.map((rule) => [rule.origin, rule]));
    this.#userAgent = `open-standards-mcp-server/${version} (+https://github.com/cyanheads/open-standards-mcp-server)`;
  }

  bytes<const R extends HttpRequest>(
    request: R,
    scope: CallScope,
  ): Promise<HttpResult<Uint8Array, R>> {
    return this.#read(request, scope, ({ body }) => body);
  }

  json<const R extends HttpRequest>(request: R, scope: CallScope): Promise<HttpResult<unknown, R>> {
    return this.#read(request, scope, parseJson);
  }

  text<const R extends HttpRequest>(request: R, scope: CallScope): Promise<HttpResult<string, R>> {
    return this.#read(request, scope, textOf);
  }

  /** Ends every request, waiting or sent, with `RequestCancelled`, and refuses new ones. */
  close(): void {
    this.#isClosed = true;
    for (const stop of this.#running) stop.abort(stopping());
  }

  async #read<T, const R extends HttpRequest>(
    request: R,
    scope: CallScope,
    decode: (answer: HttpBody<Uint8Array>) => T,
  ): Promise<HttpResult<T, R>> {
    if (this.#isClosed) throw stopping();
    const stop = new AbortController();
    const { signal } = stop;
    const job: Job = {
      attempts: 0,
      failure: undefined,
      order: this.#jobs++,
      part: undefined,
      request,
      scope,
      stop,
    };
    // `AbortSignal.any` would leave something behind on the caller's signal for every request, and a background run keeps one signal for hours.
    const onAbort = () => stop.abort(scope.signal.reason);
    scope.signal.addEventListener('abort', onAbort, { once: true });
    this.#running.add(stop);
    try {
      if (scope.signal.aborted) onAbort();
      assertTimeLeft(job);
      const answer = await withRetry((attempt) => this.#attempt(job, decode, attempt.signal), {
        operation: `GET ${request.url.split('?', 1)[0]}`,
        context: requestContextService.createRequestContext({ operation: 'readFromPublisher' }),
        deadlineMs: Math.min(scope.deadlineAt - Date.now(), LONGEST_TIMER_MS),
        maxDelayMs: LONGEST_PAUSE_MS,
        maxRetries: MOST_RETRIES,
        signal,
        isTransient: (error) =>
          error instanceof McpError &&
          error.data?.retryAt === undefined &&
          defaultIsTransient(error),
      });
      // `#attempt` gives `unchanged`, `status`, and `too_large` only when `have`, `expect`, and `maxBytes` ask for them.
      return answer as HttpResult<T, R>;
    } catch (error) {
      if (signal.aborted && !isTimeout(signal.reason)) throw signal.reason;
      if (!signal.aborted && !(error instanceof McpError)) throw error;
      const failure = job.failure ?? outOfTime(job, error);
      if (job.attempts > 0) logFailure(job, failure);
      throw failure;
    } finally {
      scope.signal.removeEventListener('abort', onAbort);
      this.#running.delete(stop);
    }
  }

  async #attempt<T>(
    job: Job,
    decode: (answer: HttpBody<Uint8Array>) => T,
    signal: AbortSignal,
  ): Promise<Answer<T>> {
    try {
      const answer = await this.#follow(job, this.#firstHop(job), signal);
      return answer.state === 'ok' ? { ...answer, body: decode(answer) } : answer;
    } catch (error) {
      if (!signal.aborted && error instanceof McpError) job.failure = error;
      throw error;
    }
  }

  /** Sends one request, and another for each redirect, each in its own turn. */
  async #follow(job: Job, hop: Hop, signal: AbortSignal): Promise<Answer<Uint8Array>> {
    const { order, scope } = job;
    const { host, url } = hop;
    const path = `${url.pathname}${url.search}`;
    if (scope.priority === 'fill' && host.rule.disallow?.some((line) => matches(line, path))) {
      throw unavailable(
        url,
        `${url.host} asks crawlers to leave ${url.pathname} alone, so it is read only for a caller.`,
        { retryable: false },
      );
    }
    const { deadlineAt, priority } = scope;
    const answer = await host.queue.run({ deadlineAt, order, priority, signal }, () =>
      this.#exchange(job, hop, signal),
    );
    return answer.state === 'moved'
      ? this.#follow(job, this.#nextHop(hop, answer.location), signal)
      : answer;
  }

  #firstHop({ part, request }: Job): Hop {
    const address = part?.address ?? request.url;
    const url = new URL(address);
    const host = this.#hostOf(url);
    if (!host) {
      throw unavailable(url, `${url.host} is not a host this server reads from.`, {
        retryable: false,
      });
    }
    return { address, host, isTrusted: true, redirects: 0, url };
  }

  #nextHop({ isTrusted, redirects, url }: Hop, location: string): Hop {
    const target = URL.parse(location, url);
    // A server behind a proxy often names its own pages with `http:`.
    if (url.protocol === 'https:' && target?.protocol === 'http:') target.protocol = 'https:';
    const host = target ? this.#hostOf(target) : undefined;
    if (!target || !host) {
      throw unavailable(
        url,
        target?.host
          ? `${url.host} redirects ${url.pathname} to ${target.host}, which this server does not read from.`
          : `${url.host} redirects ${url.pathname} to something that isn't a web address.`,
        { retryable: false },
      );
    }
    if (redirects === MOST_REDIRECTS) {
      throw unavailable(url, `${url.host} redirected ${MOST_REDIRECTS} times and then once more.`, {
        retryable: false,
      });
    }
    target.hash = '';
    return {
      address: target.href,
      host,
      isTrusted: isTrusted && target.origin === url.origin,
      redirects: redirects + 1,
      url: target,
    };
  }

  /** One request and its answer, body included. */
  async #exchange(
    job: Job,
    hop: Hop,
    signal: AbortSignal,
  ): Promise<Answer<Uint8Array> | { state: 'moved'; location: string }> {
    const { request } = job;
    const { address, host, redirects, url } = hop;
    assertTimeLeft(job);
    if (redirects === 0) job.attempts += 1;

    const own = new AbortController();
    const cut = () => own.abort();
    let timer = request.download ? undefined : setTimeout(cut, REQUEST_LIMIT_MS);
    // Tells apart the ways a request or a body can break off.
    const heard = <T>(step: Promise<T>): Promise<T> =>
      step.catch((error: unknown) => {
        signal.throwIfAborted();
        if (own.signal.aborted) {
          const seconds = REQUEST_LIMIT_MS / 1000;
          throw unavailable(
            url,
            request.download
              ? `${url.host} stopped part-way through ${url.pathname} and sent nothing more for ${seconds} seconds.`
              : `${url.host} did not finish sending ${url.pathname} within ${seconds} seconds.`,
          );
        }
        throw unavailable(
          url,
          `Reading ${url.pathname} from ${url.host} failed: ${transportCode(error)}.`,
          {},
          withoutQuery(error, url),
        );
      });

    try {
      const { have } = request;
      const headers = this.#headersFor(job, hop);
      const response = await heard(
        fetch(url, {
          headers,
          redirect: 'manual',
          signal: AbortSignal.any([signal, own.signal]),
        }),
      );
      const { status } = response;
      heedLimit(host, url, response);
      if (request.expect?.includes(status)) return { state: 'status', status };
      const isConditional = headers.has('If-None-Match') || headers.has('If-Modified-Since');
      if (status === 304 && have && isConditional) {
        return { state: 'unchanged', stamp: { ...have, readAt: new Date().toISOString() } };
      }
      const location = REDIRECT_STATUSES.has(status) ? response.headers.get('location') : null;
      if (location) return { state: 'moved', location };

      const part = partFor(job, address, url, response);
      const limit = request.maxBytes ?? DEFAULT_LIMIT_BYTES;
      const isTooLarge = () => Math.max(part.size, part.total ?? 0) > limit;
      const reader = isTooLarge() ? undefined : response.body?.getReader();
      while (reader) {
        // A silent download is cut only when a retry can go on from here.
        if (job.part) {
          clearTimeout(timer);
          timer = setTimeout(cut, REQUEST_LIMIT_MS);
        }
        const { done, value } = await heard(reader.read());
        if (done) break;
        part.chunks.push(value);
        part.size += value.byteLength;
        if (isTooLarge()) break;
      }
      if (isTooLarge()) {
        if (request.maxBytes !== undefined) return { state: 'too_large' };
        throw unavailable(
          url,
          `${url.pathname} on ${url.host} is larger than ${limit / 1_000_000} MB.`,
          { retryable: false },
        );
      }
      if (part.total !== undefined && part.size < part.total) {
        throw unavailable(
          url,
          `${url.host} sent ${part.size} of the ${part.total} bytes of ${url.pathname}.`,
        );
      }
      return {
        state: 'ok',
        body: joined(part),
        ...(part.contentType && { contentType: part.contentType }),
        stamp: { ...part.marks, readAt: new Date().toISOString() },
        url: part.address,
      };
    } finally {
      clearTimeout(timer);
      // Closes the connection of an answer that was not read to its end.
      own.abort();
    }
  }

  #headersFor({ part, request }: Job, { host, isTrusted, redirects }: Hop): Headers {
    const { accept, download, have } = request;
    const headers = new Headers({ 'User-Agent': this.#userAgent });
    if (accept) headers.set('Accept', accept);
    if (this.#githubToken && host.rule.isGitHubApi && isTrusted) {
      headers.set('Authorization', `Bearer ${this.#githubToken}`);
    }
    // Byte positions count in the file itself, not in a compressed copy of it.
    if (download) headers.set('Accept-Encoding', 'identity');
    if (part?.validator) {
      headers.set('Range', `bytes=${part.size}-`);
      headers.set('If-Range', part.validator);
    } else if (redirects === 0) {
      // The stored copy is of the address asked for. After a redirect, `If-Modified-Since` would call any older document unchanged.
      if (have?.etag) headers.set('If-None-Match', have.etag);
      if (have?.lastModified) headers.set('If-Modified-Since', have.lastModified);
    }
    return headers;
  }

  /** Undefined for a host that isn't in the table. */
  #hostOf({ host: name, origin }: URL): Host | undefined {
    const known = this.#hosts.get(origin);
    if (known) return known;
    const rule =
      this.#rules.get(origin) ?? this.#rules.get(origin.replace(/^https:\/\/[^.]+/, 'https://*'));
    if (!rule) return;
    const { crawlDelayMs = DEFAULT_CRAWL_DELAY_MS } = rule;
    const host = {
      rule,
      queue: new HostQueue(crawlDelayMs, (until) => closedUntil(name, until)),
    };
    this.#hosts.set(origin, host);
    return host;
  }
}

/** The error of every request that failed at the publisher's end. `retryable: false` in `data` marks one that asking again would not mend. */
function unavailable(
  { host }: Pick<URL, 'host'>,
  message: string,
  data: Record<string, unknown> = {},
  cause?: unknown,
): McpError {
  return serviceUnavailable(message, { reason: 'source_unavailable', host, ...data }, { cause });
}

/** When a host whose request quota is used up takes requests again, to the minute after: `2026-12-24 04:10 UTC`. Undefined for any other error. */
export function quotaEndsAt(error: unknown): string | undefined {
  const at = error instanceof McpError ? error.data?.retryAt : undefined;
  if (typeof at !== 'string') return;
  const minute = new Date(Math.ceil(Date.parse(at) / 60_000) * 60_000).toISOString();
  return `${minute.slice(0, 16).replace('T', ' ')} UTC`;
}

function closedUntil(host: string, until: number): McpError {
  const retryAt = new Date(until).toISOString();
  return unavailable({ host }, `${host} takes no more requests until ${retryAt}.`, { retryAt });
}

function stopping(): McpError {
  return requestCancelled('The server is stopping.');
}

function outOfTime({ attempts, request }: Job, cause: unknown): McpError {
  const { host, pathname } = new URL(request.url);
  return unavailable(
    { host },
    attempts > 0
      ? `${host} did not send ${pathname} in the time that was left.`
      : `The time ran out before ${pathname} could be requested from ${host}.`,
    {},
    cause,
  );
}

function isTimeout(reason: unknown): boolean {
  return (
    typeof reason === 'object' &&
    reason !== null &&
    'name' in reason &&
    reason.name === 'TimeoutError'
  );
}

/** Timers run late while the process is busy, so the clock is asked before anything is sent. */
function assertTimeLeft({ scope, stop }: Job): void {
  if (Date.now() >= scope.deadlineAt) {
    stop.abort(new DOMException('The time for this call has run out.', 'TimeoutError'));
  }
  stop.signal.throwIfAborted();
}

function logFailure({ attempts, request }: Job, failure: McpError): void {
  const { host, pathname: path } = new URL(request.url);
  logger.warning(
    `A request to ${host} failed: ${failure.message}`,
    requestContextService.createRequestContext({
      operation: 'readFromPublisher',
      additionalContext: { host, path, status: failure.data?.status, attempts },
    }),
  );
}

/** Whether a `Disallow` line covers a path with its query. It is a prefix in which `*` stands for any text. */
function matches(line: string, path: string): boolean {
  const [start = '', ...pieces] = line.split('*');
  if (!path.startsWith(start)) return false;
  let at = start.length;
  for (const piece of pieces) {
    const found = path.indexOf(piece, at);
    if (found === -1) return false;
    at = found + piece.length;
  }
  return true;
}

/**
 * Holds a host back when its answer says that it wants fewer requests, and throws when this request was refused for that. It does so for a status in `expect` too, since such an answer says nothing about the document. A refusal is never answered with another try at once: hosts ban a client for that.
 *
 * GitHub's API says in every answer how many requests are left, and refuses the next one with 403. It answers a burst with 403 and `Retry-After`.
 */
function heedLimit({ queue, rule }: Host, { host }: URL, { headers, status }: Response): void {
  const now = Date.now();
  const isRefusal = status === 429 || (status === 403 && rule.isGitHubApi === true);
  if (rule.isGitHubApi && headers.get('x-ratelimit-remaining') === '0') {
    const resetAt = Number(headers.get('x-ratelimit-reset')) * 1000;
    if (resetAt > 0) {
      const until = Math.min(Math.max(resetAt, now), now + LONGEST_CLOSURE_MS);
      queue.hold(until, true);
      if (isRefusal) throw closedUntil(host, until);
    }
  }
  if (!isRefusal && status !== 503) return;
  const waitMs = retryAfterMs(headers, now) ?? (status === 429 ? UNSTATED_CLOSURE_MS : undefined);
  if (waitMs === undefined) return;
  const isLong = waitMs > LONGEST_PAUSE_MS;
  queue.hold(now + waitMs, isLong);
  throw isLong
    ? closedUntil(host, now + waitMs)
    : unavailable({ host }, `${host} asked for fewer requests (HTTP ${status}).`, {
        status,
        retryAfter: waitMs / 1000,
      });
}

/** The wait a `Retry-After` asks for, at most a day. */
function retryAfterMs(headers: Headers, now: number): number | undefined {
  const value = headers.get('retry-after')?.trim() ?? '';
  const at = /^\d+$/.test(value) ? now + Number(value) * 1000 : httpDate(value);
  return at === undefined ? undefined : Math.min(Math.max(at - now, 0), LONGEST_CLOSURE_MS);
}

/** Epoch milliseconds of a date as HTTP writes it: `Thu, 02 Feb 2023 20:19:20 GMT`. */
function httpDate(value: string | null): number | undefined {
  if (!value || !/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) {
    return;
  }
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : at;
}

/**
 * Where the body of a response goes: a new part, or the one an earlier attempt began when this is the rest of it.
 *
 * @throws McpError for a response that is neither.
 */
function partFor(job: Job, address: string, url: URL, { headers, ok, status }: Response): Part {
  const { part: begun, request } = job;
  if (begun && status === 206 && isRestOf(begun, headers)) return begun;
  if (begun && (status === 206 || status === 416)) {
    job.part = undefined;
    throw unavailable(url, `${url.host} changed ${url.pathname} while it was being downloaded.`);
  }
  if (!ok || status === 206) {
    throw unavailable(url, `${url.host} answered HTTP ${status} for ${url.pathname}.`, {
      status,
      ...(!RETRIED_STATUSES.has(status) && { retryable: false }),
    });
  }
  const etag = headers.get('etag');
  const lastModified = headers.get('last-modified');
  const length = headers.get('content-length') ?? '';
  const part: Part = {
    address,
    chunks: [],
    contentType: headers.get('content-type') ?? undefined,
    marks: { ...(etag && { etag }), ...(lastModified && { lastModified }) },
    size: 0,
    total: isPlain(headers) && /^\d+$/.test(length) ? Number(length) : undefined,
    validator: request.download ? rangeValidator(headers) : undefined,
  };
  job.part = part.validator === undefined ? undefined : part;
  return part;
}

/** Whether a 206 continues what is held: from the next byte, in the same file. */
function isRestOf({ marks, size, total }: Part, headers: Headers): boolean {
  const range = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(headers.get('content-range') ?? '');
  const etag = headers.get('etag');
  return (
    range !== null &&
    Number(range[1]) === size &&
    (range[2] === '*' || total === undefined || Number(range[2]) === total) &&
    isPlain(headers) &&
    // An answer to `If-Range` repeats the `ETag`, and may leave `Last-Modified` out.
    (marks.etag === undefined
      ? (headers.get('last-modified') ?? marks.lastModified) === marks.lastModified
      : etag === marks.etag)
  );
}

/** Both runtimes give the body decoded and leave `Content-Length` as sent, so the two compare only when nothing was encoded. */
function isPlain(headers: Headers): boolean {
  const encoding = headers.get('content-encoding');
  return encoding === null || /^(?:identity)?$/i.test(encoding.trim());
}

/** What proves in `If-Range` that the bytes are the same. A weak `ETag` doesn't, and a date only counts without an `ETag` and well after the change. */
function rangeValidator(headers: Headers): string | undefined {
  if (!isPlain(headers) || headers.get('accept-ranges')?.trim() === 'none') return;
  const etag = headers.get('etag');
  if (etag) return etag.startsWith('"') ? etag : undefined;
  const lastModified = headers.get('last-modified');
  const changedAt = httpDate(lastModified);
  const sentAt = httpDate(headers.get('date'));
  if (lastModified === null || changedAt === undefined || sentAt === undefined) return;
  return sentAt - changedAt >= 60_000 ? lastModified : undefined;
}

/** One array with a buffer of its own: a PDF reader takes the buffer over. */
function joined({ chunks, size }: Part): Uint8Array {
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

/** `ECONNRESET`. Node has it on the cause, Bun on the error. */
function transportCode(error: unknown): string {
  for (const level of [error, error instanceof Error ? error.cause : undefined]) {
    if (level instanceof Error && 'code' in level && typeof level.code === 'string') {
      return level.code;
    }
  }
  return 'network error';
}

/** Bun's message can quote the whole address, and a query string stays out of errors and logs. */
function withoutQuery(error: unknown, { search }: URL): unknown {
  if (search === '' || !(error instanceof Error) || !error.message.includes(search)) return error;
  return new Error(error.message.replaceAll(search, ''), { cause: error.cause });
}

function textOf({ body, contentType = '' }: HttpBody<Uint8Array>): string {
  return decodeText(body, [contentType]);
}

function parseJson(answer: HttpBody<Uint8Array>): unknown {
  const text = textOf(answer);
  try {
    return JSON.parse(text);
  } catch {
    // The parser's own message quotes the body.
    const { host, pathname } = new URL(answer.url);
    throw unavailable({ host }, `${host} sent something for ${pathname} that isn't JSON.`, {
      retryable: false,
    });
  }
}
