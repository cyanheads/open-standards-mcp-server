/**
 * @fileoverview Decides from a document's own words whether a word that a line's end divides has a hyphen.
 * @module src/services/sources/shared/pdf/hyphens
 */

import type { PageBlock } from './page-block.js';
import type { HyphenRule } from './text-lines.js';

/** Counts the words of a document. A word is divided at a hyphen when the document writes it whole more often than with the hyphen. */
export function hyphenRule(blocks: Iterable<PageBlock>): HyphenRule {
  const uses = new Map<string, number>();
  for (const block of blocks) {
    const lines =
      block.kind === 'table' ? block.rows.flatMap(({ cells }) => cells.flat()) : block.lines;
    for (const { text } of lines) {
      for (const [word] of text.toLowerCase().matchAll(/\p{L}+(?:-\p{L}+)*/gu)) {
        uses.set(word, (uses.get(word) ?? 0) + 1);
      }
    }
  }
  const count = (word: string) => uses.get(word.toLowerCase()) ?? 0;
  return { isDivided: (before, after) => count(before + after) > count(`${before}-${after}`) };
}
