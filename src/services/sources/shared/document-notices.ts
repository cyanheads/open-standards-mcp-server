/**
 * @fileoverview Finds what a document says about itself: how its requirement keywords are to be read, who holds its copyright, and the terms it is given under.
 * @module src/services/sources/shared/document-notices
 */

import { findKeywords, type KeywordMatch } from '../../../domain/keywords.js';
import type {
  Block,
  KeywordConvention,
  ParsedDocument,
  ParsedSection,
  SectionRole,
} from '../../../domain/model.js';
import { splitSentences } from '../../../domain/sentences.js';

/** The fields of a `ParsedDocument` that its own text fills. Each is absent when the document has no such text. */
export type DocumentNotices = Pick<ParsedDocument, 'convention' | 'copyright' | 'legal'>;

/** Sections that name the keywords' RFC, or an older wording of the convention, without declaring anything. */
const NOT_DECLARING: ReadonlySet<SectionRole> = new Set([
  'toc',
  'references',
  'acknowledgements',
  'back-index',
  'changes',
]);

const WORDS =
  /\bkey[ -]?words?\b|\b(?:words?|terms?|phrases?|expressions?|verbs?|verbal forms?)\b/i;
const CASE = /\bcapital(?:s|i[sz]ed|i[sz]ation)?\b|\b(?:upper|lower)[ -]?case\b/i;
const BCP14 = /\bRFC[ -]?(?:2119|8174)\b|\bBCP[ -]?14\b/i;
/** "These key words may appear in lowercase", "Several words are used to signify the requirements". */
const ABOUT_WORDS =
  /\bthese (?:capitali[sz]ed )?(?:key[ -]?)?words\b|\b(?:words|terms) (?:that )?are used to\b/i;
/** What one keyword stands for, as RFC 2119 puts it. */
const WORD_MEANS = /\bthis (?:word|phrase|term)\b.{0,80}\bmean/is;
/** Goes on about the words of the sentence before it. */
const CONTINUES = /\bthese terms\b|^\[[^\]]{1,40}\]\.?$/i;

/** Says how the words are to be read, and doesn't only use them. */
const READING =
  /\b(?:interpret(?:ed|ation)|describe[ds]?|defined?|explained|mean(?:s|ing|ings)?|indicates?|signify)\b/i;
/** RFC 2181 "does not use the oft used expressions MUST, SHOULD, MAY". */
const DISCLAIMER = /\b(?:does|do) not use\b/i;

/** `MUST:`, `"SHOULD"`, or `o MAY` at the start of a block, followed by what it means or by nothing. */
const DEFINED_KEYWORD =
  /^(?:o\s+|\d+\.\s+)?["“'‘]?(?:MUST|SHALL|SHOULD|MAY|NEED|REQUIRED|RECOMMENDED|OPTIONAL)(?: NOT)?["”'’]?(?: IMPLEMENT)?\s*[:.–—-]?\s*(?:$|this (?:word|phrase|term)\b|(?:is )?used to\b|means\b|indicates\b|denotes\b)/i;

const QUOTE = /["“”'‘’`]/;
const LIST_GAP = /^["”'’`]?\s*[,/]?\s*(?:and\/or|and|or)?\s*["“'‘`]?$/;

const isQuoted = (text: string, { end, start }: KeywordMatch) =>
  QUOTE.test(text[start - 1] ?? '') || QUOTE.test(text[end] ?? '');

/** Nothing but a comma or "and" stands between two keywords. A rule uses one at a time. */
function areListed(
  text: string,
  first: KeywordMatch | undefined,
  second: KeywordMatch | undefined,
): boolean {
  if (first === undefined || second === undefined || second.start - first.end > 12) return false;
  const gap = text.slice(first.end, second.start);
  return gap.trim() !== '' && LIST_GAP.test(gap);
}

/** The keywords that a text speaks of. One that it only uses isn't among them. */
function mentions(text: string): KeywordMatch[] {
  const found = findKeywords(text);
  return found.filter(
    (keyword, i) =>
      isQuoted(text, keyword) ||
      areListed(text, found[i - 1], keyword) ||
      areListed(text, keyword, found[i + 1]) ||
      (i === 0 && DEFINED_KEYWORD.test(text)),
  );
}

const isAboutKeywords = (sentence: string) =>
  BCP14.test(sentence) ||
  ABOUT_WORDS.test(sentence) ||
  WORD_MEANS.test(sentence) ||
  (CASE.test(sentence) && WORDS.test(sentence)) ||
  ((CASE.test(sentence) || WORDS.test(sentence)) && mentions(sentence).length > 0);

/** Whether a block says what one keyword means: "MUST This word means …", or that sentence after a line with the keyword alone. */
const definesKeyword = ({ text }: Block) =>
  DEFINED_KEYWORD.test(text) || /^this (?:word|phrase|term)\b.{0,80}\bmean/is.test(text);

/** What a block says about the keywords. */
interface Remarks {
  /** Its sentences about them, each run of them as one. */
  runs: string[];
  /** Nothing else in the block states a requirement, so that all of it can be quoted. */
  whole: boolean;
}

function remarksOf(block: Block): Remarks {
  const { kind, text } = block;
  if (definesKeyword(block)) return { runs: [text], whole: true };
  const isConcerned = WORDS.test(text) || CASE.test(text) || BCP14.test(text);
  if (kind === 'table' || !isConcerned) return { runs: [], whole: false };
  const runs: string[] = [];
  let open: [start: number, end: number] | undefined;
  let whole = true;
  for (const [start, end] of splitSentences(text)) {
    const sentence = text.slice(start, end);
    if (isAboutKeywords(sentence) || (open && CONTINUES.test(sentence))) {
      open = [open?.[0] ?? start, end];
      continue;
    }
    if (open) runs.push(text.slice(...open));
    open = undefined;
    if (findKeywords(sentence).length > 0) whole = false;
  }
  if (open) runs.push(text.slice(...open));
  return { runs, whole: whole && runs.length > 0 };
}

/**
 * The passages of a section that are about the keywords. Each is a run of sentences from one block, or several whole blocks.
 *
 * The last one is what the section's glossary says of them, when other terms stand between.
 */
function passagesIn({ blocks }: ParsedSection): string[][] {
  const passages: string[][] = [];
  const remarks = blocks.map(remarksOf);
  for (let i = 0; i < blocks.length; i++) {
    const { runs = [], whole } = remarks[i] ?? {};
    let end = i + 1;
    if (whole) while (remarks[end]?.whole) end++;
    if (end > i + 1) passages.push(blocks.slice(i, end).map(({ text }) => text));
    else passages.push(...runs.map((run) => [run]));
    i = end - 1;
  }
  passages.push(blocks.filter(definesKeyword).map(({ text }) => text));
  return passages;
}

/** Progress Events names only one: "The key word "must" in this document is to be interpreted as described in RFC 2119." */
const ONE_KEYWORD = /^the key ?word \W/i;

/** Whether a passage declares a convention for the document: it speaks of its keywords, a verb among them, and of how they are read. XSL 1.1 does so for its conformance section alone, and uses lowercase words in the others. */
function declares(passage: readonly string[]): boolean {
  if (!passage.some((text) => READING.test(text))) return false;
  if (passage.some((text) => /^in this section\b/i.test(text))) return false;
  if (passage.some((text) => DISCLAIMER.test(text))) return false;
  const keywords = new Set(
    passage.flatMap((text) => mentions(text).map((keyword) => keyword.text.toUpperCase())),
  );
  const isAbout = keywords.size > 1 || passage.some((text) => ONE_KEYWORD.test(text));
  return isAbout && [...keywords].some((word) => /^(?:MUST|SHALL|SHOULD)/.test(word));
}

/** A sentence that gives lowercase keywords the same weight. */
const SAME_WEIGHT =
  /\bretain their\b|\b(?:have|has|mean|carry) (?:the |an )?(?:equivalent|same)\b|\bdo not appear in all upper/i;
const NO_WEIGHT = /\bnot (?:have|retain|mean|carry)\b/i;
/** DocBook 4.5: "Note that for reasons of style, these words are not capitalized in this document." */
const NEVER_CAPITALS = /\bthese (?:key ?)?words are not capitali[sz]ed in this document\b/i;

function caseRuleOf(passage: readonly string[]): KeywordConvention['caseRule'] {
  const sentences = passage.flatMap((text) =>
    splitSentences(text).map(([start, end]) => text.slice(start, end)),
  );
  const giveSameWeight = (sentence: string) =>
    NEVER_CAPITALS.test(sentence) ||
    (CASE.test(sentence) && SAME_WEIGHT.test(sentence) && !NO_WEIGHT.test(sentence));
  if (sentences.some(giveSameWeight)) return 'any';
  const isAboutCase = passage.some((text) => CASE.test(text));
  const isInCapitals = passage.some((text) => mentions(text).some(({ upper }) => upper));
  return isAboutCase || isInCapitals ? 'upper' : 'any';
}

const KEYWORD_HEADING = /^(?:MUST|SHALL|SHOULD|MAY)(?: NOT)?$/;

/**
 * Where a document says how MUST and the other keywords are to be read. Undefined for a document that only uses them, or that says it doesn't.
 *
 * It is the first passage that says they are "to be interpreted" in some way, and otherwise the first that names at least two of them and what they mean. Contents, references, acknowledgements, indexes, and lists of changes are not looked at.
 *
 * `quote` is a run of sentences from one block, or whole blocks joined by line feeds, so that `extractStatements()` finds it. `caseRule` is `any` when the document says that lowercase keywords have the same weight, or when it defines the words in lowercase and says nothing of case.
 *
 * @param sections The document, or the page of it that holds the convention.
 */
export function keywordConvention(
  sections: readonly ParsedSection[],
): KeywordConvention | undefined {
  let found: { passage: string[]; url: string } | undefined;
  for (const section of sections) {
    if (NOT_DECLARING.has(section.role)) continue;
    const declared = passagesIn(section).filter(declares);
    const phrased = declared.filter((passage) =>
      passage.some((text) => /\binterpreted\b/i.test(text)),
    );
    // RFC 8174 prints RFC 2119's wording above the one that replaces it, which is about capitals.
    const interpreted =
      phrased.find((passage) => passage.some((text) => CASE.test(text))) ?? phrased[0];
    const passage = interpreted ?? (found ? undefined : declared[0]);
    if (passage) found = { passage, url: section.url };
    if (interpreted) break;
  }
  if (found === undefined) return undefined;
  // RFC 2119 gives each word a section of its own.
  const defined = sections
    .filter(({ heading }) => KEYWORD_HEADING.test(heading))
    .flatMap(({ blocks }) => blocks.filter(definesKeyword).map(({ text }) => text));
  const passage = [...found.passage, ...defined];
  return { quote: passage.join('\n'), url: found.url, caseRule: caseRuleOf(passage) };
}

/** `Copyright (c) 2022 …`, `© 2024 …`. A sentence about copyright has neither a sign nor a year near its start. */
const isCopyrightLine = (line: string) =>
  /^\s*(?:copyright\b|©|\(c\)\s)/i.test(line) &&
  /©|\(c\)|\b(?:19|20)\d\d\b/i.test(line.slice(0, 120));

/** The copyright line in a block, with "All rights reserved" when that follows it. */
function copyrightIn({ text }: Block): string | undefined {
  const line = text.split('\n').find(isCopyrightLine);
  if (line === undefined) return undefined;
  const [first, second] = splitSentences(line);
  if (first === undefined) return undefined;
  const isReserved = second && /^all rights reserved/i.test(line.slice(...second));
  return line.slice(first[0], isReserved ? second[1] : first[1]);
}

/** The first copyright line of a section, and those in the paragraphs right after it: GraphQL has one for each of its two holders. */
function copyrightFrom(blocks: readonly Block[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    const line = copyrightIn(block);
    if (line === undefined) break;
    lines.push(line);
  }
  return lines.join(' ');
}

/** The line of a title page above the copyright line, when the whole notice follows: that of ECMAScript 2015. */
const NOTICE_LINE = /^copyright notice$/i;

const TERMS_HEADING =
  /\bcopyright\b|\blicen[cs](?:e|ing)\b|^notices?\b|^intellectual property rights\b/i;

/** With its number: a licence's conditions are numbered. */
const asPrinted = ({ marker, text }: Block) => (marker === undefined ? text : `${marker} ${text}`);

/**
 * A document's keyword convention, copyright line, and terms, to be spread into its `ParsedDocument`.
 *
 * The last two come from sections with the role `front` or `boilerplate` only, since a program printed in a document can carry a notice of its own. `legal` is every section given to the copyright notice, with what is under it, or all that a title page prints from the line "Copyright notice" on. When there is neither, it is the paragraph with the copyright line, as on the title page of a W3C specification. Paragraphs are separated by blank lines.
 *
 * @param sections The whole document.
 */
export function documentNotices(sections: readonly ParsedSection[]): DocumentNotices {
  const convention = keywordConvention(sections);
  let copyright: string | undefined;
  let paragraph: string | undefined;
  const legalIds = new Set<string>();
  const legal: string[] = [];
  for (const { blocks, heading, id, parent, role } of sections) {
    if (role !== 'front' && role !== 'boilerplate') continue;
    const at = blocks.findIndex((block) => copyrightIn(block) !== undefined);
    const holder = blocks[at];
    if (holder) {
      copyright ??= copyrightFrom(blocks.slice(at));
      paragraph ??= holder.text;
    }
    if (role === 'front') {
      const from = blocks.findIndex(({ text }, i) => i === at - 1 && NOTICE_LINE.test(text));
      if (from !== -1) legal.push(...blocks.slice(from).map(asPrinted));
      continue;
    }
    const isUnderOne = parent !== undefined && legalIds.has(parent);
    const isTerms = TERMS_HEADING.test(heading) && (holder || /\bcopyright\b/i.test(heading));
    if (!isUnderOne && !isTerms) continue;
    legalIds.add(id);
    legal.push(...blocks.map(asPrinted));
  }
  const terms = legal.length > 0 ? legal.join('\n\n') : paragraph;
  return {
    ...(convention && { convention }),
    ...(copyright !== undefined && { copyright }),
    ...(terms !== undefined && { legal: terms }),
  };
}
