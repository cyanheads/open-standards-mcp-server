/**
 * @fileoverview The words a standard states requirements with: which spellings count, and what each one asks for.
 * @module src/domain/keywords
 */

import type { KeywordConvention, RequirementStrength } from './model.js';

/** One requirement keyword in a text. */
export interface KeywordMatch {
  /** In lowercase, and only a word about a noun: "an optional name", "the fields required for it". It asks for nothing. */
  describes: boolean;
  end: number;
  start: number;
  strength: RequirementStrength;
  /** As written, with one space between two words. */
  text: string;
  /** Written in capitals, so that it counts whatever the document says of case. */
  upper: boolean;
}

/**
 * Longer forms first. `MUST not` is a prohibition in every document that writes it, so the case of `not` makes no difference.
 *
 * `MAY NOT`, `NOT REQUIRED`, and `NOT OPTIONAL` are in no convention. They are matched whole because the short form alone would say the opposite. `NEED NOT` is a keyword of NIST SP 800-63-4, and ordinary prose in lowercase.
 *
 * A word joined to another by a hyphen is a name: `must-revalidate`, `MUST-23`.
 */
const KEYWORD =
  /(?<!\w)(?<!\w-)(?:(?:MUST|SHALL|SHOULD|MAY)(?:\s+NOT)?|NEED\s+NOT|(?:NOT\s+)?(?:REQUIRED|RECOMMENDED|OPTIONAL))(?!-?\w)/gi;

const STRENGTHS: ReadonlyMap<string, RequirementStrength> = new Map([
  ['MUST', 'must'],
  ['SHALL', 'must'],
  ['REQUIRED', 'must'],
  ['NOT OPTIONAL', 'must'],
  ['MUST NOT', 'must_not'],
  ['SHALL NOT', 'must_not'],
  ['SHOULD', 'should'],
  ['RECOMMENDED', 'should'],
  ['SHOULD NOT', 'should_not'],
  ['NOT RECOMMENDED', 'should_not'],
  ['MAY', 'may'],
  ['MAY NOT', 'may'],
  ['OPTIONAL', 'may'],
  ['NOT REQUIRED', 'may'],
  ['NEED NOT', 'may'],
]);

/** What a keyword asks for, whatever its case. Undefined for any other word. */
export function keywordStrength(keyword: string): RequirementStrength | undefined {
  return STRENGTHS.get(keyword.replace(/\s+/g, ' ').toUpperCase());
}

/** `May 2017`, `25 May, 2001`: a month, since the verb stands before a word in lowercase. */
const isMonth = (keyword: string, rest: string) => keyword === 'May' && !/^\s+\p{Ll}/u.test(rest);

/** The words that are adjectives too. */
const ADJECTIVE = /(?:REQUIRED|RECOMMENDED|OPTIONAL)$/i;
const ADVERBS =
  '(?:(?:\\p{L}+ly|all|also|always|both|either|even|most|neither|never|no longer|not|now|often|only|sometimes|still|then|therefore|thus)\\s+){0,2}';
/** The end of the text before one of them that says it of something: "is not", "are strongly", "is required or", "has been made", "nor are they". */
const SAID_OF = new RegExp(
  `\\b(?:are|be|been|being|is|was|were|becomes?|remains?|considered|makes? it)\\s+(?:(?:it|they)\\s+)?${ADVERBS}(?:(?:left|made)\\s+|\\p{L}+,?\\s+(?:and|but|nor|or)\\s+${ADVERBS})?$`,
  'iu',
);
/** The end of the text before one that is negated from a distance: "is not generally". */
const NEGATED = /\b(?:never|no longer|not)\s+(?:\p{L}+ly\s+|always\s+)?$/iu;

/** Whether one stands by itself, as in a table cell or the "Required." that opens a description. Asterisks around it are Markdown's, and one after a space isn't: AMQP has fields of the type `optional *`. */
const isAlone = (before: string, after: string) =>
  /(?:^|[.!?:;|([\n\t]) *\**$/.test(before) && /^\** *(?:$|[.:;,|)\]\n\t])/.test(after);

/** Every requirement keyword in a text, in order and in any case. `keywordRule()` says which of them a document counts. */
export function findKeywords(text: string): KeywordMatch[] {
  const matches: KeywordMatch[] = [];
  for (const { 0: written, index: start } of text.matchAll(KEYWORD)) {
    const keyword = written.replace(/\s+/g, ' ');
    const isAdjective = ADJECTIVE.test(keyword);
    // Room for the longest form that is looked for.
    const before = isAdjective ? text.slice(Math.max(0, start - 60), start) : '';
    const isNegated = isAdjective && !/^not\b/i.test(keyword) && NEGATED.test(before);
    const strength = keywordStrength(isNegated ? `NOT ${keyword}` : keyword);
    // The words are at most three letters of `not` and one keyword, which decides.
    const upper = /(?:MUST|SHALL|SHOULD|MAY|NEED|REQUIRED|RECOMMENDED|OPTIONAL)/.test(keyword);
    const end = start + written.length;
    if (strength === undefined) continue;
    if (isMonth(keyword, text.slice(end, end + 8))) continue;
    if (!upper && /^need/i.test(keyword)) continue;
    const describes =
      isAdjective && !upper && !SAID_OF.test(before) && !isAlone(before, text.slice(end, end + 8));
    matches.push({ start, end, text: keyword, strength, upper, describes });
  }
  return matches;
}

/** `SHALL` of `shall not`: a document that names one of the two means both. */
const plainForm = (keyword: string) => keyword.toUpperCase().replace(/^NOT\s+|\s+NOT$/, '');

/**
 * Whether a document counts a keyword found in it. One in capitals always counts. One in lowercase does in a document without a convention, and in one whose convention makes nothing of case, when it names the word: FAPI 2.0 names "shall", "should", "may", and "can", so that its "required" is plain prose. One that only describes a noun never does.
 */
export function keywordRule(
  convention: KeywordConvention | undefined,
): (keyword: KeywordMatch) => boolean {
  if (convention === undefined) return ({ describes }) => !describes;
  const { caseRule, quote } = convention;
  if (caseRule === 'upper') return ({ upper }) => upper;
  const words = convention.words ?? Array.from(quote.matchAll(KEYWORD), ([written]) => written);
  const named = new Set(words.map(plainForm));
  return ({ describes, text, upper }) => upper || (!describes && named.has(plainForm(text)));
}

const RANK: Record<RequirementStrength, number> = {
  must: 2,
  must_not: 2,
  should: 1,
  should_not: 1,
  may: 0,
};

/** The one strength of a sentence with several keywords: the strictest, and the first of two that are as strict. */
export function strictest(
  strengths: readonly RequirementStrength[],
): RequirementStrength | undefined {
  return strengths.reduce<RequirementStrength | undefined>(
    (kept, next) => (kept !== undefined && RANK[kept] >= RANK[next] ? kept : next),
    undefined,
  );
}
