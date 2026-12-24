/**
 * @fileoverview Settles what a page of a W3C specification can't tell by itself: the number of a heading that only the contents tell from its words, which text belongs to a chapter that opens with its own contents, and ids for sections whose fragments repeat from page to page.
 * @module src/services/sources/w3c/chapters
 */

import type { Block, ParsedSection } from '../../../domain/model.js';
import { statedInformative } from '../shared/section-roles.js';
import type { ContentsLink } from './page-survey.js';

const pageOf = (url: string) => url.replace(/#.*$/s, '');

/**
 * Splits "A Parsing MathML" and "Chapter 2: Conformance Criteria", which the contents list as `A` "Parsing MathML" and `2` "Conformance Criteria".
 *
 * Without the contents, the "A" could be an article.
 */
function withListedNumbers(
  sections: readonly ParsedSection[],
  contents: readonly ContentsLink[],
): ParsedSection[] {
  const listed = new Map<string, ContentsLink>();
  for (const link of contents) {
    const place = `${link.url}#${link.fragment ?? ''}`;
    if (link.number !== undefined && !listed.has(place)) listed.set(place, link);
  }
  const begun = new Set<string>();
  return sections.map((section) => {
    const { heading, ids = [], number, role, url } = section;
    const page = pageOf(url);
    const isFirst = role !== 'front' && !begun.has(page);
    if (isFirst) begun.add(page);
    if (number !== undefined) return section;
    const places = [...ids, ...(isFirst ? [''] : [])].map((id) => `${page}#${id}`);
    const link = places.map((place) => listed.get(place)).find((each) => each !== undefined);
    if (link?.number === undefined || !heading.endsWith(link.title)) return section;
    const label = heading.slice(0, heading.length - link.title.length);
    const printed = label.replace(/^(?:appendix|annex|chapter|section)\s/i, '').trim();
    return /^[.:]?$/.test(printed.replace(link.number, ''))
      ? { ...section, heading: link.title, number: link.number }
      : section;
  });
}

/** Whether the first words of a text say that it is information only. */
const saysInformative = (blocks: readonly Block[]) =>
  blocks
    .slice(0, 3)
    .map(({ text }) => statedInformative(text))
    .find((each) => each !== undefined);

/**
 * Gives a chapter the text that goes on after its own contents.
 *
 * SVG 1.1 and DOM 3 print the heading "Contents", a list, and then the chapter's text with no heading between. That text often says whether the chapter is normative.
 */
function withChapterText(sections: readonly ParsedSection[]): ParsedSection[] {
  const byId = new Map(sections.map((section) => [section.id, { ...section }]));
  const settled = [...byId.values()];
  /** Chapters by whether their text says that they are information only. */
  const stated = new Map<string, boolean>();
  for (const section of settled) {
    const chapter = section.parent === undefined ? undefined : byId.get(section.parent);
    if (!chapter || section.role !== 'toc' || !/\bcontents$/i.test(section.heading)) continue;
    const end = section.blocks.findLastIndex(({ kind }) => kind === 'list_item') + 1;
    const text = section.blocks.slice(end);
    if (end === 0 || text.length === 0) continue;
    chapter.blocks = [...chapter.blocks, ...text];
    section.blocks = section.blocks.slice(0, end);
    const says = saysInformative(text);
    if (says !== undefined) stated.set(chapter.id, says);
  }
  // Parents come first. A section under one can say something else.
  for (const section of settled) {
    const own = stated.get(section.id) ?? saysInformative(section.blocks);
    const isInformative = own ?? (section.parent && stated.get(section.parent));
    if (isInformative !== true) continue;
    section.informative = true;
    stated.set(section.id, true);
  }
  return settled;
}

/**
 * Names a numbered section by its number when it has no fragment, or when its fragment is on other pages too: SVG 1.1 has sixteen `#Introduction`.
 *
 * With some pages left out, a fragment that the contents don't list can be on one of them, and the id has to mean the same section when the rest are read.
 */
function withOwnIds(
  sections: readonly ParsedSection[],
  contents: readonly ContentsLink[],
  isPartial: boolean,
): ParsedSection[] {
  const pages = new Map<string, Set<string>>();
  const hold = (fragment: string, page: string) => {
    const holders = pages.get(fragment);
    if (holders) holders.add(page);
    else pages.set(fragment, new Set([page]));
  };
  const listed = new Set<string>();
  for (const { fragment, url } of contents) {
    if (fragment === undefined) continue;
    listed.add(fragment);
    hold(fragment, url);
  }
  for (const { anchor, url } of sections) if (anchor !== undefined) hold(anchor, pageOf(url));

  const taken = new Set(sections.map(({ id }) => id));
  const renamed = new Map<string, string>();
  for (const { anchor, id, number } of sections) {
    if (number === undefined || taken.has(number)) continue;
    const isOwn =
      anchor !== undefined &&
      (pages.get(anchor)?.size ?? 0) < 2 &&
      (!isPartial || listed.has(anchor));
    if (isOwn) continue;
    taken.add(number);
    renamed.set(id, number);
  }
  if (renamed.size === 0) return [...sections];
  return sections.map((section) => {
    const { id, parent } = section;
    return {
      ...section,
      id: renamed.get(id) ?? id,
      ...(parent !== undefined && { parent: renamed.get(parent) ?? parent }),
    };
  });
}

/** What is known of the publication its sections come from. */
export interface PublicationShape {
  /** Its family marks every number in a heading, so that a heading without one has none. */
  areNumbersMarked: boolean;
  contents: readonly ContentsLink[];
  /** Some of its pages weren't read. */
  isPartial: boolean;
  /** It has more pages than one. */
  isSplit: boolean;
}

/** Corrects the sections of a publication by its table of contents and by each other. */
export function settleChapters(
  sections: readonly ParsedSection[],
  { areNumbersMarked, contents, isPartial, isSplit }: PublicationShape,
): ParsedSection[] {
  const numbered = areNumbersMarked ? sections : withListedNumbers(sections, contents);
  const settled = withChapterText(numbered);
  return isSplit ? withOwnIds(settled, contents, isPartial) : settled;
}
