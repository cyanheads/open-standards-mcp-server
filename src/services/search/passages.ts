/**
 * @fileoverview What to show of a section that a search found: one block in the publisher's words, cut at the ends of sentences or lines when it is long.
 * @module src/services/search/passages
 */

import type { Block, ParsedSection } from '../../domain/model.js';
import { type SentenceSpan, splitSentences } from '../../domain/sentences.js';
import { blockMatches, type TextMatch } from '../store/search-store.js';

/** A block longer than this is cut, in UTF-16 units. */
const LONGEST_UNCUT = 700;

/** Part of one block, or all of it. */
export interface Passage {
  block: Block;
  /** A slice of `block.text`. */
  text: string;
  /** Whether it is the block's whole text. */
  whole: boolean;
}

function splitLines(text: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  let start = 0;
  for (const line of text.split('\n')) {
    if (line.trim() !== '') spans.push([start, start + line.length]);
    start += line.length + 1;
  }
  return spans;
}

/** The terms in each span. Both are in the order of the text. A phrase counts where it starts. */
function termsBySpan(
  spans: readonly SentenceSpan[],
  matches: readonly TextMatch[],
): ReadonlySet<number>[] {
  const terms = spans.map(() => new Set<number>());
  let at = 0;
  for (const match of matches) {
    while (at < spans.length - 1 && (spans[at]?.[1] ?? 0) <= match.start) at += 1;
    for (const term of match.terms) terms[at]?.add(term);
  }
  return terms;
}

/**
 * The spans to show, as positions of the first and the last: the shortest run with the most terms that fits, the earliest of several, and then as many beside it on both sides as fit too. A span that is too long by itself is shown alone.
 */
function bestRun(
  spans: readonly SentenceSpan[],
  terms: readonly ReadonlySet<number>[],
): { first: number; last: number } {
  const fits = (first: number, last: number) => {
    const [start, end] = [spans[first]?.[0], spans[last]?.[1]];
    return start !== undefined && end !== undefined && end - start <= LONGEST_UNCUT;
  };
  /** How many spans of the run have each term. */
  const counts = new Map<number, number>();
  let best = { first: 0, last: 0, terms: 0 };
  let first = 0;
  for (const [last, own] of terms.entries()) {
    for (const term of own) counts.set(term, (counts.get(term) ?? 0) + 1);
    for (; first < last; first += 1) {
      const leaving = [...(terms[first] ?? [])];
      const isSpare = leaving.every((term) => (counts.get(term) ?? 0) > 1);
      if (!isSpare && fits(first, last)) break;
      for (const term of leaving) {
        const left = (counts.get(term) ?? 0) - 1;
        if (left === 0) counts.delete(term);
        else counts.set(term, left);
      }
    }
    if (counts.size > best.terms) best = { first, last, terms: counts.size };
  }

  let { last } = best;
  first = best.first;
  for (let grew = true; grew; ) {
    grew = false;
    if (fits(first, last + 1)) {
      last += 1;
      grew = true;
    }
    if (fits(first - 1, last)) {
      first -= 1;
      grew = true;
    }
  }
  return { first, last };
}

/** Cuts a long block to whole sentences around its matches, or to whole lines in code and tables. */
function cut(block: Block, matches: readonly TextMatch[]): Passage {
  const { kind, text } = block;
  const whole = { block, text, whole: true };
  if (text.length <= LONGEST_UNCUT) return whole;
  const spans = kind === 'code' || kind === 'table' ? splitLines(text) : splitSentences(text);
  const { first, last } = bestRun(spans, termsBySpan(spans, matches));
  const [start, end] = [spans[first]?.[0] ?? 0, spans[last]?.[1] ?? text.length];
  const isAll = text.slice(0, start).trim() === '' && text.slice(end).trim() === '';
  return isAll ? whole : { block, text: text.slice(start, end), whole: false };
}

/** Below 0 when the first number that differs is lower in `a`. Both have the same length. */
const firstDifference = (a: readonly number[], b: readonly number[]) =>
  a.map((count, i) => count - (b[i] ?? 0)).find((difference) => difference !== 0) ?? 0;

/**
 * The passage for a hit: the block with the most of the query's terms. Of several with as many, it is the one whose terms fewer blocks of the section have, since a word that every block has tells none of them apart, and then the first. When the terms are only in the heading or in the names around it, the first block with a word in it.
 *
 * `matches` are places in the text of the section, as `SectionHit` has them. Undefined when the section has no text of its own.
 */
export function passageOf(
  section: Pick<ParsedSection, 'blocks'>,
  matches: readonly TextMatch[],
): Passage | undefined {
  const inBlocks = blockMatches(section, matches);
  const found = section.blocks.flatMap((block, i) => {
    const own = inBlocks[i] ?? [];
    const terms = new Set(own.flatMap((match) => match.terms));
    return terms.size === 0 ? [] : [{ block, matches: own, terms }];
  });
  /** How many blocks have each term. */
  const counts = new Map<number, number>();
  for (const { terms } of found) {
    for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  const [best] = found
    .map((each) => ({
      ...each,
      rarity: Array.from(each.terms, (term) => counts.get(term) ?? 0).sort((a, b) => a - b),
    }))
    .sort((a, b) => b.terms.size - a.terms.size || firstDifference(a.rarity, b.rarity));
  if (best) return cut(best.block, best.matches);
  const readable = section.blocks.find(({ text }) => /[\p{L}\p{N}]/u.test(text));
  return readable && cut(readable, []);
}
