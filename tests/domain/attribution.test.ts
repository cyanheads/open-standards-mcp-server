/**
 * @fileoverview The credit line and licence that go with a document's text, and when its copyright section has to go with it whole.
 * @module tests/domain/attribution
 */

import { describe, expect, it } from 'vitest';
import { attributionFor, dueLegalNotice } from '../../src/domain/attribution.js';
import type { CatalogEntry, ParsedDocument, ParsedSection } from '../../src/domain/model.js';
import { catalog } from '../helpers/small-catalog.js';

function entry(id: string, rest: Partial<CatalogEntry> = {}): CatalogEntry {
  const found = catalog().entry(id);
  if (!found) throw new Error(`${id} is not in the small catalog`);
  return { ...found, ...rest };
}

const section = (heading: string, rest: Partial<ParsedSection> = {}): ParsedSection => ({
  id: heading,
  heading,
  level: 1,
  informative: false,
  role: 'body',
  url: `https://example.com/#${heading}`,
  blocks: [],
  ...rest,
});

const parsed = (rest: Partial<ParsedDocument> = {}): ParsedDocument => ({
  entryId: 'X-1',
  version: '1',
  isLatest: true,
  sections: [],
  partial: false,
  stamp: { readAt: '2026-12-23T06:00:00Z' },
  ...rest,
});

describe('attributionFor', () => {
  it('credits an RFC by title, number, and authors, and by its copyright line once it has been read', () => {
    const rfc = entry('RFC9110', { authors: ['R. Fielding', 'M. Nottingham', 'J. Reschke'] });
    const listed = 'HTTP Semantics. RFC9110. R. Fielding, M. Nottingham, J. Reschke.';
    expect(attributionFor(rfc)).toEqual({
      credit: listed,
      licence: 'IETF Trust Legal Provisions',
      licenceUrl: 'https://trustee.ietf.org/license-info',
    });
    const copyright =
      'Copyright (c) 2022 IETF Trust and the persons identified as the document authors. All rights reserved.';
    expect(attributionFor(rfc, parsed({ copyright })).credit).toBe(`${listed} ${copyright}`);
  });

  it('leaves out what is not there, and doubles no full stop', () => {
    expect(attributionFor(entry('RFC9110', { authors: [] })).credit).toBe(
      'HTTP Semantics. RFC9110.',
    );
    expect(attributionFor(entry('RFC9110', { title: ' A title. ' })).credit).toBe(
      'A title. RFC9110.',
    );
  });

  it('passes on the status and date line, which W3C asks for', () => {
    const statusText = 'W3C Recommendation 12 December 2024';
    expect(attributionFor(entry('WCAG22'), parsed({ statusText }))).toMatchObject({
      statusText,
      licence: 'W3C Document License',
    });
    expect(attributionFor(entry('WCAG22'), parsed())).not.toHaveProperty('statusText');
  });

  it('gives the licence the document links, when it is not its publisher’s', () => {
    const licence = { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/' };
    expect(attributionFor(entry('whatwg-fetch'), parsed({ licence }))).toMatchObject({
      licence: 'CC BY 3.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/3.0/',
    });
    expect(attributionFor(entry('whatwg-fetch'), parsed())).toMatchObject({
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
    });
  });

  it('links the terms that the document itself prints', () => {
    const { url: mqtt } = entry('MQTT-5.0');
    const notices = section('Notices', { role: 'boilerplate', url: `${mqtt}#_Toc3901002` });
    // The same heading in the body is about something else.
    const decoy = section('Notices', { id: '4.9', url: `${mqtt}#_Toc3901200` });
    expect(attributionFor(entry('MQTT-5.0')).licenceUrl).toBe(mqtt);
    expect(attributionFor(entry('MQTT-5.0'), parsed({ sections: [decoy] })).licenceUrl).toBe(mqtt);
    expect(
      attributionFor(entry('MQTT-5.0'), parsed({ sections: [decoy, notices] })).licenceUrl,
    ).toBe(`${mqtt}#_Toc3901002`);
  });

  it('links the section of an Ecma edition by the id that each edition gives it', () => {
    expect(attributionFor(entry('ECMA262-2025')).licenceUrl).toBe(
      'https://262.ecma-international.org/16.0/#sec-copyright-and-software-license',
    );
    const page = 'https://tc39.es/ecma262/multipage/#sec-intro';
    expect(attributionFor(entry('ECMA262-draft', { textUrl: page })).licenceUrl).toBe(
      'https://tc39.es/ecma262/multipage/#sec-copyright-and-software-license',
    );
    expect(
      attributionFor(
        entry('ECMA262-2025', {
          id: 'ECMA426-2024',
          url: 'https://tc39.es/ecma426/2024/',
        }),
      ).licenceUrl,
    ).toBe('https://tc39.es/ecma426/2024/#license');
    expect(
      attributionFor(
        entry('ECMA262-draft', {
          id: 'ECMA426-draft',
          url: 'https://tc39.es/ecma426/',
        }),
      ).licenceUrl,
    ).toBe('https://tc39.es/ecma426/#sec-copyright-and-software-license');
  });
});

describe('dueLegalNotice', () => {
  const legal = 'Copyright Notice\n\nCopyright (c) 2022 IETF Trust.';
  const text = (length: number) =>
    section(`${length}`, { blocks: [{ kind: 'paragraph', text: 'x'.repeat(length) }] });
  // 1,000 characters, over two sections.
  const rfc = parsed({ legal, sections: [text(400), text(600)] });

  it('goes with more than a fifth of an IETF document, and with no less', () => {
    expect(dueLegalNotice(entry('RFC9110'), rfc, 200)).toBeUndefined();
    expect(dueLegalNotice(entry('RFC9110'), rfc, 201)).toBe(legal);
    expect(dueLegalNotice(entry('draft-ietf-oauth-v2-1'), rfc, 201)).toBe(legal);
  });

  it('is the IETF’s alone, and only where the document has one', () => {
    expect(dueLegalNotice(entry('WCAG22'), rfc, 1000)).toBeUndefined();
    const { legal: _, ...old } = rfc;
    expect(dueLegalNotice(entry('RFC2616'), old, 1000)).toBeUndefined();
  });
});
