/**
 * @fileoverview NIST's declarations in definition lists, rows, and running prose.
 * @module tests/services/sources/nist/keywords.test
 */
import { describe, expect, it } from 'vitest';
import type { Block, ParsedDocument } from '../../../../src/domain/model.js';
import { extractStatements } from '../../../../src/domain/statements.js';
import { documentNotices } from '../../../../src/services/sources/shared/document-notices.js';

function read(...blocks: Block[]) {
  const sections = [
    {
      heading: 'Scope',
      id: '2',
      role: 'body' as const,
      url: 'https://nist.test/a.pdf#page=3',
      informative: false,
      level: 1,
      blocks: [
        ...blocks,
        {
          kind: 'paragraph' as const,
          text: 'Clients shall wait. They should retry. They may stop. They must return.',
        },
      ],
    },
  ];
  const document: ParsedDocument = {
    entryId: 'SP800-1',
    sections,
    isLatest: true,
    version: '1',
    partial: false,
    stamp: { readAt: '2026-12-25' },
    ...documentNotices(sections, 'nist'),
  };
  const result = extractStatements(document);
  return { convention: document.convention, words: result.statements.flatMap((s) => s.keywords) };
}
describe('NIST declarations', () => {
  it('keeps explanatory notes and references to the stated convention out of requirements', () => {
    const result = read(
      {
        kind: 'paragraph',
        text: 'Specific requirements will be clearly noted with “shall” and “must” statements.',
      },
      { kind: 'definition', terms: ['shall'], text: 'shall\nUsed to indicate a requirement.' },
      { kind: 'paragraph', text: 'Note: Shall may be coupled with not to become shall not.' },
    );
    expect(result.words).toEqual(['shall']);
  });
  it('uses the quoted terms in explanatory prose, not adjectives in their meanings', () => {
    const result = read(
      {
        kind: 'paragraph',
        text: 'The terms “should” and “should not” indicate that one is recommended but not necessarily required.',
      },
      {
        kind: 'paragraph',
        text: 'The terms “may” and “need not” indicate a course of action permissible within the limits of the publication.',
      },
      { kind: 'paragraph', text: 'This is required. The other is recommended.' },
    );
    expect(result.words).toEqual(['should', 'may']);
  });
  it.each([
    'A requirement that needs to be fulfilled. Note that shall may be coupled with not.',
    'Is required to.',
    'Used to indicate a requirement that must be fulfilled.',
  ])('accepts a single explicit term: %s', (meaning) => {
    const text = `Shall\n${meaning}`;
    expect(read({ kind: 'definition', terms: ['Shall'], text, page: 4 })).toMatchObject({
      convention: { quote: text, url: 'https://nist.test/a.pdf#page=4', caseRule: 'any' },
      words: ['shall'],
    });
  });
  it('keeps ordinary table rows between declarations', () => {
    const shall = 'Shall\tUsed to indicate a requirement. Shall may be coupled with not.';
    const should = 'Should\tUsed to indicate a highly desirable feature.';
    expect(
      read({ kind: 'table', text: `${shall}\nClient\tA client shall wait.\n${should}` }),
    ).toMatchObject({
      convention: { quote: `${shall}\n${should}` },
      words: ['shall', 'shall', 'should'],
    });
  });
  it.each([
    [
      'Requirements are indicated by a “shall” statement. Recommendations are indicated by the use of “should”. The words “must” or “need(s) to” convey assumptions.',
      ['shall', 'should'],
    ],
    [
      'Framework requirements are indicated by “shall” or “shall not,” and are numbered. Recommended augmentations are indicated by “should,” and are numbered.',
      ['shall', 'should'],
    ],
    [
      'The document uses “shall” and “must” to indicate requirements and “should” to indicate an important recommendation. The term “must” is used for requirements that may not be testable.',
      ['shall', 'should', 'must'],
    ],
  ] as const)('reads the stated convention in prose: %s', (text, words) => {
    const result = read({ kind: 'paragraph', text });
    expect(result.convention?.quote).toContain('“shall”');
    expect(result.words).toEqual(words);
  });
  it('requires evidence beyond a verb in a table or an example', () => {
    expect(
      read(
        { kind: 'table', text: 'Shall\tSee the first column.' },
        { kind: 'code', text: 'The document uses “shall” to indicate requirements.' },
      ).convention,
    ).toBeUndefined();
  });
});
