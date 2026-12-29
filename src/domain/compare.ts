/**
 * @fileoverview Pairs the sections of two versions of a standard, and finds the requirement sentences that only one of them has. Sections pair by what the publisher gave them, never by how alike their text is.
 * @module src/domain/compare
 */

import type { BodyId, CatalogEntry, ParsedDocument, ParsedSection, Statement } from './model.js';
import { normaliseText } from './text.js';

/** What two paired sections have in common, in the order the rules run. */
export type PairingRule = 'publisher' | 'identifier' | 'anchor' | 'heading' | 'heading_path';

/** A document to compare, with the parts of its entry that say whether its anchors can be trusted. */
export interface ComparedDocument {
  document: ParsedDocument;
  entry: Pick<CatalogEntry, 'body' | 'id' | 'series'>;
}

/** A section, and the document it is in. */
export interface PlacedSection {
  document: ParsedDocument;
  section: ParsedSection;
}

/**
 * One section of either side. `unpaired`: its heading is on the other side too, and nothing tells which section it became, so it is neither added nor removed.
 */
export type SectionRow =
  | { change: 'paired'; matchedBy: PairingRule; new: PlacedSection; old: PlacedSection }
  | { change: 'removed' | 'unpaired'; new?: never; old: PlacedSection }
  | { change: 'added' | 'unpaired'; new: PlacedSection; old?: never };

/** Bodies whose anchors are names. Elsewhere an anchor holds a section number or an export id, and the same one can be another section. */
const NAMED_ANCHORS: ReadonlySet<BodyId> = new Set([
  'w3c',
  'whatwg',
  'ecma',
  'graphql',
  'mcp',
  'commonmark',
  'opentelemetry',
]);

/** Identical headings have equal keys. Case, punctuation, and quotation marks make no difference. */
function headingKey(heading: string): string {
  const text = normaliseText(heading).toLowerCase();
  return (text.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [text]).join(' ');
}

/** Groups by key, and leaves out what has none. */
function groupBy<T>(items: readonly T[], keyOf: (item: T) => string | undefined): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    if (key === undefined) continue;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  return groups;
}

/** A control or a success criterion: its id or number is the publisher's name for it, in every version. */
const isIdentified = (section: ParsedSection) =>
  section.conformanceLevel !== undefined ||
  section.withdrawn === true ||
  section.blocks.some((block) => block.requirements?.some(({ id }) => block.ids?.includes(id)));

/** The name a section is linked by. An id with `#` holds its page, where an anchor alone can be on several. A section with neither anchor nor name has a number for an id. */
function anchorOf({ anchor, id, number }: ParsedSection): string | undefined {
  if (id.includes('#')) return id;
  return anchor ?? (id === number ? undefined : id);
}

/**
 * Anchors that occur once, by name. `examples-2` counts the sections called "Examples" before it, so where `examples` exists too, both can move to another section and neither is used.
 */
function namedAnchors(sections: readonly PlacedSection[]): Map<string, PlacedSection> {
  const groups = groupBy(sections, ({ section }) => anchorOf(section));
  const counted = new Set<string>();
  for (const name of groups.keys()) {
    const base = name.replace(/(?:[-_~]\d{1,4}|[\u2460-\u2473\u24ea])$/, '');
    if (base !== name && groups.has(base)) counted.add(base).add(name);
  }
  const named = new Map<string, PlacedSection>();
  for (const [name, [section, ...others]] of groups) {
    if (section && others.length === 0 && !counted.has(name)) named.set(name, section);
  }
  return named;
}

/**
 * Pairs the sections of an older document with those of the one or more that follow it. Every section of either side is in exactly one row, contents and references included.
 *
 * Each rule works on what the ones before it left. A heading counts as found once only when it occurs once in the whole of each side, paired sections included.
 *
 * Rows are in the order of the new side. A section that only the old side has comes after the one it followed there.
 */
export function pairSections(
  old: ComparedDocument,
  newer: readonly ComparedDocument[],
): SectionRow[] {
  const place = ({ document }: ComparedDocument) =>
    document.sections.map((section): PlacedSection => ({ document, section }));
  const oldSections = place(old);
  const newSections = newer.flatMap(place);
  const pairs = new Map<ParsedSection, { matchedBy: PairingRule; to: PlacedSection }>();
  const taken = new Map<ParsedSection, ParsedSection>();
  const pair = (from: PlacedSection, to: PlacedSection | undefined, matchedBy: PairingRule) => {
    if (to === undefined || pairs.has(from.section) || taken.has(to.section)) return;
    pairs.set(from.section, { matchedBy, to });
    taken.set(to.section, from.section);
  };

  const addressed = groupBy(newSections, ({ document, section }) =>
    `${document.entryId}\n${section.id}`.toLowerCase(),
  );
  for (const from of oldSections) {
    for (const target of from.section.replacedBy ?? []) {
      // A section that moved within the old document says nothing of the new one.
      if (target.document.toLowerCase() === old.document.entryId.toLowerCase()) continue;
      const key = `${target.document}\n${target.section}`.toLowerCase();
      pair(from, addressed.get(key)?.[0], 'publisher');
    }
  }

  const numberKey = (number: string) =>
    number
      .toLowerCase()
      .split('.')
      .map((part) => part.replace(/^0+(?=\d)/, ''))
      .join('.');
  const identified = newSections.filter(({ section }) => isIdentified(section));
  const byId = groupBy(identified, ({ section }) => section.id);
  const byNumber = groupBy(identified, ({ section }) =>
    section.number === undefined ? undefined : numberKey(section.number),
  );
  for (const from of oldSections) {
    if (!isIdentified(from.section)) continue;
    const { id, number } = from.section;
    const [to] =
      byId.get(id) ?? (number === undefined ? [] : (byNumber.get(numberKey(number)) ?? []));
    pair(from, to, 'identifier');
  }

  const oldAnchors = namedAnchors(oldSections);
  for (const { document, entry } of newer) {
    const isSameSpecification =
      entry.id === old.entry.id ||
      (entry.series !== undefined && entry.series === old.entry.series);
    if (!isSameSpecification || !NAMED_ANCHORS.has(entry.body)) continue;
    const anchors = namedAnchors(document.sections.map((section) => ({ document, section })));
    for (const [name, from] of oldAnchors) pair(from, anchors.get(name), 'anchor');
  }

  const keyOf = ({ section }: PlacedSection) => headingKey(section.heading);
  const oldHeadings = groupBy(oldSections, keyOf);
  const newHeadings = groupBy(newSections, keyOf);
  for (const [key, [from, ...others]] of oldHeadings) {
    const [to, ...rest] = newHeadings.get(key) ?? [];
    if (from && others.length === 0 && rest.length === 0) pair(from, to, 'heading');
  }

  /** A section's heading below its parent. Top-level sections share one parent on each side. */
  const pathOf = (parent: string, key: string) => `${parent}\n${key}`;
  const oldPaths = groupBy(oldSections, (from) => pathOf(from.section.parent ?? '', keyOf(from)));
  const newParents = new Map<string, string>();
  for (const { document, section } of newSections) {
    newParents.set(`${document.entryId}\n${document.version}\n${section.id}`, `${newParents.size}`);
  }
  const parentKey = (document: ParsedDocument, id: string | undefined) =>
    id === undefined
      ? ''
      : (newParents.get(`${document.entryId}\n${document.version}\n${id}`) ?? '');
  const newPaths = groupBy(newSections, (to) =>
    pathOf(parentKey(to.document, to.section.parent), keyOf(to)),
  );
  const oldById = new Map(oldSections.map(({ section }) => [section.id, section]));
  // A parent comes before its children, so one pass goes down the whole tree.
  for (const from of oldSections) {
    const { parent } = from.section;
    const above = parent === undefined ? undefined : oldById.get(parent);
    const pairedAbove = above === undefined ? undefined : pairs.get(above)?.to;
    if (above !== undefined && pairedAbove === undefined) continue;
    const key = keyOf(from);
    if (oldPaths.get(pathOf(parent ?? '', key))?.length !== 1) continue;
    const under = pairedAbove ? parentKey(pairedAbove.document, pairedAbove.section.id) : '';
    const candidates = newPaths.get(pathOf(under, key)) ?? [];
    if (candidates.length === 1) pair(from, candidates[0], 'heading_path');
  }

  /** What only the old side has, by the paired section it followed. */
  const oldOnly = new Map<ParsedSection | undefined, SectionRow[]>();
  let previous: ParsedSection | undefined;
  for (const from of oldSections) {
    if (pairs.has(from.section)) {
      previous = from.section;
      continue;
    }
    const change = newHeadings.has(keyOf(from)) ? 'unpaired' : 'removed';
    const rows = oldOnly.get(previous) ?? [];
    rows.push({ change, old: from });
    oldOnly.set(previous, rows);
  }
  const rows = [...(oldOnly.get(undefined) ?? [])];
  for (const to of newSections) {
    const from = taken.get(to.section);
    const matchedBy = from && pairs.get(from)?.matchedBy;
    if (from === undefined || matchedBy === undefined) {
      rows.push({ change: oldHeadings.has(keyOf(to)) ? 'unpaired' : 'added', new: to });
      continue;
    }
    rows.push({
      change: 'paired',
      matchedBy,
      old: { document: old.document, section: from },
      new: to,
    });
    rows.push(...(oldOnly.get(from) ?? []));
  }
  return rows;
}

/** `Example № 12` is a count through the whole document, which an example put in before it changes. */
const collapsedText = ({ blocks }: ParsedSection) =>
  blocks
    .map(({ text }) => text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/\bExample № \d+/g, 'Example №')
    .trim();

/** Whether two paired sections differ: in their text once white space is collapsed, in their heading, in their conformance level, or because the publisher withdrew one. */
export function sectionChanged(old: ParsedSection, newer: ParsedSection): boolean {
  return (
    (old.withdrawn ?? false) !== (newer.withdrawn ?? false) ||
    old.conformanceLevel !== newer.conformanceLevel ||
    headingKey(old.heading) !== headingKey(newer.heading) ||
    collapsedText(old) !== collapsedText(newer)
  );
}

/** `[RFC7231]`. An internal slot is `[[Get]]`, and a control's parameter has spaces: `[Assignment: …]`. */
const CITATION = String.raw`\[[\w.+-]{1,64}\](?!\])`;
const NUMBER = String.raw`(?:\d{1,4}|[A-Z])(?:\.\d{1,4}){0,8}(?![\w.]\w)`;
/** `Section 5.3`, `Sections 4.1 and 4.2 of [RFC7230]`, `§ 9.2`, `Appendix B`, and a citation that is a number in a list: `[12]`. A citation by name stays, since a rule that cites another document has changed. */
const CROSS_REFERENCE = new RegExp(
  String.raw`(?:\b(?:[Ss]ections?|[Cc]lauses?|[Cc]hapters?|Appendix|Appendices|Annex|Sec\.|Figure|Table)|§{1,2}) ?${NUMBER}(?:(?:,? and|,? or| to|,| through|-) ?${NUMBER}){0,20}(?: of ${CITATION})?|(?<![\w[])\[\d{1,4}\](?!\])`,
  'g',
);

/** What two sentences are compared by: renumbered cross-references, and typography, are no change. */
const compared = (text: string) =>
  normaliseText(text)
    .replace(CROSS_REFERENCE, '#')
    .replace(/#(?:, #)+/g, '#');

/**
 * An item that takes its keyword from an introduction is compared together with it: "Servers SHOULD:" in place of "Receivers SHOULD:" changes every item below. A sentence with a keyword of its own is compared alone, because what stands around it differs with the page's markup.
 */
function statementKey({ text, context, keywords, strength }: Statement): string {
  const sentence = compared(text);
  const isIntroduced = keywords.length > 0 && !keywords.some((word) => sentence.includes(word));
  return [strength, ...(isIntroduced ? context.map(compared) : []), sentence].join('\n');
}

/** The statements of one side that the other lacks. A sentence that occurs three times on one side and twice on the other is there once. Statements are returned as they were given, in their order. */
export function diffStatements(
  old: readonly Statement[],
  newer: readonly Statement[],
): { added: Statement[]; removed: Statement[] } {
  const only = (these: readonly Statement[], those: readonly Statement[]) => {
    const counts = new Map<string, number>();
    for (const statement of those) {
      const key = statementKey(statement);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return these.filter((statement) => {
      const key = statementKey(statement);
      const left = counts.get(key) ?? 0;
      counts.set(key, left - 1);
      return left <= 0;
    });
  };
  return { removed: only(old, newer), added: only(newer, old) };
}
