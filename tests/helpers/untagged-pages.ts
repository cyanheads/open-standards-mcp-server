/**
 * @fileoverview Reads the excerpts in `tests/fixtures/pdf/untagged/` page by page, before anything is joined into sections, and writes a page down so that it can be compared with the printed one.
 * @module tests/helpers/untagged-pages
 */

import { getDocumentProxy } from 'unpdf';
import type { PageText } from '../../src/services/sources/shared/pdf/furniture.js';
import type { PageBlock } from '../../src/services/sources/shared/pdf/page-block.js';
import { readPageContent } from '../../src/services/sources/shared/pdf/page-content.js';
import { readFontStyles } from '../../src/services/sources/shared/pdf/page-rows.js';
import { readPageRules } from '../../src/services/sources/shared/pdf/page-rules.js';
import {
  type PdfLayout,
  readUntaggedPages,
  type UntaggedPage,
} from '../../src/services/sources/shared/pdf/untagged-page.js';
import { fixtureBytes, fixtureText } from './fixtures.js';
import { brief } from './pdf-pages.js';

/** What PDF.js gives for each page of an excerpt. */
async function untaggedPages(path: string, layout: PdfLayout = {}): Promise<UntaggedPage[]> {
  const document = await getDocumentProxy(fixtureBytes(path), {
    fontExtraProperties: true,
    verbosity: 0,
  });
  const pages: UntaggedPage[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const content = await readPageContent(page);
    const runs = content.items.flatMap((item) => (item.type === 'text' ? [item.run] : []));
    pages.push({
      content,
      styles: await readFontStyles(page, runs),
      ...(layout.hasRuledTables && { rules: await readPageRules(page) }),
    });
  }
  await document.loadingTask.destroy();
  return pages;
}

/** The blocks of each page of an excerpt. */
export const readUntagged = async (path: string, layout: PdfLayout = {}): Promise<PageText[]> =>
  readUntaggedPages(await untaggedPages(path, layout), layout);

const joined = (lines: readonly { text: string }[]) =>
  lines
    .map(({ text }) => text.trim())
    .join(' ')
    .replace(/\s+/g, ' ');

/** The whole text of a block, a line of it after another: its mark, its term, and its cells. */
export const textOf = (block: PageBlock): string =>
  block.kind === 'table'
    ? block.rows.map(({ cells }) => cells.map(joined).join(' | ')).join('\n')
    : joined([{ text: block.marker ?? '' }, ...(block.term ?? []), ...block.lines]).trim();

/**
 * A block in one line: `list_item [2.] 3 The first words … and the last`. The number is that of its printed lines, and a heading has its level first: `heading 2`.
 */
export function blockLine(block: PageBlock): string {
  if (block.kind === 'table') return `table ${block.rows.length} ${brief(textOf(block))}`;
  const { kind, level, lines, marker, term } = block;
  return [
    kind,
    ...(level === undefined ? [] : [level]),
    ...(marker === undefined ? [] : [`[${marker}]`]),
    ...(term === undefined ? [] : [`<${joined(term)}>`]),
    ...(kind === 'heading' || kind === 'contents' ? [] : [lines.length]),
    brief(joined(lines)),
  ].join(' ');
}

const wordsIn = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * The words of each page of an excerpt in the order they are printed, as `pdftotext -layout` gives them in the file beside it.
 *
 * @param leftOut What is no text of a page, on purpose: patterns with the flags `gm`.
 * @throws Error when one of them matches nothing, so that the list says no more than is true.
 */
export function printedWords(path: string, leftOut: readonly RegExp[] = []): string[][] {
  const text = fixtureText(path.replace(/pdf$/, 'txt')).replace(/\f$/, '');
  let pages = text.split('\f');
  for (const pattern of leftOut) {
    const rest = pages.map((page) => page.replace(pattern, ' '));
    if (rest.every((page, i) => page === pages[i])) {
      throw new Error(`Nothing on the pages matches ${pattern}`);
    }
    pages = rest;
  }
  return pages.map(wordsIn);
}

/** The words of each page's blocks, in order. */
export const readWords = (pages: readonly PageText[]): string[][] =>
  pages.map(({ blocks }) => blocks.flatMap((block) => wordsIn(textOf(block))));
