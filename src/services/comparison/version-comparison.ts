/**
 * @fileoverview Compares a document with a later version of it, or with what replaced it: which two texts a call means, whether they belong together, and what differs between them.
 * @module src/services/comparison/version-comparison
 */

import {
  type AddressIndex,
  findAddress,
  indexAddresses,
  nearestSections,
} from '../../domain/address.js';
import { BODIES } from '../../domain/bodies.js';
import {
  diffStatements,
  type PairingRule,
  type PlacedSection,
  pairSections,
  type SectionRow,
  sectionChanged,
} from '../../domain/compare.js';
import { currencyFor } from '../../domain/currency.js';
import type {
  Block,
  CatalogEntry,
  Currency,
  DocumentRef,
  DocumentVersion,
  Locator,
  ParsedDocument,
  ParsedSection,
  ReferenceTarget,
  Statement,
} from '../../domain/model.js';
import {
  type ParsedCitation,
  parseReference,
  requireLocator,
} from '../../domain/reference/parse.js';
import { extractStatements } from '../../domain/statements.js';
import type {
  CatalogAnswer,
  CatalogService,
  DetailedEntry,
  Unread,
  VersionList,
} from '../catalog/catalog-service.js';
import type { LibraryService, Miss, OpenOutcome, OpenRequest } from '../library/library-service.js';
import { currencyOfOpened, olderVersion, withoutVersion } from '../library/one-document.js';
import { sectionsAt } from '../requirements/requirement-list.js';
import type { CallScope, StatedChange } from '../sources/source-adapter.js';
import type { StoredDocument } from '../store/document-store.js';

/** Kept back from the time for reading, for the comparison itself and the publisher's list of changes. */
const AFTER_READING_MS = 5000;
const MOST_NEAREST = 5;

type Found = Extract<CatalogAnswer, { outcome: 'found' }>;

export interface ComparisonRequest {
  /** A citation. Absent: what came after `old`. */
  newer?: string | undefined;
  old: string;
  /** Addresses in either text, as someone writes them. */
  sections?: readonly string[] | undefined;
}

/** One of the texts that are compared. */
export interface ComparedText {
  /** Of this text, which can be older than the latest one of its entry. */
  currency: Currency;
  document: ParsedDocument;
  entry: CatalogEntry;
  /** Set when its publisher was to be asked whether it has changed, and that failed. */
  miss?: Miss;
  stored?: StoredDocument;
  /** Absent: the text is the latest. */
  version?: DocumentVersion;
}

/** `replaced_by`: the publisher says that the newer one took the place of the older, or of one that did. */
export type Relation = 'same_document' | 'same_series' | 'replaced_by';

/** One section that differs. */
export type ComparedRow =
  | { change: 'changed'; matchedBy: PairingRule; new: PlacedSection; old: PlacedSection }
  | Exclude<SectionRow, { change: 'paired' }>;

/** An address that a call gave. */
export interface AskedSection {
  given: string;
  /** It names one section of the older text and another of a newer one, which don't pair. */
  isSplit: boolean;
  /** A text that lacks it was not read whole, so nobody knows whether it exists. */
  isUnread: boolean;
  /** Close ones on either side. Empty when it was found. */
  nearest: ParsedSection[];
  /** Neither side has it when both are empty. */
  sections: ParsedSection[];
}

export interface Comparison {
  /** Those that the call names. Empty when it names none, and then every section is compared. */
  asked: AskedSection[];
  /** For each date before the first version of its document: that date, and the version that was taken. */
  earliest: { asked: string; id: string; taken: string }[];
  newer: ComparedText[];
  old: ComparedText;
  /** Every section of either side, whether it differs or not and whether the call names it or not. */
  pairs: SectionRow[];
  relation: Relation;
  /** What differs in the sections that the call asks for: those of the specification itself, and then its title page, contents, references, and notices. Each group is in the order of the newer text. */
  rows: ComparedRow[];
  state: 'compared';
  /** Pairs that the call asks for and that are the same. */
  unchanged: number;
  /** Lists that could not be read and can hold another document of a name in the call. */
  unreadLists: Unread[];
}

export type ComparisonOutcome =
  | Comparison
  /** A reference names no document, or several, or the page that says what replaced it could not be read. */
  | { state: 'unresolved'; answer: Exclude<CatalogAnswer, Found>; reference: string }
  /** Nothing came after `old`. `versions` are those to offer in its place. */
  | { state: 'is_latest'; entry: CatalogEntry; versions: VersionList }
  /** Both references lead to one text. */
  | { state: 'is_same'; entry: CatalogEntry; versions: VersionList }
  /** The call has the later one as `old`. Both are citations. */
  | { state: 'is_reversed'; earlier: string; later: string }
  | { state: 'unrelated'; entries: [old: CatalogEntry, newer: CatalogEntry] }
  /** What replaced `entry` is not in the catalog. */
  | { state: 'not_carried'; entry: CatalogEntry; missing: DocumentRef; successors: DocumentRef[] }
  /** A text that isn't there. */
  | (Exclude<Miss, { state: 'no_such_version' }> & { entry: CatalogEntry });

interface Services {
  catalog: Pick<
    CatalogService,
    'detail' | 'entry' | 'resolve' | 'sourceOf' | 'statedChanges' | 'versions'
  >;
  library: Pick<LibraryService, 'openMany'>;
}

/** The document that one side of a comparison is about. */
interface Side extends Pick<OpenRequest, 'textVersion' | 'version'> {
  /** Absent when the call doesn't name it. */
  citation?: ParsedCitation;
  /** Set when the date in the reference is before the first version, which was taken in its place. */
  earliest?: Comparison['earliest'][number];
  entry: CatalogEntry;
  /** The place in it that the reference names. */
  locator?: Locator | undefined;
  unread: Unread[];
}

type Refusal = Exclude<ComparisonOutcome, Comparison>;

const isRefusal = (value: Side | Side[] | Refusal): value is Refusal => 'state' in value;

const sameId = (a: string | undefined, b: string | undefined) =>
  a !== undefined && a.toLowerCase() === b?.toLowerCase();

const isOlder = ({ version }: Side) => version !== undefined && !version.isLatest;

/** A citation of a side, with its version when that isn't the latest. */
const citationOf = (side: Side) =>
  isOlder(side) ? `${side.entry.id}@${side.version?.version}` : side.entry.id;

/** Every document that a publisher says came in the place of one, the ones between included. */
const successorIds = ({ currency }: CatalogEntry) =>
  currency.supersededBy.flatMap(({ document, via = [] }) =>
    document === undefined ? via : [...via, document],
  );

/**
 * Compares two texts. Each is read whole, and an older version of a text that changes in place is read for this call alone.
 *
 * Rejects only for the caller's cancellation, when the server stops, and when the store can't be read.
 */
export async function compareTexts(
  { newer: newReference, old: oldReference, sections = [] }: ComparisonRequest,
  services: Services,
  scope: CallScope,
): Promise<ComparisonOutcome> {
  const { catalog } = services;
  const old = await sideOf(oldReference, catalog, scope);
  if (isRefusal(old)) return old;
  let chosen: Side | Side[] | Refusal;
  if (newReference === undefined) {
    // The page of a document can be the only place that names its replacement.
    const page = await catalog.detail(old.entry, scope);
    old.entry = page.entry;
    chosen = await whatCameAfter(old, catalog, scope);
    if ('state' in chosen && chosen.state === 'is_latest') {
      chosen = unreadPage(oldReference, page) ?? chosen;
    }
  } else chosen = await sideOf(newReference, catalog, scope);
  if (isRefusal(chosen)) return chosen;
  const newer = Array.isArray(chosen) ? chosen : [chosen];

  let relation: Relation | undefined;
  for (const side of newer) {
    const checked = await relate(old, side, catalog, scope);
    if (typeof checked !== 'string') return checked;
    relation = checked;
  }
  if (!relation) throw new Error(`${old.entry.id} was compared with nothing.`);

  const reads = { ...scope, deadlineAt: scope.deadlineAt - AFTER_READING_MS };
  const outcomes = await services.library.openMany(
    [old, ...newer].map(({ entry, textVersion, version }) => ({ entry, textVersion, version })),
    reads,
  );
  const texts: ComparedText[] = [];
  for (const [i, outcome] of outcomes.entries()) {
    const side = i === 0 ? old : newer[i - 1];
    if (!side) throw new Error('A text was read that no side asked for.');
    const text = textOf(outcome, side, i === 0 ? oldReference : (newReference ?? side.entry.id));
    if ('state' in text) return text;
    texts.push(text);
  }
  const [first, ...rest] = texts;
  if (!first) throw new Error('No text was read.');
  const twin = rest.find(
    ({ document, entry }) =>
      entry.id === first.entry.id && document.version === first.document.version,
  );
  // A date can lead to the text that is the latest one anyway.
  if (twin) return await sameText(first.entry, catalog, scope);

  const pairs = pairSections(first, rest);
  const asked = askedSections(sections, [old, ...newer], texts, pairs);
  return {
    state: 'compared',
    old: first,
    newer: rest,
    relation,
    pairs,
    asked,
    ...differences(pairs, asked),
    earliest: [old, ...newer].flatMap(({ earliest }) => earliest ?? []),
    unreadLists: [old, ...newer].flatMap(({ unread }) => unread),
  };
}

/** The document that a reference names. A date before its first version means that version. */
async function sideOf(
  reference: string,
  catalog: Services['catalog'],
  scope: CallScope,
): Promise<Side | Refusal> {
  const citation = parseReference(reference);
  const answer: CatalogAnswer = citation
    ? await catalog.resolve(citation, scope)
    : { outcome: 'not_found', near: [], unread: [] };
  if (answer.outcome === 'found') {
    const [entry, ...others] = answer.entries;
    if (!entry || others.length > 0) {
      const { entries: candidates } = answer;
      return {
        state: 'unresolved',
        reference,
        answer: { outcome: 'ambiguous', candidates, unread: [] },
      };
    }
    const { locator, textVersion, unread, version } = answer;
    return {
      entry,
      locator,
      unread,
      ...(citation && { citation }),
      ...(textVersion !== undefined && { textVersion }),
      ...(version && { version }),
    };
  }
  if (answer.outcome === 'not_found') {
    const { missingVersion, near, versions = [] } = answer;
    const [entry] = near;
    const first = versions.at(-1);
    const isBefore =
      missingVersion !== undefined &&
      /^\d{4}-\d\d-\d\d$/.test(missingVersion) &&
      first?.published !== undefined &&
      missingVersion < first.published;
    if (entry && first && isBefore) {
      const { published = first.version, version: taken } = first;
      return {
        entry,
        version: first,
        locator: citation?.locator,
        unread: [],
        earliest: { asked: missingVersion, id: `${entry.id}@${taken}`, taken: published },
        ...(citation && { citation }),
      };
    }
  }
  return { state: 'unresolved', reference, answer };
}

/** What to say in place of "nothing replaced it" when the page that could name a replacement was not read. Undefined when it was, and for a publisher whose list names them all. */
function unreadPage(
  reference: string,
  { entry, error, isChecked, isGone }: DetailedEntry,
): Refusal | undefined {
  const { body } = entry;
  const { name, standingOnPageOnly } = BODIES[body];
  if (isChecked || !standingOnPageOnly) return;
  const why = isGone ? new Error(`${name} has no page for ${entry.id}.`) : error;
  return {
    state: 'unresolved',
    reference,
    answer: {
      outcome: 'unavailable',
      body: name,
      near: [entry],
      unread: [{ what: 'page', body, ...(why !== undefined && { error: why }) }],
    },
  };
}

/** What `new` means when a call leaves it out: what replaced the document, else the version in force, else the default of its series, else the latest version of itself. */
async function whatCameAfter(
  old: Side,
  catalog: Services['catalog'],
  scope: CallScope,
): Promise<Side[] | Refusal> {
  const { entry, version } = old;
  const { newerInSeries, supersededBy } = currencyFor(entry, version);
  const toSides = (refs: readonly DocumentRef[]) =>
    refs.flatMap(({ document }): Side[] => {
      const later = document === undefined ? undefined : catalog.entry(document);
      return later ? [{ entry: later, unread: [] }] : [];
    });
  if (supersededBy.length > 0) {
    // A heading that one of several lacks can be in the one that isn't here.
    const missing = supersededBy.find((ref) => toSides([ref]).length === 0);
    return missing
      ? { state: 'not_carried', entry, missing, successors: supersededBy }
      : toSides(supersededBy);
  }
  const inForce = toSides(newerInSeries.filter((ref) => ref.inForce));
  if (inForce.length > 0) return inForce.slice(0, 1);

  const { body, series } = entry;
  if (series !== undefined) {
    const answer = await catalog.resolve({ target: { kind: 'series', body, series } }, scope);
    const [standard] = answer.outcome === 'found' ? answer.entries : [];
    if (standard && standard.id !== entry.id) return [{ entry: standard, unread: [] }];
  }
  return isOlder(old)
    ? [{ entry, unread: [] }]
    : { state: 'is_latest', entry, versions: await catalog.versions(entry, scope) };
}

/** What makes two documents comparable, or why they aren't. */
async function relate(
  old: Side,
  newer: Side,
  catalog: Services['catalog'],
  scope: CallScope,
): Promise<Relation | Refusal> {
  const [a, b] = [old.entry, newer.entry];
  const reversed: Refusal = {
    state: 'is_reversed',
    earlier: citationOf(newer),
    later: citationOf(old),
  };
  if (a.id === b.id) {
    const [from, to] = [old.version, newer.version];
    const isSame =
      old.textVersion === newer.textVersion &&
      (from?.version === to?.version || (!isOlder(old) && !isOlder(newer)));
    if (isSame) return await sameText(a, catalog, scope);
    const dates = [from ? from.published : a.published, to ? to.published : b.published];
    const [since = '', until = ''] = dates;
    const isLater = since !== '' && until !== '' && since > until;
    return isLater || (!isOlder(old) && isOlder(newer)) ? reversed : 'same_document';
  }
  const found = relationOf(a, b);
  if (found) return found === 'is_reversed' ? reversed : found;
  // The page of a document can be the only place that names its replacement, which is always one of the same publisher's.
  const [older, later] = await Promise.all([catalog.detail(a, scope), catalog.detail(b, scope)]);
  const now = relationOf(older.entry, later.entry);
  if (now) return now === 'is_reversed' ? reversed : now;
  const unread =
    a.body === b.body ? (unreadPage(a.id, older) ?? unreadPage(b.id, later)) : undefined;
  return unread ?? { state: 'unrelated', entries: [a, b] };
}

/** How two different documents belong together, by what their publisher says. */
function relationOf(old: CatalogEntry, newer: CatalogEntry): Relation | 'is_reversed' | undefined {
  if (successorIds(old).some((id) => sameId(id, newer.id))) return 'replaced_by';
  const isAfter =
    successorIds(newer).some((id) => sameId(id, old.id)) ||
    newer.currency.newerInSeries.some(({ document }) => sameId(document, old.id));
  if (isAfter) return 'is_reversed';
  return sameId(old.series, newer.series) ? 'same_series' : undefined;
}

const sameText = async (
  entry: CatalogEntry,
  catalog: Services['catalog'],
  scope: CallScope,
): Promise<Refusal> => ({
  state: 'is_same',
  entry,
  versions: await catalog.versions(entry, scope),
});

/** A text that was read, or why there is none. */
function textOf(
  outcome: OpenOutcome,
  { textVersion, version }: Side,
  reference: string,
): ComparedText | Refusal {
  if (outcome.state === 'no_such_version') {
    const asked = textVersion ?? version?.version ?? '';
    const answer = withoutVersion(outcome.entry, asked, outcome.found);
    return { state: 'unresolved', reference, answer };
  }
  if (outcome.state !== 'open') return outcome;
  const { document, entry, miss, stored } = outcome;
  const older = olderVersion(outcome, version);
  return {
    document,
    entry,
    currency: currencyOfOpened(outcome, older),
    ...(miss && { miss }),
    ...(stored && { stored }),
    ...(older && { version: older }),
  };
}

/** Whether a citation names the document of a side. */
function isOf({ entry }: Pick<Side, 'entry'>, target: ReferenceTarget): boolean {
  if (target.kind === 'id') return sameId(target.id, entry.id);
  if (target.kind !== 'series' || !sameId(target.series, entry.series)) return false;
  return target.version === undefined || target.version === entry.version;
}

/** Looks up the addresses of a call. One that names a document as well is looked up in that one, and any other on both sides. */
function askedSections(
  given: readonly string[],
  sides: readonly Side[],
  texts: readonly ComparedText[],
  pairs: readonly SectionRow[],
): AskedSection[] {
  const indexes = texts.map(({ document, entry }) =>
    indexAddresses(document.sections, entry.pages),
  );
  const inReferences = sides.flatMap(({ locator }, i) =>
    locator ? [{ given: locator.value, locator, in: [i] }] : [],
  );
  const inList = given.flatMap((address) => {
    const cited = parseReference(address);
    const named = cited?.locator ? sides.flatMap((s, i) => (isOf(s, cited.target) ? [i] : [])) : [];
    if (cited?.locator && named.length > 0) {
      return [{ given: address, locator: cited.locator, in: named }];
    }
    return [{ given: address, locator: requireLocator(address), in: sides.map((_, i) => i) }];
  });
  const partner = new Map(
    pairs.flatMap((row) => (row.change === 'paired' ? [[row.old.section, row.new.section]] : [])),
  );
  return [...inReferences, ...inList].map(({ given: address, in: where, locator }) => {
    const places = texts.map((_, i) => {
      const index = where.includes(i) ? indexes[i] : undefined;
      return index ? findAddress(index, locator) : [];
    });
    const sections = texts.flatMap(({ document }, i) => sectionsAt(places[i] ?? [], document));
    const [inOld = [], ...inNewer] = places.map((each) => each.map(({ section }) => section));
    const those = inNewer.flat();
    const isPair = inOld.some((section) => those.some((each) => partner.get(section) === each));
    return {
      given: address,
      sections,
      isSplit: inOld.length > 0 && those.length > 0 && !isPair,
      isUnread: sections.length === 0 && where.some((i) => texts[i]?.document.partial === true),
      nearest: sections.length > 0 ? [] : nearestOf(where, indexes, locator),
    };
  });
}

/** Close sections on any of the sides, those of the older text first. Two sides often have the same one. */
function nearestOf(
  where: readonly number[],
  indexes: readonly AddressIndex[],
  locator: Locator,
): ParsedSection[] {
  const near = where.flatMap((i) => {
    const index = indexes[i];
    return index ? nearestSections(index, locator) : [];
  });
  const once = new Map(near.map((section) => [`${section.id}\n${section.heading}`, section]));
  return [...once.values()].slice(0, MOST_NEAREST);
}

/** The rows a call asks for, with the pairs that are the same only counted. */
function differences(
  pairs: readonly SectionRow[],
  asked: readonly AskedSection[],
): Pick<Comparison, 'rows' | 'unchanged'> {
  const wanted = asked.length > 0 && new Set(asked.flatMap(({ sections }) => sections));
  const isWanted = ({ new: to, old: from }: SectionRow) =>
    !wanted || (from && wanted.has(from.section)) || (to && wanted.has(to.section));
  const rows: ComparedRow[] = [];
  let unchanged = 0;
  for (const row of pairs) {
    if (!isWanted(row)) continue;
    if (row.change !== 'paired') rows.push(row);
    else if (sectionChanged(row.old.section, row.new.section))
      rows.push({ ...row, change: 'changed' });
    else unchanged++;
  }
  const isBody = ({ new: to, old: from }: ComparedRow) => (to ?? from).section.role === 'body';
  const { body = [], rest = [] } = Object.groupBy(rows, (row) => (isBody(row) ? 'body' : 'rest'));
  return { rows: [...body, ...rest], unchanged };
}

/**
 * The requirement sentences that only one side has, by the section they are in. A sentence that moved to another section is on both sides, and so in none.
 *
 * It always goes through the whole of both texts, since a sentence that a section lost can be anywhere in the other one.
 */
export function changedStatements({
  newer,
  old,
  pairs,
}: Pick<Comparison, 'newer' | 'old' | 'pairs'>): ReadonlyMap<ParsedSection, readonly Statement[]> {
  const placeOf = new Map<Statement, ParsedSection>();
  for (const { document } of [old, ...newer]) {
    const byId = new Map(document.sections.map((section) => [section.id, section]));
    for (const statement of extractStatements(document).statements) {
      const section = byId.get(statement.sectionId);
      if (!section) throw new Error(`${document.entryId} has no section ${statement.sectionId}.`);
      placeOf.set(statement, section);
    }
  }
  const statements = Map.groupBy(placeOf.keys(), (statement) => placeOf.get(statement));
  const of = (place: PlacedSection | undefined) => (place && statements.get(place.section)) ?? [];
  // Pairs go first, so that of a sentence with several copies the one is named that went away.
  const left = pairs.map((row) => diffStatements(of(row.old), of(row.new)));
  const { added, removed } = diffStatements(
    left.flatMap((row) => row.removed),
    left.flatMap((row) => row.added),
  );
  return Map.groupBy([...removed, ...added], (statement) => {
    const section = placeOf.get(statement);
    if (!section) throw new Error('A statement came back that no section has.');
    return section;
  });
}

/** The text of a section as one string, with a blank line between its paragraphs. */
export const wholeTextOf = ({ blocks }: Pick<ParsedSection, 'blocks'>): string =>
  blocks.map(({ text }) => text).join('\n\n');

/** What the publisher itself says changed. */
export interface StatedChanges {
  changes: StatedChange[];
  /** Its list could not be read. */
  isUnread: boolean;
  /** Set when a fixed cap cut the list short: how many commits were kept and the date of the oldest one. */
  limited?: { count: number; oldest: string };
  /** Where the publisher has more than `changes`. */
  more?: string;
}

/** The publisher's own account of what changed, from wherever it keeps one: a file or a log of its own, or else the sections about changes in the newer text. */
export async function readStatedChanges(
  { asked, newer, old }: Pick<Comparison, 'asked' | 'newer' | 'old'>,
  { catalog }: Pick<Services, 'catalog'>,
  scope: CallScope,
): Promise<StatedChanges> {
  const numbers = new Set(
    asked.flatMap(({ sections }) => sections.flatMap((it) => it.number ?? [])),
  );
  const lists = await Promise.all(
    newer.map(async ({ document, entry }): Promise<StatedChanges> => {
      if (!catalog.sourceOf(entry.id)?.adapter.statedChanges) {
        const those = numbers.size > 0 ? numbers : undefined;
        return { ...changesInText(document, [old.entry, entry], those), isUnread: false };
      }
      const list = await catalog.statedChanges(entry, old.document, document, scope);
      if (list.state === 'unread') return { changes: [], isUnread: true };
      const { changes, limited, more } = list;
      return {
        changes,
        isUnread: false,
        ...(limited !== undefined && { limited }),
        ...(more !== undefined && { more }),
      };
    }),
  );
  const limited = lists.find((list) => list.limited !== undefined)?.limited;
  const more = lists.find((list) => list.more !== undefined)?.more;
  return {
    changes: lists.flatMap(({ changes }) => changes),
    isUnread: lists.some(({ isUnread }) => isUnread),
    ...(limited !== undefined && { limited }),
    ...(more !== undefined && { more }),
  };
}

/** Whether a heading is "Relationship to RFC 8446", where that is the older document. In an extension of RFC 8446 it would say nothing of changes. */
function isRelationTo({ id }: CatalogEntry, heading: string): boolean {
  const [, named] = /^relation(?:ship)? (?:to|with) (.+)$/i.exec(heading) ?? [];
  const target = named === undefined ? undefined : parseReference(named)?.target;
  return target?.kind === 'id' && sameId(target.id, id);
}

/** The documents that a heading cites. */
function citedIn(heading: string): ReferenceTarget[] {
  const { mentions = [], target } = parseReference(heading) ?? {};
  if (target === undefined) return [];
  return target.kind === 'name' ? mentions.map((mention) => mention.target) : [target];
}

/**
 * Which of a text's sections about changes concern the older document. "Changes from RFC 7230" stands beside "Changes from RFC 7231" in RFC 9110, which replaced both: where a heading names the older document, or one between the two, those that name only others are left out. A heading that names no document goes by the one above it.
 */
function aboutChangesSince(
  [old, newer]: readonly [old: CatalogEntry, newer: CatalogEntry],
  about: readonly ParsedSection[],
  sections: readonly ParsedSection[],
): readonly ParsedSection[] {
  const byId = new Map(sections.map((section) => [section.id, section]));
  const cited = ({ heading, parent }: ParsedSection): ReferenceTarget[] => {
    const own = citedIn(heading);
    const above = own.length > 0 || parent === undefined ? undefined : byId.get(parent);
    return above ? cited(above) : own;
  };
  const isNewer = (target: ReferenceTarget) => isOf({ entry: newer }, target);
  const isConcerned = (target: ReferenceTarget) =>
    !isNewer(target) &&
    (isOf({ entry: old }, target) ||
      successorIds(old).some((id) => target.kind === 'id' && sameId(target.id, id)));
  if (!about.some((section) => cited(section).some(isConcerned))) return about;
  return about.filter((section) => {
    const targets = cited(section);
    return targets.length === 0 || targets.some((each) => isConcerned(each) || isNewer(each));
  });
}

/** A table without the rows that name none of some sections, `AC-2(3)`. Undefined when no row is left. */
function rowsNaming(block: Block, numbers: ReadonlySet<string>): Block | undefined {
  const [head, rows] = [block.headerRows ?? 0, block.text.split('\n')];
  const names = [...numbers].map((number) => {
    // Alone, `3` is a page or a day as often as a section.
    const before = /^\d+$/.test(number)
      ? String.raw`(?:§|\b(?:section|clause|chapter))\s*`
      : String.raw`(?<![\w.-])`;
    return new RegExp(`${before}${RegExp.escape(number)}${String.raw`(?!\w|\(\d|[.-]\d)`}`, 'i');
  });
  const those = rows.slice(head).filter((row) => names.some((name) => name.test(row)));
  if (those.length === 0) return;
  return { ...block, text: [...rows.slice(0, head), ...those].join('\n') };
}

/**
 * What a text says in its own sections of what changed since an older document.
 *
 * @param numbers Of the sections that a call asks for. Of a table, such as the errata of SP 800-53, only the rows that name one of them are returned, and an account whose tables name none is left out.
 */
function changesInText(
  { sections }: ParsedDocument,
  entries: readonly [old: CatalogEntry, newer: CatalogEntry],
  numbers: ReadonlySet<string> | undefined,
): Pick<StatedChanges, 'changes' | 'more'> {
  const all = sections.filter(
    ({ blocks, heading, role }) =>
      blocks.length > 0 && (role === 'changes' || isRelationTo(entries[0], heading)),
  );
  const about = aboutChangesSince(entries, all, sections);
  /** The first section that isn't here whole. */
  let short = all.find((section) => !about.includes(section));
  const parent = sections.find(({ id }) => id === short?.parent);
  const changes = about.flatMap((section): StatedChange[] => {
    const blocks = section.blocks.flatMap((block) => {
      const own = block.kind === 'table' && numbers ? rowsNaming(block, numbers) : block;
      return own ?? [];
    });
    if (section.blocks.some((block, i) => block !== blocks[i])) short ??= section;
    const hasTable = (some: readonly Block[]) => some.some(({ kind }) => kind === 'table');
    if (hasTable(section.blocks) && !hasTable(blocks)) return [];
    return [
      {
        title: [section.number, section.heading].filter(Boolean).join(' '),
        url: section.url,
        text: wholeTextOf({ blocks }),
      },
    ];
  });
  const more = parent ?? short;
  return { changes, ...(more && { more: more.url }) };
}
