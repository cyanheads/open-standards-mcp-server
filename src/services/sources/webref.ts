/**
 * @fileoverview The source of the terms that W3C, WHATWG, and Ecma specifications mark as defined. W3C's webref project reads each specification and publishes a file with its terms and their places. It gives no definition's text.
 * @module src/services/sources/webref
 */

import { z } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { Definition, SourceStamp } from '../../domain/model.js';
import { w3cId } from '../../domain/reference/urls.js';
import { termKey } from '../../domain/text.js';
import type { ListId, ListLoad, SourceAdapter, SourceIo } from './source-adapter.js';

const LIST: ListId = 'webref';
const FILES = 'https://raw.githubusercontent.com/w3c/webref/main';

/** The two readings of the web's specifications: `ed` of the editors' drafts and living standards, and `tr` of what W3C has published. */
type Edition = 'ed' | 'tr';

/** Fewer files with terms than this are a broken index: there were 403 in December 2026. */
const LEAST_PARTS = 300;

const broken = (url: string, message: string, cause?: unknown) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url }, { cause });

/** The entries whose text webref reads for Ecma, by its short name. An edition has no file: these are the drafts. */
const ECMA: ReadonlyMap<string, string> = new Map([
  ['ecmascript', 'ECMA262-draft'],
  ['ecma-402', 'ECMA402-draft'],
]);

const Index = z.object({
  results: z.array(
    z.object({
      /** The file with its terms. Absent when it marks none. */
      dfns: z.string().nullish(),
      organization: z.string(),
      release: z.object({ status: z.string() }).nullish(),
      shortname: z.string().min(1),
    }),
  ),
});
type Specification = z.infer<typeof Index>['results'][number];

/** W3C's own terms, those of finished standards first. A status that isn't here comes last. */
const USEFUL_FIRST: readonly string[] = [
  'Recommendation',
  'Candidate Recommendation Snapshot',
  'Candidate Recommendation Draft',
  'Statement',
  'Note',
  'Working Draft',
  'First Public Working Draft',
];

function usefulness({ release }: Specification): number {
  const at = USEFUL_FIRST.indexOf(release?.status ?? '');
  return at === -1 ? USEFUL_FIRST.length : at;
}

/** `webref/ed/fetch`: the path of the file, since one short name can be a specification of both readings. */
const partId = (edition: Edition, shortname: string): ListId => `${LIST}/${edition}/${shortname}`;

async function readIndex(
  edition: Edition,
  io: SourceIo,
): Promise<{ readAt: string; specifications: Specification[] }> {
  const url = `${FILES}/${edition}/index.json`;
  const { body, stamp } = await io.http.json({ url }, io);
  const parsed = Index.safeParse(body);
  if (!parsed.success) throw broken(url, "Webref's index can't be read.", parsed.error);
  return {
    readAt: stamp.readAt,
    specifications: parsed.data.results.filter(({ dfns }) => typeof dfns === 'string'),
  };
}

/**
 * The files for documents that the catalog holds: WHATWG's and Ecma's living texts, then W3C's published ones.
 *
 * The list comes from two files with a validator each, and a stamp holds one. It is given none, so both are read in full each time.
 */
async function loadIndexes(io: SourceIo): Promise<ListLoad> {
  const living = await readIndex('ed', io);
  const published = await readIndex('tr', io);
  const named = (specifications: readonly Specification[], edition: Edition) =>
    specifications.map(({ shortname }) => partId(edition, shortname));
  const whatwg = living.specifications.filter(({ organization }) => organization === 'WHATWG');
  const ecma = living.specifications.filter(({ shortname }) => ECMA.has(shortname));
  // `W3C/OGC` is the spatial data they publish together.
  const w3c = published.specifications
    .filter(({ organization }) => /^W3C\b/.test(organization))
    .toSorted((a, b) => usefulness(a) - usefulness(b));
  const parts = [...named(whatwg, 'ed'), ...named(ecma, 'ed'), ...named(w3c, 'tr')];
  if (parts.length < LEAST_PARTS || whatwg.length === 0 || ecma.length < ECMA.size) {
    throw broken(
      `${FILES}/tr/index.json`,
      `Webref's indexes came back with only ${parts.length} specifications.`,
    );
  }
  return { state: 'loaded', stamp: { readAt: living.readAt }, entries: [], parts };
}

const TermsFile = z.object({
  dfns: z.array(
    z.object({
      /** What the term belongs to: `Request`, or each property that takes a value. */
      for: z.array(z.string()),
      /** Absent when the term stands before the first heading. */
      heading: z.object({ id: z.string().nullish(), title: z.string() }).nullish(),
      href: z.url(),
      id: z.string().min(1),
      linkingText: z.array(z.string()),
      /** Shorter names that only the specification itself uses. */
      localLinkingText: z.array(z.string()),
    }),
  ),
});
type MarkedTerm = z.infer<typeof TermsFile>['dfns'][number];

/** One definition for each name of a term, leaving out plurals and other forms that are looked up alike. */
function toDefinitions(marked: MarkedTerm, entryId: string): Definition[] {
  const { heading, href: url, id: anchor } = marked;
  const names = new Map<string, string>();
  for (const name of [...marked.linkingText, ...marked.localLinkingText]) {
    const term = name.replace(/\s+/g, ' ').trim();
    const key = termKey(term);
    if (term !== '' && !names.has(key)) names.set(key, term);
  }
  const definedFor = marked.for.filter((owner) => owner.trim() !== '').join(', ');
  return [...names.values()].map((term) => ({
    term,
    basis: 'marked',
    entryId,
    url,
    anchor,
    ...(definedFor !== '' && { definedFor }),
    ...(heading && { heading: heading.title }),
    ...(heading?.id && { sectionId: heading.id }),
  }));
}

async function loadTerms(
  edition: Edition,
  shortname: string,
  have: SourceStamp | undefined,
  io: SourceIo,
): Promise<ListLoad> {
  const url = `${FILES}/${edition}/dfns/${encodeURIComponent(shortname)}.json`;
  const answer = await io.http.json({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return answer;
  if (answer.state === 'status') {
    // Webref dropped the file since its index was read, and the next index won't name it.
    const stamp = { readAt: new Date().toISOString() };
    return { state: 'loaded', stamp, entries: [], definitions: [] };
  }
  const parsed = TermsFile.safeParse(answer.body);
  if (!parsed.success) {
    throw broken(url, `Webref's terms of ${shortname} can't be read.`, parsed.error);
  }
  const entryId =
    edition === 'tr' ? w3cId(shortname) : (ECMA.get(shortname) ?? `whatwg-${shortname}`);
  return {
    state: 'loaded',
    stamp: answer.stamp,
    entries: [],
    definitions: parsed.data.dfns.flatMap((marked) => toDefinitions(marked, entryId)),
  };
}

/** Terms and where each is defined. The words are in the documents. */
export const webrefAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [
    {
      id: LIST,
      bodies: ['w3c', 'whatwg', 'ecma'],
      gives: ['definitions'],
      // A definition is stored under its document's entry, which has to be there first.
      needs: ['w3c', 'whatwg', 'ecma'],
      refreshHours: 24,
    },
  ],
  loadList(id, have, io) {
    if (id === LIST) return loadIndexes(io);
    const [, edition, shortname] = /^webref\/(ed|tr)\/([^/]+)$/.exec(id) ?? [];
    if (shortname === undefined || (edition !== 'ed' && edition !== 'tr')) {
      return Promise.reject(new Error(`The webref source has no list "${id}".`));
    }
    return loadTerms(edition, shortname, have, io);
  },
};
