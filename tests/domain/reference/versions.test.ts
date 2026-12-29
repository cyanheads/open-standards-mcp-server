/**
 * @fileoverview The spellings of a date, an edition, and a draft number, and which of two versions is the later.
 * @module tests/domain/reference/versions
 */

import { describe, expect, it } from 'vitest';
import type { BodyId } from '../../../src/domain/model.js';
import {
  compareVersions,
  isLaterVersion,
  isoDate,
  lastDay,
  versionName,
} from '../../../src/domain/reference/versions.js';

describe('isoDate', () => {
  it.each([
    ['2026', '2026'],
    ['2026-09', '2026-09'],
    ['2026-09-05', '2026-09-05'],
    ['September 2026', '2026-09'],
    ['sep 2026', '2026-09'],
    ['Sep. 2026', '2026-09'],
    ['September, 2026', '2026-09'],
    ['May 2026', '2026-05'],
    ['September2026', '2026-09'],
    ['5 June 2018', '2018-06-05'],
    ['June 5, 2018', '2018-06-05'],
    ['Jun 5 2018', '2018-06-05'],
    ['29 February 2024', '2024-02-29'],
  ])('reads %j as %s', (printed, date) => {
    expect(isoDate(printed)).toBe(date);
  });

  it.each([
    '2021-02-30',
    '30 February 2024',
    '29 February 2023',
    '2026-13',
    '2026-00',
    '2026-09-00',
    '1959',
    '2101',
    '26',
    '2026-9',
    '2026-09-05T00:00',
    'Smarch 2026',
    '',
  ])('gives no date for %j', (printed) => {
    expect(isoDate(printed)).toBeUndefined();
  });

  // The four-letter "Sept." is how the Chicago and AP styles, and many bibliographies, shorten the month.
  it('reads "Sept." as September', () => {
    expect(isoDate('Sept. 2026')).toBe('2026-09');
    expect(isoDate('Sept 2026')).toBe('2026-09');
    expect(isoDate('Septem 2026')).toBeUndefined();
  });
});

describe('lastDay', () => {
  it.each([
    ['2026', '2026-12-31'],
    ['2026-06', '2026-06-30'],
    ['2024-02', '2024-02-29'],
    ['2023-02', '2023-02-28'],
    ['2026-06-05', '2026-06-05'],
  ])('ends %s on %s', (date, day) => {
    expect(lastDay(date)).toBe(day);
  });
});

describe('compareVersions', () => {
  it('goes number by number, and a missing number is 0', () => {
    const versions = ['3.1.1', '10', '2.0', '3.10', '3.9.9', '5.0'];
    const sorted = ['2.0', '3.1.1', '3.9.9', '3.10', '5.0', '10'];
    const order = (a: string, b: string) => compareVersions(a, b) ?? Number.NaN;
    expect(versions.toSorted(order)).toEqual(sorted);
    expect(versions.toReversed().toSorted(order)).toEqual(sorted);
    expect(compareVersions('2.0', '2')).toBe(0);
  });

  it('orders nothing that isn’t a number', () => {
    expect(compareVersions('draft', '3.1')).toBeUndefined();
    expect(compareVersions('3.1', '')).toBeUndefined();
    expect([isLaterVersion('draft', '3.1'), isLaterVersion('3.1', 'draft')]).toEqual([
      false,
      false,
    ]);
    expect([isLaterVersion('3.10', '3.9'), isLaterVersion('3.9', '3.9')]).toEqual([true, false]);
  });
});

describe('versionName', () => {
  it.each<[BodyId, string, string, string]>([
    // ECMA-262: the sixth edition was June 2015, and one has come out each year since.
    ['ecma', 'ECMA262', '2026', '2026'],
    ['ecma', 'ECMA262', '17th edition', '2026'],
    ['ecma', 'ECMA262', '17.0', '2026'],
    ['ecma', 'ECMA262', '6', '2015'],
    ['ecma', 'ECMA262', '5', '5.1'],
    ['ecma', 'ECMA262', '5.1', '5.1'],
    ['ecma', 'ECMA262', '3rd ed.', '3'],
    ['ecma', 'ECMA262', 'Draft', 'draft'],
    // ECMA-402: the second edition was June 2015.
    ['ecma', 'ECMA402', '13', '2026'],
    ['ecma', 'ECMA402', '13.0', '2026'],
    ['ecma', 'ECMA402', '13th edition', '2026'],
    ['ecma', 'ECMA402', '2', '2015'],
    ['ecma', 'ECMA402', '1st edition', '1'],
    ['ecma', 'ECMA402', '1', '1'],
    ['ecma', 'ECMA402', 'Draft', 'draft'],
    // ECMA-426 does not publish yearly: edition numbers stay numbers rather than mapping to years.
    ['ecma', 'ECMA426', '2024', '2024'],
    ['ecma', 'ECMA426', '2025', '2025'],
    ['ecma', 'ECMA426', '1st edition', '1'],
    ['ecma', 'ECMA426', '1.0', '1'],
    ['ecma', 'ECMA426', '5', '5'],
    ['ecma', 'ECMA426', '6', '6'],
    ['ecma', 'ECMA426', 'Draft', 'draft'],
    ['graphql', 'GRAPHQL', 'September 2026', '2026-09'],
    ['graphql', 'GRAPHQL', 'Draft', 'draft'],
    ['json-schema', 'JSONSCHEMA-CORE', 'Draft 7', 'draft-07'],
    ['json-schema', 'JSONSCHEMA-CORE', '7', 'draft-07'],
    ['json-schema', 'JSONSCHEMA-CORE', 'draft-07', 'draft-07'],
    ['json-schema', 'JSONSCHEMA-CORE', 'Draft 2020-12', '2020-12'],
    ['oasis', 'MQTT', '5', '5.0'],
    ['oasis', 'MQTT', 'v3.1.1', '3.1.1'],
    ['nist', 'SP800-53', 'Rev. 5', '5'],
    ['nist', 'SP800-53', 'Revision 5', '5'],
    ['nist', 'SP800-53', 'r5', '5'],
    ['nist', 'SP800-45', 'Version 2', '2'],
    // Only OASIS writes a `.0` that people leave out.
    ['openapi', 'OPENAPI', '3', '3'],
  ])('writes the %s version of %s printed %j as %s', (body, series, printed, version) => {
    expect(versionName(body, series, printed)).toBe(version);
  });

  it('knows no edition 256, and none between the numbers and the years', () => {
    expect(versionName('ecma', 'ECMA262', '256')).toBeUndefined();
    expect(versionName('ecma', 'ECMA262', '1999')).toBeUndefined();
    expect(versionName('ecma', 'ECMA426', '256')).toBeUndefined();
    expect(versionName('ecma', 'ECMA426', '1999')).toBeUndefined();
  });
});
