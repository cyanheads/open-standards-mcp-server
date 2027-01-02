/**
 * @fileoverview Checks many citations at once: whether each document exists and still stands, whether the section cited is in it, and where that section's text is now.
 * @module src/services/library/citation-check
 */

import { setImmediate } from 'node:timers/promises';
import { nearestSections } from '../../domain/address.js';
import { attributionFor } from '../../domain/attribution.js';
import { BODIES } from '../../domain/bodies.js';
import { currencyFor } from '../../domain/currency.js';
import type {
  Attribution,
  CatalogEntry,
  Currency,
  DocumentVersion,
  Erratum,
  Locator,
  ParsedDocument,
  ParsedSection,
} from '../../domain/model.js';
import { parseReference } from '../../domain/reference/parse.js';
import type { CatalogAnswer, CatalogService, Unread } from '../catalog/catalog-service.js';
import { within } from '../catalog/shared-loads.js';
import type { CallScope } from '../sources/source-adapter.js';
import type { StoredDocument } from '../store/document-store.js';
import {
  type CurrentSections,
  findCurrentSections,
  laterDocuments,
  type PairedRow,
} from './current-sections.js';
import type { LibraryService, Miss, OpenOutcome, OpenRequest } from './library-service.js';
import {
  currencyOfOpened,
  isUnlisted,
  lookUp,
  olderVersion,
  withoutVersion,
} from './one-document.js';

/** How long the lists and the publishers' records of versions may take together. */
const RESOLVE_MS = 20_000;
/** How long the documents may take that have to be read from their publishers, and how many of them there may be. */
const READ_MS = 20_000;
const MOST_READ = 10;
/** How long the search for where cited sections are now may take. */
const CURRENT_MS = 10_000;
/** Loading a stored text takes about 25 ms, and other calls wait meanwhile. */
const MOST_AT_ONCE = 8;

type Found = Extract<CatalogAnswer, { outcome: 'found' }>;

/** A document that citations name. */
export interface CheckedDocument {
  attribution: Attribution;
  /** Of the version that is cited. */
  currency: Currency;
  entry: CatalogEntry;
  /** Whether its publisher has a page of its own for each document. */
  hasPage: boolean;
  /** False when that page was asked for and could not be read. */
  isChecked?: boolean;
  /** The text that was read. Absent when nothing asked for it. */
  read?: Pick<ParsedDocument, 'stamp' | 'version'>;
  /** What is stored of the version that is cited. */
  stored?: StoredDocument;
  /** Its whole text, for the first few. */
  text?: ParsedDocument;
  /** The version that is cited, when that isn't the latest. */
  version?: DocumentVersion;
  /** Why it has no text that can be read, when that was found out. */
  why?: Extract<Miss, { state: 'unreadable' }>['why'];
}

export interface CitedSection {
  /** Other sections that the address fits: a heading that is used twice, or a page with several on it. */
  alsoAt: ParsedSection[];
  /** Absent when that was not looked for or could not be read. Empty when no section of the later documents pairs with it. */
  current?: readonly PairedRow[];
  document: CheckedDocument;
  section: ParsedSection;
}

/** Why a section, or a version that only the text shows, could not be checked. `not_reached`: the call reads no more documents. */
export type Unchecked = 'being_read' | 'failed' | 'not_reached' | 'no_text';

/** What became of one citation. */
export type CitationResult = {
  /** Report cited directly, independent of any requested page of document errata. */
  erratum?: Erratum;
  /** Ids that share the name and were set aside because they are not current. */
  alsoNamed: string[];
  /** Those it names: one, several for a group, or none. */
  documents: CheckedDocument[];
  /** As the call gave it. */
  reference: string;
  /** Lists that could not be read and can hold another document of this name. */
  unreadLists: Unread[];
} & (
  | { outcome: 'found'; section?: CitedSection }
  | { outcome: 'ambiguous'; candidates: CatalogEntry[] }
  | { outcome: 'section_not_found'; locator: Locator; nearest: ParsedSection[] }
  | { outcome: 'section_not_checked'; why: Unchecked }
  | {
      outcome: 'unresolved';
      answer: Exclude<CatalogAnswer, Found | { outcome: 'ambiguous' }>;
      /** Set when only the text could tell, and it wasn't read. */
      why?: Unchecked;
    }
);

export interface CitationCheck {
  /** In the order in which citations first name them. */
  documents: CheckedDocument[];
  /** What was needed to say where cited sections are now, and could not be read. */
  missed: CurrentSections['missed'];
  /** One for each reference, in their order. */
  results: CitationResult[];
}

interface Services {
  catalog: Pick<CatalogService, 'detail' | 'entry' | 'resolve' | 'sourceOf'>;
  library: Pick<LibraryService, 'latest' | 'openMany' | 'stored'>;
}

/** One text that citations name, and what they want to know of it. */
interface Target {
  addresses: Locator[];
  entry: CatalogEntry;
  /** Only the text shows whether the version exists. */
  isUnconfirmed: boolean;
  needsText: boolean;
  request: OpenRequest;
}

/** What one text says about the addresses in it. */
interface Checked {
  document: CheckedDocument;
  /** Sections that hold an address, or those close to one that is missing. Without either, `why` says what kept it from being checked. */
  places: Map<Locator, { found: ParsedSection[]; nearest: ParsedSection[] } | { why: Unchecked }>;
  /** Set when the text was to show that the version exists, and was not read. */
  unconfirmed?: Unchecked;
  /** The publisher has no such version. `found` is the one the text has. */
  wrongVersion?: { asked: string; found?: string };
}

/** Gives what is stored, whatever its age, and asks no publisher. */
const fromStore = (scope: CallScope) => within(scope, 0);

/**
 * Checks citations. A document that many of them name is looked up once.
 *
 * Ten documents at most are read from their publishers, within 20 seconds, in the order in which citations name them. That counts a text that isn't stored and a page that holds a document's standing. For the others the answer comes from what is stored.
 *
 * Rejects only for the caller's cancellation, when the server stops, and when the store can't be read.
 *
 * @param options.texts How many documents, from the first on, come with their whole text.
 */
export async function checkCitations(
  references: readonly string[],
  { texts }: { texts: number },
  services: Services,
  scope: CallScope,
): Promise<CitationCheck> {
  const { catalog } = services;
  const lists = within(scope, RESOLVE_MS);
  const answers = await Promise.all(
    references.map(async (reference): Promise<CatalogAnswer> => {
      const citation = parseReference(reference);
      return citation
        ? await catalog.resolve(citation, lists)
        : { outcome: 'not_found', near: [], unread: [] };
    }),
  );
  const targets = targetsOf(answers);
  const whole = firstTargets(answers, targets, texts);
  for (const target of whole) {
    target.needsText = true;
    delete target.request.addresses;
  }
  const { checked, readsLeft } = await readTargets([...targets.values()], whole, services, scope);
  const checkedOf = (target: Target | undefined) => (target ? checked.get(target) : undefined);
  const results = references.map((reference, i) =>
    resultOf(reference, answers[i], (entry, answer) =>
      checkedOf(targets.get(keyOf(entry, answer))),
    ),
  );
  const inOrder = [...targets.values()].flatMap((target) => checkedOf(target)?.document ?? []);
  const missed = await addCurrentSections(results, inOrder, readsLeft, services, scope);
  return {
    documents: [...new Set(results.flatMap(({ documents }) => documents))],
    missed,
    results,
  };
}

const keyOf = ({ id }: CatalogEntry, { textVersion, version }: Found) =>
  JSON.stringify([id, version?.version, textVersion]);

/** The texts that the citations name, in that order. */
function targetsOf(answers: readonly CatalogAnswer[]): Map<string, Target> {
  const targets = new Map<string, Target>();
  for (const answer of answers) {
    if (answer.outcome !== 'found') continue;
    const { entries, locator, textVersion, version } = answer;
    for (const entry of entries) {
      const key = keyOf(entry, answer);
      const isUnconfirmed = textVersion !== undefined || isUnlisted(version);
      const addresses: Locator[] = [];
      const target = targets.get(key) ?? {
        addresses,
        entry,
        isUnconfirmed,
        needsText: isUnconfirmed,
        request: { entry, version, textVersion, addresses },
      };
      targets.set(key, target);
      if (!locator) continue;
      target.addresses.push(locator);
      target.needsText = true;
    }
  }
  return targets;
}

/** The targets of the first `count` documents of the answer. The members of a group whose section is cited count as one, since those without that section are left out of it. */
function firstTargets(
  answers: readonly CatalogAnswer[],
  targets: ReadonlyMap<string, Target>,
  count: number,
): Set<Target> {
  const first = new Set<Target>();
  let places = 0;
  for (const answer of answers) {
    if (answer.outcome !== 'found') continue;
    const own = answer.entries.flatMap((entry) => {
      const target = targets.get(keyOf(entry, answer));
      return target && !first.has(target) ? [target] : [];
    });
    const some = answer.locator ? own : own.slice(0, count - places);
    if (places >= count || some.length === 0) continue;
    for (const target of some) first.add(target);
    places += answer.locator ? 1 : some.length;
  }
  return first;
}

/** Reads what the targets need, and answers their addresses. A text is let go once it has been asked, except those that are wanted whole and those whose sections have to be looked for elsewhere. */
async function readTargets(
  targets: readonly Target[],
  whole: ReadonlySet<Target>,
  { catalog, library }: Services,
  scope: CallScope,
): Promise<{ checked: Map<Target, Checked>; readsLeft: number }> {
  const needsPage = targets.filter((target) => isPageDue(target, catalog));
  const live = new Set(
    targets
      .filter(
        (target) =>
          needsPage.includes(target) || (target.needsText && !library.stored(target.request)),
      )
      .slice(0, MOST_READ),
  );
  const reads = within(scope, READ_MS);
  const opened = new Map<Target, OpenOutcome>();
  const liveTexts = targets.filter((target) => target.needsText && live.has(target));
  const [pages, outcomes] = await Promise.all([
    Promise.all(
      needsPage
        .filter((target) => live.has(target))
        .map(
          async (target) => [target, await catalog.detail(target.entry, reads, READ_MS)] as const,
        ),
    ),
    library.openMany(
      liveTexts.map(({ request }) => request),
      reads,
    ),
  ]);
  for (const [i, target] of liveTexts.entries()) {
    const outcome = outcomes[i];
    if (outcome) opened.set(target, outcome);
  }

  const detailed = new Map(pages);
  const checked = new Map<Target, Checked>();
  const check = (target: Target) => {
    const { entry, request } = target;
    const page = detailed.get(target);
    const outcome = opened.get(target);
    const result = checkText(target, outcome, {
      entry: catalog.entry(entry.id) ?? entry,
      hasPage: catalog.sourceOf(entry.id)?.adapter.detail !== undefined,
      ...(page && { isChecked: page.isChecked }),
    });
    if (!outcome) {
      const { version } = request;
      const stored = version ? library.stored({ entry, version }) : library.latest(entry);
      if (stored) result.document.stored = stored;
      if (version && stored?.status !== undefined) {
        result.document.currency = currencyFor(entry, { ...version, status: stored.status });
      }
    }
    if (!whole.has(target) && !needsLater(result)) delete result.document.text;
    checked.set(target, result);
    opened.delete(target);
  };
  const waiting = targets.filter((target) => target.needsText && !live.has(target));
  for (const target of targets) if (!waiting.includes(target)) check(target);
  let readsLeft = MOST_READ - live.size;
  for (let i = 0; i < waiting.length; i += MOST_AT_ONCE) {
    const some = waiting.slice(i, i + MOST_AT_ONCE);
    const stored = await library.openMany(
      some.map(({ request }) => request),
      fromStore(scope),
    );
    const broken: Target[] = [];
    for (const [j, target] of some.entries()) {
      const outcome = stored[j];
      // A whole row whose sections failed to decode passes `library.stored()` without loading them, then returns `late` from `fromStore`. Refetch it within the remaining live read budget.
      if (
        outcome?.state === 'late' &&
        !outcome.isReading &&
        readsLeft > 0 &&
        library.stored(target.request)
      ) {
        broken.push(target);
        readsLeft -= 1;
      } else {
        if (outcome) opened.set(target, outcome);
        check(target);
      }
    }
    if (broken.length > 0) {
      const refetched = await library.openMany(
        broken.map(({ request }) => request),
        reads,
      );
      for (const [j, target] of broken.entries()) {
        const outcome = refetched[j];
        if (outcome) opened.set(target, outcome);
        check(target);
      }
    }
    await setImmediate();
  }
  return { checked, readsLeft };
}

/** Whether what the list says of a document is not the whole of its standing until its own page has been read. */
function isPageDue({ entry, request }: Target, catalog: Services['catalog']): boolean {
  const source = catalog.sourceOf(entry.id);
  if (!source?.adapter.detail || request.version || !BODIES[entry.body].standingOnPageOnly) {
    return false;
  }
  const { detailReadAt } = entry;
  return (
    detailReadAt === undefined ||
    Math.abs(Date.now() - Date.parse(detailReadAt)) >= source.refreshMs
  );
}

/** Whether a section that was found has to be looked for elsewhere as well. */
const needsLater = ({ document: { currency }, places }: Checked) =>
  [...places.values()].some(
    (place) =>
      'found' in place &&
      place.found.some(({ replacedBy }) => replacedBy || currency.isCurrent === false),
  );

/** What a text, or the lack of one, says of a document and of the addresses in it. */
function checkText(
  { addresses, isUnconfirmed, request }: Target,
  outcome: OpenOutcome | undefined,
  known: Pick<CheckedDocument, 'entry' | 'hasPage' | 'isChecked'>,
): Checked {
  const { entry } = known;
  const places: Checked['places'] = new Map();
  if (outcome?.state !== 'open') {
    const { version } = request;
    const why = whyUnread(outcome);
    const noText =
      outcome?.state === 'unreadable'
        ? outcome.why
        : outcome?.state === 'no_such_version' && !isUnconfirmed
          ? 'broken_link'
          : undefined;
    for (const locator of addresses) places.set(locator, { why });
    return {
      document: {
        ...known,
        attribution: attributionFor(entry),
        currency: currencyFor(entry, version),
        ...(version?.isLatest === false && { version }),
        ...(noText && { why: noText }),
      },
      places,
      ...(isUnconfirmed && { unconfirmed: why }),
      ...(outcome?.state === 'no_such_version' &&
        isUnconfirmed && {
          wrongVersion: {
            asked: request.textVersion ?? version?.version ?? '',
            ...(outcome.found !== undefined && { found: outcome.found }),
          },
        }),
    };
  }

  const { document, stored } = outcome;
  const older = olderVersion({ document, entry }, request.version);
  const { index, lookups } = lookUp(
    outcome,
    addresses.map((locator) => ({ given: locator.value, locator })),
  );
  for (const { isUnread, locator, places: at } of lookups) {
    places.set(
      locator,
      isUnread
        ? { why: outcome.miss?.state === 'late' ? whyUnread(outcome.miss) : 'failed' }
        : {
            found: [...new Set(at.map(({ section }) => section))],
            nearest: at.length > 0 ? [] : nearestSections(index, locator),
          },
    );
  }
  return {
    document: {
      ...known,
      attribution: attributionFor(entry, document),
      currency: currencyOfOpened({ document, entry }, older),
      read: { stamp: document.stamp, version: document.version },
      text: document,
      ...(stored && { stored }),
      ...(older && { version: older }),
    },
    places,
  };
}

/** `undefined` for a text that no citation needed. */
function whyUnread(miss: Miss | undefined): Unchecked {
  switch (miss?.state) {
    case 'unreadable':
    case 'no_such_version':
      return 'no_text';
    case 'failed':
      return 'failed';
    case 'late':
      return miss.isReading ? 'being_read' : 'not_reached';
    case undefined:
      return 'not_reached';
    default:
      return miss satisfies never;
  }
}

/** What became of one citation, from what is known of the documents it names. */
function resultOf(
  reference: string,
  answer: CatalogAnswer | undefined,
  checkedOf: (entry: CatalogEntry, answer: Found) => Checked | undefined,
): CitationResult {
  if (!answer) throw new Error(`"${reference}" was not looked up.`);
  const shared = { reference, alsoNamed: [], documents: [], unreadLists: answer.unread };
  if (answer.outcome === 'ambiguous') {
    return { ...shared, outcome: 'ambiguous', candidates: answer.candidates };
  }
  if (answer.outcome !== 'found') return { ...shared, outcome: 'unresolved', answer };

  const { alsoNamed, entries, locator, textVersion, version } = answer;
  const checked = entries.flatMap((entry) => checkedOf(entry, answer) ?? []);
  const [only] = checked;
  const known = {
    ...shared,
    alsoNamed,
    ...(answer.erratum && { erratum: answer.erratum }),
    documents: checked.map(({ document }) => document),
  };
  if (only?.wrongVersion) {
    const { asked, found } = only.wrongVersion;
    const missing = withoutVersion(only.document.entry, asked, found);
    if (missing.outcome === 'ambiguous') throw new Error(`"${reference}" has no answer.`);
    return { ...shared, outcome: 'unresolved', answer: missing };
  }
  if (only?.unconfirmed) {
    const { entry } = only.document;
    return {
      ...shared,
      outcome: 'unresolved',
      why: only.unconfirmed,
      answer: {
        outcome: 'unavailable',
        body: BODIES[entry.body].name,
        missingVersion: textVersion ?? version?.version ?? '',
        near: [entry],
        unread: [],
      },
    };
  }
  if (!locator) return { ...known, outcome: 'found' };

  const holders: CitedSection[] = [];
  const nearest: ParsedSection[] = [];
  const reasons: Unchecked[] = [];
  for (const { document, places } of checked) {
    const place = places.get(locator);
    if (!place) continue;
    if ('why' in place) {
      reasons.push(place.why);
      continue;
    }
    const [section, ...alsoAt] = place.found;
    if (section) holders.push({ document, section, alsoAt });
    nearest.push(...place.nearest);
  }
  if (holders.length > 1) {
    return {
      ...shared,
      alsoNamed,
      outcome: 'ambiguous',
      candidates: holders.map(({ document: { entry } }) => entry),
    };
  }
  // A member of a group that has no text will never show the section.
  const [why] = checked.length > 1 ? reasons.filter((each) => each !== 'no_text') : reasons;
  if (why) return { ...known, outcome: 'section_not_checked', why };
  const [holder] = holders;
  return holder
    ? { ...known, documents: [holder.document], outcome: 'found', section: holder }
    : {
        ...known,
        outcome: 'section_not_found',
        locator,
        nearest: checked.length === 1 ? nearest : [],
      };
}

/** Adds to each cited section where its text is now. Returns what could not be read for that. */
async function addCurrentSections(
  results: readonly CitationResult[],
  documents: readonly CheckedDocument[],
  readsLeft: number,
  services: Services,
  scope: CallScope,
): Promise<CurrentSections['missed']> {
  const missed = new Map<string, CurrentSections['missed'][number]>();
  const until = within(scope, CURRENT_MS);
  let left = readsLeft;
  for (const document of documents) {
    const { currency, entry, text, version } = document;
    const cited = results.flatMap((result) =>
      result.outcome === 'found' && result.section?.document === document ? result.section : [],
    );
    if (!text || cited.length === 0) continue;
    const old = { currency, document: text, entry, version };
    const sections = cited.map(({ section }) => section);
    const later = laterDocuments(old, sections, services.catalog);
    const unread = later.filter((request) => !services.library.stored(request)).length;
    if (Date.now() >= until.deadlineAt) {
      for (const each of later) missed.set(each.entry.id, { name: each.entry.id, why: 'late' });
      continue;
    }
    const isAllowed = unread <= left;
    if (isAllowed) left -= unread;
    const current = await findCurrentSections(
      old,
      sections,
      services,
      isAllowed ? until : fromStore(scope),
    );
    for (const each of current.missed) missed.set(each.name, each);
    for (const section of cited) {
      const found = current.found.get(section.section.id);
      if (found) section.current = found;
    }
    await setImmediate();
  }
  return [...missed.values()];
}
