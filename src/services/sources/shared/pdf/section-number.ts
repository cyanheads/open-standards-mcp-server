/**
 * @fileoverview Splits a heading of a PDF into its number and its words.
 * @module src/services/sources/shared/pdf/section-number
 */

/** What stands between a number and the words after it. */
const BREAK = '\\.?[\\s:.—–-]*';

/** `4.5`, `1.`, `Section 3`, and `Chapter 2`, but not the day in `01 January 2007`. A space can be missing, as in `1.1Security Level 1`, or stand inside the number, as in `4. 11 Mitigation`. */
const NUMBER = new RegExp(
  `^(?:(?:Section|SECTION|Chapter|CHAPTER)\\s+)?(?!\\d{1,2}\\s\\p{L}+\\s\\d{4}$)(\\d{1,2}(?:\\s?\\.\\s?\\d{1,3})*)(?=\\.?(?:[\\s:—–]|\\p{Lu}\\p{Ll}|$))${BREAK}`,
  'u',
);
/** `Appendix A` and `Annex 2`. */
const APPENDIX = new RegExp(
  `^(?:appendix|annex)\\s+([a-z]|\\d{1,2})(?![\\p{L}\\p{N}])${BREAK}`,
  'iu',
);
/** `B.2.1` */
const IN_APPENDIX = new RegExp(
  `^([A-Z](?:\\.\\s?\\d{1,3})+)(?=\\.?(?:[\\s:—–]|\\p{Lu}|$))${BREAK}`,
  'u',
);

export interface NumberedHeading {
  /** Without its number, unless it is nothing else. */
  heading: string;
  /** `4.5`, `B`, `B.2.1`. */
  number?: string;
}

/** Reads the number that a heading begins with. */
export function readHeading(text: string): NumberedHeading {
  const printed = text.trim();
  const match = NUMBER.exec(printed) ?? APPENDIX.exec(printed) ?? IN_APPENDIX.exec(printed);
  const number = match?.[1]?.replace(/\s/g, '').toUpperCase();
  if (match === null || number === undefined) return { heading: printed };
  return { heading: printed.slice(match[0].length) || printed, number };
}
