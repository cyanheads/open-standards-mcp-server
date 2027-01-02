/**
 * @fileoverview Resolving an RFC Editor report independently of document errata paging.
 * @module tests/mcp-server/tools/definitions/erratum-citations
 */
import '../tool-env.js';
import { expect, it } from 'vitest';
import type { Erratum } from '../../../../src/domain/model.js';
import { parseReference } from '../../../../src/domain/reference/parse.js';
import { standardsGetSections } from '../../../../src/mcp-server/tools/definitions/standards-get-sections.tool.js';
import { standardsListRequirements } from '../../../../src/mcp-server/tools/definitions/standards-list-requirements.tool.js';
import { lookUp } from '../look-up.js';
import { call, refusal } from '../read-back.js';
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

it('resolves erratum-first pairs across get_documents, get_sections, and list_requirements', async () => {
  await start({
    texts: {
      RFC9110: textOf('RFC9110', [
        section('1', 'Introduction', ['A server MUST implement HTTP.']),
        section('12.5.1', 'Accept', ['A client SHOULD send Accept.']),
      ]),
    },
  });
  const got = await lookUp({ references: ['EID 7138, RFC 9110'] });
  expect(got.s.references).toMatchObject([
    {
      outcome: 'found',
      documents: ['RFC9110'],
      section: { section: '12.5.1' },
      erratum: { id: '7138', status: 'verified' },
    },
  ]);
  const sec = await read({ document: 'EID 7138, RFC 9110', errata: 'none' });
  expect(sec.s.sections.map((s) => s.section)).toEqual(['12.5.1']);
  const reqs = await call(standardsListRequirements, { document: 'EID 7138, RFC 9110' });
  expect(reqs.s.statements.map((st) => st.section)).toEqual(['12.5.1']);
  expect(reqs.text).toContain('A client SHOULD send Accept.');
  expect(reqs.text).not.toContain('A server MUST implement HTTP.');
});

it('resolves RFC-first errata, STD/BCP pairs, RFC 7322 §4.8.6.5 citations, and of/for prepositions across all tools', async () => {
  const errata1912: Erratum = {
    id: '1912',
    entryId: 'RFC2978',
    sections: ['2.3'],
    sectionText: '2.3',
    status: 'verified',
    url: 'https://www.rfc-editor.org/errata/eid1912',
    original: 'old-charset',
    corrected: 'new-charset',
  };
  const errata5794: Erratum = {
    id: '5794',
    entryId: 'RFC5545',
    sections: [],
    sectionText: 'ToC',
    status: 'verified',
    url: 'https://www.rfc-editor.org/errata/eid5794',
  };
  await startTools({
    'ietf-rfc': {
      bodies: ['ietf'],
      entries: [
        listed('ietf', 'RFC9110', 'HTTP Semantics'),
        listed('ietf', 'RFC9112', 'HTTP/1.1'),
        listed('ietf', 'RFC2978', 'IANA Charset Registration Procedures'),
        listed('ietf', 'RFC5545', 'iCalendar'),
      ],
      groups: [
        { id: 'STD97', members: ['RFC9110'] },
        { id: 'BCP19', members: ['RFC2978'] },
      ],
      errata: { list: [...reports, errata1912, errata5794] },
      texts: {
        RFC9110: textOf('RFC9110', [
          section('1', 'Introduction', ['A server MUST implement HTTP.']),
          section('6.5.1', 'Trailer', ['A sender MAY generate trailers.']),
          section('8', 'Eight', ['Section eight words.']),
          section('12.5.1', 'Accept', ['A client SHOULD send Accept.']),
        ]),
        RFC2978: textOf('RFC2978', [
          section('1', 'Intro', ['A charset MUST be registered.']),
          section('2.3', 'Naming', ['A name SHOULD exclude single quotes.']),
        ]),
        RFC5545: textOf('RFC5545', [section('1', 'Intro', ['Calendar text.'])]),
      },
    },
  });

  // RFC-first, STD-first, title+erratum, section+erratum, and of/for forms all match EID 7138 on RFC9110 §12.5.1.
  const rfc9110Forms = [
    'RFC 9110 EID 7138',
    'RFC 9110 (EID 7138)',
    'RFC 9110, Errata ID 7138',
    'RFC 9110 [Err7138]',
    `RFC 9110 ${url}`,
    'STD 97, EID 7138',
    'RFC 9110 (HTTP Semantics), EID 7138',
    'Section 12.5.1 of RFC 9110, EID 7138',
    'EID 7138 of RFC 9110',
    'Erratum ID 7138 for RFC 9110',
  ];
  const got9110 = await lookUp({ references: rfc9110Forms });
  for (const row of got9110.s.references) {
    expect(row, row.reference).toMatchObject({
      outcome: 'found',
      documents: ['RFC9110'],
      section: { section: '12.5.1' },
      erratum: {
        id: '7138',
        status: 'verified',
        section_text: '12.5.1',
        original: 'old',
        corrected: 'new',
      },
    });
  }

  // RFC 7322 §4.8.6.5 and BCP 19 forms all resolve to RFC2978 §2.3 with erratum 1912.
  const rfc2978Forms = [
    'BCP 19, Erratum ID 1912',
    'RFC Errata, Erratum ID 1912, RFC 2978',
    '[Err1912]  RFC Errata, Erratum ID 1912, RFC 2978.',
    '[Err1912] RFC Errata, Erratum ID 1912, RFC 2978, <https://www.rfc-editor.org/errata/eid1912>.',
    'RFC 2978, RFC Errata, Erratum ID 1912',
    'RFC Erratum, Erratum ID 1912, RFC 2978',
  ];
  const got2978 = await lookUp({ references: rfc2978Forms });
  for (const row of got2978.s.references) {
    expect(row, row.reference).toMatchObject({
      outcome: 'found',
      documents: ['RFC2978'],
      section: { section: '2.3' },
      erratum: {
        id: '1912',
        status: 'verified',
        section_text: '2.3',
        original: 'old-charset',
        corrected: 'new-charset',
      },
    });
  }

  // Rejected, unplaced, fallback-section, and missing-section errata survive when RFC-first.
  const gotSpecial = await lookUp({
    references: ['RFC 9110 EID 7107', 'RFC 5545 EID 5794', 'RFC 9110 EID 4', 'RFC 9110 EID 5'],
  });
  expect(gotSpecial.s.references).toMatchObject([
    {
      outcome: 'found',
      documents: ['RFC9110'],
      section: { section: '6.5.1' },
      erratum: { id: '7107', status: 'rejected' },
    },
    { outcome: 'found', documents: ['RFC5545'], erratum: { id: '5794', section_text: 'ToC' } },
    { outcome: 'found', documents: ['RFC9110'], section: { section: '8' }, erratum: { id: '4' } },
    { outcome: 'section_not_found', documents: ['RFC9110'], erratum: { id: '5' } },
  ]);
  expect(gotSpecial.s.references[1]).not.toHaveProperty('section');

  // Single-document tools read ONLY the erratum's section (never the entire RFC).
  for (const doc of ['RFC 9110 EID 7138', 'RFC 9110 (EID 7138)', 'EID 7138 of RFC 9110']) {
    const sec = await read({ document: doc, errata: 'none' });
    expect(
      sec.s.sections.map((s) => s.section),
      doc,
    ).toEqual(['12.5.1']);
    const reqs = await call(standardsListRequirements, { document: doc });
    expect(
      reqs.s.statements.map((st) => st.section),
      doc,
    ).toEqual(['12.5.1']);
    expect(reqs.text, doc).toContain('A client SHOULD send Accept.');
    expect(reqs.text, doc).not.toContain('A server MUST implement HTTP.');
  }
  for (const doc of [
    'RFC Errata, Erratum ID 1912, RFC 2978',
    '[Err1912]  RFC Errata, Erratum ID 1912, RFC 2978.',
  ]) {
    const sec = await read({ document: doc, errata: 'none' });
    expect(
      sec.s.sections.map((s) => s.section),
      doc,
    ).toEqual(['2.3']);
    const reqs = await call(standardsListRequirements, { document: doc });
    expect(
      reqs.s.statements.map((st) => st.section),
      doc,
    ).toEqual(['2.3']);
    expect(reqs.text, doc).toContain('A name SHOULD exclude single quotes.');
    expect(reqs.text, doc).not.toContain('A charset MUST be registered.');
  }

  // Non-found and ambiguous guardrails stay strict.
  const rejected = await lookUp({
    references: [
      'RFC 9110 (RFC Errata)',
      'RFC 9110 EID 999999',
      'RFC 9112 EID 7138',
      'EID 7138, RFC 9112',
      'RFC Errata, Erratum ID 1912, RFC 9110',
      'EID 7138, EID 1912',
      '[Err7138] RFC Errata, Erratum ID 1912, RFC 2978.',
    ],
  });
  expect(rejected.s.references.map((r) => r.outcome)).toEqual([
    'not_found',
    'not_found',
    'ambiguous',
    'ambiguous',
    'ambiguous',
    'not_found',
    'not_found',
  ]);
  expect(await refusal(standardsGetSections, { document: 'RFC 9112 EID 7138' })).toMatchObject({
    reason: 'ambiguous_document',
  });
  expect(await refusal(standardsGetSections, { document: 'RFC 9110 (RFC Errata)' })).toMatchObject({
    reason: 'document_not_found',
  });
});

it('reports unavailable for RFC-first and RFC 7322 erratum citations when ietf-errata fails to load', async () => {
  await startTools({
    'ietf-rfc': {
      bodies: ['ietf'],
      entries: [
        listed('ietf', 'RFC9110', 'HTTP Semantics'),
        listed('ietf', 'RFC2978', 'IANA Charset Registration Procedures'),
      ],
      errata: { list: [], fails: 'error' },
    },
  });
  const got = await lookUp({
    references: [
      'RFC 9110 EID 7138',
      'EID 7138, RFC 9110',
      'RFC Errata, Erratum ID 1912, RFC 2978',
    ],
  });
  for (const row of got.s.references) {
    expect(row, row.reference).toMatchObject({
      outcome: 'unavailable',
      guidance: expect.stringMatching(/errat/i),
    });
  }
  expect(await refusal(standardsGetSections, { document: 'RFC 9110 EID 7138' })).toMatchObject({
    reason: 'source_unavailable',
  });
  expect(
    await refusal(standardsListRequirements, {
      document: 'RFC Errata, Erratum ID 1912, RFC 2978',
    }),
  ).toMatchObject({ reason: 'source_unavailable' });
});
