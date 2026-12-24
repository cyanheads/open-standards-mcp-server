/**
 * @fileoverview Whether a stored text is still the latest one, and when it has to be checked again.
 * @module tests/services/library/text-standing.test
 */

import { describe, expect, it } from 'vitest';
import type { CatalogEntry } from '../../../src/domain/model.js';
import {
  currencyOfText,
  isCheckDue,
  isListedVersion,
  isSameVersion,
  isStillLatest,
} from '../../../src/services/library/text-standing.js';
import { at, DAY, HOUR, START } from '../catalog/catalog-world.js';

/** An entry whose list was read at the beginning. `isDraft` is false, so a text of Ecma's or GraphQL's doesn't change. */
const entry = (body: CatalogEntry['body'], more: Partial<CatalogEntry> = {}): CatalogEntry => ({
  aliases: [],
  body,
  currency: {
    checkedAt: at(0),
    isCurrent: true,
    isDraft: false,
    newerInSeries: [],
    status: 'Recommendation',
    supersededBy: [],
    updatedBy: [],
  },
  id: 'X',
  indexable: true,
  title: 'X',
  url: 'https://x.test/',
  ...more,
});

/** A text read `ms` after the beginning. */
const text = (version: string, ms: number) => ({ version, stamp: { readAt: at(ms) } });

describe('isSameVersion()', () => {
  it.each([
    ['2.0', '2.0', true],
    ['2008-08', '2008-08-12', true],
    ['2008', '2008-08-12', true],
    ['2008', '2008-08', true],
    ['2008-08', '2008-09-12', false],
    // Only a date can be cut short.
    ['1.2', '1.2-rc', false],
    ['05', '05-12', false],
    ['200', '2008-08', false],
    ['2008-0', '2008-08', false],
    ['2008-08-1', '2008-08-12', false],
  ])('%s and %s: %s', (a, b, isSame) => {
    expect([isSameVersion(a, b), isSameVersion(b, a)]).toEqual([isSame, isSame]);
  });
});

describe('isListedVersion()', () => {
  it('goes by the name or by the date', () => {
    const listed = { version: '3.1', published: '2024-05' };
    expect(
      ['3.1', '2024-05', '2024-05-09', '3.0', '2024-06-01'].map((v) => isListedVersion(listed, v)),
    ).toEqual([true, true, true, false, false]);
    expect(isListedVersion({}, '3.1')).toBe(false);
  });
});

describe('isStillLatest()', () => {
  const w3c = (published?: string, version?: string) =>
    entry('w3c', {
      ...(published !== undefined && { published }),
      ...(version !== undefined && { version }),
    });

  it.each([
    ['the date the list has', w3c('2020-01-01'), text('2020-01-01', -9 * DAY), true],
    [
      'the same date, which the list gives without its day',
      w3c('2020-01'),
      text('2020-01-01', -9 * DAY),
      true,
    ],
    ['an older date than the list’s', w3c('2026-12-20'), text('2020-01-01', -9 * DAY), false],
    ['the name the list has', w3c(undefined, '1.1'), text('1.1', -9 * DAY), true],
    ['another name, read before the list was', w3c(undefined, '1.2'), text('1.1', -1), false],
    [
      'another name, read after the list was: the publisher is ahead of it',
      w3c(undefined, '1.1'),
      text('1.2', 0),
      true,
    ],
    [
      'the name the list has, but a later date',
      w3c('2026-12-20', '1.1'),
      text('1.1', -9 * DAY),
      false,
    ],
    ['a list with neither a name nor a date', w3c(), text('1.1', -9 * DAY), true],
  ])('of a text that never changes: %s', (_, listed, stored, isLatest) => {
    expect(isStillLatest(stored, listed, START + HOUR)).toBe(isLatest);
  });

  it.each([
    ['a commit that no list has', '2020-01-01', -DAY, true],
    ['a list whose date is later than the text', '2026-12-24', -DAY, false],
    ['a list whose date is the day it was read', '2026-12-24', 0, true],
    ['a list whose month is the one it was read in', '2026-12', -DAY, true],
    ['a list whose date is ahead of the clock', '2026-12-25', -DAY, true],
  ])('of a text that changes in place: %s', (_, published, readAt, isLatest) => {
    const listed = entry('whatwg', { published });
    expect(isStillLatest(text('f00f00f', readAt), listed, START)).toBe(isLatest);
  });

  it('takes a date that was ahead for a change from its day on', () => {
    const listed = entry('whatwg', { published: '2026-12-25' });
    const stored = text('f00f00f', 0);
    const midnight = Date.parse('2026-12-25T00:00:00Z');
    expect([midnight - 1, midnight].map((now) => isStillLatest(stored, listed, now))).toEqual([
      true,
      false,
    ]);
  });
});

describe('currencyOfText()', () => {
  it('is the entry’s own for the latest text, and that of an older version once the list has moved on', () => {
    const listed = entry('w3c', { published: '2026-12-20' });
    expect(currencyOfText(text('2026-12-20', 0), listed, START)).toBe(listed.currency);
    expect(currencyOfText(text('2020-01-01', -9 * DAY), listed, START)).toMatchObject({
      isCurrent: false,
      newerInSeries: [{ document: 'X', version: '2026-12-20', inForce: true }],
    });
  });
});

describe('isCheckDue()', () => {
  const due = (listed: CatalogEntry, readAt: number, now = START) =>
    isCheckDue(text('x', readAt), listed, { now, refreshMs: DAY });

  it('is true of a text that can change once it is as old as its list’s interval', () => {
    const living = entry('whatwg');
    expect([-DAY + 1, -DAY].map((readAt) => due(living, readAt))).toEqual([false, true]);
    // The clock has been set back.
    expect([DAY - 1, DAY].map((readAt) => due(living, readAt))).toEqual([false, true]);
  });

  it('is never true of one that can’t', () => {
    expect(due(entry('ietf'), -99 * DAY)).toBe(false);
    const { isDraft: _, ...unknown } = entry('ecma').currency;
    const ecma = (isDraft?: boolean) =>
      entry('ecma', { currency: { ...unknown, ...(isDraft !== undefined && { isDraft }) } });
    // A draft can, and so can one of which nobody knows whether it is.
    expect([ecma(false), ecma(true), ecma()].map((each) => due(each, -99 * DAY))).toEqual([
      false,
      true,
      true,
    ]);
  });
});
