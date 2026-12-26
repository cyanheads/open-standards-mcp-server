/**
 * @fileoverview The requirements of one document as a call asks for them: which statements fit its filters, what the method could not list, and what to change when nothing fits.
 * @module src/services/requirements/requirement-list
 */

import type { Place } from '../../domain/address.js';
import { keywordStrength } from '../../domain/keywords.js';
import type {
  CatalogEntry,
  ParsedDocument,
  ParsedSection,
  RequirementStrength,
  Statement,
} from '../../domain/model.js';
import { spansOf } from '../../domain/reading.js';
import { countLeftOut, extractStatements, type NotListed } from '../../domain/statements.js';
import type { SearchQuery, SearchStore } from '../store/search-store.js';

/** A profile of WCAG or of SP 800-53, as sections name it. */
export type Profile = NonNullable<ParsedSection['profiles']>[number];

/** What a statement has to be. Each one that is given has to fit. */
export interface RequirementFilter {
  /** From `SearchStore.query()`. A statement has every term, itself or in what introduces it. */
  contains?: SearchQuery | undefined;
  profile?: Profile | undefined;
  /** Sections and blocks that the call names. An empty list names none that exists, so nothing fits. */
  sections?: readonly Place[] | undefined;
  strengths?: readonly RequirementStrength[] | undefined;
}

export type FilterName = keyof RequirementFilter;

/** A statement, and the section it is in. */
export interface ListedStatement extends Statement {
  section: ParsedSection;
  /** A link to it, as close as the text allows. */
  url: string;
}

/** What makes statements appear in an empty list. Each count is what the call then returns. */
export interface Remedy {
  /** What each filter finds by itself. Empty unless there are several and leaving out any one of them doesn't help. */
  alone: { count: number; filter: FilterName }[];
  /** Filters that empty the list by themselves, with what there is without each. */
  without: { count: number; filter: FilterName }[];
  /** Terms of `contains` that some statements have, each looked for alone. */
  words: { count: number; word: string }[];
}

/** What the method could not list for one reason. */
export interface Unlisted extends NotListed {
  /** Those of them that `contains` fits. Absent when the call doesn't have it. */
  having?: Pick<NotListed, 'count' | 'sections'>;
}

export interface RequirementList {
  /** Of `statements`. */
  counts: Record<RequirementStrength, number>;
  /** For the sections the call names, or the whole document, whatever its other filters say. */
  notListed: Unlisted[];
  /** How many more statements would fit if a word in quotes stood for its other forms too. */
  otherForms: number;
  /** Set when nothing fits. */
  remedy?: Remedy;
  /** All that fit, in the order of the document. */
  statements: ListedStatement[];
  /** Of the whole document, without any filter. */
  totalUnfiltered: number;
}

/** The profiles that sections of a document name, in the order they first do. */
export const profilesOf = ({ sections }: Pick<ParsedDocument, 'sections'>): Profile[] => [
  ...new Set(sections.flatMap(({ profiles = [] }) => profiles)),
];

/** The sections that places name, with everything nested in them, in the order of the document. A block stands for the section it is in. */
export function sectionsAt(
  places: readonly Place[],
  { sections }: Pick<ParsedDocument, 'sections'>,
): ParsedSection[] {
  const named = new Set(spansOf(places, sections).map(({ section }) => section));
  return sections.filter((section) => named.has(section));
}

/** How many files of a document were not read. Undefined when its publisher's list doesn't name them. */
export function unreadPages(
  { sections }: Pick<ParsedDocument, 'sections'>,
  { pages }: Pick<CatalogEntry, 'pages'>,
): number | undefined {
  if (!pages) return;
  const read = new Set(sections.map(({ id }) => id.replace(/#.*$/s, '')));
  return pages.filter(({ id }) => !read.has(id)).length;
}

/** The link that lands closest to a statement: at its paragraph, or at its page of a PDF. */
function linkTo({ url }: ParsedSection, { anchor, page }: Statement): string {
  if (anchor !== undefined) return `${url.replace(/#.*$/s, '')}#${anchor}`;
  return page === undefined ? url : url.replace(/#page=\d+$/, `#page=${page}`);
}

/** What a sentence asks for. One with MUST and MAY asks for both, and one that is negated from a distance, "is not generally required", only for what it says as a whole. */
function strengthsOf({ keywords, strength }: Statement): RequirementStrength[] {
  if (keywords.length < 2) return [strength];
  return [strength, ...keywords.flatMap((keyword) => keywordStrength(keyword) ?? [])];
}

/** Lists the requirements of a document that was read. It takes a few hundredths of a second for the longest. */
export function listRequirements(
  document: ParsedDocument,
  filter: RequirementFilter,
  words: Pick<SearchStore, 'matching'>,
): RequirementList {
  const byId = new Map(document.sections.map((section) => [section.id, section]));
  const { leftOut, statements: extracted } = extractStatements(document);
  const all = extracted.map((statement): ListedStatement => {
    const section = byId.get(statement.sectionId);
    if (!section) throw new Error(`${document.entryId} has no section ${statement.sectionId}.`);
    return { ...statement, section, url: linkTo(section, statement) };
  });
  const wholeText = ({ context, text }: Statement) => [...context, text].join('\n');
  const texts = all.map(wholeText);
  /** Those of some texts that a query fits. */
  const having = (query: SearchQuery, some: readonly string[]) => {
    const each = [...new Set(some)];
    return new Set(words.matching(query, each).map((i) => each[i]));
  };

  const { contains, profile, sections, strengths } = filter;
  const named = sections && new Set(sectionsAt(sections, document).map(({ id }) => id));
  const fits = new Map<FilterName, (statement: ListedStatement) => boolean>();
  if (named) fits.set('sections', ({ sectionId }) => named.has(sectionId));
  if (contains) {
    const wanted = having(contains, texts);
    fits.set('contains', (statement) => wanted.has(wholeText(statement)));
  }
  if (strengths) {
    fits.set('strengths', (statement) =>
      strengthsOf(statement).some((strength) => strengths.includes(strength)),
    );
  }
  if (profile) {
    fits.set('profile', ({ section }) => section.profiles?.includes(profile) === true);
  }
  const without = (left?: FilterName) =>
    all.filter((statement) =>
      [...fits].every(([name, isWanted]) => name === left || isWanted(statement)),
    );

  const statements = without();
  const others = contains ? without('contains') : [];
  /** How many of the statements that fit the rest of the call a query fits. */
  const countHaving = (query: SearchQuery) => {
    const wanted = having(query, texts);
    return others.filter((statement) => wanted.has(wholeText(statement))).length;
  };
  const unlisted = named ? leftOut.filter(({ sectionId }) => named.has(sectionId)) : leftOut;
  const list: RequirementList = {
    statements,
    counts: countStrengths(statements),
    notListed: countLeftOut(unlisted),
    otherForms:
      contains && contains.asWritten.length > 0
        ? countHaving({ ...contains, asWritten: [] }) - statements.length
        : 0,
    totalUnfiltered: all.length,
  };
  if (contains) {
    const wanted = having(
      contains,
      unlisted.map(({ text }) => text),
    );
    const some = countLeftOut(unlisted.filter(({ text }) => wanted.has(text)));
    list.notListed = list.notListed.map((each) => {
      const { count = 0, sections = [] } = some.find(({ reason }) => reason === each.reason) ?? {};
      return { ...each, having: { count, sections } };
    });
  }
  if (statements.length > 0) return list;
  const { asWritten = [], terms = [] } = contains ?? {};
  const byWord = (terms.length > 1 ? terms : [])
    .map((term) => ({
      word: term.text,
      count: countHaving({
        asWritten: asWritten.filter((word) => word === term.text),
        terms: [term],
        leftOut: [],
        unsearchable: [],
      }),
    }))
    .filter(({ count }) => count > 0);
  const lessOne = [...fits.keys()]
    .map((name) => ({ filter: name, count: without(name).length }))
    .filter(({ count }) => count > 0);
  const isStuck = fits.size > 1 && lessOne.length === 0 && byWord.length === 0;
  return {
    ...list,
    remedy: {
      without: lessOne,
      words: byWord,
      alone: isStuck
        ? [...fits].map(([filter, isWanted]) => ({ filter, count: all.filter(isWanted).length }))
        : [],
    },
  };
}

function countStrengths(statements: readonly Statement[]): Record<RequirementStrength, number> {
  const counts = { must: 0, must_not: 0, should: 0, should_not: 0, may: 0 };
  for (const { strength } of statements) counts[strength]++;
  return counts;
}
