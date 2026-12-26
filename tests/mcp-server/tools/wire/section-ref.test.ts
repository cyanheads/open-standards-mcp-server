/**
 * @fileoverview Sections and blocks as results show them: under which address, in which document, and how a block stands in its section.
 * @module tests/mcp-server/tools/wire/section-ref
 */

import { describe, expect, it } from 'vitest';
import type { Block, ParsedDocument, ParsedSection } from '../../../../src/domain/model.js';
import {
  blockSchema,
  currentSection,
  currentSectionSchema,
  sectionMiss,
  sectionMissSchema,
  sectionName,
  sectionNameSchema,
  sectionRef,
  sectionRefSchema,
  sectionState,
  wireBlock,
} from '../../../../src/mcp-server/tools/wire/section-ref.js';

/** Its anchor differs from its id, so that it can't stand in for it. */
function section(id: string, heading: string, more: Partial<ParsedSection> = {}): ParsedSection {
  return {
    id,
    anchor: `anchor-${id}`,
    blocks: [],
    heading,
    ids: [`old-${id}`],
    informative: false,
    level: 2,
    number: id,
    role: 'body',
    url: `https://x.test/#anchor-${id}`,
    ...more,
  };
}

const documentOf = (entryId: string): ParsedDocument => ({
  entryId,
  isLatest: true,
  partial: false,
  sections: [],
  stamp: { readAt: '2026-12-24T06:00:00.000Z' },
  version: '',
});

describe('a section', () => {
  const retryAfter = section('10.2.3', 'Retry-After');

  it('is named by its id and its heading, which can be empty', () => {
    expect(sectionName(retryAfter)).toEqual({ section: '10.2.3', heading: 'Retry-After' });
    const front = sectionName(section('front', ''));
    expect(front).toEqual({ section: 'front', heading: '' });
    expect(sectionNameSchema.strict().parse(front)).toEqual(front);
  });

  it('has the number people cite it by, where its address is another one', () => {
    const criterion = sectionName(
      section('non-text-contrast', 'Non-text Contrast', { number: '1.4.11' }),
    );
    expect(criterion).toEqual({
      section: 'non-text-contrast',
      heading: 'Non-text Contrast',
      number: '1.4.11',
    });
    expect(sectionNameSchema.strict().parse(criterion)).toEqual(criterion);
    const control = section('ac-2.3', 'Disable Accounts', { number: 'AC-2(3)' });
    expect(sectionRef('SP800-53r5', control)).toMatchObject({ number: 'AC-2(3)' });
  });

  it('has its document and a link beside the name', () => {
    const ref = sectionRef('RFC9110', retryAfter);
    expect(ref).toEqual({
      document: 'RFC9110',
      section: '10.2.3',
      heading: 'Retry-After',
      url: 'https://x.test/#anchor-10.2.3',
    });
    expect(sectionRefSchema.strict().parse(ref)).toEqual(ref);
  });

  it('says its conformance level where it has one, and always whether it is withdrawn', () => {
    expect(Object.entries(sectionState(retryAfter))).toEqual([['withdrawn', false]]);
    expect(sectionState({ ...retryAfter, conformanceLevel: 'AAA' })).toEqual({
      level: 'AAA',
      withdrawn: false,
    });
    expect(sectionState({ ...retryAfter, conformanceLevel: 'A', withdrawn: true })).toEqual({
      level: 'A',
      withdrawn: true,
    });
    expect(sectionState({ ...retryAfter, withdrawn: false })).toEqual({ withdrawn: false });
  });

  it('is shown on the new side of its pair, with what pairs them', () => {
    const row = currentSection({
      change: 'paired',
      matchedBy: 'heading_path',
      new: {
        document: documentOf('RFC9110'),
        section: section('15.6.4', '503 Service Unavailable'),
      },
      old: { document: documentOf('RFC2616'), section: section('10.5.4', '503 Unavailable') },
    });
    expect(row).toEqual({
      document: 'RFC9110',
      section: '15.6.4',
      heading: '503 Service Unavailable',
      url: 'https://x.test/#anchor-15.6.4',
      matched_by: 'heading_path',
    });
    expect(currentSectionSchema.strict().parse(row)).toEqual(row);
  });
});

describe('an address that led to no section', () => {
  it('is given back as it was written, with the near ones in their order', () => {
    const near = [section('15.6.4', '503 Service Unavailable'), section('15.6', 'Server Error')];
    const miss = sectionMiss('§ 15.6.44', 'not_in_document', near);
    expect(miss).toEqual({
      section: '§ 15.6.44',
      reason: 'not_in_document',
      nearest: [
        { section: '15.6.4', heading: '503 Service Unavailable' },
        { section: '15.6', heading: 'Server Error' },
      ],
    });
    expect(sectionMissSchema.strict().parse(miss)).toEqual(miss);
  });

  it('has an empty list when nothing is near', () => {
    expect(sectionMiss('B.9', 'not_read', [])).toEqual({
      section: 'B.9',
      reason: 'not_read',
      nearest: [],
    });
  });
});

describe('a block', () => {
  const plain: Block = { kind: 'paragraph', text: 'The words.' };

  it('has every field under its own name, and nothing that only the server uses', () => {
    const row = wireBlock(
      {
        kind: 'table',
        text: 'a\tb\n1\t2',
        algorithm: true,
        anchor: 'table-1',
        defines: [{ term: 'origin', id: 'concept-origin' }, { term: 'opaque origin' }],
        depth: 2,
        headerRows: 1,
        ids: ['table-1', 't1'],
        informative: false,
        keywords: ['MUST'],
        label: 'counter-example',
        language: 'abnf',
        marker: '4.',
        mergedCells: [{ row: 1, column: 1, rows: 2, columns: 1 }],
        page: 13,
        requirements: [
          { id: 'MQTT-3.1.0-1', text: 'a' },
          { id: 'MQTT-3.1.0-2', text: 'b' },
        ],
        terms: ['origin', 'site'],
      },
      { informative: false },
    );
    expect(row).toEqual({
      kind: 'table',
      text: 'a\tb\n1\t2',
      anchor: 'table-1',
      page: 13,
      marker: '4.',
      label: 'counter-example',
      depth: 2,
      terms: ['origin', 'site'],
      defines: [{ term: 'origin', id: 'concept-origin' }, { term: 'opaque origin' }],
      requirements: [
        { id: 'MQTT-3.1.0-1', text: 'a' },
        { id: 'MQTT-3.1.0-2', text: 'b' },
      ],
      informative: false,
      algorithm: true,
      header_rows: 1,
      merged_cells: [{ row: 1, column: 1, rows: 2, columns: 1 }],
      language: 'abnf',
    });
    // A requirement whose text is the whole block omits `text` on the wire.
    const wholeReq = wireBlock(
      {
        kind: 'list_item',
        text: 'Assign account managers;',
        requirements: [{ id: 'ac-2_smt.b', text: 'Assign account managers;' }],
      },
      { informative: false },
    );
    expect(wholeReq.requirements).toEqual([{ id: 'ac-2_smt.b' }]);
    expect(blockSchema.strict().parse(wholeReq)).toEqual(wholeReq);
    // A term without an address of its own has no `id` at all.
    expect(row.defines?.map((each) => 'id' in each)).toEqual([true, false]);
    expect(blockSchema.strict().parse(row)).toEqual(row);
  });

  it('leaves out what it does not have, and keeps a table without headers apart from no table', () => {
    expect(Object.entries(wireBlock(plain, { informative: false }))).toEqual([
      ['kind', 'paragraph'],
      ['text', 'The words.'],
      ['informative', false],
    ]);
    const table = wireBlock({ kind: 'table', text: 'a\tb', headerRows: 0 }, { informative: false });
    expect(table.header_rows).toBe(0);
  });

  it.each<[section: boolean, block: boolean | undefined, informative: boolean]>([
    [false, undefined, false],
    [false, false, false],
    [false, true, true],
    [true, undefined, true],
    [true, false, true],
  ])('in a section whose informative is %s, marked %s itself: %s', (whole, own, informative) => {
    const block = { ...plain, ...(own !== undefined && { informative: own }) };
    expect(wireBlock(block, { informative: whole }).informative).toBe(informative);
  });
});
