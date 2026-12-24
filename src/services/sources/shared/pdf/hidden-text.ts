/**
 * @fileoverview Tells a scanned PDF page from a typeset one. A scanner's software lays the letters it takes the picture for over it, invisible, so that a reader can search them. Many are wrong, so they are not the publisher's words.
 * @module src/services/sources/shared/pdf/hidden-text
 */

import { getResolvedPDFJS } from 'unpdf';
import type { PDFPageProxy } from 'unpdf/pdfjs';

/** The text rendering mode of the PDF format that draws nothing. */
const INVISIBLE = 3;

/** Whether a page has text and draws none of it. Some typeset files have invisible spaces between words that show. */
export async function hasOnlyHiddenText(page: PDFPageProxy): Promise<boolean> {
  const { OPS } = await getResolvedPDFJS();
  const { argsArray, fnArray } = await page.getOperatorList();
  const saved: unknown[] = [];
  let mode: unknown;
  let hasText = false;
  for (const [i, operator] of fnArray.entries()) {
    // A drawing that stands in a page leaves the page's own mode as it was.
    if (operator === OPS.save || operator === OPS.paintFormXObjectBegin) saved.push(mode);
    else if (operator === OPS.restore || operator === OPS.paintFormXObjectEnd) mode = saved.pop();
    else if (operator === OPS.setTextRenderingMode) [mode] = argsArray[i] ?? [];
    else if (operator === OPS.showText) {
      if (mode !== INVISIBLE) return false;
      hasText = true;
    }
  }
  return hasText;
}
