/**
 * @fileoverview Reads NIST's glossary of security terms, which it exports as one JSON file in a ZIP archive.
 * @module src/services/sources/nist/glossary
 */

import { z } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { Unzip, UnzipInflate } from 'fflate';
import type { Definition, SourceStamp } from '../../../domain/model.js';
import { matchIdentifier } from '../../../domain/reference/patterns.js';
import { normaliseText, termKey } from '../../../domain/text.js';
import { visibleText } from '../shared/html-reader.js';
import { walkHtml } from '../shared/html-walk.js';
import { superscript } from '../shared/superscript.js';
import type { ListLoad, SourceIo } from '../source-adapter.js';

const EXPORT_URL = 'https://csrc.nist.gov/csrc/media/glossary/glossary-export.zip';

const MOST_BYTES = 32_000_000;
/** What is unpacked at once. Deflate gives at most 1,032 bytes for one, so the limit is passed by 8 MB at most. */
const STEP_BYTES = 8192;

/** Fewer terms are a broken export: there were 9,149 in December 2026. */
const LEAST_TERMS = 8000;

const broken = (message: string, cause?: Error) =>
  serviceUnavailable(message, { reason: 'source_unavailable', url: EXPORT_URL }, { cause });

const Words = z.string().regex(/\S/);

/** A publication that a definition is quoted from. */
const Source = z.object({
  link: z.string().optional(),
  /** ` [Superseded]`, ` [<p>Superseded</p>]`, ` [Withdrawn]`, ` [Update 1]`. */
  note: z.string().optional(),
  /** `NIST SP 800-160v1r1`, `CNSSI 4009-2015`. */
  text: Words,
  /** ` under Address `: the term as that publication has it. */
  underTerm: z.string().optional(),
});
const Term = z.object({
  /** Null for a term that has only the words an abbreviation stands for. */
  definitions: z.array(z.object({ sources: z.array(Source).optional(), text: Words })).nullable(),
  /** Its page in the glossary. */
  link: Words,
  term: Words,
});
const Export = z.object({ parentTerms: z.array(Term), totalRecords: z.number() });

/**
 * The text of the archive's one JSON file.
 *
 * Unpacking stops as soon as the limit is passed.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` for bytes that are no archive, or one that is cut off, too large, or has no JSON file or several.
 */
function unpack(archive: Uint8Array): string {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const names: string[] = [];
  let text = '';
  let size = 0;
  let isWhole = false;
  const unzip = new Unzip((file) => {
    if (!file.name.endsWith('.json')) return;
    names.push(file.name);
    if (names.length > 1) return;
    file.ondata = (error, chunk, isLast) => {
      if (error) throw error;
      size += chunk.byteLength;
      // The decoder drops the byte order mark.
      if (size <= MOST_BYTES) text += decoder.decode(chunk, { stream: !isLast });
      isWhole ||= isLast;
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  try {
    for (let i = 0; i < archive.length && size <= MOST_BYTES; i += STEP_BYTES) {
      unzip.push(archive.subarray(i, i + STEP_BYTES), i + STEP_BYTES >= archive.length);
    }
  } catch (error) {
    throw broken("NIST's glossary can't be unpacked.", error instanceof Error ? error : undefined);
  }
  if (size > MOST_BYTES) throw broken(`NIST's glossary is larger than ${MOST_BYTES} bytes.`);
  if (names.length !== 1) {
    throw broken(`The archive of NIST's glossary has ${names.length} JSON files.`);
  }
  if (!isWhole) throw broken("The archive of NIST's glossary was cut off.");
  return text;
}

function parseExport(text: string): z.infer<typeof Export> {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (error) {
    throw broken("NIST's glossary isn't JSON.", error instanceof Error ? error : undefined);
  }
  const parsed = Export.safeParse(body);
  if (!parsed.success) throw broken("NIST's glossary can't be read.", parsed.error);
  const { parentTerms, totalRecords } = parsed.data;
  if (parentTerms.length !== totalRecords || totalRecords < LEAST_TERMS) {
    throw broken(`NIST's glossary came back with ${parentTerms.length} of ${totalRecords} terms.`);
  }
  return parsed.data;
}

const ENDS_LINE: ReadonlySet<string> = new Set(['br', 'li', 'ol', 'p', 'ul']);

/** A `<` that no tag starts with, as in "0<a<b" and "x < y". Some strings are HTML, some are plain text, and nothing says which. */
const LESS_THAN = /<(?!\/?[a-z][a-z\d]*(?:\s[^<>]*)?>)/gi;

/** The text of a string that can have markup, a line for each paragraph and list item. */
function textOf(html: string): string {
  let text = '';
  const raised: number[] = [];
  if (/[<&]/.test(html)) {
    walkHtml(html.replace(LESS_THAN, '&lt;'), {
      open({ tag }) {
        if (tag === 'sup') raised.push(text.length);
        if (ENDS_LINE.has(tag)) text += '\n';
        return;
      },
      text(piece) {
        text += piece;
      },
      close({ tag }) {
        if (ENDS_LINE.has(tag)) text += '\n';
        const start = tag === 'sup' ? raised.pop() : undefined;
        if (start === undefined) return;
        const before = text.slice(0, start);
        text = before + superscript(before, text.slice(start));
      },
    });
  } else text = html;
  return visibleText(text)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * The id that the catalog gives a publication by its printed name: `SP800-160v1r1` for both `NIST SP 800-160 Vol. 1 Rev. 1` and `NIST SP 800-160v1r1`. The name without a revision is the first edition's.
 *
 * Undefined for what NIST's lists never have, such as a NISTIR or a CNSSI. Many ids are in no list either, since NIST leaves out what it has withdrawn.
 */
function publicationId(name: string): string | undefined {
  const target = matchIdentifier(normaliseText(name));
  if (target?.kind === 'id') return target.body === 'nist' ? target.id : undefined;
  if (target?.kind !== 'series' || target.body !== 'nist') return undefined;
  const { series, version } = target;
  if (version === undefined) return series;
  if (/-\d+$/.test(name)) return `${series}-${version}`;
  return `${series}${/\bversion\b/i.test(name) ? 'ver' : 'r'}${version}`;
}

/** What the glossary says of a source itself. Other notes name a printing: "[Update 1]". */
function sourceStatus(note: string): Definition['sourceStatus'] {
  const said = /^\[\s*(Superseded|Withdrawn)\s*\]$/.exec(textOf(note).replace(/\n/g, ' '))?.[1];
  return said === 'Superseded' || said === 'Withdrawn' ? said : undefined;
}

/** A term's definitions, one for each source that a wording is quoted from. */
function definitionsOf({ definitions, link, term }: z.infer<typeof Term>): Definition[] {
  const heading = textOf(term);
  return (definitions ?? []).flatMap(({ sources = [], text }) => {
    const common = { basis: 'glossary', text: textOf(text) } as const;
    // Two have no source.
    if (sources.length === 0) {
      return [{ ...common, term: heading, source: 'NIST CSRC Glossary', url: link }];
    }
    return sources.flatMap((source) => {
      const printed = textOf(source.underTerm ?? '').replace(/^under /, '') || heading;
      const entryId = publicationId(source.text);
      const status = sourceStatus(source.note ?? '');
      const definition = {
        ...common,
        term: printed,
        source: source.text,
        url: source.link || link,
        ...(entryId !== undefined && { entryId }),
        ...(status && { sourceStatus: status }),
      };
      return termKey(printed) === termKey(heading)
        ? [definition]
        : [definition, { ...definition, term: heading, definedFor: printed }];
    });
  });
}

/** Without what is there a second time: the glossary has many definitions under several headings, such as "Attribute Authority" and "AA". A source without a link has a different page of the glossary under each, so the link doesn't tell two apart. */
function distinct(definitions: readonly Definition[]): Definition[] {
  const seen = new Map<string, Definition>();
  for (const definition of definitions) {
    const { definedFor, source, term, text } = definition;
    const key = JSON.stringify([termKey(term), definedFor, source, text]);
    if (!seen.has(key)) seen.set(key, definition);
  }
  return [...seen.values()];
}

/**
 * Reads the glossary. Terms that have only the words an abbreviation stands for aren't in the result.
 *
 * The export puts terms that mean the same under one heading: what publications define as "Authentication" is under "authenticate", and "authentication" is no heading. So a definition has the term that its source prints, and stands under the heading a second time when that is another term, with the printed one in `definedFor`.
 *
 * Each definition has the printed name of its source, and a NIST publication the id as well, whether or not the catalog has it.
 *
 * @throws McpError with `data.reason: 'source_unavailable'` when the archive or the file in it can't be read, or has fewer terms than it states.
 */
export async function loadGlossary(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const answer = await io.http.bytes({ url: EXPORT_URL, have }, io);
  if (answer.state === 'unchanged') return answer;
  const { parentTerms } = parseExport(unpack(answer.body));
  return {
    state: 'loaded',
    stamp: answer.stamp,
    entries: [],
    definitions: distinct(parentTerms.flatMap(definitionsOf)),
  };
}
