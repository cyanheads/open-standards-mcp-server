/**
 * @fileoverview Tells the header and footer of each printed page from the text of the document. A line is left out only for a reason that holds on several pages, or because it names its page.
 * @module src/services/sources/shared/page-furniture
 */

import { oneLine } from './one-line.js';
import { isBlank, type Line, type PrintedPages } from './printed-lines.js';

/** `[Page 12]`, `[page A-3]`. */
const PAGE_LABEL = /\[page\s+([a-z]-?\d{1,3}|\d{1,4}|[ivxlc]{1,7})\s*\]/i;
/** A page number by itself: `12`, `- 12 -`, `Page 12`, `iii`. For text without spaces around it. */
const PAGE_NUMBER = /^\W{0,3}(?:page\s{0,9})?(\d{1,3}|[ivxl]{1,6})\W{0,3}$/i;
/** What the header of an RFC prints. It counts alone, since an RFC of two pages has one header. "RFC: 793" is on a title page. */
const NAMES_RFC = /\bRFC[\s#-]{0,5}\d{1,4}\b/i;
/** `28 Aug 1980`. */
const DATE = /^\s*(?:\d{1,2}\s+)?[A-Z][a-z]{2,8}\.?\s+(?:\d{1,2},\s+)?19\d\d$/;
const MAX_HEADER_LINES = 4;

type Page = readonly Line[];

const pageNumberOf = (line: Line | undefined) =>
  line && PAGE_NUMBER.exec(line.text.trim())?.[1]?.toLowerCase();

/** Header lines differ from page to page only in their numbers. Empty for a line without letters, which is no evidence. */
const withoutDigits = (text: string) =>
  /\p{L}/u.test(text) ? oneLine(text.replace(/\d+/g, '#')) : '';

/** A line as the name of a section or a document, however it is set. */
const nameKey = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

function count(texts: Iterable<string>): Map<string, number> {
  const times = new Map<string, number>();
  for (const text of texts) if (text !== '') times.set(text, (times.get(text) ?? 0) + 1);
  return times;
}

/** Whether a number that stands in the same place on most pages goes up by one from page to page. */
function areNumbered(lines: readonly (Line | undefined)[]): boolean {
  const offsets = lines.map((line, i) => {
    const printed = pageNumberOf(line);
    return printed !== undefined && /^\d/.test(printed) ? String(Number(printed) - i) : '';
  });
  const enough = Math.max(3, lines.filter((line) => line !== undefined).length / 2);
  return [...count(offsets).values()].some((pages) => pages >= enough);
}

/**
 * Marks the headers. A header is made of up to four lines at the top of a page, before the first blank one. The first page that is printed has none.
 *
 * The RFC Editor's tool prints the first line of most pages in grey, whatever it says, so that alone is no reason.
 */
function leaveOutHeaders(all: readonly Page[], first: number): void {
  const pages = all.slice(first + 1);
  const runs = pages.map((page) => {
    const top = page.findIndex((line) => !isBlank(line));
    const end = page.findIndex((line, i) => i > top && isBlank(line));
    return top === -1 || top > 3 ? [] : page.slice(top, end === -1 ? undefined : end);
  });
  const names = count(all.flat().map(({ text }) => nameKey(text)));
  const areTopsNumbered = areNumbered(runs.map(([line]) => line));
  const times = count(
    runs.flatMap((run) => [
      ...new Set(run.slice(0, MAX_HEADER_LINES).map(({ text }) => withoutDigits(text))),
    ]),
  );
  const repeats = (line: Line) => times.get(withoutDigits(line.text)) ?? 0;
  // In a long document two pages can begin alike: "5.4.6  Characteristics of Class 2" and "5.4.8  … Class 4".
  const enough = Math.max(2, runs.length / 10);
  const isHeader = (line: Line, position: number) => {
    if (repeats(line) >= enough || PAGE_LABEL.test(line.text)) return true;
    // A heading can follow the header without a blank line. A header with a year in it can be marked as one.
    if (line.heading && !line.isGrey && !/\d{4}/.test(line.text)) return false;
    return (
      (line.isGrey && repeats(line) >= 2) ||
      (position === 0 && NAMES_RFC.test(line.text)) ||
      (position === 0 && areTopsNumbered && pageNumberOf(line) !== undefined)
    );
  };
  for (const run of runs) {
    for (const [i, line] of run.slice(0, MAX_HEADER_LINES).entries()) {
      line.isLeftOut = isHeader(line, i);
      if (!line.isLeftOut && run.length > MAX_HEADER_LINES) break;
    }
    // RFC 768 has the date above its name, and the open section below.
    const [date, name, section] = run;
    if (!date || !name || !DATE.test(date.text) || !NAMES_RFC.test(name.text)) continue;
    for (const line of [date, name]) line.isLeftOut = true;
    if (section && (names.get(nameKey(section.text)) ?? 0) > 1) section.isLeftOut = true;
  }
  // The name of the open section stands below the document's, and some sections are only one page long.
  for (let i = 1; i < MAX_HEADER_LINES; i++) {
    const lines = runs.flatMap((run) => {
      const line = run.length <= MAX_HEADER_LINES && run[i - 1]?.isLeftOut ? run[i] : undefined;
      return line && !line.heading ? [line] : [];
    });
    const areNames = 2 * lines.filter((line) => repeats(line) >= 2).length >= lines.length;
    if (areNames) for (const line of lines) line.isLeftOut = true;
  }
}

/** Marks the footers, and notes the number of each page that prints one there. */
function leaveOutFooters(pages: readonly Page[], printedIds: PrintedPages['printedIds']): void {
  const ends = pages.map((page) =>
    page.filter((line) => !isBlank(line) && !line.isLeftOut).slice(-2),
  );
  const last = ends.map((lines) => lines.at(-1));
  const times = count(last.map((line) => withoutDigits(line?.text ?? '')));
  const enough = Math.max(3, last.filter((line) => line !== undefined).length / 2);
  const areBottomsNumbered = areNumbered(last);
  for (const [i, line] of last.entries()) {
    if (line === undefined) continue;
    const labelled = ends[i]?.findLast(({ text }) => PAGE_LABEL.test(text));
    const number = areBottomsNumbered ? pageNumberOf(line) : undefined;
    const isRepeated = (times.get(withoutDigits(line.text)) ?? 0) >= enough;
    if (labelled) labelled.isLeftOut = true;
    else if (number !== undefined || isRepeated) line.isLeftOut = true;
    const printed = labelled ? PAGE_LABEL.exec(labelled.text)?.[1]?.toLowerCase() : number;
    if (printed !== undefined) printedIds[i] = `page-${printed}`;
  }
}

/** Marks the header and footer of every page. */
export function leaveOutPageFurniture({ lines, pageIds, printedIds }: PrintedPages): void {
  const pages: Line[][] = pageIds.map(() => []);
  for (const line of lines) pages[line.page]?.push(line);
  // A page can be empty before the first one that is printed.
  const first = pages.findIndex((page) => !page.every(isBlank));
  leaveOutHeaders(pages, first);
  leaveOutFooters(pages, printedIds);
}
