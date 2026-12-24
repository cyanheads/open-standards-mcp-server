/**
 * @fileoverview The source for OASIS: the list of what it has approved, the stages of each document, and the text of one stage from its HTML page.
 * @module src/services/sources/oasis
 */

import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { CatalogEntry, DocumentVersion, ParsedSection } from '../../domain/model.js';
import { compareStages, readOasisFile, stageStatus } from '../../domain/reference/oasis-files.js';
import { canonicalUrl } from '../../domain/reference/urls.js';
import { nameKey } from '../../domain/text.js';
import { readOasisHtml } from './oasis/html.js';
import { loadOasisList } from './oasis/list.js';
import { isSamlPart, loadSamlErrata, readSaml } from './oasis/saml.js';
import { documentNotices } from './shared/document-notices.js';
import { type HtmlDocument, visibleText } from './shared/html-reader.js';
import { decodeHtml, walkHtml } from './shared/html-walk.js';
import type { ReadRequest, ReadResult, SourceAdapter, SourceIo } from './source-adapter.js';

const broken = (url: string, message: string) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url });

/** The stage at the address of a text, and the name of the only version of a text whose address has none. */
function stageAt(url: string): string {
  const { folderStage, merged, stage } = readOasisFile(pathOf(url));
  return merged ?? stage ?? folderStage ?? 'os';
}

const pathOf = (url: string) => new URL(url).pathname.replace(/\.\w+$/, '');

/** Where the stages of a document are kept side by side: `/mqtt/mqtt/v5.0/` of `/mqtt/mqtt/v5.0/os/mqtt-v5.0-os.html`. */
const STAGE_FOLDER = /^(.*\/)(os|cos\d\d|cs\d\d|csprd\d\d|csd\d\d|ps\d\d|psd\d\d)(\/.*)$/;

/** The address of another stage, when folder and file name both follow the usual pattern. */
function addressOf(url: string, stage: string): string | undefined {
  const [, folder, own, rest] = STAGE_FOLDER.exec(url) ?? [];
  if (folder === undefined || own === undefined || rest === undefined) return undefined;
  if (stage === own) return url;
  const named = rest.replaceAll(new RegExp(`-${own}(?=[-./])`, 'g'), `-${stage}`);
  return folder + stage + named;
}

/** The stage folders in a listing: `<a href="cs01/">`. */
function stagesIn(listing: string): string[] {
  const found = new Set<string>();
  walkHtml(listing, {
    open({ attributes, tag }) {
      const name = tag === 'a' ? /^([a-z]+\d*)\/$/.exec(attributes.get('href') ?? '')?.[1] : '';
      if (name && !name.startsWith('errata') && stageStatus(name) !== undefined) found.add(name);
      return;
    },
    close: () => undefined,
    text: () => undefined,
  });
  return [...found];
}

/** The listed stage, and those that OASIS's server has beside it. The list of approvals leaves out drafts and candidates. */
async function versions(entry: CatalogEntry, io: SourceIo): Promise<DocumentVersion[]> {
  const { currency, published, textUrl, url } = entry;
  const latest = stageAt(textUrl ?? url);
  const listed: DocumentVersion = {
    version: latest,
    isLatest: true,
    status: currency.status,
    url,
    ...(published !== undefined && { published }),
    ...(textUrl !== undefined && { textUrl }),
  };
  const folder = textUrl === undefined ? undefined : STAGE_FOLDER.exec(textUrl)?.[1];
  if (textUrl === undefined || folder === undefined) return [listed];
  const answer = await io.http.text({ url: folder, expect: [403, 404] }, io);
  if (answer.state === 'status') return [listed];
  const others = stagesIn(answer.body).flatMap((stage): DocumentVersion[] => {
    const address = stage === latest ? undefined : addressOf(textUrl, stage);
    if (address === undefined) return [];
    const status = stageStatus(stage);
    return [
      {
        version: stage,
        isLatest: false,
        url: address,
        textUrl: address,
        ...(status && { status }),
      },
    ];
  });
  return [listed, ...others.toSorted((a, b) => compareStages(b.version, a.version))];
}

const OWN_ADDRESS =
  /docs\.oasis-open(?:-projects)?\.org(\/[^\s"<>()]{1,300}?)\.(?:html?|pdf|docx?|odt|md|xml|zip)\b/gi;

const textOf = (sections: readonly ParsedSection[]) =>
  sections
    .flatMap(({ blocks, heading }) => [heading, ...blocks.map(({ text }) => text)])
    .join('\n');

/** Fails unless the page is the document that was asked for, at its stage. The first address of the document on its title page is its own, under "This version". */
function checkPage(
  { pageTitle = '', sections, title = pageTitle }: HtmlDocument,
  entry: CatalogEntry,
  { stage, url }: { stage: string; url: string },
): void {
  const opening = textOf(sections.filter(({ role }) => role === 'front'));
  for (const [, path = ''] of opening.matchAll(OWN_ADDRESS)) {
    const printed = readOasisFile(path);
    if (printed.id.toLowerCase() !== entry.id.toLowerCase()) continue;
    const own = printed.merged ?? printed.stage ?? printed.folderStage;
    if (own === undefined || own === stage) return;
    throw broken(url, `The page for ${entry.id} at stage ${stage} holds stage ${own}.`);
  }
  // "This version: docs.oasis-open.org/soa-rm/v1.0/"
  const folder = url.slice(url.indexOf('//') + 2, url.lastIndexOf('/') + 1).toLowerCase();
  if (/\d\.\d/.test(folder) && opening.toLowerCase().includes(folder)) return;
  const names = [entry.title, ...entry.aliases].map(nameKey);
  const printed = nameKey(visibleText(title));
  const isNamed = names.some((name) => printed.includes(name) || name.includes(printed));
  // The server answers for a folder with a list of its files.
  if (printed !== '' && isNamed && !/^index of \//i.test(title)) return;
  throw broken(url, `The page for ${entry.id} is not that document.`);
}

/** `OASIS Standard, 07 March 2019`, as the title page has it. */
function statusLine(sections: readonly ParsedSection[], status: string): string {
  const lines = sections
    .filter(({ role }) => role === 'front')
    .flatMap(({ blocks, heading }) => [heading, ...blocks.map(({ text }) => text)])
    .slice(0, 12);
  const date = lines.find((line) => /^\d{1,2} \p{L}+ \d{4}$/u.test(line));
  return [status, date].filter(Boolean).join(', ');
}

/** Whether a page only leads to the pages of its document, as DITA's do: most of it is contents, and no section has a number. */
function isIndex(sections: readonly ParsedSection[]): boolean {
  const count = (some: readonly ParsedSection[]) =>
    some.reduce((total, { blocks }) => total + blocks.length, 0);
  const contents = sections.filter(({ role }) => role === 'toc');
  return (
    sections.every(({ number }) => number === undefined) && count(contents) * 2 > count(sections)
  );
}

async function read({ entry, have, version }: ReadRequest, io: SourceIo): Promise<ReadResult> {
  const { textUrl } = entry;
  const url =
    version === undefined || version.isLatest
      ? textUrl
      : (version.textUrl ?? (textUrl && addressOf(textUrl, version.version)));
  if (url === undefined) {
    return textUrl === undefined
      ? { state: 'unreadable', why: 'no_text' }
      : { state: 'no_such_version' };
  }
  const isLatest = url === textUrl;
  if (isSamlPart(entry)) return readSaml({ entry, have }, { url, version: stageAt(url) }, io);
  const answer = await io.http.bytes({ url, have, expect: [404] }, io);
  if (answer.state === 'unchanged') return { state: 'unchanged' };
  if (answer.state === 'status') {
    return isLatest ? { state: 'unreadable', why: 'broken_link' } : { state: 'no_such_version' };
  }
  if (canonicalUrl(answer.url) !== canonicalUrl(url)) {
    throw broken(url, `The address of ${entry.id} leads to ${answer.url}.`);
  }
  if (answer.contentType !== undefined && !/\bx?html\b/i.test(answer.contentType)) {
    return { state: 'unreadable', why: 'no_text' };
  }
  const document = readOasisHtml({ html: decodeHtml(answer.body, answer.contentType), url });
  const stage = stageAt(url);
  if (!document.complete) throw broken(url, `The page of ${entry.id} was cut off.`);
  checkPage(document, entry, { stage, url });
  const { sections } = document;
  if (isIndex(sections)) return { state: 'unreadable', why: 'no_text' };
  const status = isLatest ? entry.currency.status : (stageStatus(stage) ?? stage);
  return {
    state: 'read',
    document: {
      entryId: entry.id,
      version: stage,
      isLatest,
      partial: false,
      sections,
      stamp: answer.stamp,
      statusText: statusLine(sections, status),
      ...documentNotices(sections),
    },
  };
}

/** OASIS's specifications. A document's versions are its stages: `cs01`, `os`, and `errata01` for a standard with its corrections merged in. */
export const oasisAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [
    { id: 'oasis', bodies: ['oasis'], refreshHours: 168 },
    {
      id: 'oasis-errata',
      bodies: ['oasis'],
      gives: ['errata'],
      needs: ['oasis'],
      refreshHours: 168,
    },
  ],
  loadList(id, have, io) {
    switch (id) {
      case 'oasis':
        return loadOasisList(io);
      case 'oasis-errata':
        return loadSamlErrata(have, io);
      default:
        return Promise.reject(new Error(`The OASIS source has no list "${id}".`));
    }
  },
  versions,
  read,
};
