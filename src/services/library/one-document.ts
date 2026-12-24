/**
 * @fileoverview The one text that a call reads: which document its reference means, which version of it, and where the addresses it asks for are.
 * @module src/services/library/one-document
 */

import {
  type AddressIndex,
  findAddress,
  indexAddresses,
  type Place,
} from '../../domain/address.js';
import { currencyFor } from '../../domain/currency.js';
import type {
  CatalogEntry,
  Currency,
  DocumentVersion,
  Locator,
  ParsedDocument,
  ParsedSection,
  ReferenceTarget,
} from '../../domain/model.js';
import {
  type ParsedCitation,
  parseReference,
  requireLocator,
} from '../../domain/reference/parse.js';
import { versionName } from '../../domain/reference/versions.js';
import { nameKey } from '../../domain/text.js';
import type { CatalogAnswer, CatalogService, Unread } from '../catalog/catalog-service.js';
import type { CallScope } from '../sources/source-adapter.js';
import type { LibraryService, Miss, Opened, OpenRequest } from './library-service.js';
import { currencyOfText } from './text-standing.js';

type Found = Extract<CatalogAnswer, { outcome: 'found' }>;

/** How long a call that has the sections it names waits for the rest of the document. */
const REST_MS = 15_000;

export interface DocumentRequest {
  /** One citation, with or without a place in the document. */
  reference: string;
  /** More places in it, as someone writes them. */
  sections?: readonly string[] | undefined;
  /** A date, edition, revision, or commit. It goes before a version that the reference names. */
  version?: string | undefined;
}

/** An address that a call gave, and what it leads to. */
export interface Lookup {
  /** As the call gave it. The one in the reference is without the words around it. */
  given: string;
  /** It can be on a page that wasn't read, so nobody knows whether it exists. */
  isUnread: boolean;
  locator: Locator;
  /** Empty when the text that was read has no such place. */
  places: Place[];
}

/** A text and what a call asked for in it. */
export interface OneDocument extends Opened {
  /** Of this text. It can be older than the latest one of its entry. */
  currency: Currency;
  index: AddressIndex;
  /** In the order given, the one in the reference first. Empty when the call names no place. */
  lookups: Lookup[];
  /** Set when the call names one version in the reference and another beside it: the one that was read, and the one that wasn't. */
  otherVersion?: { read: string; said: string };
  /** Lists that could not be read and can hold another document of this name. */
  unreadLists: Unread[];
  /** Absent: the text is the latest. */
  version?: DocumentVersion;
}

export type DocumentOutcome =
  | OneDocument
  /** The reference or the version names no document, or names several. */
  | { state: 'unresolved'; answer: Exclude<CatalogAnswer, Found> }
  /** There is a document and no text to read. `late` and `failed` can change. */
  | (Exclude<Miss, { state: 'no_such_version' }> & {
      entry: CatalogEntry;
      unreadLists: Unread[];
      version?: DocumentVersion;
    });

interface Services {
  catalog: Pick<CatalogService, 'resolve'>;
  library: Pick<LibraryService, 'openMany'>;
}

/** The version a text is of, when that isn't the latest. The store can also hold an older text under the version that a citation of the latest one asks for. */
export const olderVersion = (
  { document, entry }: Pick<Opened, 'document' | 'entry'>,
  version?: DocumentVersion,
): DocumentVersion | undefined => {
  if (version) return version.isLatest ? undefined : version;
  return document.isLatest
    ? undefined
    : { version: document.version, isLatest: false, url: entry.url };
};

/** The standing of an opened text, `older` being what `olderVersion()` says of it. */
export const currencyOfOpened = (
  { document, entry }: Pick<Opened, 'document' | 'entry'>,
  older?: DocumentVersion,
): Currency => (older ? currencyFor(entry, older) : currencyOfText(document, entry, Date.now()));

/** Whether only the text can show that a version exists: a commit that the publisher's record doesn't name comes without anything but its name. */
export const isUnlisted = (version: DocumentVersion | undefined): boolean =>
  version !== undefined &&
  !version.isLatest &&
  version.published === undefined &&
  version.status === undefined &&
  version.textUrl === undefined;

/** What an answer becomes when the text shows that its document has no such version. `found` is the one it has. */
export const withoutVersion = (
  entry: CatalogEntry,
  missingVersion: string,
  found?: string,
): Exclude<CatalogAnswer, Found> => ({
  outcome: 'not_found',
  missingVersion,
  near: [entry],
  unread: [],
  ...(found !== undefined && {
    versions: [{ version: found, isLatest: true, url: entry.url }],
  }),
});

/** Looks up addresses in a text. Some pages of a document don't show that a place is missing from it. */
export function lookUp(
  { document, entry }: Pick<Opened, 'document' | 'entry'>,
  addresses: readonly { given: string; locator: Locator }[],
): { index: AddressIndex; lookups: Lookup[] } {
  const index = indexAddresses(document.sections, entry.pages);
  const lookups = addresses.map(({ given, locator }) => {
    const places = findAddress(index, locator);
    return { given, locator, places, isUnread: document.partial && places.length === 0 };
  });
  return { index, lookups };
}

/**
 * Reads the text that a call names by a reference, a version, and addresses. Of a document its publisher keeps as several pages, only those that hold the addresses are read.
 *
 * A name for several documents gives the one that has an address the call asks for, when no other has any.
 *
 * Rejects only for the caller's cancellation, when the server stops, and when the store can't be read.
 */
export async function openOneDocument(
  { reference, sections = [], version }: DocumentRequest,
  services: Services,
  scope: CallScope,
): Promise<DocumentOutcome> {
  const citation = parseReference(reference);
  if (!citation) {
    return { state: 'unresolved', answer: { outcome: 'not_found', near: [], unread: [] } };
  }
  const { catalog, library } = services;
  const named = await catalog.resolve(citation, scope);
  if (named.outcome !== 'found') return { state: 'unresolved', answer: named };

  const places = await Promise.all(
    sections.map(async (given) => ({
      given,
      locator: await placeIn(given, citation, named.entries, catalog, scope),
    })),
  );
  const addresses = [
    ...(named.locator ? [{ given: named.locator.value, locator: named.locator }] : []),
    ...places,
  ];
  const member = await onlyMember(named.entries, addresses, library, scope);
  if (!member) {
    return {
      state: 'unresolved',
      answer: { outcome: 'ambiguous', candidates: named.entries, unread: [] },
    };
  }
  const answer =
    version === undefined ? named : await atVersion(version, citation, member, catalog, scope);
  if (answer.outcome !== 'found') return { state: 'unresolved', answer };
  const entry = version === undefined ? member : (answer.entries[0] ?? member);

  const request: OpenRequest = {
    entry,
    version: answer.version,
    textVersion: answer.textVersion,
    addresses: addresses.map(({ locator }) => locator),
  };
  const [outcome] = await library.openMany([request], scope);
  if (!outcome) throw new Error(`Opening ${entry.id} gave no outcome.`);
  const known = {
    unreadLists: answer.unread,
    ...(answer.version && { version: answer.version }),
  };
  if (outcome.state === 'no_such_version') {
    const missing =
      answer.textVersion ?? (isUnlisted(answer.version) ? answer.version?.version : undefined);
    return missing === undefined
      ? // The publisher's record has the version, and there is nothing at its address.
        { state: 'unreadable', why: 'broken_link', entry: outcome.entry, ...known }
      : { state: 'unresolved', answer: withoutVersion(outcome.entry, missing, outcome.found) };
  }
  if (outcome.state !== 'open') return { ...outcome, ...known };

  const older = olderVersion(outcome, answer.version);
  const otherVersion =
    version === undefined
      ? undefined
      : disagreement(reference, citation, { entry: member, answer: named }, outcome);
  return {
    ...outcome,
    ...lookUp(outcome, addresses),
    currency: currencyOfOpened(outcome, older),
    unreadLists: answer.unread,
    ...(older && { version: older }),
    ...(otherVersion && { otherVersion }),
  };
}

/** A document, and whether its other pages are on their way when some of them are missing. */
export type WholeDocument = OneDocument & { isReading: boolean };

/**
 * Reads the pages of a document that the addresses of a call didn't need. When they don't come, the text is `partial` and has those that were read.
 *
 * Rejects as `openOneDocument()` does.
 */
export async function readRest(
  opened: OneDocument,
  library: Services['library'],
  scope: CallScope,
): Promise<WholeDocument> {
  const { document, entry, lookups, version } = opened;
  // Without addresses the whole was asked for already.
  if (!document.partial || lookups.length === 0) return { ...opened, isReading: false };

  const hasAll = lookups.every(({ places }) => places.length > 0);
  const deadlineAt = hasAll ? Math.min(scope.deadlineAt, Date.now() + REST_MS) : scope.deadlineAt;
  const [whole] = await library.openMany([{ entry, version }], { ...scope, deadlineAt });
  if (whole?.state !== 'open') {
    return { ...opened, isReading: whole?.state === 'late' && whole.isReading };
  }
  return {
    ...opened,
    ...whole,
    ...lookUp(whole, lookups),
    currency: currencyOfOpened(whole, version),
    isReading: false,
  };
}

/** Whether something nested in a section can be on a page that wasn't read: the section goes on to the end of its own page. */
export function endsWithPage(
  { id, level, url }: ParsedSection,
  { partial, sections }: Pick<ParsedDocument, 'partial' | 'sections'>,
): boolean {
  // `server/tools#tool-names`: each file is whole by itself.
  if (!partial || sections.some(({ id: each }) => each.includes('#'))) return false;
  const page = (address: string) => address.replace(/#.*$/s, '');
  const after = sections.slice(sections.findIndex((section) => section.id === id) + 1);
  const next = after.find((section) => section.level <= level || page(section.url) !== page(url));
  return next === undefined || page(next.url) !== page(url);
}

/** The place that one entry of `sections` names. It can be a whole citation of the same document again, in any form: its address, `RFC 9110 §15.6.4`, or its title with a place. */
async function placeIn(
  text: string,
  { target }: ParsedCitation,
  entries: readonly CatalogEntry[],
  catalog: Services['catalog'],
  scope: CallScope,
): Promise<Locator> {
  const again = parseReference(text);
  if (!again?.locator) return requireLocator(text);
  const { target: named } = again;
  const isSame =
    JSON.stringify(named) === JSON.stringify(target) ||
    (named.kind === 'name'
      ? // To look up any other name would take every publisher's list.
        entries.some(({ title }) => nameKey(title) === named.key)
      : await isOneOf(again, entries, catalog, scope));
  return isSame ? again.locator : requireLocator(text);
}

/** Whether a citation names one of these documents, at any version. */
async function isOneOf(
  { target, written }: ParsedCitation,
  entries: readonly CatalogEntry[],
  catalog: Services['catalog'],
  scope: CallScope,
): Promise<boolean> {
  const answer = await catalog.resolve({ target, ...(written && { written }) }, scope);
  if (answer.outcome !== 'found') return false;
  return answer.entries.some(({ id }) => entries.some((entry) => entry.id === id));
}

/** The entry to read. Of several, the only one that has any of the addresses, once each of the others has been read. */
async function onlyMember(
  entries: readonly CatalogEntry[],
  addresses: readonly { given: string; locator: Locator }[],
  library: Services['library'],
  scope: CallScope,
): Promise<CatalogEntry | undefined> {
  if (entries.length === 1) return entries[0];
  if (addresses.length === 0) return;
  const wanted = addresses.map(({ locator }) => locator);
  const outcomes = await library.openMany(
    entries.map((entry) => ({ entry, addresses: wanted })),
    scope,
  );
  const holders = outcomes.filter(
    (outcome) =>
      outcome.state === 'open' &&
      lookUp(outcome, addresses).lookups.some(({ places }) => places.length > 0),
  );
  const isSettled = outcomes.every(
    (outcome) =>
      outcome.state === 'unreadable' || (outcome.state === 'open' && outcome.unread.length === 0),
  );
  return isSettled && holders.length === 1 ? holders[0]?.entry : undefined;
}

/** `3.1.1` and `3.0.3` are of one shape, and so are two dates. */
const shapeOf = (version: string) => version.toLowerCase().replace(/\d+/g, '0');

/**
 * What a reference means at a version that was given beside it.
 *
 * A reference to a specification takes the version as if it were written there. One that names a version of it already, as `WCAG 2.1` does, can be given a date of that one or another version: which of the two is tried first goes by whether both are written alike.
 */
async function atVersion(
  version: string,
  { target }: ParsedCitation,
  { body, id, series, version: own }: CatalogEntry,
  catalog: Services['catalog'],
  scope: CallScope,
): Promise<CatalogAnswer> {
  const wanted = versionName(body, series ?? '', version) ?? version;
  const ofEntry: ReferenceTarget = { kind: 'id', body, id, version: wanted };
  const ofSeries: ReferenceTarget | undefined =
    series === undefined ? undefined : { kind: 'series', body, series, version: wanted };
  const isPlain = target.kind === 'series' && target.version === undefined;
  const isAlike = own !== undefined && shapeOf(own) === shapeOf(wanted);
  const targets = ofSeries && (isPlain || isAlike) ? [ofSeries, ofEntry] : [ofEntry, ofSeries];

  let first: CatalogAnswer | undefined;
  for (const each of targets) {
    if (!each) continue;
    const answer = await catalog.resolve({ target: each }, scope);
    if (answer.outcome !== 'not_found') return answer;
    first ??= answer;
  }
  return first ?? { outcome: 'not_found', missingVersion: version, near: [], unread: [] };
}

/** The version that was read and the one the reference names, when they differ. A reference that names a specification and no version of it agrees with any. */
function disagreement(
  reference: string,
  { target }: ParsedCitation,
  said: { answer: Found; entry: CatalogEntry },
  { document, entry }: Pick<Opened, 'document' | 'entry'>,
): OneDocument['otherVersion'] | undefined {
  if (said.entry.id !== entry.id) {
    const own = said.entry.version;
    const isNamed =
      target.kind === 'series'
        ? target.version !== undefined
        : target.kind !== 'name' || (own !== undefined && reference.includes(own));
    if (!isNamed) return;
    return { read: entry.version ?? document.version, said: own ?? said.entry.id };
  }
  // The latest revision of a draft comes without a version, and `WCAG 2.1` is no other version than its text of 2018-06-05.
  const { version: written } = 'version' in target ? target : { version: undefined };
  const isRevision = written !== undefined && shapeOf(written) === shapeOf(document.version);
  const exact =
    said.answer.version?.version ?? said.answer.textVersion ?? (isRevision ? written : undefined);
  if (exact === undefined || exact === document.version) return;
  // `as of 2025-06-01` leads to the latest text when that was in force on the day.
  const isLatestMeant = said.answer.version?.isLatest ?? said.answer.textVersion === undefined;
  if (isLatestMeant && document.isLatest) return;
  return { read: document.version, said: exact };
}
