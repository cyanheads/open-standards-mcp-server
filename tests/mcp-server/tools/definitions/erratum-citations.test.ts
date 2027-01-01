/**
 * @fileoverview Resolving an RFC Editor report independently of document errata paging.
 * @module tests/mcp-server/tools/definitions/erratum-citations
 */
import '../tool-env.js';
import { expect, it } from 'vitest';
import type { Erratum } from '../../../../src/domain/model.js';
import { parseReference } from '../../../../src/domain/reference/parse.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { lookUp } from '../look-up.js';
import { refusal } from '../read-back.js';
import { read } from '../read-sections.js';
import { type FakeList, listed, section, silence, startTools, textOf } from '../tool-world.js';

const url = 'https://www.rfc-editor.org/errata/eid7138';
const forms = [
  url,
  'http://www.rfc-editor.org/errata_search.php?source=link&eid=7138',
  'https://errata.rfc-editor.org/eid7138',
  'https://errata.rfc-editor.org/eid7138/',
  'https://errata.rfc-editor.org/search/?errata_id=7138',
  'Errata ID 7138',
  'RFC Errata 7138',
  'RFC Erratum 7138',
  'EID 7138',
  '[Err7138]',
  'eid7138',
  'Erratum ID 7138',
  'Errata ID: 7138',
  'RFC Errata ID: 7138',
];
it.each(forms)('recognizes %s', (form) => {
  expect(parseReference(form)?.target).toEqual({ kind: 'erratum', id: '7138' });
});
it.each([
  'Errata 7138',
  'https://example.org/errata/eid7138',
  `${url}?eid=333`,
  'https://errata.rfc-editor.org/search/?errata_id=7138&errata_id=111',
  'https://www.rfc-editor.org/errata_search.php?eid=7138&errata_id=111',
  'EID 7138 EID 7107',
  '[Err7107](https://errata.rfc-editor.org/eid7138/)',
  '[Err7138](https://example.org/errata/eid7138)',
  'RFC 7138',
  '7138',
  'urn:ietf:rfc:9110',
])('keeps %s distinct', (form) => {
  expect(parseReference(form)?.target.kind).not.toBe('erratum');
});
const report = (id: string, sections: string[]): Erratum => ({
  id,
  sections,
  entryId: 'RFC9110',
  url: `https://www.rfc-editor.org/errata/eid${id}`,
  sectionText: sections.join(' and ') || 'ToC',
  status: 'verified',
});
const reports: Erratum[] = [
  { ...report('7138', ['12.5.1']), original: 'old', corrected: 'new', notes: 'note' },
  { ...report('7107', ['6.5.1']), status: 'rejected' },
  report('2', ['7', '8']),
  report('3', []),
  report('4', ['9', '8']),
  report('5', ['9']),
];
const start = (more: Partial<FakeList> = {}) =>
  startTools({
    'ietf-rfc': {
      bodies: ['ietf'],
      entries: [listed('ietf', 'RFC9110', 'HTTP Semantics')],
      errata: { list: reports },
      texts: {
        RFC9110: textOf(
          'RFC9110',
          ['6.5.1', '7', '8', '12.5.1'].map((id) => section(id, id, ['original words'])),
        ),
      },
      ...more,
    },
  });
it('keeps each report with its citation, uses report order, and pages the document independently', async () => {
  const world = await start();
  const got = await lookUp({
    references: [url, 'EID 7107', 'EID 2', 'EID 3', 'EID 4', 'EID 5', 'RFC 9110'],
    include: ['errata'],
    errata_limit: 1,
  });
  expect(got.s.references).toMatchObject([
    {
      outcome: 'found',
      documents: ['RFC9110'],
      section: { section: '12.5.1' },
      erratum: {
        id: '7138',
        status: 'verified',
        section_text: '12.5.1',
        original: 'old',
        corrected: 'new',
        notes: 'note',
        url,
      },
    },
    {
      outcome: 'found',
      section: { section: '6.5.1' },
      erratum: { id: '7107', status: 'rejected' },
    },
    { outcome: 'found', section: { section: '7' } },
    { outcome: 'found', erratum: { section_text: 'ToC' } },
    { outcome: 'found', section: { section: '8' } },
    { outcome: 'section_not_found', erratum: { id: '5' } },
    { outcome: 'found' },
  ]);
  expect(got.s.references[3]).not.toHaveProperty('section');
  expect(got.s.references[6]).not.toHaveProperty('erratum');
  expect(got.s.documents).toMatchObject([
    { id: 'RFC9110', errata: [{ id: '2' }], errata_next_offset: 1 },
  ]);
  const text = await read({ document: '[Err4]', errata: 'none' });
  expect(text.s.sections).toMatchObject([{ section: '8' }]);
  expect(text.text).toContain('original words');
  expect(world.asked).toEqual(['list ietf-rfc', 'list ietf-rfc-errata', 'read RFC9110']);
});
it('keeps a report when its text could not be read', async () => {
  await start({
    texts: {
      RFC9110: () => {
        throw silence('Text');
      },
    },
  });
  expect((await lookUp({ references: ['EID 7138'] })).s.references).toMatchObject([
    { outcome: 'section_not_checked', erratum: { id: '7138' } },
  ]);
});
it('does not collapse conflicting reports about one RFC', async () => {
  await start();
  const { s } = await lookUp({
    references: ['EID 7138 EID 7107', '[Err7107](https://errata.rfc-editor.org/eid7138/)'],
  });
  expect(s.references).toMatchObject([{ outcome: 'not_found' }, { outcome: 'not_found' }]);
});
it('distinguishes an absent report from an unread list', async () => {
  await start();
  expect((await lookUp({ references: ['EID 999999'] })).s.references).toMatchObject([
    { outcome: 'not_found', guidance: expect.stringMatching(/errat/i) },
  ]);
  expect(await refusal(standardsGetSections, { document: 'EID 999999' })).toMatchObject({
    reason: 'document_not_found',
    hint: expect.stringMatching(/errat/i),
  });
});
it('reports the unavailable list', async () => {
  await start({ errata: { list: [], fails: 'error' } });
  expect((await lookUp({ references: ['EID 7138'] })).s.references).toMatchObject([
    { outcome: 'unavailable', guidance: expect.stringMatching(/errat/i) },
  ]);
  expect(await refusal(standardsGetSections, { document: url })).toMatchObject({
    reason: 'source_unavailable',
  });
});
