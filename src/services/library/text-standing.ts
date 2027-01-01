/**
 * @fileoverview Whether a stored text is still the latest one of its document, and when it has to be checked with the publisher again.
 * @module src/services/library/text-standing
 */

import { canTextChange } from '../../domain/bodies.js';
import { currencyFor } from '../../domain/currency.js';
import type { CatalogEntry, Currency, DocumentVersion, SourceStamp } from '../../domain/model.js';

/** What the publisher's list says of the latest text. */
type Listed = Pick<CatalogEntry, 'body' | 'currency' | 'published' | 'version'>;

/** A text that is stored, or was just read. */
export interface DatedText {
  stamp: SourceStamp;
  status?: string;
  version: string;
}

/** Whether two names mean one version. Of a date, a list can give the month alone, or the day only some of the time: `2008-08` and `2008-08-12` are the same. */
export function isSameVersion(a: string, b: string): boolean {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return long === short || (/^\d{4}(?:-\d\d)?$/.test(short) && long.startsWith(`${short}-`));
}

/** Whether a date is after a moment, ISO 8601, as far as its precision tells. */
const isAfter = (date: string, moment: string) => date > moment.slice(0, date.length);

/** Whether a version is the one the list gives for the entry, by its name or its date. */
export function isListedVersion(
  { published, version: listed }: Pick<CatalogEntry, 'published' | 'version'>,
  version: string,
): boolean {
  return version === listed || (published !== undefined && isSameVersion(version, published));
}

/**
 * Whether a text that was read as the latest still is, by what the list says now. A text that changes in place can be the latest one and out of date: `isCheckDue()` tells.
 *
 * `now` is in epoch milliseconds.
 */
export function isStillLatest({ stamp, version }: DatedText, entry: Listed, now: number): boolean {
  const { currency, published, version: listed } = entry;
  if (entry.body === 'opentelemetry') return version === listed;
  if (published !== undefined) {
    if (isSameVersion(version, published)) return true;
    // A date ahead of the clock says nothing yet. It counts from its day on, once.
    const isOut = !isAfter(published, new Date(now).toISOString());
    if (isOut && isAfter(published, stamp.readAt)) return false;
  }
  // Such a text can carry a commit for its version, which no list has.
  if (version === listed || canTextChange(entry)) return true;
  // What the publisher served after the list was read is at least as new as the list.
  return (published ?? listed) === undefined || stamp.readAt >= currency.checkedAt;
}

/** The standing of a text that was read as the latest: that of an older version once the list has moved past it. `now` is in epoch milliseconds. */
export function currencyOfText(
  text: DatedText,
  entry: CatalogEntry,
  now: number,
  older?: DocumentVersion,
): Currency {
  if (!older && isStillLatest(text, entry, now)) return entry.currency;
  return currencyFor(entry, {
    ...(older ?? { version: text.version, isLatest: false, url: entry.url }),
    ...(text.status !== undefined && { status: text.status }),
  });
}

/** Whether a text that can change in place is as old as its list's interval. A time ahead of the clock is as old as it is far off, since the clock has been set back. */
export function isCheckDue(
  { stamp }: Pick<DatedText, 'stamp'>,
  entry: Listed,
  { now, refreshMs }: { now: number; refreshMs: number },
): boolean {
  return canTextChange(entry) && Math.abs(now - Date.parse(stamp.readAt)) >= refreshMs;
}
