/**
 * @fileoverview An erratum as a result shows it, and the counts by status.
 * @module tests/mcp-server/tools/wire/errata
 */

import { describe, expect, it } from 'vitest';
import type { Erratum } from '../../../../src/domain/model.js';
import {
  errataCounts,
  errataCountsSchema,
  erratumSchema,
  wireErratum,
} from '../../../../src/mcp-server/tools/wire/errata.js';

/** Only what every erratum has. */
const erratum = (id: string, status: Erratum['status'] = 'verified'): Erratum => ({
  id,
  entryId: 'RFC9110',
  sections: [],
  status,
  url: `https://www.rfc-editor.org/errata/eid${id}`,
});

describe('an erratum', () => {
  it('has every field under its own name, and nothing that only the server uses', () => {
    const row = wireErratum({
      ...erratum('7105', 'held'),
      corrected: 'the corrected words',
      notes: 'the notes',
      original: 'the original words',
      sections: ['5.6.1.1', 'A'],
      sectionText: '5.6.1.1, and appendix A',
      submitted: '2022-08-29',
      type: 'Technical',
    });
    expect(row).toEqual({
      id: '7105',
      status: 'held',
      type: 'Technical',
      section_text: '5.6.1.1, and appendix A',
      original: 'the original words',
      corrected: 'the corrected words',
      notes: 'the notes',
      url: 'https://www.rfc-editor.org/errata/eid7105',
    });
    expect(erratumSchema.strict().parse(row)).toEqual(row);
  });

  it('leaves out what is not known, and keeps an empty text, which deletes words', () => {
    const row = wireErratum({ ...erratum('1'), original: 'too much', corrected: '' });
    expect(Object.entries(row)).toEqual([
      ['id', '1'],
      ['status', 'verified'],
      ['original', 'too much'],
      ['corrected', ''],
      ['url', 'https://www.rfc-editor.org/errata/eid1'],
    ]);
  });
});

describe('the counts of errata', () => {
  it('are one for each status, those without any included', () => {
    const statuses = ['rejected', 'verified', 'reported', 'verified', 'rejected', 'verified'];
    const counts = errataCounts(
      statuses.map((status, i) => erratum(`${i}`, status as Erratum['status'])),
    );
    expect(counts).toEqual({ verified: 3, held: 0, reported: 1, rejected: 2 });
    expect(errataCounts([erratum('1', 'held')])).toEqual({
      verified: 0,
      held: 1,
      reported: 0,
      rejected: 0,
    });
    expect(errataCounts([])).toEqual({ verified: 0, held: 0, reported: 0, rejected: 0 });
    expect(errataCountsSchema.strict().parse(counts)).toEqual(counts);
  });
});
