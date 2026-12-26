/**
 * @fileoverview How a citation is split into the document it names and the place inside it, in the forms people type and paste.
 * @module tests/domain/reference/parse
 */

import { describe, expect, it } from 'vitest';
import type { Locator, ReferenceTarget } from '../../../src/domain/model.js';
import {
  MAX_REFERENCE_LENGTH,
  parseLocator,
  parseReference,
  placeOnPage,
  requireLocator,
} from '../../../src/domain/reference/parse.js';

const RFC9110: ReferenceTarget = { kind: 'id', body: 'ietf', id: 'RFC9110' };
const SP800_53: ReferenceTarget = { kind: 'series', body: 'nist', series: 'SP800-53' };
const at = (kind: Locator['kind'], value: string): Locator => ({ kind, value });
/** Words after one that announces a section, and the two together. */
const headed = (value: string, heading: string): Locator => ({ kind: 'text', value, heading });

/** The document and the place, without the notes for the resolver. */
function split(text: string) {
  const citation = parseReference(text);
  return citation && [citation.target, citation.locator];
}

describe('one citation in many spellings', () => {
  it.each([
    'RFC 9110 §15.6.4',
    'RFC 9110, Section 15.6.4',
    'RFC 9110 section 15.6.4.',
    'RFC 9110 sec. 15.6.4',
    'RFC 9110 Sect 15.6.4',
    'RFC 9110 clause 15.6.4',
    'RFC 9110 §§15.6.4',
    'RFC 9110 (Section 15.6.4)',
    'RFC 9110 15.6.4',
    'RFC 9110: 15.6.4',
    'rfc9110§15.6.4',
    'Section 15.6.4 of RFC 9110',
    'section 15.6.4 in RFC 9110',
    'Section 15.6.4, RFC 9110',
    'Section 15.6.4 [RFC9110]',
    '§15.6.4 of [RFC9110]',
    '15.6.4 of RFC 9110',
    '[RFC9110], Section 15.6.4.',
    '[RFC9110, Section 15.6.4]',
    '(see [RFC9110], §15.6.4),',
    'See RFC 9110, Section 15.6.4;',
    'cf. RFC 9110 § 15.6.4',
    'per RFC 9110 §15.6.4',
    '[12] RFC 9110, Section 15.6.4',
    '"RFC 9110", §15.6.4',
    '“RFC 9110”, §15.6.4',
    '‘RFC 9110 §15.6.4’',
    '`RFC 9110 §15.6.4`',
    '  RFC\u00A09110,\u2003Section\u202F15.6.4\n',
    'RFC\u20119110 §15.6.4',
    'RFC\u200B 9110 §\u206015.6.4',
  ])('%j', (written) => {
    expect(split(written)).toEqual([RFC9110, at('number', '15.6.4')]);
  });
});

describe('the place in a document', () => {
  it.each<[string, Locator]>([
    ['RFC 9110 Appendix B.3', at('number', 'B.3')],
    ['RFC 9110 appendix b', at('number', 'B')],
    ['RFC 9110 Annex A', at('number', 'A')],
    ['RFC 9110#section-15.6.4', at('anchor', 'section-15.6.4')],
    ['RFC 9110 page 12', at('page', '12')],
    ['RFC 9110, p. 12', at('page', '12')],
    ['RFC 9110, pp. 12–14', at('page', '12-14')],
    ['RFC 9110 lines 861 - 870', at('line', '861-870')],
    ['RFC 9110 example 3', at('example', '3')],
    ['RFC 9110 § Idempotent Methods', at('text', 'Idempotent Methods')],
    [
      'RFC 9110, section "idempotent methods"',
      headed('idempotent methods', 'section "idempotent methods"'),
    ],
    [
      'Section Idempotent Methods of RFC 9110',
      headed('Idempotent Methods', 'Section Idempotent Methods'),
    ],
    // The heading has the word "of" itself.
    [
      'Section Overview of Operation in RFC 9110',
      headed('Overview of Operation', 'Section Overview of Operation'),
    ],
    ['RFC 9110 Section 15.6.4 and 9.2', headed('15.6.4 and 9.2', 'Section 15.6.4 and 9.2')],
    ['RFC 9110, Appendix II', headed('II', 'Appendix II')],
  ])('%s', (written, locator) => {
    expect(split(written)).toEqual([RFC9110, locator]);
  });

  it('is a success criterion in WCAG, whatever the word before it', () => {
    const wcag: ReferenceTarget = { kind: 'series', body: 'w3c', series: 'wcag', version: '2.2' };
    const ways = [
      'WCAG 2.2 1.4.11',
      'WCAG 2.2 SC 1.4.11',
      'WCAG 2.2 success criterion 1.4.11',
      'WCAG 2.2 §1.4.11',
      'SC 1.4.11 of WCAG 2.2',
      'WCAG22, 1.4.11',
    ];
    expect(ways.map(split)).toEqual(ways.map(() => [wcag, at('criterion', '1.4.11')]));
    // A guideline has two numbers and is a section.
    expect(split('WCAG 2.2 §1.4')).toEqual([wcag, at('number', '1.4')]);
  });

  it('is a control in SP 800-53, in any printed form', () => {
    const ways = [
      'SP 800-53 AC-2(3)',
      'SP 800-53 AC-2 (3)',
      'SP 800-53, control AC-02(03)',
      'AC-2(3) in SP 800-53',
      'ac-2.3',
      'AC-2(3)',
      'AC-02 (03)',
    ];
    expect(ways.map(split)).toEqual(ways.map(() => [SP800_53, at('control', 'ac-2.3')]));
    expect(split('IA-5(1)(h)')).toEqual([SP800_53, at('control', 'ia-5.1_smt.h')]);
  });

  it('is a requirement of MQTT, whose number says so by itself', () => {
    const mqtt = { kind: 'series', body: 'oasis', series: 'MQTT' };
    expect(split('MQTT-3.1.0-2')).toEqual([mqtt, at('requirement', 'MQTT-3.1.0-2')]);
    const wcag = { kind: 'series', body: 'w3c', series: 'wcag' };
    expect(split('SC 1.4.11')).toEqual([wcag, at('criterion', '1.4.11')]);
    expect(split('Success Criterion 2.5.8')).toEqual([wcag, at('criterion', '2.5.8')]);
    expect(split('MQTT 5.0 [mqtt-3.1.0-2]')).toEqual([
      { ...mqtt, version: '5.0' },
      at('requirement', 'MQTT-3.1.0-2'),
    ]);
  });

  it('is a category of the Cybersecurity Framework', () => {
    const csf = { kind: 'id', body: 'nist', id: 'CSF2.0' };
    expect(split('NIST CSF 2.0 GV.OC-01')).toEqual([csf, at('control', 'GV.OC-01')]);
    expect(split('gv.oc-01 in NIST CSF 2.0')).toEqual([csf, at('control', 'GV.OC-01')]);
  });

  it('joins a page of the MCP specification with the place on it', () => {
    const mcp = { kind: 'series', body: 'mcp', series: 'MCP', version: '2025-06-18' };
    expect(split('MCP 2025-06-18 server/tools')).toEqual([mcp, at('text', 'server/tools')]);
    expect(split('MCP 2025-06-18 server/tools §3.2')).toEqual([
      mcp,
      at('anchor', 'server/tools#3.2'),
    ]);
    expect(split('MCP 2025-06-18 server/tools#tool-names')).toEqual([
      mcp,
      at('anchor', 'server/tools#tool-names'),
    ]);
  });

  it('can be a heading on such a page, and never a line of it', () => {
    expect(split('MCP 2025-06-18 server/tools § Tool Names')?.[1]).toEqual(
      at('anchor', 'server/tools#Tool Names'),
    );
    expect(placeOnPage('server/tools', undefined)).toEqual(at('text', 'server/tools'));
    // Section 12 of the page would be the wrong answer.
    expect(split('MCP 2025-06-18 server/tools line 12')?.[1]).toEqual(
      at('text', 'server/tools line 12'),
    );
  });

  it('can begin with a small letter after a section sign, which announces nothing else', () => {
    expect(split('HTTP Semantics § idempotent methods')).toEqual([
      { kind: 'name', key: 'http semantics' },
      at('text', 'idempotent methods'),
    ]);
    expect(split('HTTP Semantics, section "idempotent methods"')?.[1]).toMatchObject(
      at('text', 'idempotent methods'),
    );
    // "Section" can be a word of the title.
    expect(split('The section parser')).toEqual([
      { kind: 'name', key: 'section parser' },
      undefined,
    ]);
  });

  it('keeps two places that disagree together, so that neither is dropped', () => {
    const page = 'https://www.rfc-editor.org/rfc/rfc9110';
    expect(split(`${page}#section-3 Section 15.6.4`)).toEqual([
      RFC9110,
      at('text', 'section-3 15.6.4'),
    ]);
    expect(split(`${page}#section-15.6.4, Section 15.6.4`)).toEqual([
      RFC9110,
      at('anchor', 'section-15.6.4'),
    ]);
  });
});

describe('an address', () => {
  const page = 'https://www.rfc-editor.org/rfc/rfc9110.html';

  it('loses the text that a browser marks, and keeps its section', () => {
    expect(split(`${page}#:~:text=The%20503`)).toEqual([RFC9110, undefined]);
    expect(split(`${page}#section-15.6.4:~:text=The%20503`)).toEqual([
      RFC9110,
      at('anchor', 'section-15.6.4'),
    ]);
  });

  it('can stand in brackets, and before a section', () => {
    expect(split(`<${page}#section-15.6.4>.`)).toEqual([RFC9110, at('anchor', 'section-15.6.4')]);
    expect(split(`${page} §15.6.4`)).toEqual([RFC9110, at('number', '15.6.4')]);
  });

  it('keeps a malformed escape as it was written', () => {
    expect(split(`${page}#%E0%A4%A`)).toEqual([RFC9110, at('anchor', '%E0%A4%A')]);
  });
});

describe('a Markdown link', () => {
  const page = 'https://www.rfc-editor.org/rfc/rfc9110';

  it.each<[string, Locator | undefined]>([
    [`[RFC 9110](${page})`, undefined],
    [`[[RFC9110]](<${page}>).`, undefined],
    [`(see [the specification](${page}))`, undefined],
    [`[idempotent methods](${page}#section-9.2.2)`, at('anchor', 'section-9.2.2')],
    // Only the words name the place.
    [`[RFC 9110, Section 9.2.2](${page})`, at('number', '9.2.2')],
    [`[Section 9.2.2](${page})`, at('number', '9.2.2')],
    [`[9.2.2](${page})`, at('number', '9.2.2')],
    // The address is what a click opens.
    [`[RFC 7231, Section 4](${page}#section-9.2.2)`, at('anchor', 'section-9.2.2')],
  ])('%s', (written, locator) => {
    expect(split(written)).toEqual([RFC9110, locator]);
  });

  it('to another site is what its words say', () => {
    expect(split('[RFC 9110 §15.6.4](https://example.com/http)')).toEqual([
      RFC9110,
      at('number', '15.6.4'),
    ]);
    expect(split('[HTTP Semantics](https://example.com/http)')).toEqual([
      { kind: 'name', key: 'http semantics' },
      undefined,
    ]);
  });

  it('in the middle of a sentence is an identifier in a text', () => {
    const { mentions = [] } = parseReference(`Use [this page](${page}) for it`) ?? {};
    expect(mentions.map(({ target }) => target)).toEqual([RFC9110]);
  });
});

describe('a version after a document', () => {
  const at20260731 = { version: '2026-07-31' };

  it.each<[string, ReferenceTarget]>([
    ['WCAG 2.2 @2023-10-05', { kind: 'id', body: 'w3c', id: 'WCAG22', version: '2023-10-05' }],
    [
      'WCAG 2.2 as of 5 October 2023',
      { kind: 'id', body: 'w3c', id: 'WCAG22', version: '2023-10-05' },
    ],
    ['Fetch as of 2026-07', { kind: 'name', key: 'fetch', ...at20260731 }],
    ['Fetch as of July 2026', { kind: 'name', key: 'fetch', ...at20260731 }],
    ['Fetch as of 2026', { kind: 'name', key: 'fetch', version: '2026-12-31' }],
    ['Fetch @2026-07', { kind: 'name', key: 'fetch', version: '2026-07' }],
    [
      'ECMAScript as of 2027',
      { kind: 'series', body: 'ecma', series: 'ECMA262', version: '2027-12-31' },
    ],
    [
      'MCP 2025-11-25@fb2bcf7',
      { kind: 'id', body: 'mcp', id: 'MCP-2025-11-25', version: 'fb2bcf7' },
    ],
    ['MQTT 5.0 @os', { kind: 'id', body: 'oasis', id: 'MQTT-5.0', version: 'os' }],
    [
      'draft-ietf-oauth-v2-1 @07',
      { kind: 'id', body: 'ietf', id: 'draft-ietf-oauth-v2-1', version: '07' },
    ],
    // A day that doesn't exist stays, so that the answer can say it was not found.
    ['RFC 9110 @2021-02-30', { kind: 'id', body: 'ietf', id: 'RFC9110', version: '2021-02-30' }],
  ])('%s', (written, target) => {
    expect(split(written)).toEqual([target, undefined]);
  });

  it('is part of the name when it is no version', () => {
    expect(parseReference('Meeting @noon')?.target).toEqual({ kind: 'name', key: 'meeting noon' });
    expect(parseReference('State of the Web as of yesterday')?.target).toEqual({
      kind: 'name',
      key: 'state of web as of yesterday',
    });
  });

  it('can stand before the place', () => {
    expect(split('WCAG 2.2 @2023-10-05 SC 1.4.11')).toEqual([
      { kind: 'id', body: 'w3c', id: 'WCAG22', version: '2023-10-05' },
      at('criterion', '1.4.11'),
    ]);
  });
});

describe('a name', () => {
  it('is its key, with the place after it', () => {
    expect(split('tls 1.3')).toEqual([{ kind: 'name', key: 'tls 1.3' }, undefined]);
    expect(split('TLSv1.3 §4.2')).toEqual([{ kind: 'name', key: 'tls 1.3' }, at('number', '4.2')]);
  });

  it('is the whole text when quotes with nothing in them stand where the document would', () => {
    expect(split('§4.2 of ``')).toEqual([{ kind: 'name', key: '4.2 of' }, undefined]);
    expect(split('Section example from ""')).toEqual([
      { kind: 'name', key: 'section example from' },
      undefined,
    ]);
  });

  it('keeps a word that could announce a place, and the whole beside the halves', () => {
    expect(split('PKCS #1')).toEqual([{ kind: 'name', key: 'pkcs 1' }, undefined]);
    expect(split('PKCS#8')).toEqual([{ kind: 'name', key: 'pkcs 8' }, undefined]);
    expect(split('PKCS #1 §7.2')).toEqual([{ kind: 'name', key: 'pkcs 1' }, at('number', '7.2')]);
    expect(parseReference('Considerations for G723 Annex A')).toMatchObject({
      target: { kind: 'name', key: 'considerations for g 723' },
      locator: at('number', 'A'),
      whole: 'considerations for g 723 annex a',
    });
    // "Per" and "See" lead a citation only before a number.
    expect(split('Per Hop Behavior Identification Codes')).toEqual([
      { kind: 'name', key: 'per hop behavior identification codes' },
      undefined,
    ]);
  });

  it('carries the identifiers found in it, in order, and the words around them', () => {
    const two = parseReference('RFC 2119 and RFC 8174');
    expect(two?.mentions?.map(({ target }) => target)).toEqual([
      { kind: 'id', body: 'ietf', id: 'RFC2119' },
      { kind: 'id', body: 'ietf', id: 'RFC8174' },
    ]);
    expect(two?.unmentioned).toBe('and');
    // "JavaScript" is a name for ECMAScript only where nothing has a number.
    const json = parseReference('JavaScript Object Notation, RFC 8259');
    expect(json?.mentions).toEqual([{ target: { kind: 'id', body: 'ietf', id: 'RFC8259' } }]);
    expect(json?.unmentioned).toBe('javascript object notation');
  });

  it('can be a page of the MCP specification, and says so', () => {
    const page = parseReference('MCP tools');
    expect(page).toMatchObject({ target: { kind: 'name', key: 'mcp tools' }, page: 'tools' });
    expect(page?.locator).toBeUndefined();
    expect(parseReference('MCP Tasks')?.page).toBeUndefined();
    expect(parseReference('Fetch § MCP')?.page).toBeUndefined();
  });

  it('keeps the place on such a page apart from it, since the name can be a document’s', () => {
    expect(parseReference('MCP server/tools §3.2')).toMatchObject({
      page: 'server/tools',
      locator: at('number', '3.2'),
    });
    expect(parseReference('Section 3.2 of MCP server/tools')).toMatchObject({
      page: 'server/tools',
      locator: at('number', '3.2'),
    });
  });
});

describe('text that is no citation', () => {
  it.each(['', '   ', '[]', '""', '\u200B', '. , ;'])('gives nothing for %j', (text) => {
    expect(parseReference(text)).toBeUndefined();
  });

  it('is what is longer than 500 characters, once a marked text is dropped', () => {
    expect(MAX_REFERENCE_LENGTH).toBe(500);
    const padded = (length: number) => `RFC 9110 ${'x'.repeat(length - 9)}`;
    expect(parseReference(padded(500))?.mentions).toHaveLength(1);
    expect(parseReference(padded(501))).toBeUndefined();
    const marked = `https://www.rfc-editor.org/rfc/rfc9110#:~:text=${'x'.repeat(600)}`;
    expect(split(marked)).toEqual([RFC9110, undefined]);
  });
});

describe('parseLocator', () => {
  it.each<[string, Locator]>([
    ['15.6.4', at('number', '15.6.4')],
    ['§ 15.6.4', at('number', '15.6.4')],
    ['Section 15.6.4.', at('number', '15.6.4')],
    ['appendix b.3', at('number', 'B.3')],
    ['3', at('number', '3')],
    ['AC-2(3)', at('control', 'ac-2.3')],
    ['[MQTT-3.1.0-2]', at('requirement', 'MQTT-3.1.0-2')],
    ['page 12', at('page', '12')],
    ['#tool-names', at('anchor', 'tool-names')],
    ['tool-names', at('anchor', 'tool-names')],
    ['server/tools#tool-names', at('anchor', 'server/tools#tool-names')],
    ['Idempotent Methods', at('text', 'Idempotent Methods')],
    ['“Idempotent Methods”', at('text', 'Idempotent Methods')],
    ['section idempotent methods', headed('idempotent methods', 'section idempotent methods')],
    ['Appendix A: Revision History', headed('A: Revision History', 'Appendix A: Revision History')],
    ['Appendix xii', headed('xii', 'Appendix xii')],
    // No number of an appendix.
    ['Appendix mix', at('text', 'Appendix mix')],
    ['§ Idempotent Methods', at('text', 'Idempotent Methods')],
    // A marker with nothing it could announce behind it is a heading.
    ['Page Layout', at('text', 'Page Layout')],
  ])('reads %j', (text, locator) => {
    expect(parseLocator(text)).toEqual(locator);
  });

  it('gives nothing for a blank one', () => {
    expect(['', ' ', '[]'].map(parseLocator)).toEqual([undefined, undefined, undefined]);
  });

  it('is what was written where an answer needs one', () => {
    expect(['4.2', '""'].map(requireLocator)).toEqual([at('number', '4.2'), at('text', '""')]);
  });
});
