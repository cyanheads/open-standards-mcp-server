/**
 * @fileoverview What the background fill has to read, and in which order.
 * @module src/services/index/fill-plan
 */

import { BODY_IDS } from '../../domain/bodies.js';
import type { BodyId, CatalogEntry } from '../../domain/model.js';
import { hasLaterParser, isParsedAlike } from '../library/document-reader.js';
import { isCheckDue, isStillLatest } from '../library/text-standing.js';
import type { SourceAdapter } from '../sources/source-adapter.js';
import type { IndexedEntry, StoredDocument } from '../store/document-store.js';

/** One document to read. */
export interface Job {
  body: BodyId;
  /** Row number of the entry. */
  entry: number;
  id: string;
  /** It takes a parser that needs hundreds of megabytes, so only one such document is read at a time. */
  isLarge: boolean;
  /** Epoch milliseconds. */
  nextTryAt?: number;
  /** 0 first. */
  priority: number;
  published: string;
  /** Set when a read failed and the host may have been at fault. */
  setback?: {
    /** How many answers the host had given by then. */
    answers: number;
    /** How often it has failed again although the host had answered for others since. */
    repeats: number;
  };
}

/** The adapter that reads an entry's text, and the interval of its list. */
export interface Source {
  adapter: SourceAdapter;
  refreshMs: number;
}

/** Longest wait between two tries of a document. A later one was noted before the clock was set back. */
const LONGEST_RETRY_MS = 604_800_000;

/** The place of a document in the order of the design: 1 for the small publishers and the finished RFCs, 4 for the RFCs that have been replaced. A document that a search asked for has 0. */
export function priorityOf({
  body,
  isCurrent,
  status,
}: Pick<IndexedEntry, 'body' | 'isCurrent' | 'status'>): 1 | 2 | 3 | 4 {
  if (body === 'oasis') return 2;
  // W3C's site has to be read slowly, so what is finished comes before the drafts.
  if (body === 'w3c') return status === 'Recommendation' || status === 'Statement' ? 2 : 3;
  if (body !== 'ietf') return 1;
  if (isCurrent === false) return 4;
  switch (status) {
    case 'Internet Standard':
    case 'Best Current Practice':
      return 1;
    case 'Draft Standard':
    case 'Proposed Standard':
      return 2;
    default:
      return 3;
  }
}

/** Whether the index lacks the entry's latest text, or its text has to be checked or parsed again. `now` is in epoch milliseconds. */
export function needsReading(
  document: StoredDocument | undefined,
  entry: CatalogEntry,
  { adapter, refreshMs }: Source,
  now: number,
): boolean {
  // One that was given up on waits for a later parser, or for its list entry to change.
  if (document?.state === 'unreadable') return hasLaterParser(document, adapter);
  if (!document?.stamp || document.partial || document.scope !== 'index') return true;
  const text = { stamp: document.stamp, version: document.version };
  return (
    !isStillLatest(text, entry, now) ||
    isCheckDue(text, entry, { now, refreshMs }) ||
    !isParsedAlike(document, adapter)
  );
}

/** The host that a document's text comes from. Of a document whose own page names the file, it is the host of that page until the page has been read. An address that is none fails when it is read, and counts against its document. */
export const hostOf = ({ textUrl, url }: CatalogEntry): string =>
  URL.parse(textUrl ?? url)?.host ?? '';

/** @param entry Row number of the entry. */
export function toJob(
  entry: number,
  { body, id, published = '', textUrl }: CatalogEntry,
  priority: number,
  nextTryAt?: number,
): Job {
  return {
    body,
    entry,
    id,
    // Nearly all of NIST's texts are PDF, which the entry shows only once its page has been read.
    isLarge: body === 'nist' || /\.pdf$/i.test(textUrl ?? ''),
    priority,
    published,
    ...(nextTryAt !== undefined && { nextTryAt }),
  };
}

const PLACES: ReadonlyMap<BodyId, number> = new Map(BODY_IDS.map((body, i) => [body, i]));

/** By priority, then publisher, then newest first. */
export const inOrder = (a: Job, b: Job): number =>
  a.priority - b.priority ||
  (PLACES.get(a.body) ?? 0) - (PLACES.get(b.body) ?? 0) ||
  (a.published < b.published ? 1 : a.published > b.published ? -1 : a.entry - b.entry);

/** Whether a document may be tried now. */
export const isDue = ({ nextTryAt }: Pick<Job, 'nextTryAt'>, now: number): boolean =>
  nextTryAt === undefined || nextTryAt <= now || nextTryAt > now + LONGEST_RETRY_MS;
