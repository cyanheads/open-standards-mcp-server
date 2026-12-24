/**
 * @fileoverview The mistakes that readers reported in RFCs, with the RFC Editor's ruling on each, and the sections that a report names.
 * @module src/services/sources/ietf-rfc/errata
 */

import { z } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { Erratum, SourceStamp } from '../../../domain/model.js';
import type { ListLoad, SourceIo } from '../source-adapter.js';

/** `/errata.json` redirects here, and a conditional request only works without a redirect. */
const ERRATA_URL = 'https://www.rfc-editor.org/api/v1/errata.json';

/** A shorter list is a broken one: there were 8,305 in December 2026. */
const LEAST_ERRATA = 7500;

const STATUSES = {
  Verified: 'verified',
  'Held for Document Update': 'held',
  Reported: 'reported',
  Rejected: 'rejected',
} as const satisfies Record<string, Erratum['status']>;

const Errata = z.array(
  z.object({
    correct_text: z.string().nullish(),
    'doc-id': z.string().regex(/^RFC\d+$/),
    errata_id: z.string().regex(/^\d+$/),
    errata_status_code: z.enum(['Verified', 'Held for Document Update', 'Reported', 'Rejected']),
    errata_type_code: z.string().nullish(),
    notes: z.string().nullish(),
    orig_text: z.string().nullish(),
    section: z.string().nullish(),
    submit_date: z.iso.date().nullish(),
  }),
);

/** A section's number, or an appendix's letter with or without one: `15.6.4`, `B`, `B.3`, `II`. "B2" is B.2. */
const NUMBER = String.raw`\d{1,3}(?:\.\d{1,3}){0,9}|[A-Z](?:\.?\d{1,3}(?:\.\d{1,3}){0,9})?|[IVX]{2,4}`;
const PLACE = new RegExp(
  String.raw`(?:(?:sections?|sec\b|§)[\s.-]*|s(?=\d))?(?<appendix>(?:appendix|appendices|annex|appx|apdx|app)[\s.-]*|a\.\s+(?=[a-z](?!\w)))?(?<number>${NUMBER})(?!\w)`,
  'iy',
);
const BEFORE_WORD = /^\s+(?!(?:and|or|to)\b)[a-z]/i;
/** What can stand between two places. A dash is followed by the other end of a range. */
const SEPARATOR =
  /\.?\s*(?:[,;]\s*(?:and\b|or\b)?|[/&+]|(?:and|or|to)\b|\(\s*(?:and|also)\b|(?<dash>[–-]))\s*|(?<gap>\s+)/iy;

/**
 * The sections that a report's free text names, in order: `4.1`, `Appendix B.2`, `In Section 7.8 and 8.4.1, it says:`.
 *
 * The text has to begin with a place. After it, others count until something else comes, so that the page in "8.2, p.67" and the table in "2.6, Table 1" are left out. A letter alone counts in capitals or after "Appendix".
 */
export function sectionsNamed(text: string): string[] {
  if (/^\s*n\/a\b/i.test(text)) return [];
  const sections: string[] = [];
  let at = /^\s*(?:in\s+)?/i.exec(text)?.[0].length ?? 0;
  let dash = false;
  for (;;) {
    PLACE.lastIndex = at;
    const place = PLACE.exec(text);
    const { appendix, number } = place?.groups ?? {};
    if (number === undefined) break;
    const isLettered = /^[a-z]/i.test(number);
    if (appendix !== undefined && !isLettered) break;
    // "8.2, p.67" is about a page, and "A number of details" about no section.
    const next = text.slice(PLACE.lastIndex, PLACE.lastIndex + 10);
    const isWord = /^[a-z]/.test(number) || (/^[A-Z]$/.test(number) && BEFORE_WORD.test(next));
    if (appendix === undefined && isWord) break;
    // "3.1.15-17" ends at section 3.1.17 and doesn't name section 17.
    if (dash && !number.includes('.') && sections.at(-1)?.includes('.')) break;
    sections.push(number.toUpperCase().replace(/^([A-Z])(?=\d)/, '$1.'));
    SEPARATOR.lastIndex = PLACE.lastIndex;
    const separator = SEPARATOR.exec(text);
    if (separator === null) break;
    dash = separator.groups?.dash !== undefined;
    at = SEPARATOR.lastIndex;
  }
  return [...new Set(sections)];
}

const NUL = String.fromCodePoint(0);

/** The reporter's text with line feeds for line ends. Undefined when there is nothing to see in it. */
function reported(text: string | null | undefined): string | undefined {
  const cleaned = text?.replaceAll('\r\n', '\n').replaceAll(NUL, '');
  return cleaned !== undefined && /\S/.test(cleaned) ? cleaned : undefined;
}

function toErratum(record: z.infer<typeof Errata>[number]): Erratum {
  const id = record.errata_id;
  const type = reported(record.errata_type_code);
  const sectionText = reported(record.section)?.trim();
  const original = reported(record.orig_text);
  const corrected = reported(record.correct_text);
  const notes = reported(record.notes);
  return {
    id,
    entryId: `RFC${Number(record['doc-id'].slice(3))}`,
    status: STATUSES[record.errata_status_code],
    sections: sectionText === undefined ? [] : sectionsNamed(sectionText),
    url: `https://www.rfc-editor.org/errata/eid${id}`,
    ...(type !== undefined && { type }),
    ...(sectionText !== undefined && { sectionText }),
    ...(original !== undefined && { original }),
    ...(corrected !== undefined && { corrected }),
    ...(notes !== undefined && { notes }),
    ...(record.submit_date && { submitted: record.submit_date }),
  };
}

/** Loads `ietf-errata`. The names of those who sent and judged a report are left out. */
export async function loadErrata(have: SourceStamp | undefined, io: SourceIo): Promise<ListLoad> {
  const answer = await io.http.json({ url: ERRATA_URL, have }, io);
  if (answer.state === 'unchanged') return answer;
  const failure = { reason: 'source_unavailable', url: ERRATA_URL };
  const parsed = Errata.safeParse(answer.body);
  if (!parsed.success) {
    throw serviceUnavailable('The list of RFC errata does not have the form it should.', failure, {
      cause: parsed.error,
    });
  }
  if (parsed.data.length < LEAST_ERRATA) {
    throw serviceUnavailable(
      `The list of RFC errata came back with only ${parsed.data.length} of them.`,
      failure,
    );
  }
  return {
    state: 'loaded',
    stamp: answer.stamp,
    entries: [],
    errata: parsed.data.map(toErratum),
  };
}
