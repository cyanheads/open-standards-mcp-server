/**
 * @fileoverview Turns the page of everything OASIS has approved into documents. A row of the page is one approval: a document has a row for each of its stages, and a row can hold several documents.
 * @module src/services/sources/oasis/list
 */

import {
  compareStages,
  type OasisFile,
  readOasisFile,
  stageStatus,
} from '../../../domain/reference/oasis-files.js';
import { canonicalUrl } from '../../../domain/reference/urls.js';
import { compareVersions, isLaterVersion } from '../../../domain/reference/versions.js';
import { nameKey } from '../../../domain/text.js';
import { broken } from '../shared/broken.js';
import { type HtmlElement, type HtmlVisitor, walkHtml } from '../shared/html-walk.js';
import { oneLine } from '../shared/one-line.js';
import type { ListedEntry, ListLoad, SourceIo } from '../source-adapter.js';
import { SAML_GROUP, samlEntries } from './saml.js';

const LIST_URL = 'https://www.oasis-open.org/standards/';
const LEAST_APPROVALS = 400;
const LEAST_STANDARDS = 180;

/** One document as "Cite as" has it. */
interface Citation {
  /** In brackets before the title: `mqtt-v5.0`. */
  label: string;
  /** Without the one after "Latest version". */
  links: string[];
  /** Whole, as printed. */
  text: string;
  title: string;
}

/** One row of the page. */
interface Approval {
  citations: Citation[];
  classes: readonly string[];
  /** "Approved: 07 Mar 2019". */
  date: string;
  description: string;
  /** In the order of the page. */
  links: string[];
  title: string;
}

type Part = 'citations' | 'date' | 'description' | 'links';

/** The parts of a row that are read, by the class of the element they are in. */
const PARTS: readonly (readonly [string, Part])[] = [
  ['standard__date', 'date'],
  ['standard__description', 'description'],
  ['standard__grid--cite-as', 'citations'],
  ['standard__grid--links', 'links'],
];

const LATEST = /\blatest\s+(?:version|stage)\W*$/i;

/** Without its brackets, of which some are doubled or missing. */
const labelOf = (citation: Citation | undefined) =>
  oneLine(citation?.label ?? '').replace(/^[[\s]+|[\]\s]+$/g, '');

/** "WS-ReliableMessaging v1.1:", "… Token Profile 1.0 [OASIS 200401]". */
const plainTitle = (title: string) =>
  oneLine(title)
    .replace(/\s*\[OASIS \d+\]?$/i, '')
    .replace(/[\s,:]+$/, '');

/** The committee whose class a row has. */
function committeeOf({ classes }: Approval): { group?: string } {
  const prefix = 'project_committee-';
  const name = classes.find((each) => each.startsWith(prefix));
  return name === undefined ? {} : { group: name.slice(prefix.length) };
}

class ApprovalReader implements HtmlVisitor {
  readonly approvals: Approval[] = [];
  #row: Approval | undefined;
  #part: { element: HtmlElement; name: Part } | undefined;
  /** What the open element of a citation holds, when it isn't its text alone. */
  #field: { element: HtmlElement; name: 'label' | 'title' } | undefined;

  open(element: HtmlElement): 'skip' | undefined {
    const { attributes, tag } = element;
    if (tag === 'script' || tag === 'style' || tag === 'svg') return 'skip';
    if (tag === 'details') {
      this.#row = {
        title: oneLine(attributes.get('data-title') ?? ''),
        classes: (attributes.get('class') ?? '').split(/\s+/),
        citations: [],
        date: '',
        description: '',
        links: [],
      };
      this.approvals.push(this.#row);
    }
    if (this.#row === undefined) return;
    if (this.#part === undefined) {
      const name = PARTS.find(([part]) => element.has(part))?.[1];
      if (name) this.#part = { element, name };
      return;
    }
    // The subjects of a standard are links under its description.
    if (element.has('technology-areas__list')) return 'skip';
    const href = tag === 'a' ? attributes.get('href')?.trim() : undefined;
    if (this.#part.name === 'citations') this.#openInCitation(element, href, this.#row);
    else if (this.#part.name === 'links') {
      if (href) this.#row.links.push(href);
    } else if (tag === 'br' || tag === 'p') this.#row[this.#part.name] += ' ';
    return;
  }

  close(element: HtmlElement): void {
    if (element === this.#field?.element) this.#field = undefined;
    if (element === this.#part?.element) this.#part = undefined;
    if (element.tag === 'details') this.#row = undefined;
  }

  text(text: string): void {
    if (this.#row === undefined || this.#part === undefined) return;
    const { name } = this.#part;
    if (name === 'links') return;
    if (name !== 'citations') {
      this.#row[name] += text;
      return;
    }
    const citation = this.#citation(this.#row);
    citation.text += text;
    if (this.#field) citation[this.#field.name] += text;
  }

  #citation({ citations }: Approval): Citation {
    const last = citations.at(-1);
    if (last) return last;
    const first = { label: '', links: [], text: '', title: '' };
    citations.push(first);
    return first;
  }

  #openInCitation(element: HtmlElement, href: string | undefined, row: Approval): void {
    const { tag } = element;
    let citation = this.#citation(row);
    if (tag === 'br' || tag === 'p') citation.text += ' ';
    if (href && !LATEST.test(citation.text)) citation.links.push(href);
    if (this.#field) return;
    const isLabel = tag === 'strong' || tag === 'b';
    if (!isLabel && tag !== 'em' && tag !== 'i') return;
    // A label or a title after the address of a document begins the next citation. Some have no label, and some titles aren't marked.
    if (citation.links.length > 0) {
      citation = { label: '', links: [], text: '', title: '' };
      row.citations.push(citation);
    }
    this.#field = { element, name: isLabel ? 'label' : 'title' };
  }
}

const MONTHS = 'JanFebMarAprMayJunJulAugSepOctNovDec';

/** `2019-03-07` of "Approved: 07 Mar 2019". */
function approvedOn({ date, title }: Approval): string {
  const [, day, month = '', year] = /\b(\d{1,2}) ([A-Z][a-z]{2})[a-z]* (\d{4})\b/.exec(date) ?? [];
  const at = MONTHS.indexOf(month);
  if (day === undefined || at === -1) {
    throw broken(LIST_URL, `OASIS's list has no date for "${title}": "${oneLine(date)}".`);
  }
  return `${year}-${String(at / 3 + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
}

const DOCUMENT = /^https:\/\/docs\.oasis-open(?:-projects)?\.org(\/.+)\.(html?|pdf)$/;
/** Folders of a stage that hold a schema and what a tool wrote about it. */
const BESIDE_TEXT = /\/(?:\w*schemas?|xsd|examples?|documentation|models?|testcases?)\/(?=[^?]*$)/i;
const STAGE_FOLDER = /\/(?:os|cd\d\d|cos\d\d|cs-?\d\d?|csprd\d\d|csd\d\d|ps\d\d|psd\d\d)(?=\/)/i;

/** One file of an approval. */
interface LinkedFile extends OasisFile {
  extension: string;
  path: string;
  url: string;
}

/** Reads a link of a row. Undefined for anything but the text of a document. */
function linkedFile(href: string): LinkedFile | undefined {
  const url = href.replace(/^(?:http:|https:)?\/\//, 'https://');
  const [, path, extension] = DOCUMENT.exec(url) ?? [];
  if (path === undefined || extension === undefined) return undefined;
  const stageAt = STAGE_FOLDER.exec(path)?.index;
  if (stageAt !== undefined && BESIDE_TEXT.test(path.slice(stageAt))) return undefined;
  // A copy with the changes marked, and the page at the address of an XML namespace.
  if (/-(?:diff|namespace)$/i.test(path)) return undefined;
  return { ...readOasisFile(path), extension, path, url };
}

type Approved = 'standard' | 'specification' | 'memorandum';

function kindOf({ classes }: Approval): Approved {
  if (classes.includes('standard_type-oasis-standard')) return 'standard';
  return classes.includes('standard_type-tech-memo') ? 'memorandum' : 'specification';
}

/** "OASIS Committee Specification 02." Some citations leave out the first word, and a few the number. */
const CITED_STAGE =
  /\b((?:Committee|Project) Specification)(?: Draft)?(?: (\d\d))?\b|\bTechnical (?:Memorandum|Resolution)\b/;

/** One document at one stage. */
interface Stage {
  approval: Approval;
  citation: Citation | undefined;
  files: LinkedFile[];
  id: string;
  isErrata: boolean;
  kind: Approved;
  status: string;
  /** `os`, `cs01`, or `errata01`. */
  version: string;
}

/** The status and the version name of a file, from its name, then its citation, then its folder. */
function stageOfFile(
  file: LinkedFile,
  approval: Approval,
  citation: Citation | undefined,
): Pick<Stage, 'status' | 'version'> {
  const { folderStage, isErrata, merged, stage } = file;
  const kind = kindOf(approval);
  const cited = CITED_STAGE.exec(oneLine(citation?.text ?? ''));
  const citedStage = cited?.[2] && `${cited[1]?.startsWith('Project') ? 'ps' : 'cs'}${cited[2]}`;
  const version =
    merged ?? stage ?? (citedStage || folderStage) ?? (kind === 'standard' ? 'os' : undefined);
  if (version === undefined) {
    throw broken(LIST_URL, `OASIS's list names no stage for "${approval.title}": ${file.url}`);
  }
  if (isErrata) {
    const number = /-errata-?(\d\d)/i.exec(file.path)?.[1];
    // WS-Reliability 1.1 has a list that was never approved.
    const draft = /-errata-cd(\d\.\d)$/i.exec(file.path)?.[1];
    if (draft !== undefined) return { version, status: `Committee Draft ${draft}` };
    return { version, status: ['Approved Errata', number].filter(Boolean).join(' ') };
  }
  // A number that only a folder has isn't printed.
  const isPrinted = (merged ?? stage ?? citedStage) !== undefined || kind === 'standard';
  const status = isPrinted ? stageStatus(version) : cited?.[1];
  return { version, status: status ?? stageStatus(version) ?? version };
}

/** The documents of one approval, each with its files. */
function stagesOf(approval: Approval): Stage[] {
  const { citations } = approval;
  const cited = new Map(
    citations.flatMap((citation) =>
      citation.links.map((href) => [linkedFile(href)?.path.toLowerCase(), citation] as const),
    ),
  );
  const stages = new Map<string, Stage>();
  for (const href of [...approval.links, ...citations.flatMap(({ links }) => links)]) {
    const file = linkedFile(href);
    if (file === undefined) continue;
    const own = cited.get(file.path.toLowerCase());
    const { status, version } = stageOfFile(file, approval, own ?? citations[0]);
    const key = `${file.id} ${version}`;
    const known = stages.get(key);
    if (known === undefined) {
      const { id, isErrata } = file;
      const kind = kindOf(approval);
      stages.set(key, {
        approval,
        citation: own,
        files: [file],
        id,
        isErrata,
        kind,
        status,
        version,
      });
    } else {
      known.citation ??= own;
      if (known.files.every(({ url }) => url !== file.url)) known.files.push(file);
    }
  }
  return [...stages.values()];
}

/** The version in an id: the last number with a point in it. `XACML-3.0-RBAC-1.0` is version 1.0 of a profile for XACML 3.0. */
const VERSION_IN_ID = /^(.*?)-(\d+(?:\.\d+)+)(?=-|$)(?!.*-\d+(?:\.\d+)+(?:-|$))(.*)$/;
/** Some SAML profiles have their version in no file name and no folder: "SAML V2.0 Kerberos Attribute Profile Version 1.0". */
const VERSION_IN_TITLE = /\bversion (\d+(?:\.\d+)+)\.?$/i;

/** A page that only leads to the pages of its document. */
const isIndexPage = ({ path }: LinkedFile) => /(?:-index|\.toc|\/oasis_cover)$/i.test(path);

/** An edition that holds the parts of a standard in one file, as AMQP 1.0's does. A search would find each passage twice. */
const REPEATS_PARTS = /-COMPLETE-/;

/** What can stand under one name is one entry, and each `Stage` in `stages` a version of it. */
function toEntry(id: string, stages: readonly Stage[]): ListedEntry {
  const [current] = stages.toSorted((a, b) => compareStages(b.version, a.version));
  if (current === undefined) throw new Error(`${id} has no stage.`);
  const { approval, citation, files, isErrata, kind, status } = current;
  const pages = files.filter(({ extension }) => extension !== 'pdf');
  const text =
    pages.find((page) => !isIndexPage(page)) ??
    files.find((file) => file.extension === 'pdf' && !isIndexPage(file));
  const url = (pages.find((page) => page === text) ?? pages[0] ?? text)?.url ?? LIST_URL;
  const title = plainTitle(citation?.title || approval.title);
  const [, before, printed, after] = VERSION_IN_ID.exec(id) ?? [];
  const version = printed ?? VERSION_IN_TITLE.exec(title)?.[1];
  const abstract = oneLine(approval.description);
  const names = stages.flatMap((stage) => [
    stage.approval.title,
    labelOf(stage.citation),
    ...stage.files.map(({ path }) => path.slice(path.lastIndexOf('/') + 1)),
  ]);
  return {
    id,
    body: 'oasis',
    title,
    status,
    url,
    published: approvedOn(approval),
    aliases: [...new Set(names)].filter((name) => name !== '' && name !== title),
    indexable: kind === 'standard' && text !== undefined && !REPEATS_PARTS.test(id),
    ...(version !== undefined && { version }),
    // 1.4 of WS-SecureConversation adds "-spec" to the name that 1.3 has.
    ...(!isErrata && {
      series: printed === undefined ? id : `${before}${after?.replace(/^-SPEC$/, '')}`,
    }),
    ...(text && { textUrl: text.url }),
    ...(abstract !== '' && { abstract }),
    ...committeeOf(approval),
  };
}

/** An approval whose files are elsewhere, or in no format that is read: it can be found, and nothing more. */
function toLinkOnly(approval: Approval): ListedEntry {
  const { citations, description, links, title } = approval;
  const plain = plainTitle(title);
  const id = plain
    .replace(/\bV(?:ersion )?(?=\d)/gi, '')
    .replace(/[^\p{L}\p{N}.]+/gu, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .toUpperCase();
  const kind = kindOf(approval);
  const [citation] = citations;
  const cited = CITED_STAGE.exec(oneLine(citation?.text ?? ''));
  const status = {
    standard: 'OASIS Standard',
    memorandum: 'Technical Memorandum',
    specification: cited && [cited[1], cited[2]].filter(Boolean).join(' '),
  }[kind];
  const url = links.find((href) => /^https?:/.test(href));
  if (id === '' || !status) throw broken(LIST_URL, `OASIS's list names no stage for "${title}".`);
  const version = /\bv(?:ersion )?(\d+(?:\.\d+)*)/i.exec(plain)?.[1];
  const abstract = oneLine(description);
  return {
    id,
    body: 'oasis',
    title: plain,
    status,
    url: url ?? LIST_URL,
    published: approvedOn(approval),
    aliases: [title, labelOf(citation)].filter((name) => name !== '' && name !== plain),
    indexable: false,
    ...(version !== undefined && { version }),
    ...(abstract !== '' && { abstract }),
    ...committeeOf(approval),
  };
}

/** The series that a specification goes on in under another name, by the series it was in. PKCS #11 3.1 says that it replaces both. */
const GOES_ON_IN: ReadonlyMap<string, string> = new Map([
  ['PKCS11-BASE', 'PKCS11-SPEC'],
  ['PKCS11-CURR', 'PKCS11-SPEC'],
]);

/**
 * What a title calls its specification, and which part of it the document is: `stix` and `part 1 overview` of "STIX(TM) Version 1.2.1. Part 1: Overview".
 *
 * An acronym beside the version is a name too: "eXtensible Access Control Markup Language v2.0 (XACML)".
 */
function namesIn({ title, version = '' }: ListedEntry): { names: string[]; part: string } {
  const plain = title.replace(/\(TM\)/gi, '');
  // The last one counts: "SAML V2.0 Enhanced Client or Proxy Profile Version 2.0" is about that profile.
  const around = new RegExp(
    `^(.*)\\b(?:version |v)${version.replaceAll('.', '\\.')}(?!\\d|\\.\\d)(.*)$`,
    'i',
  );
  const [, before = plain, after = ''] = (version && around.exec(plain)) || [];
  const words = before.replace(/\s+specification\s*$/i, '');
  const acronym = /\(([\w-]+)\)\s*$/.exec(words)?.[1] ?? /^\s*\(([\w-]+)\)/.exec(after)?.[1];
  const names = [words.replace(/\([\w-]+\)\s*$/, ''), acronym ?? ''].map(nameKey).filter(Boolean);
  const part = nameKey(after.replace(/^\s*\([\w-]+\)|\bplus errata \d+\b/gi, ''));
  return { names, part };
}

/**
 * Adds to each entry what the others of its specification say about it.
 *
 * OASIS renames files between versions, and then the later ones are in another series: XACML 3.0 has the title of 2.0 and none of its files' names. So the documents with the same title count too, when they are later than all of the entry's own series and of no other part.
 */
function inSeries(entries: readonly ListedEntry[]): ListedEntry[] {
  const members = new Map<string, ListedEntry[]>();
  for (const entry of entries) {
    if (entry.series === undefined) continue;
    const known = members.get(entry.series);
    if (known) known.push(entry);
    else members.set(entry.series, [entry]);
  }
  const usual = new Set(
    [...members.values()].map((series) => {
      const standards = series.filter(({ status }) => status.startsWith('OASIS Standard'));
      return (standards.length > 0 ? standards : series).toSorted(byVersion).at(-1);
    }),
  );
  const titles = new Map(entries.filter(isText).map((entry) => [entry, namesIn(entry)]));
  const byName = Map.groupBy(
    [...titles].flatMap(([entry, { names, part }]) => names.map((name) => ({ entry, name, part }))),
    ({ name }) => name,
  );
  return entries.map((entry) => {
    const { series = '', version = '' } = entry;
    const isLater = (other: ListedEntry, than: string) => isLaterVersion(other.version ?? '', than);
    const own = (members.get(series) ?? []).filter((other) => isLater(other, version));
    const { names = [], part = '' } = titles.get(entry) ?? {};
    const last = own.toSorted(byVersion).at(-1)?.version ?? version;
    const renamed = names
      .flatMap((name) => byName.get(name) ?? [])
      .filter((other) => part === '' || other.part === '' || other.part === part)
      // Their series can go on under another title.
      .flatMap((other) => [other.entry, ...(members.get(other.entry.series ?? '') ?? [])]);
    const further = [...renamed, ...(members.get(GOES_ON_IN.get(series) ?? '') ?? [])];
    const newer = new Set([...own, ...further.filter((other) => isLater(other, last))]);
    return {
      ...entry,
      ...(newer.size > 0 && { newerInSeries: [...newer].map(({ id }) => id) }),
      ...(usual.has(entry) && { seriesDefault: true }),
    };
  });
}

/** False for a list of corrections, which can have the title of what it corrects. */
const isText = ({ id, status }: ListedEntry) =>
  !ERRATA_ID.test(id) && !status.startsWith('Approved Errata');

const byVersion = (a: ListedEntry, b: ListedEntry) =>
  compareVersions(a.version ?? '', b.version ?? '') ??
  (a.published ?? '').localeCompare(b.published ?? '', 'en');

/** The id of a list of corrections, after the id of what it corrects. */
const ERRATA_ID = /^(.+)-ERRATA(?:-?\d\d|-CD\d\.\d)?$/;

/** The standard of an approval whose only file in reach is the list of its corrections, as for CAP 1.1 and OpenDocument 1.0. It has a link and no text. */
function correctedStandard(approval: Approval, stages: readonly Stage[]): ListedEntry | undefined {
  const [errata] = stages;
  const id = ERRATA_ID.exec(errata?.id ?? '')?.[1];
  const url = approval.links.find((href) => /^https?:/.test(href));
  if (errata === undefined || id === undefined || url === undefined) return undefined;
  if (kindOf(approval) !== 'standard' || !stages.every(({ isErrata }) => isErrata))
    return undefined;
  const own = { files: [], id, isErrata: false, status: 'OASIS Standard', version: 'os' };
  return { ...toEntry(id, [{ ...errata, ...own }]), url };
}

/** Points a document at the list of its corrections, unless its text has them. A list can be for all the parts of a document. */
function withErrata(entries: readonly ListedEntry[]): ListedEntry[] {
  const lists = entries.flatMap(({ id, status }) => {
    const [, base] = ERRATA_ID.exec(id) ?? [];
    return base !== undefined ? [{ base, id, status }] : [];
  });
  return entries.map((entry) => {
    const { id, status } = entry;
    const merged = Number(
      /^OASIS Standard incorporating Approved Errata (\d+)$/.exec(status)?.[1] ?? 0,
    );
    const open = lists.filter(
      ({ base, status: listed }) =>
        (id === base || id === `${base}-SPEC` || id.startsWith(`${base}-PART`)) &&
        Number(/^Approved Errata (\d+)$/.exec(listed)?.[1] ?? 1) > merged,
    );
    return open.length > 0 ? { ...entry, updatedBy: open.map((list) => list.id) } : entry;
  });
}

/** Every document that OASIS lists. */
function readApprovals(html: string): ListedEntry[] {
  const reader = new ApprovalReader();
  walkHtml(html, reader);
  const { approvals } = reader;
  const standards = approvals.filter((approval) => kindOf(approval) === 'standard').length;
  if (approvals.length < LEAST_APPROVALS || standards < LEAST_STANDARDS) {
    throw broken(
      LIST_URL,
      `OASIS's list came back with ${approvals.length} approvals, ${standards} of them standards.`,
    );
  }
  const documents = new Map<string, Stage[]>();
  const linkOnly: ListedEntry[] = [];
  for (const approval of approvals) {
    const stages = stagesOf(approval);
    if (stages.length === 0) linkOnly.push(toLinkOnly(approval));
    const corrected = correctedStandard(approval, stages);
    if (corrected) linkOnly.push(corrected);
    for (const stage of stages) {
      const known = documents.get(stage.id);
      if (known) known.push(stage);
      else documents.set(stage.id, [stage]);
    }
  }
  const entries = [...documents].map(([id, stages]) => toEntry(id, stages));
  // Another approval can have the text of a corrected standard.
  const unread = linkOnly.filter(({ id }) => !documents.has(id));
  return withErrata(inSeries([...entries, ...samlEntries(entries), ...unread]));
}

/** Loads the page. Its `Last-Modified` is the time of the request, so there is nothing to compare a stored copy with. */
export async function loadOasisList(io: SourceIo): Promise<ListLoad> {
  const answer = await io.http.text({ url: LIST_URL }, io);
  if (canonicalUrl(answer.url) !== canonicalUrl(LIST_URL)) {
    throw broken(LIST_URL, `OASIS's list leads to ${answer.url}.`);
  }
  return {
    state: 'loaded',
    stamp: { readAt: answer.stamp.readAt },
    entries: readApprovals(answer.body),
    groups: [SAML_GROUP],
  };
}
