/**
 * @fileoverview The spellings of a version: dates in full or in part, edition numbers, month names, and draft numbers, each brought to the form the catalog's ids and versions use.
 * @module src/domain/reference/versions
 */

import type { BodyId } from '../model.js';

const MONTHS: readonly string[] = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

/** A month's name or its first three letters, as part of a larger pattern, and `Sept`. */
const MONTH = `(${MONTHS.map((name) => `${name.slice(0, 3)}(?:${name.slice(3)})?`).join('|')}|sept)\\.?`;
const MONTH_YEAR = new RegExp(`^${MONTH},? ?(\\d{4})$`, 'i');
const DAY_MONTH_YEAR = new RegExp(`^(\\d{1,2}) ${MONTH},? (\\d{4})$`, 'i');
const MONTH_DAY_YEAR = new RegExp(`^${MONTH} (\\d{1,2}),? (\\d{4})$`, 'i');

const monthNumber = (name: string) =>
  String(MONTHS.findIndex((month) => month.startsWith(name.slice(0, 3).toLowerCase())) + 1);

/** `YYYY`, `YYYY-MM`, or `YYYY-MM-DD` for a date in numbers or with the month's English name. Undefined for text that isn't a date, for one that doesn't exist, such as 30 February, and for a year before `earliest`: no standard here is older than 1960, and four digits in a citation are often a number. */
export function isoDate(text: string, earliest = 1960): string | undefined {
  const iso = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(text);
  const monthYear = MONTH_YEAR.exec(text);
  const dayMonthYear = DAY_MONTH_YEAR.exec(text);
  const monthDayYear = MONTH_DAY_YEAR.exec(text);
  const [year, month, day] = iso
    ? [iso[1], iso[2], iso[3]]
    : monthYear
      ? [monthYear[2], monthNumber(monthYear[1] ?? ''), undefined]
      : dayMonthYear
        ? [dayMonthYear[3], monthNumber(dayMonthYear[2] ?? ''), dayMonthYear[1]]
        : monthDayYear
          ? [monthDayYear[3], monthNumber(monthDayYear[1] ?? ''), monthDayYear[2]]
          : [];
  if (year === undefined || +year < earliest || +year > 2100) return undefined;
  if (month === undefined) return year;
  if (+month < 1 || +month > 12) return undefined;
  const yearMonth = `${year}-${month.padStart(2, '0')}`;
  if (day === undefined) return yearMonth;
  if (+day < 1 || +day > daysIn(+year, +month)) return undefined;
  return `${yearMonth}-${day.padStart(2, '0')}`;
}

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The last day of a date from `isoDate()`: `2026-06` ends on `2026-06-30`. */
export function lastDay(date: string): string {
  const [year = '', month = '12', day] = date.split('-');
  return `${year}-${month}-${day ?? daysIn(+year, +month)}`;
}

/** Compares `5.0` with `3.1.1` number by number. Undefined unless both are numbers joined by dots. */
export function compareVersions(a: string, b: string): number | undefined {
  if (!/^\d+(?:\.\d+)*$/.test(a) || !/^\d+(?:\.\d+)*$/.test(b)) return undefined;
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Whether a released version is higher than another. None is higher than `draft`. */
export const isLaterVersion = (version: string, other: string): boolean =>
  (compareVersions(version, other) ?? 0) > 0;

/** Whether a released version is one of those after `older`, up to `newer`. */
export const isAfterUpTo = (version: string, older: string, newer: string): boolean =>
  isLaterVersion(version, older) && !isLaterVersion(version, newer);

/** Yearly Ecma standards whose edition numbers map directly to publication years from `firstYearly` on. */
export const ECMA_YEARLY: ReadonlyMap<string, readonly [firstYearly: number, offset: number]> =
  new Map([
    ['ECMA262', [6, 2009]],
    ['ECMA402', [2, 2013]],
  ]);

/**
 * The year that names an edition of ECMA-262 or ECMA-402. The sixth edition of the one was June 2015 and the second of the other too, and each has had one a year since. Earlier editions and non-yearly standards keep their number, and the fifth of ECMA-262 is read in its corrected form, 5.1.
 */
function ecmaYear(series: string, edition: string): string | undefined {
  const number = Number(edition);
  if (number >= 2009 && number <= 2100) return edition;
  if (number > 60) return undefined;
  const yearly = ECMA_YEARLY.get(series);
  if (yearly && number >= yearly[0]) return String(yearly[1] + number);
  return series === 'ECMA262' && number === 5 ? '5.1' : edition;
}

/**
 * A printed version as the catalog writes it: `Rev. 5` is `5`, `17th edition` of ECMA-262 is `2026`, `September 2026` of GraphQL is `2026-09`, `Draft 7` of JSON Schema is `draft-07`, and `5` of MQTT is `5.0`. Undefined for a number that can't be an edition of the series.
 */
export function versionName(body: BodyId, series: string, printed: string): string | undefined {
  const text = printed.trim().replace(/^(?:version|ver\.?|v|revision|rev\.?|r)[ -]?(?=\d)/i, '');
  switch (body) {
    case 'ecma':
      return /^\d/.test(text)
        ? ecmaYear(series, text.replace(/(?:st|nd|rd|th)?(?: ed(?:ition|\.)?)?$/i, ''))?.replace(
            /^(\d+)\.0$/,
            '$1',
          )
        : text.toLowerCase();
    case 'graphql':
      return isoDate(text) ?? text.toLowerCase();
    case 'json-schema': {
      const number = /^(?:draft[ -]?)?0?(\d{1,2})$/i.exec(text)?.[1];
      if (number !== undefined) return `draft-${number.padStart(2, '0')}`;
      return text.toLowerCase().replace(/^draft[ -]?(?=\d{4})/, '');
    }
    case 'oasis':
      return /^\d$/.test(text) ? `${text}.0` : text.toLowerCase();
    default:
      return text.toLowerCase();
  }
}
