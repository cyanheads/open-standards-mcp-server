/**
 * @fileoverview W3C's API as it answers for the excerpts in `tests/fixtures/w3c/lists/`: the list of specifications in its two pages, what a specification supersedes, and its publications.
 * @module tests/helpers/w3c-api
 */

import type { FakePage } from './fake-hosts.js';
import { fixtureJson, fixtureText } from './fixtures.js';

export const API = 'https://api.w3.org/specifications';
export const SERIES_API = 'https://api.w3.org/specification-series';

/** What W3C lists: 1,000 specifications to a page, 1,726 in all. */
const PER_PAGE = 1000;
export const LISTED = 1726;
export const SERIES_LISTED = 1498;

/** A specification series as W3C's API gives it. */
export interface SeriesRow {
  _links: { 'current-specification'?: { href: string } | null };
  shortname: string;
}

/** A specification as W3C's API gives it. */
export interface SpecificationRow {
  _links: {
    'latest-version': { href: string; title: string };
    series: { href: string };
    supersedes?: { href: string };
  };
  description?: string | null;
  'series-version'?: string | null;
  shortlink: string;
  shortname: string;
  title: string;
}

/** The API dates each answer with the time of the request. */
export const answer = (body: string): FakePage => ({
  body,
  contentType: 'application/hal+json;version=1.0',
  lastModified: 'Thu, 24 Dec 2026 04:54:15 GMT',
});

/** An answer kept in `tests/fixtures/w3c/lists/`, as it was sent: `versions/WCAG22`. */
export const sent = (path: string): FakePage => answer(fixtureText(`w3c/lists/${path}.json`));

/** The address of a page of a list: `/dom/supersedes`, or none for the list of specifications. */
export const listUrl = (path = '', page = 1): string =>
  `${API}${path}?items=1000&page=${page}&embed=1`;

/** The address of a page of the specification-series list. */
export const seriesListUrl = (page = 1): string => `${SERIES_API}?items=1000&page=${page}&embed=1`;

/** A page of a list with these rows. One without rows has no `_embedded`, as W3C sends it. */
export const listPage = (
  field: string,
  rows: readonly unknown[],
  { page = 1, pages = rows.length === 0 ? 0 : 1, total = rows.length } = {},
): FakePage =>
  answer(
    JSON.stringify({
      page,
      limit: PER_PAGE,
      pages,
      total,
      _links: {},
      ...(rows.length > 0 && { _embedded: { [field]: rows } }),
    }),
  );

/** The rows of a kept answer. */
export function rowsOf<T>(path: string, field: string): T[] {
  const { _embedded } = fixtureJson(`w3c/lists/${path}.json`) as {
    _embedded: Record<string, T[]>;
  };
  const rows = _embedded[field];
  if (rows === undefined) throw new Error(`${path} has no ${field}.`);
  return rows;
}

/** The 41 specifications kept from both pages, in W3C's order. */
export const specificationRows = (): SpecificationRow[] =>
  [1, 2].flatMap((page) => rowsOf<SpecificationRow>(`specifications-${page}`, 'specifications'));

/** One of them. */
export function specificationRow(shortname: string): SpecificationRow {
  const row = specificationRows().find((each) => each.shortname === shortname);
  if (row === undefined) throw new Error(`The excerpt has no ${shortname}.`);
  return row;
}

/** Specifications about nothing, each a series of its own, up to the number at which a list counts as whole. */
export const filler = (count: number, name = 'nothing'): SpecificationRow[] =>
  Array.from({ length: count }, (_, i) => ({
    shortlink: `https://www.w3.org/TR/${name}-${i}/`,
    description: '<p>Nothing.</p>',
    title: 'Nothing',
    shortname: `${name}-${i}`,
    _links: {
      'latest-version': { href: `${API}/${name}-${i}/versions/20260101`, title: 'Note' },
      series: { href: `https://api.w3.org/specification-series/${name}-${i}` },
    },
  }));

/** The series kept from W3C's API. */
export const seriesRows = (): SeriesRow[] =>
  rowsOf<SeriesRow>('specification-series', 'specification-series');

const seriesFiller = (count: number): SeriesRow[] =>
  Array.from({ length: count }, (_, i) => ({
    shortname: `nothing-series-${i}`,
    _links: { 'current-specification': { href: `${API}/nothing-series-${i}` } },
  }));

/** The pages of `specification-series`. */
export function seriesPages(
  rows: readonly SeriesRow[] = seriesRows(),
  total = SERIES_LISTED,
): Record<string, FakePage> {
  const all = [...rows, ...seriesFiller(Math.max(0, total - rows.length))];
  const pages = Math.ceil(total / PER_PAGE);
  return Object.fromEntries(
    Array.from({ length: pages }, (_, i) => [
      seriesListUrl(i + 1),
      listPage('specification-series', all.slice(i * PER_PAGE, (i + 1) * PER_PAGE), {
        page: i + 1,
        pages,
        total,
      }),
    ]),
  );
}

/** The list of specifications with these rows first, filled up to `total`, beside the series list. */
export function specificationPages(
  rows: readonly SpecificationRow[] = specificationRows(),
  total = LISTED,
  series: readonly SeriesRow[] = seriesRows(),
): Record<string, FakePage> {
  const all = [...rows, ...filler(total - rows.length)];
  const pages = Math.ceil(total / PER_PAGE);
  return {
    ...seriesPages(series),
    ...Object.fromEntries(
      Array.from({ length: pages }, (_, i) => [
        listUrl('', i + 1),
        listPage('specifications', all.slice(i * PER_PAGE, (i + 1) * PER_PAGE), {
          page: i + 1,
          pages,
          total,
        }),
      ]),
    ),
  };
}

/** The specifications of the excerpt that supersede others, in W3C's order. */
export const SUPERSEDING = [
  'P3P',
  'SVG11',
  'SMIL2',
  'CSS2',
  'html5',
  'css-grid-1',
  'dom',
  'vocab-dcat-3',
  'openscreen-application',
  'openscreen-network',
] as const;

/** The specifications that these supersede, without the one that two of them do. */
const SUPERSEDED = 18;

/** What is asked for the list of superseded specifications: both pages, and what each of `SUPERSEDING` replaced. A specification about nothing replaces as many more as make `total`. */
export function supersededPages(
  rows: readonly SpecificationRow[] = specificationRows(),
  total = 30,
): Record<string, FakePage> {
  const [replacing] = filler(1, 'replacing');
  if (replacing === undefined) throw new Error('There is no filler.');
  replacing._links.supersedes = { href: `${API}/replacing-0/supersedes` };
  return {
    ...specificationPages([...rows, replacing]),
    ...Object.fromEntries(
      SUPERSEDING.map((name) => [listUrl(`/${name}/supersedes`), sent(`supersedes/${name}`)]),
    ),
    [listUrl('/replacing-0/supersedes')]: listPage(
      'supersedes',
      filler(total - SUPERSEDED, 'replaced'),
    ),
  };
}

/** The address of one publication: `/WCAG20/versions/20081211`. */
export const versionUrl = (shortname: string, date: string): string =>
  `${API}/${shortname}/versions/${date.replaceAll('-', '')}`;
