/**
 * @fileoverview The lines of a PDF's table of contents, and how to tell them from other text that a file gives their tag.
 * @module src/services/sources/shared/pdf/contents
 */

import type { PageBlock, TextBlock } from './page-block.js';

/** The text of a block, with its mark. */
export const printed = (block: TextBlock): string =>
  [block.marker ?? '', ...block.lines.map(({ text }) => text)].join(' ');

/** A line of a contents list without the page number at its end: `12`, `iv`, `2-3`, or `A-1`. */
export function withoutPage(line: string): string {
  const text = line.trimEnd();
  const page = /[.\s·…_](?:(?:[A-Z]|\d+)-)?(?:\d+|[ivxl]+)$/i.exec(text.slice(-12))?.[0] ?? '';
  return text.slice(0, text.length - page.length);
}

/** Makes paragraphs of a page's contents lines when most of them end without a page number. SP 800-53 Rev. 4 gives the tag to 125 paragraphs of its body. */
export function settleContents(blocks: readonly PageBlock[]): readonly PageBlock[] {
  let [paged, unpaged] = [0, 0];
  for (const block of blocks) {
    if (block.kind !== 'contents') continue;
    const line = printed(block).trimEnd();
    if (withoutPage(line) === line) unpaged++;
    else paged++;
  }
  if (paged >= unpaged) return blocks;
  return blocks.map((block) =>
    block.kind === 'contents' ? { ...block, kind: 'paragraph' } : block,
  );
}
