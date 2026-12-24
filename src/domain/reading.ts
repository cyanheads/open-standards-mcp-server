/**
 * @fileoverview What a call reads of a document: the sections and blocks its addresses name, each once and in order, and the page of them that a limit allows.
 * @module src/domain/reading
 */

import { type BlockRange, blockRun, type Place } from './address.js';
import type { ParsedSection, SectionRole } from './model.js';

/** Some blocks of one section that stand together. `end` is the first one after them. Of a heading without text, there are none. */
export interface Span extends BlockRange {
  section: ParsedSection;
}

/** A span, or the part of one that is on a page. */
export interface PageRow extends Span {
  /** It begins where the span does, and so doesn't go on from the page before. */
  isStart: boolean;
}

/** What someone who reads a document from the start can do without. Each of them can still be asked for. */
const SKIPPED_ROLES: ReadonlySet<SectionRole> = new Set([
  'toc',
  'boilerplate',
  'references',
  'acknowledgements',
  'back-index',
]);

const wholeOf = (section: ParsedSection): Span => ({
  section,
  first: 0,
  end: section.blocks.length,
});

/** What a place gives: a section whole, and a block with the list it introduces. */
const spanOf = ({ blocks, section }: Place): Span => {
  if (!blocks) return wholeOf(section);
  const isOne = blocks.end === blocks.first + 1;
  return { section, ...(isOne ? blockRun(section, blocks.first) : blocks) };
};

/** A section and everything nested in it, in the order of the document. */
function withNested(section: ParsedSection, sections: readonly ParsedSection[]): ParsedSection[] {
  const ids = new Set([section.id]);
  // A parent comes before its children.
  return sections.filter(({ id, parent }) => {
    if (parent !== undefined && ids.has(parent)) ids.add(id);
    return ids.has(id);
  });
}

/**
 * The spans that places name, in the order they were first named. Blocks that two places share, or that follow each other in one section, are one span, so that nothing comes twice.
 *
 * @param nestedIn The sections of the document, when what is nested in a named section is wanted too.
 */
export function spansOf(places: readonly Place[], nestedIn?: readonly ParsedSection[]): Span[] {
  const wanted = places.flatMap((place) =>
    nestedIn && !place.blocks ? withNested(place.section, nestedIn).map(wholeOf) : [spanOf(place)],
  );
  const spans = new Set<Span>();
  const held = new Map<ParsedSection, Span[]>();
  for (const span of wanted) {
    const others = held.get(span.section) ?? [];
    const joined = others.filter(({ end, first }) => first <= span.end && span.first <= end);
    const [earliest = { ...span }, ...rest] = joined;
    earliest.first = Math.min(span.first, ...joined.map(({ first }) => first));
    earliest.end = Math.max(span.end, ...joined.map(({ end }) => end));
    for (const other of rest) spans.delete(other);
    spans.add(earliest);
    // `others` stays in the order the spans were first named, so that the first of `joined` is the earliest.
    const kept = others.filter((other) => !rest.includes(other));
    held.set(span.section, joined.length > 0 ? kept : [...kept, earliest]);
  }
  return [...spans];
}

/** A document from its first section to its last, and the sections that are left out because of what they are for. */
export function wholeText(sections: readonly ParsedSection[]): {
  leftOut: ParsedSection[];
  spans: Span[];
} {
  return {
    leftOut: sections.filter(({ role }) => SKIPPED_ROLES.has(role)),
    spans: sections.filter(({ role }) => !SKIPPED_ROLES.has(role)).map(wholeOf),
  };
}

/**
 * The blocks from `offset` on, `limit` of them at most, with their sections. `next` is where the page after starts, and absent on the last.
 *
 * The pages of a walk hold every block once, whatever the limit of each. A section without blocks is on the page of the block that follows it.
 */
export function pageOf(
  spans: readonly Span[],
  offset: number,
  limit: number,
): { next?: number; rows: PageRow[]; total: number } {
  const total = spans.reduce((sum, { end, first }) => sum + end - first, 0);
  const until = Math.min(offset + limit, total);
  const isLast = until === total;
  const rows: PageRow[] = [];
  let at = 0;
  for (const { end, first, section } of spans) {
    const size = end - first;
    const from = Math.max(offset, at);
    const to = Math.min(until, at + size);
    const isHere = size === 0 ? at >= offset && (at < until || isLast) : to > from;
    if (isHere) {
      const start = size === 0 ? first : first + from - at;
      rows.push({
        section,
        first: start,
        end: size === 0 ? end : first + to - at,
        isStart: start === first,
      });
    }
    at += size;
  }
  return { rows, total, ...(!isLast && { next: until }) };
}

/** The sections directly under each section, by its id. */
export function childrenOf(sections: readonly ParsedSection[]): Map<string, ParsedSection[]> {
  const children = new Map<string, ParsedSection[]>();
  for (const section of sections) {
    if (section.parent === undefined) continue;
    const held = children.get(section.parent);
    if (held) held.push(section);
    else children.set(section.parent, [section]);
  }
  return children;
}

/** The headings above a section with their numbers, outermost first. */
export function pathOf(
  { parent }: Pick<ParsedSection, 'parent'>,
  byId: ReadonlyMap<string, ParsedSection>,
): string[] {
  const path: string[] = [];
  let above = parent === undefined ? undefined : byId.get(parent);
  while (above) {
    path.unshift(above.number === undefined ? above.heading : `${above.number} ${above.heading}`);
    above = above.parent === undefined ? undefined : byId.get(above.parent);
  }
  return path;
}

/** The sections down to a depth, each with how many are nested in it at any depth. */
export function outlineOf(
  sections: readonly ParsedSection[],
  depth: number,
): { nested: number; section: ParsedSection }[] {
  const nested = new Map<string, number>();
  for (const { id, parent } of sections.toReversed()) {
    if (parent !== undefined) {
      nested.set(parent, (nested.get(parent) ?? 0) + 1 + (nested.get(id) ?? 0));
    }
  }
  return sections
    .filter(({ level }) => level <= depth)
    .map((section) => ({ section, nested: nested.get(section.id) ?? 0 }));
}
