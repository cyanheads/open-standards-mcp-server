/**
 * @fileoverview Reads the name of a file on OASIS's document server: which document it is, and at which stage.
 * @module src/domain/reference/oasis-files
 */

/** The stages of a document. `cs1`, `cs-01`, and `CS01` are one. */
const STAGE = String.raw`os|cos\d\d|cs-?\d\d?|csprd\d\d|csd\d\d|ps\d\d|psd\d\d`;
/** In a name: `mqtt-v5.0-cs01`, `UBL2-Customization1.0cs01`, and `cs-UBL-2.0-idd01`, whose number only its citation has. */
const IN_NAME = new RegExp(String.raw`(?:^|-|(?<=\d))(${STAGE}|cs(?=-ubl-|$))(?=-|$)`, 'g');
/** As a folder: `/cs01/`, `/cs01-UBL-2.2/`. */
const AS_FOLDER = new RegExp(`/(${STAGE}|errata\\d\\d)(?=[/-])`, 'g');

/** `cs01` for `cs1`, `cs-01`, and `CS01`. Undefined for `cs` alone. */
function stageOf(written: string | undefined): string | undefined {
  const [, letters, digits] = /^([a-z]+)-?(\d*)$/.exec(written ?? '') ?? [];
  if (letters === undefined || (letters !== 'os' && digits === '')) return undefined;
  return letters === 'os' ? letters : letters + digits?.padStart(2, '0');
}

export interface OasisFile {
  /** Stage that a folder around the file has. */
  folderStage?: string;
  /** `MQTT-5.0`: the file's name in capitals, without its stage, its language, and the `v` before its version. */
  id: string;
  /** It lists corrections. A text with its corrections merged in doesn't count. */
  isErrata: boolean;
  /** Set for a standard with its corrections merged in: `errata01`. */
  merged?: string;
  /** Stage in the file's own name. */
  stage?: string;
}

/**
 * `/mqtt/mqtt/v5.0/os/mqtt-v5.0-os` is stage `os` of `MQTT-5.0`, and `…/mqtt-v3.1.1-errata01-os-complete` is `MQTT-3.1.1` with its first corrections merged in.
 *
 * @param path The path of the address, without the file's extension.
 */
export function readOasisFile(path: string): OasisFile {
  const lower = path.toLowerCase();
  const file = lower
    .slice(lower.lastIndexOf('/') + 1)
    // The first page of several.
    .replace(/-index$/, '')
    .replace(/-en$/, '');
  const isMerged = /-complete$/.test(file);
  const merged = isMerged ? /-(errata\d\d)(?=-)/.exec(file)?.[1] : undefined;
  const stage = [...file.matchAll(IN_NAME)].map(([, written]) => stageOf(written)).find(Boolean);
  const folderStage = [...lower.matchAll(AS_FOLDER)]
    .map(([, written]) => stageOf(written))
    .find(Boolean);
  const id = (merged === undefined ? file : file.replace(`-${merged}`, '').slice(0, -9))
    .replace(IN_NAME, '')
    .replace(/^-/, '')
    .replace(/-v(?=\d)/, '-')
    .toUpperCase();
  return {
    id,
    // `wstx-wsat-1.1-spec-errata-os` is a specification that has its corrections in it.
    isErrata: merged === undefined && /-errata-?\d\d(?=-|$)|(?<!-spec)-errata(?=-|$)/.test(file),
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
  ['psd', 'Project Specification Draft'],
  ['errata', 'OASIS Standard incorporating Approved Errata'],
]);

/** What OASIS calls a stage: `Committee Specification 02` for `cs02`. */
export function stageStatus(version: string): string | undefined {
  const [, letters = '', digits = ''] = /^([a-z]+)(\d*)$/.exec(version) ?? [];
  const name = STAGE_NAMES.get(letters);
  return name && [name, digits].filter(Boolean).join(' ');
}

const STAGE_ORDER = ['csprd', 'csd', 'psd', 'ps', 'cs', 'cos', 'os', 'errata'];

/** Sorts stages from the earliest to the latest. A standard with its corrections comes after the standard. */
export function compareStages(a: string, b: string): number {
  const rank = (version: string) => STAGE_ORDER.indexOf(version.replace(/\d+$/, ''));
  const number = (version: string) => Number(/\d+$/.exec(version)?.[0] ?? 0);
  return rank(a) - rank(b) || number(a) - number(b);
}
