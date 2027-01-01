/**
 * @fileoverview The source for NIST: its FIPS and SP 800 publications with the standing that their own pages give, their text from PDF or from web pages, the controls it publishes as data, and its glossary.
 * @module src/services/sources/nist
 */

import { McpError } from '@cyanheads/mcp-ts-core/errors';
import { findAddress, indexAddresses } from '../../domain/address.js';
import type { CatalogEntry, ParsedDocument, ParsedSection } from '../../domain/model.js';
import { loadGlossary } from './nist/glossary.js';
import { loadPublications, readPublication } from './nist/list.js';
import { CONTROL_SOURCES, type ControlSource, readControls } from './nist/oscal.js';
import { PUBLICATION_PAGES, readPublicationPage } from './nist/pages.js';
import { aroundControls, type PublicationText, readPublicationText } from './nist/pdf.js';
import { documentNotices } from './shared/document-notices.js';
import type {
  DetailEntry,
  ListedEntry,
  ListLoad,
  ReadRequest,
  ReadResult,
  SourceAdapter,
  SourceIo,
} from './source-adapter.js';

/** Two publications whose controls NIST keeps as data and that are in neither list. */
const FRAMEWORKS: readonly ListedEntry[] = [
  {
    id: 'CSF2.0',
    body: 'nist',
    title: 'The NIST Cybersecurity Framework (CSF) 2.0',
    aliases: ['NIST CSF 2.0', 'CSF 2.0', 'NIST CSWP 29', 'Cybersecurity Framework 2.0'],
    series: 'CSF',
    seriesDefault: true,
    version: '2.0',
    status: 'Final',
    published: '2024-02-26',
    url: 'https://csrc.nist.gov/pubs/cswp/29/the-nist-cybersecurity-framework-csf-20/final',
    indexable: true,
  },
  {
    id: 'AIRMF1.0',
    body: 'nist',
    title: 'Artificial Intelligence Risk Management Framework (AI RMF 1.0)',
    aliases: ['NIST AI RMF 1.0', 'AI RMF 1.0', 'NIST AI 100-1'],
    series: 'AIRMF',
    seriesDefault: true,
    version: '1.0',
    status: 'Final',
    published: '2023-01',
    url: 'https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf',
    indexable: true,
  },
];

/** An entry whose text is read from elsewhere than the PDF that its page links. */
function withText(entry: ListedEntry): ListedEntry {
  const textUrl = CONTROL_SOURCES.get(entry.id)?.catalogUrl ?? PUBLICATION_PAGES.get(entry.id);
  return textUrl === undefined ? entry : { ...entry, textUrl };
}

async function loadPublicationList(io: SourceIo): Promise<ListLoad> {
  const { entries, groups, readAt } = await loadPublications(io);
  return {
    state: 'loaded',
    // The pages send no validators.
    stamp: { readAt },
    entries: [...entries, ...FRAMEWORKS].map(withText),
    groups,
  };
}

async function detail(
  target: { entry: CatalogEntry } | { id: string },
  io: SourceIo,
): Promise<DetailEntry | undefined> {
  const found = await readPublication(target, io);
  if (!found) return undefined;
  const { also, ...entry } = found;
  return {
    ...withText(entry),
    ...(also && { also: also.map(withText) }),
  };
}

/** What a read gave, as the document of `entry`. */
const asDocument = (
  entry: CatalogEntry,
  sections: ParsedSection[],
  {
    lacksChapters,
    partial = false,
    stamp,
    version,
  }: Pick<ParsedDocument, 'lacksChapters' | 'stamp' | 'version'> & { partial?: boolean },
): ReadResult => ({
  state: 'read',
  document: {
    entryId: entry.id,
    version,
    isLatest: true,
    partial,
    sections,
    stamp,
    ...(lacksChapters && { lacksChapters }),
    ...documentNotices(sections, 'nist'),
  },
});

/** The chapters around the controls. Undefined when the PDF can't be had now: the controls are worth having without them. */
async function readChapters(url: string, io: SourceIo): Promise<PublicationText | undefined> {
  try {
    return await readPublicationText(url, undefined, io);
  } catch (error) {
    io.signal.throwIfAborted();
    if (error instanceof McpError && error.data?.reason === 'source_unavailable') return undefined;
    throw error;
  }
}

/** Reads the controls, and the chapters around them unless every address that is asked for is a control's. */
async function readControlDocument(
  { addresses, entry, have }: ReadRequest,
  source: ControlSource,
  io: SourceIo,
): Promise<ReadResult> {
  const controls = await readControls(entry, source, have, io);
  if (controls.state !== 'read') {
    return controls.state === 'unchanged'
      ? { state: 'unchanged' }
      : { state: 'unreadable', why: 'broken_link' };
  }
  const { sections, stamp, version } = controls;
  if (addresses?.length) {
    const index = indexAddresses(sections);
    if (addresses.every((address) => findAddress(index, address).length > 0)) {
      return asDocument(entry, sections, { partial: true, stamp, version });
    }
  }
  const chapters = await readChapters(source.pdfUrl, io);
  if (chapters?.state === 'read') {
    return asDocument(entry, aroundControls(chapters.sections, sections), { stamp, version });
  }
  // A file that can't be read at all leaves nothing to ask for again, and the controls are the whole of what there is.
  return chapters?.state === 'unreadable'
    ? asDocument(entry, sections, { lacksChapters: chapters.why, stamp, version })
    : asDocument(entry, sections, { partial: true, stamp, version });
}

async function read(request: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { entry, have } = request;
  const source = CONTROL_SOURCES.get(entry.id);
  if (source) return readControlDocument(request, source, io);

  const version = entry.version ?? entry.published;
  if (version === undefined) throw new Error(`${entry.id} has no date in the catalog.`);
  // NIST has pages without a file, such as the second preliminary draft of SP 800-38D Rev. 1.
  if (entry.textUrl === undefined) return { state: 'unreadable', why: 'no_text' };
  const page = PUBLICATION_PAGES.get(entry.id);
  const text = page
    ? await readPublicationPage(entry.id, page, have, io)
    : await readPublicationText(entry.textUrl, have, io);
  return text.state === 'read' ? asDocument(entry, text.sections, { ...text, version }) : text;
}

/** NIST's publications. Each is one entry whatever its printing, and its text is that of the newest one. */
export const nistAdapter: SourceAdapter = {
  parserVersion: 3,
  lists: [
    { id: 'nist', bodies: ['nist'], refreshHours: 168 },
    {
      id: 'nist-glossary',
      bodies: ['nist'],
      gives: ['definitions'],
      needs: ['nist'],
      refreshHours: 168,
    },
  ],
  loadList(id, have, io) {
    switch (id) {
      case 'nist':
        return loadPublicationList(io);
      case 'nist-glossary':
        return loadGlossary(have, io);
      default:
        return Promise.reject(new Error(`The NIST source has no list "${id}".`));
    }
  },
  detail,
  read,
};
