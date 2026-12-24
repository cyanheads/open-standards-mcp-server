/**
 * @fileoverview The words of a Markdown file and of the sections read from it, to show that nothing was lost, added, or moved. It knows no Markdown beyond patterns for fences, links, and tags, and splits what is left at everything that isn't a letter or a digit.
 * @module tests/helpers/markdown-words
 */

import type { ParsedSection } from '../../src/domain/model.js';

const wordsIn = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/** A block between fences, in a list or a quote as well, and a code span that ends on its line or the next. */
const CODE =
  /^([ \t>]*(?:[-*+] )*)(`{3,}|~{3,})[^\n]*\n([\s\S]*?)^[ \t>]*\2[ \t]*$|(?<!`)(`+)(?!`)((?:(?!\n\s*\n)[\s\S])+?)(?<!`)\4(?!`)/gm;
/** Stands for a piece of code while the rest is cut. A character of Unicode's private use area is no letter. */
const HOLE = '\uE000';

/**
 * What a reader of the page doesn't see: comments, pictures, the targets of links, their definitions, and the numbers of a list. A definition is told from a footnote by its `^`.
 *
 * Tags go too, but for the `title` that a component shows.
 */
const HIDDEN: readonly (readonly [RegExp, string])[] = [
  [/<!--[\s\S]*?-->/g, ' '],
  [/!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])/g, ' '],
  [/^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*\S.*$/gm, ' '],
  [/\]\((?:[^()\n]|\([^()\n]*\))*\)/g, ' '],
  [/\](?:\[[^\]\n]*\])/g, ' '],
  [/^([ \t>]*(?:[-*+] )*)\d+[.)](?=[ \t])/gm, '$1'],
  [/^[ \t>]*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*$/gm, ' '],
  [/^:::[^\n]*$/gm, ' '],
  [/^[ \t]*<Badge\b[\s\S]*?<\/Badge>/gm, ' '],
  [/<[A-Z][A-Za-z]*\b[^<>]*?\btitle="([^"]*)"[^<>]*>/g, ' $1 '],
  [/<sup>(?=\d)/g, ' '],
  [/<\/?(?:sup|b|i|em|strong|code|span)\b[^<>]*>/g, ''],
  [/(?<!\\)<\/?[A-Za-z](?![\w.+-]*:)[^<>]*>/g, ' '],
  [/&(?:#x?[\da-f]+|[a-z]+);/gi, ' '],
];

/**
 * The words that a Markdown file shows, in order: the `title` of its front matter, and its text.
 *
 * @param leftOut What the document doesn't have, on purpose: patterns with the flag `g`, cut out before anything else.
 * @throws Error when one of them matches nothing, so that the list says no more than is true.
 */
export function markdownWords(text: string, leftOut: readonly RegExp[] = []): string[] {
  let page = text.replace(/\r\n?/g, '\n');
  for (const pattern of leftOut) {
    const rest = page.replace(pattern, '');
    if (rest === page) throw new Error(`Nothing in the file matches ${pattern}`);
    page = rest;
  }
  const front = /^\uFEFF?---\n([\s\S]*?)\n---\n/.exec(page);
  const title = /^title: *(.*)$/m.exec(front?.[1] ?? '')?.[1] ?? '';
  const codes: string[] = [];
  let body = page.slice(front?.[0].length ?? 0).replace(CODE, (...match) => {
    codes.push(match[3] ?? match[5]);
    return HOLE;
  });
  for (const [pattern, shown] of HIDDEN) body = body.replace(pattern, shown);
  return wordsIn(`${title}\n${body.replaceAll(HOLE, () => codes.shift() ?? '')}`);
}

/** The words of the sections in order. Numbers that the site counts are in no file, and are left out with `isCounted`. */
export const sectionWords = (sections: readonly ParsedSection[], isCounted = false): string[] =>
  sections.flatMap(({ blocks, heading, number = '' }) =>
    wordsIn([isCounted ? '' : number, heading, ...blocks.map(({ text }) => text)].join('\n')),
  );

/** What a file of TypeScript has that is no word of a type: imports, tags that file it under a heading or name an example, and where links lead. */
const NOT_SHOWN: readonly (readonly [RegExp, string])[] = [
  [/^import [\s\S]*?;$/gm, ''],
  [/^.*\* @example[^\n]*\n(?:[ \t]*\* \{@includeCode[^\n]*\n)?/gm, ''],
  [/@category .*$/gm, ''],
  [/@(?:internal|see|deprecated)\b/g, ''],
  [/\{@link\s+([^\s|}]*)\s*\|?\s*([^}]*)\}/g, ' $1 $2 '],
  [/\]\([^)]*\)/g, ' '],
];

/**
 * The words of a file of TypeScript types, sorted, since a document has the comments of the members after the code. Of a link, its words count, or its target when it has none.
 *
 * @param leftOut As for `markdownWords()`.
 */
export function typeWords(text: string, leftOut: readonly RegExp[] = []): string[] {
  let source = text.replace(/\{@link\s+[^\s|}]+(?:\s*\|\s*|\s+)([^\s}][^}]*)\}/g, '$1');
  for (const pattern of leftOut) {
    const rest = source.replace(pattern, '');
    if (rest === source) throw new Error(`Nothing in the file matches ${pattern}`);
    source = rest;
  }
  for (const [pattern, shown] of NOT_SHOWN) source = source.replace(pattern, shown);
  return wordsIn(source).sort();
}

/** The words of the types in a document, sorted. The path before a member's comment repeats what the code has. */
export const wordsOfTypes = (sections: readonly ParsedSection[]): string[] =>
  sections
    .flatMap(({ blocks }) =>
      blocks.flatMap(({ kind, terms, text }) =>
        wordsIn(kind === 'definition' ? text.slice(terms?.[0]?.length ?? 0) : text),
      ),
    )
    .sort();
