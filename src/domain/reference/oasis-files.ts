/**
 * @fileoverview Reads the name of a file on OASIS's document server: which document it is, and at which stage.
 * @module src/domain/reference/oasis-files
 */

/** The stages of a document. `cs1`, `cs-01`, and `CS01` are one. */
const STAGE = String.raw`os|cos\d\d|cs-?\d\d?|cd-?\d\d|csprd\d\d|csd\d\d|ps\d\d|psd\d\d`;
/** In a name: `mqtt-v5.0-cs01`, `UBL2-Customization1.0cs01`, and `cs-UBL-2.0-idd01`, whose number only its citation has. */
const IN_NAME = new RegExp(String.raw`(?:^|-|(?<=\d))(${STAGE}|cs(?=-ubl-|$))(?=-|$)`, 'g');
/** As a folder: `/cs01/`, `/cs01-UBL-2.2/`. */
const AS_FOLDER = new RegExp(`/(${STAGE}|errata\\d\\d)(?=[/-]|$)`, 'g');
/** Folders that say how far a document is, and not which one it is. */
const STAGE_FOLDER = new RegExp(`^(?:${STAGE}|errata(?:\\d\\d)?|complete)$`);
/** `cs-genericode-1.0` holds the document it names. */
const WHOLE_NAME_FOLDER = new RegExp(`^(?:${STAGE}|cs)-(.+?)-v?(\\d+(?:\\.\\d+)+)$`);
/** `v3.0`, `3.0`, and `ws-trust-v1.0`. The name before the version is there in the last one only. */
const VERSION_FOLDER = /^(?:v?|(.+)-v)(\d+(?:\.\d+)+)$/;
/** Files that open a document kept as several, and have no name of their own. */
const INDEX_FILE = /^(?:index|toc|oasis_cover)$/;

/** Names that no rule gives to one document: its file was renamed between two stages, or the name lacks what the others have. */
const SAME_DOCUMENT: ReadonlyMap<string, string> = new Map([
  ['CAM-SPECIFICATION-1.1-015-060107', 'CAM-SPECIFICATION-1.1'],
  ['CM-3.0-PART1-CHANGE-MGT', 'OSLC-CM-3.0-CHANGE-MGT-SPEC'],
  ['CM-3.0-PART2-CHANGE-MGT-VOCAB', 'OSLC-CM-3.0-CHANGE-MGT-VOCAB'],
  ['CONTEXT-VALUE-ASSOCIATION', 'CONTEXTVALUEASSOCIATION-1.0'],
  ['DITA-1.0-SPEC-ARCHITECTURALSPECIFICATION', 'DITA-1.0-ARCHSPEC'],
  ['DITA-1.0-SPEC-LANGUAGESPECIFICATION', 'DITA-1.0-LANGSPEC'],
  ['DITA1.2-SPEC', 'DITA-1.2-SPEC'],
  ['NDR-6.0', 'NIEM-NDR-6.0'],
  ['OSLC-AM-2.1-PART1-ARCHITECTURE-MANAGEMENT-SPEC', 'OSLC-AM-2.1-ARCHITECTURE-MANAGEMENT-SPEC'],
  ['OSLC-AM-2.1-PART2-ARCHITECTURE-MANAGEMENT-VOCAB', 'OSLC-AM-2.1-ARCHITECTURE-MANAGEMENT-VOCAB'],
  ['OSLC-CORE-3.0-PART1-OVERVIEW', 'OSLC-CORE-3.0'],
  ['OSLC-CORE-3.0-PART2-DISCOVERY', 'OSLC-CORE-3.0-DISCOVERY'],
  ['OSLC-CORE-3.0-PART3-RESOURCE-PREVIEW', 'OSLC-CORE-3.0-RESOURCE-PREVIEW'],
  ['OSLC-CORE-3.0-PART4-DELEGATED-DIALOGS', 'OSLC-CORE-3.0-DIALOGS'],
  ['OSLC-CORE-3.0-PART5-ATTACHMENTS', 'OSLC-CORE-3.0-ATTACHMENTS'],
  ['OSLC-CORE-3.0-PART6-RESOURCE-SHAPE', 'OSLC-CORE-3.0-RESOURCE-SHAPE'],
  ['OSLC-CORE-3.0-PART7-CORE-VOCABULARY', 'OSLC-CORE-3.0-VOCAB'],
  ['OSLC-RM-2.1-PART1-REQUIREMENTS-MANAGEMENT-SPEC', 'OSLC-RM-2.1-REQUIREMENTS-MANAGEMENT-SPEC'],
  ['OSLC-RM-2.1-PART2-REQUIREMENTS-MANAGEMENT-VOCAB', 'OSLC-RM-2.1-REQUIREMENTS-MANAGEMENT-VOCAB'],
  ['SOA-EERP-BQOS-SPECIFICATION-1.0', 'SOA-EERP-BQOS-SPEC-1.0'],
  ['SOA-EERP-BSLA-SPECIFICATION-1.0', 'SOA-EERP-BSLA-SPEC-1.0'],
  ['SOA-EERP-RATING-SPECIFICATION-1.0', 'SOA-EERP-BRATING-SPEC-1.0'],
  ['SSTC-SAML-METADATA-ALGSUPPORT', 'SSTC-SAML-METADATA-ALGSUPPORT-1.0'],
  ['SSTC-SAML-X509-AUTHN-ATTRIB-PROFILE-CD', 'SSTC-SAML-X509-AUTHN-ATTRIB-PROFILE'],
  ['T-SOA-REQ-01', 'T-SOA-REQ-1.0'],
  ['UBL-2.0-IDD', 'UBL-2.0-IDD01'],
  ['UBL-CUSTOMIZATION1.0', 'UBL2-CUSTOMIZATION-1.0'],
  ['UBL2-CUSTOMIZATION1.0', 'UBL2-CUSTOMIZATION-1.0'],
  ['BPEL4PEOPLE-1.1', 'BPEL4PEOPLE-1.1-SPEC'],
  ['WS-CALENDAR-1.0-SPEC', 'WS-CALENDAR-SPEC-1.0'],
  ['WS-HUMANTASK-1.1', 'WS-HUMANTASK-1.1-SPEC'],
]);

/** `cs01` for `cs1`, `cs-01`, and `CS01`. Undefined for `cs` alone. */
function stageOf(written: string | undefined): string | undefined {
  const [, letters, digits] = /^([a-z]+)-?(\d*)$/.exec(written ?? '') ?? [];
  if (letters === undefined || (letters !== 'os' && digits === '')) return undefined;
  return letters === 'os' ? letters : letters + digits?.padStart(2, '0');
}

/** Whether a file's name has a folder's name in it as whole words: `xliff-core` names `xliff`, and `ditaref-type` doesn't name `dita`. */
const isNamedIn = (folder: string, file: string) =>
  folder.startsWith(file) ||
  `-${file}`
    .split(`-${folder}`)
    .slice(1)
    .some((rest) => !/^[a-z]/.test(rest));

/**
 * The name of a document whose file has no version, or no name of its own.
 *
 * `/soa-rm/v1.0/soa-rm` is `soa-rm-1.0`, and `/oslc-op/core/v3.0/os/discovery` is `oslc-core-3.0-discovery`. A page inside a part is that part: `/dita/v1.1/os/langspec/langref/topic` is `dita-1.1-langspec`.
 *
 * @param file Without its stage. Empty for the address of a folder.
 */
function nameFromFolders(file: string, folders: readonly string[]): string {
  for (const folder of folders) {
    const [, name, version] = WHOLE_NAME_FOLDER.exec(folder) ?? [];
    if (name !== undefined) return `${name}-${version}`;
  }
  const names = folders.filter((folder) => !STAGE_FOLDER.test(folder));
  const at = names.findLastIndex((folder) => VERSION_FOLDER.test(folder));
  const [, beforeVersion, version] = VERSION_FOLDER.exec(names[at] ?? '') ?? [];
  if (version === undefined) return file || names.join('-');
  const [committee = ''] = names;
  // The folders of an open project leave out its name: `/oslc-op/core/`.
  const project = /^(.+)-op$/.exec(committee)?.[1];
  const specification = [project, beforeVersion ?? names[at - 1]].filter(Boolean).join('-');
  if (file === '') return `${specification}-${version}`;
  if (isNamedIn(specification, file) || isNamedIn(committee, file)) return `${file}-${version}`;
  const part = names[at + 1] ?? file;
  // `core-vocab` is the vocabulary of OSLC Core.
  const repeated = `${specification.slice(specification.lastIndexOf('-') + 1)}-`;
  return `${specification}-${version}-${part.startsWith(repeated) ? part.slice(repeated.length) : part}`;
}

/** The three releases of WS-Security spell the names of their parts differently: `wss-soap-message-security-1.0`, `wss-1.1-spec-soapmessagesecurity`, and `wss-soapmessagesecurity-1.1.1`. */
function wssPart(name: string): string {
  const [, before = '', version, after = ''] =
    /^wss-(?:(\D.*?)-)?(1\.[01](?:\.1)?)(?:-(?:spec-)?(.+))?$/.exec(name) ?? [];
  const part = before || after;
  return version === undefined || part.startsWith('errata')
    ? name
    : `wss-${part.replaceAll('-', '')}-${version}`;
}

export interface OasisFile {
  /** Stage that a folder around the file has. */
  folderStage?: string;
  /** `MQTT-5.0`: the file's name in capitals, without its stage, its language, and the `v` before its version. The folders give what the name lacks: `/dita/v1.1/OS/archspec/archspec` is `DITA-1.1-ARCHSPEC`. */
  id: string;
  /** It lists corrections. A text with its corrections merged in doesn't count. */
  isErrata: boolean;
  /** Set for a standard with its corrections merged in: `errata01`, or `errata` when its name has no number. */
  merged?: string;
  /** Stage in the file's own name. */
  stage?: string;
}

/** Which corrections a file's name says are merged into its text: `…-errata01-os-complete`, `…-spec-os-01-e1`, `…-spec-errata-os`, and `edxl-have-v1.0-os-errata-os`. */
function mergedIn(file: string): string | undefined {
  if (/-complete$/.test(file)) return /-(errata\d\d)(?=-)/.exec(file)?.[1];
  const revision = /-os-\d\d-e(\d)$/.exec(file)?.[1];
  if (revision !== undefined) return `errata0${revision}`;
  return /-(?:spec|os)-errata-os(?=-|$)/.test(file) ? 'errata' : undefined;
}

/**
 * `/mqtt/mqtt/v5.0/os/mqtt-v5.0-os` is stage `os` of `MQTT-5.0`, and `…/mqtt-v3.1.1-errata01-os-complete` is `MQTT-3.1.1` with its first corrections merged in.
 *
 * @param path The path of the address, without the file's extension. The address of a folder can end with its stage or its version: `/mqtt/mqtt/v5.0/os`.
 */
export function readOasisFile(path: string): OasisFile {
  const lower = path.toLowerCase().replace(/\/$/, '');
  const folders = lower.split('/').filter(Boolean);
  const last = folders.at(-1) ?? '';
  const isFolder = STAGE_FOLDER.test(last) || /^v?\d+(?:\.\d+)+$/.test(last);
  if (!isFolder) folders.pop();
  // The first page of several, and the language.
  const file = isFolder ? '' : last.replace(/(?:-index|\.toc)$/, '').replace(/-en$/, '');
  const merged = mergedIn(file);
  const stage = [...file.matchAll(IN_NAME)].map(([, written]) => stageOf(written)).find(Boolean);
  const folderStage = [...lower.matchAll(AS_FOLDER)]
    .map(([, written]) => stageOf(written))
    .find(Boolean);
  const name = (merged === undefined ? file : file.replace(/-errata(?:\d\d)?(?=-)|-complete$/g, ''))
    // The number of a revision, with the errata in it: `-os-01-e1`.
    .replace(/(?<=-os)-\d\d(?:-e\d)?$/, '')
    .replace(IN_NAME, '')
    .replace(/^-|^-?oasis-(?:\d{6}-)?/, '')
    .replace(/[-_]v(?=\d+[._]\d)/g, '-')
    .replace(/-v(\d+)(?=-|$)/, '-$1.0')
    .replace(/(?<=\d)_(?=\d)/g, '.');
  const isWhole = /\d\.\d/.test(name) && !INDEX_FILE.test(name);
  const written = isWhole
    ? wssPart(name)
    : nameFromFolders(INDEX_FILE.test(name) ? '' : name, folders);
  const id = written.toUpperCase();
  return {
    id: SAME_DOCUMENT.get(id) ?? id,
    isErrata: merged === undefined && /-errata(?:-?\d\d)?(?=-|$)/.test(file),
    ...(folderStage !== undefined && { folderStage }),
    ...(merged !== undefined && { merged }),
    ...(stage !== undefined && { stage }),
  };
}

const STAGE_NAMES: ReadonlyMap<string, string> = new Map([
  ['os', 'OASIS Standard'],
  ['cos', 'Candidate OASIS Standard'],
  ['cs', 'Committee Specification'],
  ['ps', 'Project Specification'],
  ['csprd', 'Committee Specification Draft'],
  ['csd', 'Committee Specification Draft'],
  ['cd', 'Committee Draft'],
  ['psd', 'Project Specification Draft'],
  ['errata', 'OASIS Standard incorporating Approved Errata'],
]);

/** What OASIS calls a stage: `Committee Specification 02` for `cs02`. */
export function stageStatus(version: string): string | undefined {
  const [, letters = '', digits = ''] = /^([a-z]+)(\d*)$/.exec(version) ?? [];
  const name = STAGE_NAMES.get(letters);
  return name && [name, digits].filter(Boolean).join(' ');
}

const STAGE_ORDER = ['cd', 'csprd', 'csd', 'psd', 'ps', 'cs', 'cos', 'os', 'errata'];

/** Sorts stages from the earliest to the latest. A standard with its corrections comes after the standard. */
export function compareStages(a: string, b: string): number {
  const rank = (version: string) => STAGE_ORDER.indexOf(version.replace(/\d+$/, ''));
  const number = (version: string) => Number(/\d+$/.exec(version)?.[0] ?? 0);
  return rank(a) - rank(b) || number(a) - number(b);
}
