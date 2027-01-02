/**
 * @fileoverview `resolveReference()`: finds the catalog's entries for a parsed citation, and the lookups it needs from the catalog. Pure: what only a request can settle comes back as a need for the caller to fetch.
 * @module src/domain/reference/resolve
 */

import { BODIES } from '../bodies.js';
import type {
  BodyId,
  CatalogEntry,
  Erratum,
  Locator,
  ReferenceTarget,
  Resolution,
} from '../model.js';
import { nameKey } from '../text.js';
import { HAND_NAMES, type NameTarget, SHORT_FOR } from './names.js';
import { type ParsedCitation, parseReference, placeOnPage } from './parse.js';
import { editorDraftKey, urlBody, urlGuesses } from './urls.js';
import { compareVersions, ECMA_YEARLY, isoDate, lastDay } from './versions.js';

/**
 * What the resolver asks the catalog. Each method is a read by exact key from an index, in memory or on disk, and none waits for a request.
 *
 * One citation makes at most about 20 calls.
 */
export interface CatalogLookup {
  /** The entry whose `url` or `textUrl` has this `canonicalUrl()`, with the version when the address is of one. */
  address(url: string): { entry: CatalogEntry; version?: string } | undefined;
  /** By id, without regard to case. */
  entry(id: string): CatalogEntry | undefined;
  /** An RFC Editor report, by number. */
  erratum(id: string): Erratum | undefined;
  /** The members of `BCP14` or `SAML-2.0`, in order. Empty when there is no such group. */
  group(id: string): readonly CatalogEntry[];
  /** The highest RFC number in the index. Undefined before the index has been read. */
  highestRfc(): number | undefined;
  /** Whether the publisher lists the id as one it never gave out. */
  isNeverIssued(id: string): boolean;
  /** Every entry with this alias key. `aliasKeys()` gives an entry's keys. */
  named(key: string): readonly CatalogEntry[];
  /** Every entry of a series, without regard to case. */
  series(series: string): readonly CatalogEntry[];
  /** Publishers with a list that could hold the target and has never been read. Empty in the usual case. For a name that is any list but the Internet-Drafts'. */
  unread(target: ReferenceTarget): readonly BodyId[];
}

/** What only a request can settle. */
export type ReferenceNeed =
  /** No list has the document, and its publisher's own page can: try the ids in order with `SourceAdapter.detail()`, store what it finds, and resolve again. */
  | { kind: 'entry'; body: BodyId; ids: readonly string[] }
  /** The entry's version by this name, from `SourceAdapter.versions()`. Compare without regard to case; a commit can be cut short. */
  | { kind: 'version'; version: string }
  /** The entry's version in force at the end of this day, `YYYY-MM-DD`, from `versionAt()` or `versions()`. */
  | { kind: 'date'; date: string }
  /** The entry has one text, and `ParsedDocument.version` shows whether it is this one: `5.2.0` of SP 800-53 Rev. 5. */
  | { kind: 'text'; version: string };

/** What a caller has to fetch, or say, beside the resolution itself. */
export interface ResolutionNotes {
  /** An exact editor address, settled without consulting older publications. */
  editorDraft?: boolean;
  /** With `not_found` for an RFC: the highest number the index has. Numbers are assigned before they are published. */
  highestRfc?: number;
  /** With `not_found`: the version no entry has. `near` then holds the versions that exist. */
  missingVersion?: string;
  /** Set with every `version`, and on `not_found` when a publisher's page is still to be asked. */
  needs?: ReferenceNeed;
  /** Publishers whose lists have not been read. With `found` and `ambiguous`, one could hold another document of this name. */
  unread?: readonly BodyId[];
}

/**
 * A resolution with its notes. `version` is set only when the citation asks for something the catalog can't confirm by itself, and `needs` says how to settle it. An entry that is itself the version asked for comes without one.
 */
export type ResolvedReference = Resolution & ResolutionNotes;

type Miss = Extract<ResolvedReference, { near: unknown }>;

const found = (entries: CatalogEntry[], notes: ResolutionNotes = {}): ResolvedReference => ({
  outcome: 'found',
  entries,
  alsoNamed: [],
  ...((notes.needs?.kind === 'version' || notes.needs?.kind === 'text') && {
    version: notes.needs.version,
  }),
  ...(notes.needs?.kind === 'date' && { version: notes.needs.date }),
  ...notes,
});

const missing = (near: readonly CatalogEntry[], notes: ResolutionNotes = {}): Miss => ({
  outcome: 'not_found',
  near: [...near],
  ...notes,
});

/** The publisher whose list can hold a target. Undefined for a name, which any can, and for an address on a host that is no publisher's. */
export function targetBody(target: ReferenceTarget): BodyId | undefined {
  switch (target.kind) {
    case 'erratum':
      return 'ietf';
    case 'id':
    case 'series':
      return target.body;
    case 'group':
      if (/^(?:BCP|STD|FYI)\d/.test(target.id)) return 'ietf';
      return (['SAML', 'JSONSCHEMA', 'MCP', 'OCI'] as const)
        .map((prefix) => (target.id.startsWith(prefix) ? GROUP_BODIES[prefix] : undefined))
        .find((body) => body !== undefined);
    case 'url':
      return urlBody(target.url);
    case 'name':
    case 'uncovered':
      return undefined;
    default:
      return target satisfies never;
  }
}

const GROUP_BODIES = {
  SAML: 'oasis',
  JSONSCHEMA: 'json-schema',
  MCP: 'mcp',
  OCI: 'oci',
} as const satisfies Record<string, BodyId>;

const isOwnVersion = (entry: CatalogEntry, version: string) =>
  entry.version?.toLowerCase() === version ||
  entry.id.toLowerCase() === `${entry.series?.toLowerCase()}-${version}`;

/** How the versions of an entry are told apart, when it has more than one. */
function versionStyle(entry: CatalogEntry): 'named' | 'revision' | 'commit' | undefined {
  switch (entry.body) {
    case 'ietf':
      return entry.id.startsWith('draft-') ? 'revision' : undefined;
    case 'w3c':
    case 'openid':
    case 'oasis':
    case 'opentelemetry':
      return 'named';
    case 'whatwg':
    case 'mcp':
      return 'commit';
    case 'ecma':
    case 'graphql':
    case 'cloudevents':
    case 'oci':
      return entry.currency.isDraft || entry.version === undefined ? 'commit' : undefined;
    case 'openapi':
    case 'json-schema':
    case 'nist':
    case 'commonmark':
      return undefined;
    default:
      return entry.body satisfies never;
  }
}

/** An MCP, CloudEvents, or OCI entry is dated by its first day, and every other one by its latest version. */
const datedByFirst = ({ body }: CatalogEntry) =>
  body === 'mcp' || body === 'cloudevents' || body === 'oci';

/** `draft-bhutton-json-schema-00`, a printing that a corrected one replaced within its release. */
const PRINTING = /^draft-.+-\d\d$/;

/** One entry at a version. Undefined when it can't have such a version. */
function atVersion(entry: CatalogEntry, version: string): ResolvedReference | undefined {
  if (isOwnVersion(entry, version)) return found([entry]);
  const style = versionStyle(entry);

  // `@2026-07` of a WHATWG standard is the Review Draft of that month, and a full date is the text of that day.
  const isReviewDraft = entry.body === 'whatwg' && /^\d{4}-\d{2}$/.test(version);
  const printedDate = isReviewDraft ? undefined : isoDate(version);
  if (printedDate !== undefined) {
    const date = lastDay(printedDate);
    const isAfter = entry.published === undefined || entry.published <= date;
    if (style === undefined) return isAfter ? found([entry]) : undefined;
    if (datedByFirst(entry))
      return isAfter ? found([entry], { needs: { kind: 'date', date } }) : undefined;
    return entry.published !== undefined && isAfter
      ? found([entry])
      : found([entry], { needs: { kind: 'date', date } });
  }

  const byName = () => found([entry], { needs: { kind: 'version', version } });
  if (isReviewDraft) return byName();
  if (style === 'commit' && /^[0-9a-f]{7,40}$/.test(version)) {
    return entry.version?.startsWith(version) ? found([entry]) : byName();
  }
  if (style === 'revision' && /^\d{1,2}$/.test(version)) {
    return Number(version) > Number(entry.version) ? undefined : byName();
  }
  const isStage =
    (entry.body === 'oasis' && /^[a-z]+\d*$/.test(version)) ||
    (entry.body === 'openid' && /^(?:final|id\d+|errata\d+|\d{2})$/.test(version));
  if (isStage) return byName();
  if (entry.body === 'opentelemetry' && /^\d+(?:\.\d+)+$/.test(version)) return byName();
  // A printing by its file name. The one in force is the entry itself, which has that name as an alias.
  if (entry.body === 'json-schema' && PRINTING.test(version)) {
    return entry.aliases.some((alias) => alias.toLowerCase() === version)
      ? found([entry])
      : byName();
  }
  // The revision is the first number, and the text shows the rest.
  if (entry.body === 'nist' && /^\d+\./.test(version) && entry.version === version.split('.')[0]) {
    return found([entry], { needs: { kind: 'text', version } });
  }
  return undefined;
}

const newestFirst = (a: CatalogEntry, b: CatalogEntry) =>
  -(
    compareVersions(a.version ?? '', b.version ?? '') ??
    (a.published ?? '').localeCompare(b.published ?? '', 'en')
  );

/** The member of a series that a version, an edition, or a date means. `usual` is the one that no version means. */
function versionInSeries(
  members: readonly CatalogEntry[],
  version: string,
  usual: CatalogEntry | undefined,
): ResolvedReference | undefined {
  const own = members.filter((entry) => isOwnVersion(entry, version));
  // `SOAP 1.2` has four parts, and the usual one is the first of them.
  const finished =
    own.find(({ id, seriesDefault }) => seriesDefault || id === usual?.id) ??
    own.find((entry) => !entry.currency.isDraft) ??
    own[0];
  if (finished) return found([finished]);

  const published = members.filter((entry) => !entry.currency.isDraft);
  // `/TR/WCAG2/` means the newest WCAG 2 Recommendation, never WCAG 3.0.
  if (version === '2' && members.some((entry) => entry.series === 'wcag')) {
    const newest = published
      .filter(
        (entry) => entry.currency.status === 'Recommendation' && entry.version?.startsWith('2.'),
      )
      .toSorted(newestFirst)[0];
    if (newest) return found([newest]);
  }
  // A patch only corrects its minor version, and both publishers call `3.1` the newest patch of it.
  if (/^\d+\.\d+$/.test(version)) {
    const patch = published
      .filter((entry) => entry.body === 'openapi' || entry.body === 'oci')
      .filter((entry) => entry.version?.startsWith(`${version}.`))
      .toSorted(newestFirst)[0];
    if (patch) return found([patch]);
  }

  // A year is the name of an Ecma edition and not a date, and the one after the latest of a yearly standard is still a draft.
  if (usual?.body === 'ecma' && /^\d{4}$/.test(version)) {
    const latest = usual.published?.slice(0, 4);
    if (!ECMA_YEARLY.has(usual.series ?? '') || latest === undefined) return undefined;
    const draft = members.find((entry) => entry.currency.isDraft);
    return draft && Number(version) === Number(latest) + 1 ? found([draft]) : undefined;
  }

  const at = usual && atVersion(usual, version);
  if (at) return at;
  for (const entry of members) {
    // `5.2.0` of a revision that isn't the usual one.
    const whole = entry.body === 'nist' ? atVersion(entry, version) : undefined;
    if (whole?.needs?.kind === 'text') return whole;
  }
  const date = isoDate(version);
  if (date === undefined) return undefined;
  const inForce = published
    .filter((entry) => entry.published !== undefined && entry.published <= lastDay(date))
    .toSorted(newestFirst)[0];
  return inForce && (atVersion(inForce, version) ?? found([inForce]));
}

/** The versions of a series to offer in place of one that doesn't exist: those that begin the same way first, then the newest. */
function nearVersions(members: readonly CatalogEntry[], version: string): CatalogEntry[] {
  const isClose = (entry: CatalogEntry) =>
    Number(entry.version?.startsWith(version) === true || version.startsWith(`${entry.version}.`));
  return members.toSorted((a, b) => isClose(b) - isClose(a) || newestFirst(a, b));
}

/** The ids a NIST revision can have: `r4` after most numbers, and `-4` in the series whose other revisions are written so. */
function nistIds(series: string, members: readonly CatalogEntry[], version?: string): string[] {
  const revision = version === undefined ? undefined : /^\d+/.exec(version)?.[0];
  if (version === undefined) return [series];
  if (revision === undefined) return [];
  if (series.startsWith('FIPS')) return [`${series}-${revision}`];
  const ids = [`${series}r${revision}`, `${series}-${revision}`];
  const isDashed = members.some(({ id }) => /^-\d/.test(id.slice(series.length)));
  return isDashed ? ids.reverse() : ids;
}

/** OASIS lists the corrections to a standard under the standard's own title: `CSAF-2.0-ERRATA01`. */
const isCorrections = ({ id }: CatalogEntry) => /-ERRATA(?=-|\d|$)/.test(id);

/** An approval of OASIS's whose text can't be read is in no series: DocBook 4.1, beside 4.5 to 5.2. */
const isLinkOnly = ({ body, series, textUrl }: CatalogEntry) =>
  body === 'oasis' && series === undefined && textUrl === undefined;

const isStandard = ({ currency }: CatalogEntry) => currency.status.startsWith('OASIS Standard');

/** Whether an entry is an earlier version of another one that has the same name in a series of its own. As within a series, a standard gives way to none that isn't one. */
const givesWayTo = (entry: CatalogEntry, later: CatalogEntry) =>
  entry.currency.newerInSeries.some(({ document }) => document === later.id) &&
  (isStandard(later) || !isStandard(entry));

/** Drops what is not in force where something else of the same name is, a list of corrections beside its standard, an approval without a text beside a series, and an earlier version beside a later one, and keeps one entry of each series. */
function settle(
  named: readonly CatalogEntry[],
  catalog: CatalogLookup,
): { entries: CatalogEntry[]; alsoNamed: string[] } {
  const all = new Map(named.map((entry) => [entry.id, entry]));
  for (const entry of named) {
    if (entry.currency.isCurrent !== false) continue;
    const successor = sameTitleSuccessor(entry, catalog);
    if (successor) {
      all.set(successor.id, successor);
    }
  }
  const replaced = new Set(
    [...all.values()]
      .filter((entry) => entry.currency.isCurrent === false && sameTitleSuccessor(entry, catalog))
      .map(({ id }) => id),
  );
  const isAnyCurrent = [...all.values()].some(({ currency }) => currency.isCurrent);
  const hasStandard = [...all.values()].some((entry) => !isCorrections(entry));
  const hasSeries = [...all.values()].some(({ series }) => series !== undefined);
  const kept: CatalogEntry[] = [];
  const alsoNamed: string[] = [];
  for (const entry of all.values()) {
    const isAside =
      replaced.has(entry.id) ||
      (isAnyCurrent && entry.currency.isCurrent === false) ||
      (hasStandard && isCorrections(entry)) ||
      (hasSeries && isLinkOnly(entry));
    if (isAside) alsoNamed.push(entry.id);
    else kept.push(entry);
  }

  const bySeries = Map.groupBy(kept, ({ id, series }) => series ?? id);
  const usual = [...bySeries.values()].flatMap((members) => {
    // A series can hold documents of other names, as W3C's `css` has CSS 2.1 beside the yearly snapshots, so its default answers only when it has this name too.
    const one =
      members.find(({ seriesDefault }) => seriesDefault) ??
      members.toSorted(
        (a, b) =>
          Number(a.currency.isDraft ?? false) - Number(b.currency.isDraft ?? false) ||
          newestFirst(a, b),
      )[0];
    return one ? [one] : [];
  });
  const entries = usual.filter((entry) => !usual.some((other) => givesWayTo(entry, other)));
  const older = usual.filter((entry) => !entries.includes(entry));
  return { entries, alsoNamed: [...alsoNamed, ...older.map(({ id }) => id)] };
}

/** The last document in an entry's chain of replacements that kept its title: RFC 9846 for RFC 8446. Another publisher's has the same name already, and `W3C Encoding` doesn't mean it. */
function sameTitleSuccessor(entry: CatalogEntry, catalog: CatalogLookup): CatalogEntry | undefined {
  const title = nameKey(entry.title);
  const chain = new Set(
    entry.currency.supersededBy.flatMap(({ via = [], document }) => [
      ...via,
      ...(document === undefined ? [] : [document]),
    ]),
  );
  return [...chain]
    .map((id) => catalog.entry(id))
    .findLast((later) => later?.body === entry.body && nameKey(later.title) === title);
}

function resolveId(
  { body, id, version }: Extract<ReferenceTarget, { kind: 'id' }>,
  catalog: CatalogLookup,
): ResolvedReference {
  // The two digits at the end can belong to a draft's name.
  const whole =
    version !== undefined && id.startsWith('draft-')
      ? catalog.entry(`${id}-${version}`)
      : undefined;
  if (whole) return found([whole]);
  const entry = catalog.entry(id);
  if (entry) {
    if (version === undefined) return found([entry]);
    return atVersion(entry, version.toLowerCase()) ?? missing([entry], { missingVersion: version });
  }
  if (catalog.isNeverIssued(id)) return { outcome: 'never_issued', near: [] };
  const number = /^RFC(\d+)$/.exec(id)?.[1];
  const highestRfc = number === undefined ? undefined : catalog.highestRfc();
  return missing([], {
    ...(highestRfc !== undefined && { highestRfc }),
    ...(body === 'nist' && { needs: { kind: 'entry', body, ids: [id] } }),
  });
}

/** Every part of a NIST number that has a version: Rev. 1 of SP 800-60 is of both volumes. */
function versionOfParts(
  parts: readonly CatalogEntry[],
  version: string,
  catalog: CatalogLookup,
): ResolvedReference | undefined {
  const each = parts.flatMap(
    (part) => versionInSeries(catalog.series(part.series ?? ''), version, part) ?? [],
  );
  const whole = each.flatMap((part) =>
    part.outcome === 'found' && part.needs === undefined ? part.entries : [],
  );
  return whole.length > 0 ? found(whole) : each[0];
}

function resolveSeries(
  { body, series, version }: Extract<ReferenceTarget, { kind: 'series' }>,
  catalog: CatalogLookup,
): ResolvedReference {
  const members = catalog.series(series);
  // A NIST number published only in parts is a group of them, whatever draft there is of the whole.
  const parts = members.some(({ currency }) => !currency.isDraft) ? [] : catalog.group(series);
  const usual = members.find(({ seriesDefault }) => seriesDefault);
  if (version === undefined) {
    if (parts.length > 0) return found([...parts]);
    // NIST's list has a usual member for every number it names, so the members of any other were all withdrawn.
    const [last] = body === 'nist' ? members.toSorted(newestFirst) : [];
    const one = usual ?? last;
    if (one) return found([one]);
  } else {
    const wanted = version.toLowerCase();
    const at = versionInSeries(members, wanted, usual) ?? versionOfParts(parts, wanted, catalog);
    if (at) return at;
  }
  const ids = body === 'nist' && parts.length === 0 ? nistIds(series, members, version) : [];
  return missing(version === undefined ? [] : nearVersions([...members, ...parts], version), {
    ...(version !== undefined && members.length + parts.length > 0 && { missingVersion: version }),
    ...(ids.length > 0 && { needs: { kind: 'entry', body, ids } }),
  });
}

function resolveGroup(id: string, catalog: CatalogLookup): ResolvedReference {
  const members = catalog.group(id);
  if (members.length > 0) return found([...members]);
  // The two documents of JSON Schema, for the current release or for one that has no group.
  const release = /^JSONSCHEMA(?:-(.+))?$/.exec(id);
  const parts = release
    ? ['JSONSCHEMA-CORE', 'JSONSCHEMA-VALIDATION'].flatMap((series) => {
        const target = { kind: 'series', body: 'json-schema', series } as const;
        const part = resolveSeries(
          release[1] === undefined ? target : { ...target, version: release[1] },
          catalog,
        );
        return part.outcome === 'found' ? part.entries : [];
      })
    : [];
  return parts.length > 0 ? found(parts) : missing([]);
}

const byNistCandidate = (a: CatalogEntry, b: CatalogEntry) =>
  Number(a.currency.isDraft ?? false) - Number(b.currency.isDraft ?? false) ||
  Number(a.id.endsWith('-sup')) - Number(b.id.endsWith('-sup')) ||
  newestFirst(a, b) ||
  a.id.localeCompare(b.id, 'en');

function resolveUrl(
  target: Extract<ReferenceTarget, { kind: 'url' }>,
  catalog: CatalogLookup,
): ResolvedReference {
  const held = catalog.address(target.url);
  if (held) {
    const version = target.version ?? held.version;
    if (version === undefined) return found([held.entry]);
    return (
      atVersion(held.entry, version.toLowerCase()) ??
      missing([held.entry], { missingVersion: version })
    );
  }
  const draft = catalog.group(editorDraftKey(target.url));
  const near: CatalogEntry[] = [];
  for (const { target: guess, isSame } of urlGuesses(target)) {
    // An editor link can itself be a dated publication or a series shortlink.
    if (draft.length > 0 && !isSame) continue;
    // Offer every catalog publication of a NIST number without emitting `needs` for an unknown legacy qualifier.
    if (!isSame && guess.kind === 'series' && guess.body === 'nist') {
      const group = catalog.group(guess.series);
      const candidates = uniqueEntries([
        ...catalog.series(guess.series),
        ...group,
        ...group.flatMap(({ series }) => (series ? catalog.series(series) : [])),
        ...catalog.series(`${guess.series}-sup`),
      ]).toSorted(byNistCandidate);
      near.push(...candidates);
      continue;
    }
    const isPlain =
      target.version === undefined ||
      !('version' in guess || 'body' in guess || guess.kind === 'url');
    const result = resolveTarget(
      isPlain ? guess : ({ ...guess, version: target.version } as ReferenceTarget),
      catalog,
    );
    if (result.outcome === 'found') {
      if (isSame) return result;
      near.push(...result.entries);
    } else if (result.outcome === 'not_found') near.push(...result.near);
  }
  return draft.length > 0 ? missing(draft, { editorDraft: true }) : missing(uniqueEntries(near));
}

const uniqueEntries = (entries: readonly CatalogEntry[]) => [
  ...new Map(entries.map((entry) => [entry.id, entry])).values(),
];

/** Publishers people put beside a name, as in `W3C Trace Context` and `Fetch (WHATWG)`. */
const PUBLISHER_WORDS: ReadonlyMap<string, BodyId> = new Map<string, BodyId>([
  ['ietf', 'ietf'],
  ['w3c', 'w3c'],
  ['whatwg', 'whatwg'],
  ['ecma', 'ecma'],
  ['nist', 'nist'],
  ['oasis', 'oasis'],
]);

const NUMBERED_NAME = /^(.+) v?(\d{1,2}(?:\.\d+)*)$/;

/** The lists a hand-written name can need, including publisher-qualified names and protocol editions. */
export function handTargets(key: string): readonly NameTarget[] | undefined {
  const exact = HAND_NAMES.get(key);
  if (exact) return exact;
  const words = key.split(' ');
  const first = PUBLISHER_WORDS.get(words[0] ?? '');
  const body = first ?? PUBLISHER_WORDS.get(words.at(-1) ?? '');
  const plain = body ? (first ? words.slice(1) : words.slice(0, -1)).join(' ') : key;
  const qualified = body && HAND_NAMES.get(plain)?.filter((target) => targetBody(target) === body);
  if (qualified?.length) return qualified;
  const base = NUMBERED_NAME.exec(plain)?.[1];
  const targets = base && (!body || body === 'ietf') ? HAND_NAMES.get(base) : undefined;
  return targets?.every((t) =>
    t.kind === 'group' ? t.id.startsWith('STD') : t.kind === 'id' && t.id.startsWith('RFC'),
  )
    ? targets
    : undefined;
}

/** An Internet-Draft that is no longer in force: Expired, Replaced, Withdrawn, or published as an RFC (where `isDraft` is false). */
const isDeadDraft = ({ body, currency, id }: CatalogEntry) =>
  body === 'ietf' && id.startsWith('draft-') && currency.isCurrent === false;

interface NameLookup {
  /** Publisher when narrowed by a leading or trailing publisher word (`W3C Encoding`, `IETF SNMP`). */
  body?: BodyId;
  /** Out-of-force Internet-Drafts matching this name, kept aside as fallback candidates when `entries` is empty. */
  deadDrafts: CatalogEntry[];
  /** Live or non-dead-draft entries that can answer this name. */
  entries: CatalogEntry[];
  /** Set when `entries` came from `HAND_NAMES`. */
  hand?: { key: string; targets: readonly NameTarget[] };
}

/** Every entry with exactly this key, by hand or in the catalog. The hand-written names say which document people mean, so they go first. Out-of-force Internet-Drafts from catalog aliases are kept aside so they never answer as live matches or block fallbacks. */
function entriesNamed(key: string, catalog: CatalogLookup): NameLookup {
  const targets = HAND_NAMES.get(key);
  if (targets) {
    const entries = uniqueEntries(
      targets.flatMap((target) => {
        const result = resolveTarget(target, catalog);
        return result.outcome === 'found' ? result.entries : [];
      }),
    );
    return { entries, deadDrafts: [], ...(entries.length > 0 && { hand: { key, targets } }) };
  }
  const entries: CatalogEntry[] = [];
  const deadDrafts: CatalogEntry[] = [];
  for (const entry of catalog.named(key)) {
    if (isDeadDraft(entry)) deadDrafts.push(entry);
    else entries.push(entry);
  }
  return { entries, deadDrafts };
}

/** The key with its last word in the other number: `json web token` for `json web tokens`. Undefined for a short word, since `HTTPS` is no plural. */
function otherNumber(key: string): string | undefined {
  if (/\p{L}{4}[^\P{L}s]s$/u.test(key)) return key.slice(0, -1);
  return /\p{L}{4}[^\P{L}s]$/u.test(key) ? `${key}s` : undefined;
}

/** Every entry a key names, as it is written, with its publisher beside it, or in the other number. */
function lookUpName(key: string, catalog: CatalogLookup): NameLookup {
  const exact = entriesNamed(key, catalog);
  if (exact.entries.length > 0) return exact;
  const deadDrafts = [...exact.deadDrafts];

  const words = key.split(' ');
  const [first = '', ...others] = words;
  const full = SHORT_FOR.get(first);
  if (full !== undefined) {
    const expanded = lookUpName([full, ...others].join(' '), catalog);
    if (expanded.entries.length > 0) return expanded;
    deadDrafts.push(...expanded.deadDrafts);
    return { entries: [], deadDrafts: uniqueEntries(deadDrafts) };
  }

  for (const [word, rest] of [
    [words[0], words.slice(1)],
    [words.at(-1), words.slice(0, -1)],
  ] as const) {
    const body = PUBLISHER_WORDS.get(word ?? '');
    if (body === undefined || rest.length === 0) continue;
    const sub = entriesNamed(rest.join(' '), catalog);
    const own = sub.entries.filter((entry) => entry.body === body);
    if (own.length > 0) {
      return { entries: own, deadDrafts: [], body, ...(sub.hand && { hand: sub.hand }) };
    }
    deadDrafts.push(...sub.deadDrafts.filter((entry) => entry.body === body));
  }

  const other = otherNumber(key);
  if (other !== undefined) {
    const sub = entriesNamed(other, catalog);
    if (sub.entries.length > 0) return sub;
    deadDrafts.push(...sub.deadDrafts);
  }
  return { entries: [], deadDrafts: uniqueEntries(deadDrafts) };
}

/** Candidates for a name carried only by out-of-force Internet-Drafts: deduplicated catalog entries at the end of their `superseded_by` chains first, then the drafts themselves. */
function deadDraftCandidates(key: string, catalog: CatalogLookup): CatalogEntry[] {
  if (!/[\p{L}\p{N}]/u.test(key)) return [];
  const { deadDrafts } = lookUpName(key, catalog);
  if (deadDrafts.length === 0) return [];
  const ordered = deadDrafts.toSorted(
    (a, b) =>
      Number(a.currency.status !== 'RFC') - Number(b.currency.status !== 'RFC') ||
      (b.published ?? '').localeCompare(a.published ?? '', 'en') ||
      a.id.localeCompare(b.id, 'en'),
  );
  const successors = uniqueEntries(
    ordered.flatMap((entry) =>
      entry.currency.supersededBy.flatMap(({ document }) =>
        document === undefined ? [] : (catalog.entry(document) ?? []),
      ),
    ),
  ).toSorted(
    (a, b) =>
      Number(a.currency.isCurrent === false) - Number(b.currency.isCurrent === false) ||
      Number(a.currency.isDraft === true) - Number(b.currency.isDraft === true) ||
      (b.published ?? '').localeCompare(a.published ?? '', 'en') ||
      a.id.localeCompare(b.id, 'en'),
  );
  return uniqueEntries([...successors, ...ordered]);
}

const isSetAside = ({ currency }: CatalogEntry) => currency.isCurrent === false;

function resolveName(
  { key, version }: Extract<ReferenceTarget, { kind: 'name' }>,
  catalog: CatalogLookup,
): ResolvedReference | undefined {
  if (!/[\p{L}\p{N}]/u.test(key)) return undefined;
  const { body, entries: named, hand } = lookUpName(key, catalog);
  if (named.length === 0) return undefined;

  // A name for a group is found with all of its members.
  if (hand?.targets.length === 1 && hand.targets[0]?.kind === 'group' && version === undefined) {
    return found(named);
  }
  const { entries, alsoNamed } = settle(named, catalog);
  // `OpenDocument 1.2` is one document, whatever parts of it have the same title. Another publisher's is no part.
  const isOfOne = entries.every(({ body }) => body === entries[0]?.body);
  const exact = isOfOne ? entries.filter(({ id }) => nameKey(id) === key) : [];
  const [only] = exact.length === 1 ? exact : entries;
  if (!only) return undefined;
  if (version === undefined) {
    if (entries.length > 1 && exact.length !== 1) {
      return { outcome: 'ambiguous', candidates: entries };
    }
    // What a hand-written name leaves aside is said, as for any other name, excluding out-of-force Internet-Drafts.
    const retired = hand
      ? catalog
          .named(hand.key)
          .filter(
            (entry) =>
              isSetAside(entry) &&
              !isDeadDraft(entry) &&
              (body === undefined || entry.body === body),
          )
      : [];
    const aside = new Set([...alsoNamed, ...retired.map(({ id }) => id)]);
    aside.delete(only.id);
    return { ...found([only]), alsoNamed: [...aside] } as ResolvedReference;
  }

  const wanted = version.toLowerCase();
  // `UDDI 2.0` is what its title calls v2.
  const isWanted = (entry: CatalogEntry) =>
    isOwnVersion(entry, wanted) || compareVersions(entry.version ?? '', wanted) === 0;
  const own = named.filter(isWanted);
  if (own.length === 1) return found(own);
  // `ODF 1.3` is in four parts, each in a series of its own.
  const inSeriesOf = (some: readonly CatalogEntry[]) =>
    uniqueEntries(
      some.flatMap(({ series }) =>
        series === undefined ? [] : catalog.series(series).filter(isWanted),
      ),
    );
  if (entries.length > 1) {
    const parts = uniqueEntries([...own, ...inSeriesOf(entries)]);
    if (parts.length === 1) return found(parts);
    if (parts.length > 1) return { outcome: 'ambiguous', candidates: parts };
    // Protocol versions are part of the hand-written name. The RFCs themselves carry no version.
    if (hand && entries.every((entry) => entry.id.startsWith('RFC')) && !isoDate(version)) {
      return missing(entries, { missingVersion: version });
    }
    return entries.every((entry) => entry.version !== undefined)
      ? missing(entries, { missingVersion: version })
      : { outcome: 'ambiguous', candidates: entries };
  }
  const members = only.series === undefined ? [only] : catalog.series(only.series);
  const at = versionInSeries(members, wanted, only);
  if (at) return at;
  const elsewhere = inSeriesOf(named);
  if (elsewhere.length > 1) return { outcome: 'ambiguous', candidates: elsewhere };
  return elsewhere.length === 1
    ? found(elsewhere)
    : missing(nearVersions(members, wanted), { missingVersion: version });
}

/** `ARIA 1.2`, `OIDC Core 1.0`: a name that no document has whole, with a version after it. */
function resolveNumberedName(
  { key, version }: Extract<ReferenceTarget, { kind: 'name' }>,
  catalog: CatalogLookup,
): ResolvedReference | undefined {
  const [, name, number] = NUMBERED_NAME.exec(key) ?? [];
  if (version !== undefined || name === undefined || number === undefined) return undefined;
  return resolveName({ kind: 'name', key: name, version: number }, catalog);
}

/** Entries whose name is the beginning of this one. */
function nearNames(key: string, catalog: CatalogLookup): CatalogEntry[] {
  const words = key.split(' ');
  for (let count = words.length - 1; count >= words.length / 2 && count > 0; count--) {
    const { entries } = lookUpName(words.slice(0, count).join(' '), catalog);
    if (entries.length > 0) return settle(entries, catalog).entries.slice(0, 10);
  }
  return [];
}

/**
 * Whether the words around an identifier only describe its document: they are the date it was published, or hold the whole title and no number but that date. That is a bibliography's entry.
 *
 * @param own The identifier, when it is a name without a number: those words are among the others. A title that is no more than this name, such as "CloudEvents", says nothing of the rest.
 */
function isDescription(words: string, entry: CatalogEntry, own: string | undefined): boolean {
  const { published = '' } = entry;
  if (words === '' || words === own) return true;
  const date = isoDate(words);
  if (date !== undefined && published !== '') {
    return published.startsWith(date) || date.startsWith(published);
  }
  const key = nameKey(entry.title);
  if (key === own) return false;
  const around = ` ${words} `;
  // Of a title that names another document, `words` has only the rest.
  const name = [key, namedInTitle(entry)?.words]
    .map((each) => ` ${each} `)
    .find((each) => around.includes(each));
  if (name === undefined) return false;
  const dates = new Set(published.split('-').flatMap((part) => [part, String(Number(part))]));
  return around
    .replace(name, ' ')
    .split(' ')
    .every((word) => !/\d/.test(word) || dates.has(word));
}

/** What a title says when it names another document: "Ambiguity of Uppercase vs Lowercase in RFC 2119 Key Words". Undefined when it names none. */
function namedInTitle({ title }: CatalogEntry): { others: Set<string>; words: string } | undefined {
  const { mentions = [], unmentioned = '' } = /\d/.test(title) ? (parseReference(title) ?? {}) : {};
  if (mentions.length === 0 || unmentioned === '') return undefined;
  return {
    others: new Set(mentions.map(({ target }) => JSON.stringify(target))),
    words: unmentioned,
  };
}

/** Words that introduce or join an RFC erratum citation (RFC 7322 §4.8.6.5 and prepositions), valid only alongside a single report id. */
const ERRATUM_WORDS: ReadonlySet<string> = new Set(['rfc errata', 'rfc erratum', 'of', 'for']);

/** An unmatched text by the identifiers in it: one document when they agree and the rest describes it, and candidates otherwise. An identifier that is part of the document's own title counts for nothing beside that title. */
function resolveMentions(
  { mentions = [], unmentioned = '' }: ParsedCitation,
  catalog: CatalogLookup,
): (ResolvedReference & { mentioned?: Locator }) | undefined {
  // Reports are separate citations even when they name the same RFC.
  const reports = new Set(
    mentions.flatMap(({ target }) => (target.kind === 'erratum' ? [target.id] : [])),
  );
  if (reports.size > 1) return missing([]);
  const results = mentions.map(({ target, locator }) => ({
    locator,
    target,
    result: resolveTarget(target, catalog),
  }));
  const known = results.flatMap(({ result, locator, target }) =>
    result.outcome === 'found' ? [{ result, locator, target, entries: result.entries }] : [],
  );
  const [first] = known;
  if (!first) return mentions.length === 1 ? results[0]?.result : undefined;
  const all = uniqueEntries(known.flatMap(({ entries }) => entries));
  const around = ` ${unmentioned} `;
  const shared = all.filter((entry) => {
    const title = namedInTitle(entry);
    const others = title && around.includes(` ${title.words} `) ? title.others : undefined;
    return known.every(
      ({ entries, target }) =>
        entries.some(({ id }) => id === entry.id) || others?.has(JSON.stringify(target)),
    );
  });
  const [only] = shared;
  const isErratumNote = reports.size === 1 && ERRATUM_WORDS.has(unmentioned);
  if (
    only &&
    shared.length === 1 &&
    known.length === mentions.length &&
    (isErratumNote || isDescription(unmentioned, only, mentions[0]?.name))
  ) {
    const exact =
      known.find(({ result }) => result.erratum !== undefined) ??
      known.find(({ result }) => result.version !== undefined) ??
      first;
    const mentioned = known.find(({ locator }) => locator)?.locator;
    return {
      ...exact.result,
      entries: [only],
      ...(mentioned && { mentioned }),
    };
  }
  return all.length > 1 ? { outcome: 'ambiguous', candidates: all } : missing(all);
}

/** Any target but a name, which needs the words around it. */
function resolveTarget(target: ReferenceTarget, catalog: CatalogLookup): ResolvedReference {
  switch (target.kind) {
    case 'erratum': {
      const erratum = catalog.erratum(target.id);
      if (!erratum) return missing([]);
      const entry = catalog.entry(erratum.entryId);
      if (!entry) return { outcome: 'unavailable', body: 'IETF', near: [] };
      const [value, ...alternatives] = erratum.sections;
      const locator: Locator | undefined =
        value === undefined
          ? undefined
          : { kind: 'number', value, ...(alternatives.length > 0 && { alternatives }) };
      return {
        outcome: 'found',
        entries: [entry],
        alsoNamed: [],
        erratum,
        ...(locator && { locator }),
      };
    }
    case 'id':
      return resolveId(target, catalog);
    case 'series':
      return resolveSeries(target, catalog);
    case 'group':
      return resolveGroup(target.id, catalog);
    case 'url':
      return resolveUrl(target, catalog);
    case 'name':
      return resolveName(target, catalog) ?? missing(deadDraftCandidates(target.key, catalog));
    case 'uncovered':
      return { outcome: 'not_covered', body: target.body, near: [] };
    default:
      return target satisfies never;
  }
}

/** What the catalog holds for a citation. A close name, an older version, or a neighbouring number is offered as a candidate and never given as the answer. */
export function resolveReference(
  citation: ParsedCitation,
  catalog: CatalogLookup,
): ResolvedReference {
  const { target, whole, written = '' } = citation;
  let { locator } = citation;
  let result: ResolvedReference;
  // An id copied from an earlier answer means that entry. None is a plain word, so a plain word is always a name.
  const exact = /[^\p{L}]/u.test(written) ? catalog.entry(written) : undefined;
  const titled =
    whole !== undefined && catalog.named(whole).length > 0
      ? resolveName({ kind: 'name', key: whole }, catalog)
      : undefined;
  if (exact?.id === written) result = found([exact]);
  else if (titled) {
    result = titled;
    locator = undefined;
  } else if (target.kind === 'name') {
    const named = resolveName(target, catalog) ?? resolveNumberedName(target, catalog);
    // `MCP DPoP` is a document, so the word is no page of another one.
    if (named) result = named;
    else if (citation.page !== undefined) {
      result = resolveSeries({ kind: 'series', body: 'mcp', series: 'MCP' }, catalog);
      locator = placeOnPage(citation.page, locator);
    } else {
      const dead = () => {
        const direct = deadDraftCandidates(target.key, catalog);
        return direct.length > 0
          ? direct
          : whole !== undefined
            ? deadDraftCandidates(whole, catalog)
            : [];
      };
      const mentions = resolveMentions(citation, catalog);
      if (mentions) {
        const { mentioned, ...byMentions } = mentions;
        result =
          byMentions.outcome === 'not_found'
            ? { ...byMentions, near: uniqueEntries([...dead(), ...byMentions.near]) }
            : byMentions;
        locator ??= mentioned;
      } else {
        const candidates = dead();
        result = missing(candidates.length > 0 ? candidates : nearNames(target.key, catalog));
      }
    }
  } else {
    result = resolveTarget(target, catalog);
    // OASIS has no parts of `SAML 1.1`, as it has of 2.0, but a document of that name.
    const isExact =
      target.kind === 'group' || (target.kind === 'series' && target.version !== undefined);
    if (result.outcome === 'not_found' && isExact && written !== '') {
      result = resolveName({ kind: 'name', key: nameKey(written) }, catalog) ?? result;
    }
  }

  const isNamed =
    target.kind === 'name' && (result.outcome === 'found' || result.outcome === 'ambiguous');
  if (result.outcome === 'not_found' || isNamed) {
    const unread = catalog.unread(target);
    const [body] = unread;
    if (body !== undefined) {
      result =
        result.outcome === 'not_found'
          ? { outcome: 'unavailable', body: BODIES[body].name, near: result.near, unread }
          : { ...result, unread };
    }
  }
  return result.outcome === 'found' && locator ? { ...result, locator } : result;
}
