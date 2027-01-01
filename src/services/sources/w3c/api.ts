/**
 * @fileoverview Reads W3C's API: the record of each specification, what it supersedes, and its dated publications.
 * @module src/services/sources/w3c/api
 */

import { z } from '@cyanheads/mcp-ts-core';
import { broken } from '../shared/broken.js';
import type { SourceIo } from '../source-adapter.js';

const BASE = 'https://api.w3.org';
const API = `${BASE}/specifications`;
const SERIES_API = `${BASE}/specification-series`;

const SeriesRecord = z.object({
  _links: z.object({
    'current-specification': z.object({ href: z.string().regex(/\/[^/]+$/) }).nullish(),
  }),
  shortname: z.string().regex(/^[^/\s]+$/),
});
export type SeriesRecord = z.infer<typeof SeriesRecord>;

const SpecificationRecord = z.object({
  _links: z.object({
    'latest-version': z.object({
      href: z.string().regex(/\/versions\/\d{8}$/),
      title: z.string().regex(/\S/),
    }),
    series: z.object({ href: z.string().regex(/\/[^/]+$/) }),
    supersedes: z.object({}).nullish(),
  }),
  /** HTML. */
  description: z.string().nullish(),
  // An unusable editor address says nothing about the publication itself.
  'editor-draft': z.url().optional().catch(undefined),
  'series-version': z.string().nullish(),
  shortlink: z.url(),
  shortname: z.string().regex(/^[^/\s]+$/),
  title: z.string().regex(/\S/),
});
export type SpecificationRecord = z.infer<typeof SpecificationRecord>;

const PublicationRecord = z.object({
  date: z.iso.date(),
  status: z.string().regex(/\S/),
  /** The dated address, whose text never changes. */
  uri: z.url(),
});
export type PublicationRecord = z.infer<typeof PublicationRecord>;

const Page = z.object({
  _embedded: z.record(z.string(), z.unknown()).optional(),
  pages: z.number().int(),
  total: z.number().int(),
});

/**
 * Every row of a list the API gives in pages. Undefined when it has no such list.
 *
 * The API dates each answer with the time of the request, so its stamp says nothing about the list.
 */
async function readRows<T>(
  path: string,
  field: string,
  row: z.ZodType<T>,
  io: SourceIo,
  base = API,
): Promise<{ readAt: string; rows: T[] } | undefined> {
  const rows: T[] = [];
  let readAt = '';
  let total = 0;
  for (let page = 1, pages = 1; page <= pages; page++) {
    const url = `${base}${path}?items=1000&page=${page}&embed=1`;
    const answer = await io.http.json({ url, expect: [404] }, io);
    if (answer.state === 'status') {
      if (page === 1) return undefined;
      throw broken(url, "A page of W3C's list is missing.");
    }
    const list = Page.safeParse(answer.body);
    const found = z.array(row).safeParse(list.data?._embedded?.[field] ?? []);
    if (!list.success || !found.success) {
      throw broken(url, "W3C's list can't be read.", list.error ?? found.error);
    }
    rows.push(...found.data);
    ({ pages, total } = list.data);
    readAt ||= answer.stamp.readAt;
  }
  if (rows.length !== total) {
    throw broken(`${base}${path}`, `W3C's list came back with ${rows.length} of ${total} rows.`);
  }
  return { readAt, rows };
}

async function readRecord<T>(
  path: string,
  record: z.ZodType<T>,
  io: SourceIo,
): Promise<T | undefined> {
  const url = `${API}${path}`;
  const answer = await io.http.json({ url, expect: [404] }, io);
  if (answer.state === 'status') return undefined;
  const parsed = record.safeParse(answer.body);
  if (!parsed.success) throw broken(url, "W3C's record can't be read.", parsed.error);
  return parsed.data;
}

const pathOf = (shortName: string) => `/${encodeURIComponent(shortName)}`;

/** Every specification but those that another one supersedes. */
export async function readSpecifications(io: SourceIo) {
  const list = await readRows('', 'specifications', SpecificationRecord, io);
  if (list === undefined) throw broken(API, "W3C's list of specifications is missing.");
  return list;
}

/** Every specification series, with the specification W3C currently serves at its undated `/TR/` address. */
export async function readSeries(io: SourceIo) {
  const list = await readRows('', 'specification-series', SeriesRecord, io, SERIES_API);
  if (list === undefined)
    throw broken(SERIES_API, "W3C's list of specification series is missing.");
  return list;
}

/** The older specifications that one supersedes, for one whose record says that there are some. */
export async function readSuperseded(shortName: string, io: SourceIo) {
  const path = `${pathOf(shortName)}/supersedes`;
  const list = await readRows(path, 'supersedes', SpecificationRecord, io);
  if (list === undefined) {
    throw broken(`${API}${path}`, `W3C's list of what ${shortName} supersedes is missing.`);
  }
  return list.rows;
}

/** The newer specifications that supersede one. */
export const readSupersededBy = async (shortName: string, io: SourceIo) =>
  (await readRows(`${pathOf(shortName)}/superseded`, 'superseded', SpecificationRecord, io))
    ?.rows ?? [];

/** Undefined: W3C has no such short name. */
export const readSpecification = (shortName: string, io: SourceIo) =>
  readRecord(pathOf(shortName), SpecificationRecord, io);

/** Every dated publication of a specification. Undefined: W3C has no such short name. */
export const readPublications = async (shortName: string, io: SourceIo) =>
  (await readRows(`${pathOf(shortName)}/versions`, 'version-history', PublicationRecord, io))?.rows;

/** @param date `YYYY-MM-DD`. Undefined: nothing was published that day. */
export const readPublication = (shortName: string, date: string, io: SourceIo) =>
  readRecord(`${pathOf(shortName)}/versions/${date.replaceAll('-', '')}`, PublicationRecord, io);
