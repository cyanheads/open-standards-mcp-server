/**
 * @fileoverview The words a standard states requirements with: which spellings count, and what each one asks for.
 * @module src/domain/keywords
 */

import type { KeywordConvention, RequirementStrength } from './model.js';

/** One requirement keyword in a text. */
export interface KeywordMatch {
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

/**
 * Every requirement keyword in a text, in order.
 *
 * With the case rule `upper`, only those in capitals. With `any`, or with no convention, a lowercase one counts too.
 */
export function findKeywords(
  text: string,
  caseRule: KeywordConvention['caseRule'] = 'any',
): KeywordMatch[] {
  const matches: KeywordMatch[] = [];
  for (const { 0: written, index: start } of text.matchAll(KEYWORD)) {
    const keyword = written.replace(/\s+/g, ' ');
    const strength = keywordStrength(keyword);
    // The words are at most three letters of `not` and one keyword, which decides.
    const upper = /(?:MUST|SHALL|SHOULD|MAY|NEED|REQUIRED|RECOMMENDED|OPTIONAL)/.test(keyword);
    const end = start + written.length;
    if (strength === undefined || (caseRule === 'upper' && !upper)) continue;
    if (isMonth(keyword, text.slice(end, end + 8))) continue;
    if (!upper && /^need/i.test(keyword)) continue;
    matches.push({ start, end, text: keyword, strength, upper });
  }
  return matches;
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
