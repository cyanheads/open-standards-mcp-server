/**
 * @fileoverview The contract every publisher's adapter implements, and the HTTP client it reads through. An adapter fetches and parses. It never writes to the store, follows a chain of replacements, or decides whether a document is current.
 * @module src/services/sources/source-adapter
 */

import type {
  BodyId,
  CatalogEntry,
  Definition,
  DocumentVersion,
  Erratum,
  Locator,
  ParsedDocument,
  SourceStamp,
} from '../../domain/model.js';

/**
 * What one request asks for. `have`, `expect`, and `maxBytes` each add the one result state named beside it.
 *
 * Every address comes from the catalog or an adapter's constants, never from a caller.
 */
export interface HttpRequest {
  /** The `Accept` header, when the host answers it with another format: `application/vnd.github.sha`. */
  accept?: string;
  /** For a file that can outlast the usual 20 seconds, such as a PDF. An attempt may take all the time the call has left, and a retry asks only for the missing bytes. Where it can, 20 seconds of silence part-way ends an attempt too. */
  download?: boolean;
  /** Statuses that are an answer here, such as 404. They come back as `status`. Any other status outside 2xx throws. */
  expect?: readonly number[];
  /** The stored copy's stamp. Its validators are sent, and a copy that still stands comes back as `unchanged`. A stamp without validators, or none, is a plain request. */
  have?: SourceStamp | undefined;
  /** The size at which a body is no longer wanted. A larger one comes back as `too_large`. When this is absent the limit is 32 MB, and a larger body throws. */
  maxBytes?: number;
  url: string;
}

/** A body, with what the host said about it. */
export interface HttpBody<T> {
  body: T;
  /** As sent. It names the charset of a page read as bytes. */
  contentType?: string;
  /** The response's validators and the time it was read. */
  stamp: SourceStamp;
  state: 'ok';
  /** The address after redirects. Compare it with the one asked for: another host or short name is another document. */
  url: string;
}

/** A result for the request `R`. Only the states its fields ask for can occur. */
export type HttpResult<T, R extends HttpRequest = HttpRequest> =
  | HttpBody<T>
  /** `stamp` is the one sent, with a new `readAt`. */
  | ('have' extends keyof R ? { state: 'unchanged'; stamp: SourceStamp } : never)
  | ('expect' extends keyof R ? { state: 'status'; status: number } : never)
  | ('maxBytes' extends keyof R ? { state: 'too_large' } : never);

/** Who waits for an answer and for how long. It belongs to the call and not to one request, so it goes along with each. */
export interface CallScope {
  /** Epoch milliseconds at which `signal` fires by itself. A retry that could not finish by then fails at once with the publisher's error. */
  deadlineAt: number;
  /** `call`: someone is waiting, and the request goes ahead of every `fill` one for its host. `fill`: background work, at the host's own crawl delay and within its `robots.txt`. */
  priority: 'call' | 'fill';
  /** Joins the caller's cancellation with the deadline. It reaches the wait for a turn, the request, the body, and the pause before a retry. */
  signal: AbortSignal;
}

/**
 * Every outbound request goes through this: pacing per host, retries, conditional headers, and `User-Agent`.
 *
 * Each method takes the call's scope as its second argument, and an adapter passes its `SourceIo`: `io.http.text({ url }, io)`.
 *
 * All throw `ServiceUnavailable` with `data.reason: 'source_unavailable'` when the host can't be reached, answers with a status `expect` doesn't list, or sends a body that is cut short. While a host's request quota is used up, they throw the same at once with `data.retryAt`, ISO 8601. A cancelled call's own error passes through unchanged.
 */
export interface HostClient {
  /** For files that aren't text, and for HTML, whose charset can stand in a `meta` tag. */
  bytes<const R extends HttpRequest>(
    request: R,
    scope: CallScope,
  ): Promise<HttpResult<Uint8Array, R>>;
  /** Parsed and not validated. A body that isn't JSON throws `source_unavailable`. A byte order mark is dropped. */
  json<const R extends HttpRequest>(request: R, scope: CallScope): Promise<HttpResult<unknown, R>>;
  /** Strict UTF-8. When the bytes aren't that, the charset in `Content-Type`, then Windows-1252. A byte order mark is dropped. */
  text<const R extends HttpRequest>(request: R, scope: CallScope): Promise<HttpResult<string, R>>;
}

/** What an adapter's methods work with. */
export interface SourceIo extends CallScope {
  http: HostClient;
}

/** One directory root finished during an incremental list scan. */
export interface ScannedRoot {
  entries: readonly ListedEntry[];
  /** Highest approved version in this root when it was scanned. */
  latest: string;
  root: string;
}

/** Progress saved between interrupted reads of a long-running list scan. */
export interface ListScanCheckpoint {
  roots: readonly ScannedRoot[];
  /** When this scan began, ISO 8601. */
  startedAt: string;
}

/** Resume state and persistence hook for a long-running list scan. */
export interface ListScanControl {
  /** Current time, ISO 8601, from the catalog clock. */
  now?(): string;
  /** Finished roots from an earlier interrupted run, when still valid. */
  readonly roots: readonly ScannedRoot[];
  /** Persists finished roots so a later run can skip them. */
  save(roots: readonly ScannedRoot[]): Promise<void>;
}

/** `ietf-rfc`, `ietf-draft`, `ietf-errata`, `w3c`, `webref`. A part of a list has the list's id first: `webref/ed/fetch`. */
export type ListId = string;

/** What a list can hold. `never_issued`: numbers that were given to no document. */
export type ListContent = 'entries' | 'definitions' | 'errata' | 'never_issued';

/**
 * One list a publisher keeps. Lists load by themselves: a citation of an RFC needs the RFC index and nothing else.
 *
 * `gives`, `ids`, and `isNamed` keep a call from waiting for lists that can't have the answer. Without them the answer is the same, and more is loaded for it.
 */
export interface ListSpec {
  bodies: readonly BodyId[];
  /** A supplemental list that can take minutes. Start it on demand without holding up a call. */
  deferred?: boolean;
  /** Absent: entries. */
  gives?: readonly ListContent[];
  id: ListId;
  /** The ids, series, and groups it can hold, when its publisher has other lists for the rest: `/^RFC\d+$/i`. */
  ids?: RegExp;
  /** False when its documents are cited by id alone, so that a name isn't looked up in it. */
  isNamed?: boolean;
  /** Lists that must be stored first. */
  needs?: readonly ListId[];
  refreshHours: 24 | 168;
}

/** An id, or a document outside the catalog. */
export type RelationTarget = string | { title: string; url: string };

/**
 * What a list says about a document's standing, before chains are followed.
 *
 * The catalog sets `isCurrent` false when the status says so, when `supersededBy` has an entry, or when `editionInForce` is set.
 */
export interface ListedEntry extends Omit<CatalogEntry, 'currency' | 'detailReadAt'> {
  /** Id of the later edition the publisher presents in place of this one. It is in `newerInSeries` too. */
  editionInForce?: string;
  expiresOn?: string;
  /** Ids, drafts included. */
  newerInSeries?: string[];
  /** The publisher's own term, spelled as in `src/domain/statuses.ts` when it is one of those. */
  status: string;
  /** Exactly as the publisher states them: the next document, not the end of the chain, unless the lists have none of those between. */
  supersededBy?: RelationTarget[];
  updatedBy?: RelationTarget[];
  withdrawnOn?: string;
}

/** What reading a list gave. A page that falls short of its row check throws `source_unavailable`, so that a broken page never reads as a shorter list. */
export type ListLoad =
  | { state: 'unchanged'; stamp: SourceStamp }
  | {
      state: 'loaded';
      stamp: SourceStamp;
      entries: ListedEntry[];
      /** `BCP14` with members `RFC2119` and `RFC8174`, in order. */
      groups?: { id: string; members: string[] }[];
      /** Ids that were never given to a document: `RFC26`. */
      neverIssued?: string[];
      errata?: Erratum[];
      definitions?: Definition[];
      /** Further lists to load, most useful first: `webref/ed/fetch`. */
      parts?: ListId[];
    };

/** Which text to read. */
export interface ReadRequest {
  /** A hint: read only the pages that hold these. The result then has `partial` set when pages were left out. */
  addresses?: readonly Locator[];
  entry: CatalogEntry;
  /** The stored copy, for a conditional request. */
  have?: SourceStamp;
  /** Absent: the latest. */
  version?: DocumentVersion;
}

/** What reading a document gave. A page that comes back without the headings it should have throws `source_unavailable`: a missing section must not look like a removed one. */
export type ReadResult =
  | { state: 'unchanged' }
  | { state: 'read'; document: ParsedDocument }
  /** The publisher has no such version of the entry. */
  | { state: 'no_such_version' }
  /** Link only. `too_large` is a limit in bytes, `too_long` one in pages. */
  | { state: 'unreadable'; why: 'no_text' | 'too_large' | 'too_long' | 'broken_link' };

/** One entry of a publisher's own list of changes, in its words. */
export interface StatedChange {
  text: string;
  title: string;
  url: string;
}

/** What a document's own page gives: the entry, and any other entries read while following its replacements. */
export interface DetailEntry extends ListedEntry {
  /** Other entries read along a chain of replacements, to store when no list already holds them. */
  also?: readonly ListedEntry[];
}

/** One publisher's lists and documents. `registry.ts` gives each list to one adapter, and an entry is read by the adapter whose list it came from. */
export interface SourceAdapter {
  /** Completes an entry from the document's own page, or finds one the list lacks. May include other entries read on the way to its replacements in `also`. Undefined: no such document. */
  detail?(
    target: { entry: CatalogEntry } | { id: string },
    io: SourceIo,
  ): Promise<DetailEntry | undefined>;
  readonly lists: readonly ListSpec[];
  /** A deferred list receives the entries of its prerequisites, already stored by the catalog, and optional scan checkpoint control. */
  loadList(
    id: ListId,
    have: SourceStamp | undefined,
    io: SourceIo,
    base?: readonly ListedEntry[],
    scan?: ListScanControl,
  ): Promise<ListLoad>;
  /** Raise it when parsing changes what is stored. */
  readonly parserVersion: number;
  /** Absent on an adapter that only supplies a list, such as webref. */
  read?(request: ReadRequest, io: SourceIo): Promise<ReadResult>;
  /** The publisher's own changes between two versions. `more` is the address of its whole list when that holds more than is returned. `limited` is set when a fixed cap cut the list short. */
  statedChanges?(
    older: ParsedDocument,
    newer: ParsedDocument,
    io: SourceIo,
  ): Promise<{
    changes: StatedChange[];
    limited?: { count: number; oldest: string };
    more?: string;
  }>;
  /** The version in force on a date, for sources whose versions are too many to list. `date` is `YYYY-MM-DD`, and the version is the last one of that day. Undefined: the date is before the first version. */
  versionAt?(entry: CatalogEntry, date: string, io: SourceIo): Promise<DocumentVersion | undefined>;
  /** Newest first. Absent: every entry has one version. */
  versions?(entry: CatalogEntry, io: SourceIo): Promise<DocumentVersion[]>;
}
