/**
 * @fileoverview Divides a piece of a PDF page's text that goes over the border between two cells. PDF.js makes one piece of two that stand closer to each other than about half their size.
 * @module src/services/sources/shared/pdf/divided-run
 */

import type { FontStyle } from './page-rows.js';
import type { TextRun } from './text-lines.js';

/** How far a letter can stand over a border, in points. */
const OVER = 0.5;

/** How wide some text is without any more space between its letters than their font has, in points. Undefined when the font doesn't say it of every letter. */
function widthOf(text: string, size: number, widths: readonly number[]): number | undefined {
  let sum = 0;
  for (const letter of text) {
    const width = widths[letter.codePointAt(0) ?? 0];
    if (width === undefined) return undefined;
    sum += width;
  }
  return (sum * size) / 1000;
}

/**
 * Divides a piece of text at the blank that a border goes through. A text that is too long for its cell has a letter there.
 *
 * @returns Undefined when no blank is there, or when the letters don't make up the width of the text, so that nothing says where one stands.
 */
export function divideAt(
  run: TextRun,
  border: number,
  { widths }: Pick<FontStyle, 'widths'> = {},
): [TextRun, TextRun] | undefined {
  const { size, start, text } = run;
  const end = start + run.width;
  const whole = widths && widthOf(text, size, widths);
  if (whole === undefined || Math.abs(run.width - whole) > size) return undefined;
  for (const { index } of text.matchAll(/(?<=\S)\s(?=\S)/g)) {
    const parts = [text.slice(0, index), text.slice(index + 1)] as const;
    const [before = 0, behind = 0] = parts.map((part) => widthOf(part, size, widths ?? []));
    if (start + before - OVER > border) return undefined;
    if (end - behind + OVER < border) continue;
    return [
      { ...run, text: parts[0], width: before },
      { ...run, start: end - behind, text: parts[1], width: behind },
    ];
  }
  return undefined;
}
