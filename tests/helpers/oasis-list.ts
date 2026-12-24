/**
 * @fileoverview The page of everything OASIS has approved, as long as its row check asks, with the rows kept in `tests/fixtures/oasis/list/`.
 * @module tests/helpers/oasis-list
 */

import type { FakePage } from './fake-hosts.js';
import { fixtureText } from './fixtures.js';

export const LIST_URL = 'https://www.oasis-open.org/standards/';

type RowFile = 'errata' | 'files' | 'links' | 'parts' | 'series' | 'stages';

/** The rows of a file in `tests/fixtures/oasis/list/`, in the order of the page. */
export const approvalRows = (file: RowFile): string[] =>
  fixtureText(`oasis/list/${file}.html`).split(/(?<=<\/details>\n)\n/);

/** Every row that is kept. */
export const allRows = (): string[] =>
  (['stages', 'series', 'files', 'parts', 'errata', 'links'] as const).flatMap(approvalRows);

/** The one row whose title begins like this. @throws Error for none or several. */
export function approvalRow(title: string): string {
  const [row, ...others] = allRows().filter((each) =>
    each.startsWith(`<details data-title="${title}`),
  );
  if (row === undefined || others.length > 0) throw new Error(`"${title}" is not one row.`);
  return row;
}

/** A row with some of its text changed. @throws Error when the text isn't there. */
export function changed(row: string, from: string, to: string): string {
  if (!row.includes(from)) throw new Error(`The row has no "${from}".`);
  return row.replaceAll(from, to);
}

export const isStandard = (row: string): boolean =>
  /^<details [^>]*\bstandard_type-oasis-standard\b/.test(row);

/** The page with these rows, and others that only have a name until it has this many of each. OASIS dates each answer with the time of the request. */
export function listPage(
  rows: readonly string[],
  { approvals = 400, standards = 180 } = {},
): FakePage {
  const standard = approvalRow('Business Centric Methodology');
  const other = approvalRow('RELAX NG Specification');
  const more = (count: number, row: string, title: string, name: string) =>
    Array.from({ length: count }, (_, i) => row.replaceAll(title, `${name} ${i + 1}`));
  const own = rows.filter(isStandard).length;
  const body = [
    '<!doctype html>\n<html lang="en-US">\n<head>\n\t<meta charset="UTF-8">\n</head>\n<body>\n',
    ...rows,
    ...more(
      standards - own,
      standard,
      'Business Centric Methodology (BCM) v1.0 Specification',
      'Unnamed Standard',
    ),
    ...more(
      approvals - standards - (rows.length - own),
      other,
      'RELAX NG Specification',
      'Unnamed Specification',
    ),
    '</body>\n</html>\n',
  ].join('\n');
  return {
    body,
    contentType: 'text/html; charset=UTF-8',
    lastModified: 'Wed, 23 Dec 2026 05:06:07 GMT',
  };
}
