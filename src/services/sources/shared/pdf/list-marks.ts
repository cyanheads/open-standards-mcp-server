/**
 * @fileoverview The marks that stand before the items of a list: bullets, which say nothing more, and numbers, which are kept.
 * @module src/services/sources/shared/pdf/list-marks
 */

import type { TextLine } from './text-lines.js';

/** Marks that only say "item". Files made with Word use private-use characters and control characters for some of them. */
const BULLET = new RegExp(
  `^(?:[•●▪■◦○□➢➤✓❖§*·–—-]|o(?=\\s|$)|[${String.fromCodePoint(0xe000)}-${String.fromCodePoint(0xf8ff)}]|${String.fromCodePoint(0xfffd)})(?:\\s+|$)`,
  'u',
);
/** A mark that stands before an item and nowhere else. A dash or an asterisk can begin a line of running text, too. */
const ONLY_BULLET = new RegExp(
  `^\\s*(?:[•●▪■◦○□➢➤✓❖${String.fromCodePoint(0xe000)}-${String.fromCodePoint(0xf8ff)}](?:\\s|$)|o\\s+\\S)`,
  'u',
);
/** Whether a line can only be the first of a list item. */
export const beginsItem = ({ text }: TextLine): boolean => ONLY_BULLET.test(text);

/** `1.`, `a)`, `(iii)`, `[12]`. */
const ORDINAL = /^(?:\(?(?:\d{1,3}|[a-z]|[ivxl]{1,6})[.)]|\[[^\]\s]{1,12}\])(?=\s|$)/i;

/** The number in the label of a list item. Empty when the label is a bullet. */
export const numberOf = (label: string): string => label.replace(BULLET, '').trim();

/** The mark that a line begins with, and the line without it. */
export interface MarkedLine {
  /** Absent for a bullet. */
  number?: string;
  rest: TextLine;
}

/** Splits the mark from a line that begins with one. */
export function readMark(line: TextLine): MarkedLine | undefined {
  const printed = line.text.trimStart();
  const bullet = BULLET.exec(printed)?.[0];
  const number = bullet === undefined ? ORDINAL.exec(printed)?.[0] : undefined;
  const mark = bullet ?? number;
  if (mark === undefined) return undefined;
  const cut = line.text.length - printed.length + mark.length;
  const { raised, ...plain } = line;
  const rest: TextLine = {
    ...plain,
    text: line.text.slice(cut),
    ...(raised && {
      raised: raised.map((each) => ({ ...each, start: each.start - cut, end: each.end - cut })),
    }),
  };
  return { rest, ...(number !== undefined && { number }) };
}

/** One way to read a number of a list: `(c)` is the third letter, and `(i)` the ninth or the first Roman number. */
export interface Ordinal {
  /** What the numbers of one list share: `(#)` or `a.`. */
  style: string;
  value: number;
}

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];

/** Every way to read a number as a step of a sequence. */
export function readOrdinal(number: string): Ordinal[] {
  const [, before = '', text = '', after = ''] = /^(\(?)(\d+|[a-z]+)([.)])$/i.exec(number) ?? [];
  if (text === '') return [];
  const style = (sign: string) => `${before}${sign}${after}`;
  if (/^\d/.test(text)) return [{ style: style('1'), value: Number(text) }];
  const isUpper = text === text.toUpperCase();
  const lower = text.toLowerCase();
  const roman = ROMAN.indexOf(lower) + 1;
  return [
    ...(lower.length === 1
      ? [{ style: style(isUpper ? 'A' : 'a'), value: lower.charCodeAt(0) - 96 }]
      : []),
    ...(roman > 0 ? [{ style: style(isUpper ? 'I' : 'i'), value: roman }] : []),
  ];
}
