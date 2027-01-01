/**
 * @fileoverview Joins committee editions to their approvals when read, since either list can refresh first.
 * @module src/services/sources/oasis/committee
 */

import { compareVersions, isLaterVersion } from '../../../domain/reference/versions.js';
import { statusRule } from '../../../domain/statuses.js';
import type { ListedEntry } from '../source-adapter.js';

/** The default is a standard first, a finished specification second, and a draft last. */
export function preferredEdition(members: readonly ListedEntry[]): ListedEntry | undefined {
  const rank = ({ status }: ListedEntry) =>
    status.startsWith('OASIS Standard') ? 2 : statusRule('oasis', status)?.isDraft ? 0 : 1;
  return members.toSorted(
    (a, b) =>
      rank(b) - rank(a) ||
      (compareVersions(b.version ?? '', a.version ?? '') ??
        (b.published ?? '').localeCompare(a.published ?? '', 'en')),
  )[0];
}

/** Preserve links across renamed series and add only later committee editions of this one. */
export function withCommitteeEditions(
  entry: ListedEntry,
  extra: readonly ListedEntry[],
  preferredId: string | undefined,
): ListedEntry {
  const newer = new Set(entry.newerInSeries);
  for (const other of extra) {
    if (isLaterVersion(other.version ?? '', entry.version ?? '')) newer.add(other.id);
  }
  const { seriesDefault: _, ...rest } = entry;
  return {
    ...rest,
    ...(preferredId === entry.id && { seriesDefault: true }),
    ...(newer.size && { newerInSeries: [...newer] }),
  };
}
