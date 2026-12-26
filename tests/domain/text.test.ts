/**
 * @fileoverview Which spellings of a name, a term, or a query count as one, and which must stay apart.
 * @module tests/domain/text
 */

import { describe, expect, it } from 'vitest';
import {
  hasAsWritten,
  MAX_QUERY_WORDS,
  nameKey,
  normaliseText,
  queryTerms,
  termKey,
} from '../../src/domain/text.js';

describe('normaliseText', () => {
  it.each([
    ['curly double quotes', '“must”', '"must"'],
    ['low and reversed double quotes', '„must‟', '"must"'],
    ['the double prime', '\u2033must\u2033', '"must"'],
    ['curly single quotes', '‘client’s’', "'client's'"],
    ['the prime and the modifier apostrophe', 'client\u2032s client\u02BCs', "client's client's"],
    [
      'every dash from the hyphen to the horizontal bar',
      '\u2010\u2011\u2012\u2013\u2014\u2015',
      '------',
    ],
    ['the minus sign', '3\u22122', '3-2'],
    ['small and full-width hyphens', '\uFE58\uFE63\uFF0D', '---'],
    ['no-break, thin, and ideographic spaces', 'a\u00A0b\u2009c\u3000d', 'a b c d'],
    [
      'line and paragraph separators, next line, tab',
      'a\u2028b\u2029c\u0085d\te\r\nf',
      'a b c d e f',
    ],
    ['a run of white space, and white space at the ends', '  a \u00A0\n b ', 'a b'],
    ['soft hyphens', 'authen\u00ADtication', 'authentication'],
    ['zero-width characters', 'R\u200BF\u200CC\u200D 9\uFEFF110\u2060', 'RFC 9110'],
    ['a letter with a separate accent', 'Kerie\u0301', 'Kerié'],
    ['an accent kept apart by a zero-width joiner', 'Kerie\u200D\u0301', 'Kerié'],
  ])('reads %s as the plain form', (_, typed, plain) => {
    expect(normaliseText(typed)).toBe(plain);
  });

  it('keeps case and accents', () => {
    expect(normaliseText('Résumé NIST')).toBe('Résumé NIST');
  });

  it('keeps 30 marks on one letter and drops those past them', () => {
    const lines = (count: number) => `a${'\u0332'.repeat(count)}b`;
    expect(normaliseText(lines(30))).toBe(lines(30));
    expect(normaliseText(lines(31))).toBe(lines(30));
    // Invisible characters between them don't start the count again.
    const split = `a${'\u0332'.repeat(20)}\u200B${'\u0332'.repeat(20)}b`;
    expect(normaliseText(split)).toBe(lines(30));
  });
});

describe('nameKey', () => {
  it.each([
    [
      'css grid 2',
      ['CSS Grid Level 2', 'css-grid-2', 'The CSS Grid Module v2', 'CSS Grid Version 2'],
    ],
    ['css grid layout 2', ['CSS Grid Layout Module Level 2', 'css grid layout 2']],
    [
      'tls 1.3',
      ['TLS 1.3', 'TLSv1.3', 'TLS1.3', 'tls v1.3', 'TLS-1.3', 'TLS\u00A0Version\u00A01.3'],
    ],
    ['oauth 2.1', ['OAuth 2.1', 'OAuth2.1', 'OAuth v2.1']],
    ['utf 8', ['UTF-8', 'UTF8', 'utf 8']],
    ['ip 6', ['IPv6', 'IP6']],
    ['xml signature requirements', ['XML-Signature Requirements', 'XML Signature Requirements']],
    ['terms and conditions', ['Terms & Conditions', 'terms and conditions']],
    ['resume', ['Résumé', 'Re\u0301sume\u0301', 'RESUME']],
    ['webauthn', ['WebAuthn™', 'WebAuthn Specification', 'the WebAuthn standard']],
    // OASIS writes the sign in letters.
    ['stix 1.2.1', ['STIX(TM) Version 1.2.1', 'STIX™ Version 1.2.1', 'STIX 1.2.1']],
    // A ligature and full-width letters, as a PDF gives them.
    ['file rfc', ['\uFB01le RFC', 'file \uFF32\uFF26\uFF23']],
  ])('gives %j for every spelling of it', (key, spellings) => {
    expect(spellings.map(nameKey)).toEqual(spellings.map(() => key));
  });

  it.each([
    ['another level', 'CSS Grid Level 1', 'CSS Grid Level 2'],
    ['another protocol version', 'IPv4', 'IPv6'],
    ['plus signs', 'C++', 'C'],
    ['a structured suffix', 'foo+json', 'foo json'],
    ['a letter and a digit that only look like a version', 'V2G', 'V2'],
    ['a sound mark of another script', '\u30CF', '\u30D0'],
    ['an acronym that looks like the sign', 'Traffic Management (TM)', 'Traffic Management'],
  ])('keeps two names apart by %s', (_, a, b) => {
    expect(nameKey(a)).not.toBe(nameKey(b));
  });

  it('keeps "level", "version", and "v" where no digit follows', () => {
    expect(nameKey('Level of Assurance')).toBe('level of assurance');
    expect(nameKey('Version Negotiation')).toBe('version negotiation');
  });

  it('never drops a whole name', () => {
    expect(nameKey('The Standard')).toBe('the standard');
    expect(nameKey('Module')).toBe('module');
    expect(nameKey(' ??? ')).toBe('???');
  });
});

describe('termKey', () => {
  it.each([
    ['cookie', 'cookies'],
    ['cache', 'caches'],
    ['response', 'responses'],
    ['process', 'processes'],
    ['policy', 'policies'],
    ['box', 'boxes'],
    ['hash', 'hashes'],
    ['case', 'cases'],
    ['phase', 'phases'],
    ['key', 'keys'],
    ['vertex', 'vertices'],
    ['ID', 'IDs'],
    ['Success Criterion', 'success criteria'],
    ['cross-origin request', 'Cross Origin Requests'],
    ['the relying party', 'Relying Parties'],
  ])('gives %j and %j one key', (one, many) => {
    expect(termKey(many)).toBe(termKey(one));
  });

  it.each([
    ['TTL', 'TTLS'],
    ['HTTP', 'HTTPS'],
    ['ID', 'IDS'],
    ['TL', 'TLS'],
    ['CAS', 'case'],
    ['PHA', 'phase'],
    ['bia', 'bias'],
  ])('keeps the acronym or word %j apart from %j', (a, b) => {
    expect(termKey(a)).not.toBe(termKey(b));
  });

  it('takes a number apart from the word it was joined to', () => {
    expect(termKey('SHA256')).toBe(termKey('SHA-256'));
    expect(termKey('P-256')).toBe(termKey('P256'));
    expect(termKey('SHA256')).not.toBe(termKey('SHA-512'));
  });

  it('keeps the words that a title key drops', () => {
    expect(termKey('the module map')).toBe('module map');
    expect(nameKey('the module map')).toBe('map');
    expect(termKey('Digital Signature Standard')).not.toBe(termKey('digital signature'));
  });

  it('folds a plural in the last word only', () => {
    expect(termKey('settings object')).not.toBe(termKey('setting object'));
    expect(termKey('settings objects')).toBe(termKey('settings object'));
  });

  it('never gives an empty key', () => {
    expect(termKey('the')).toBe('the');
    expect(termKey('***')).toBe('***');
  });
});

describe('hasAsWritten', () => {
  it.each([
    ['The Origin header.', 'origin', true],
    ['an ORIGIN', 'Origin', true],
    ['Access-Control-Allow-Origin', 'Origin', true],
    ['the original text', 'Origin', false],
    ['two origins', 'Origin', false],
    ['Retry‑After: 120', 'Retry-After', true],
    ['retry after a while', 'Retry-After', false],
    ['a.b', 'a.b', true],
    ['a-b', 'a.b', false],
  ])('%j has %j: %j', (text, word, has) => {
    expect(hasAsWritten(text, word)).toBe(has);
  });
});

describe('queryTerms', () => {
  const words = (query: string) => queryTerms(query).terms.map((term) => term.words);

  it('makes a phrase of quoted text, and of a word with punctuation inside', () => {
    expect(queryTerms('stale "must not be reused" Retry-After id_token').terms).toEqual([
      { text: 'stale', words: ['stale'] },
      { text: 'must not be reused', words: ['must', 'not', 'be', 'reused'] },
      { text: 'Retry-After', words: ['Retry', 'After'] },
      { text: 'id_token', words: ['id', 'token'] },
    ]);
    expect(words('application/problem+json')).toEqual([['application', 'problem', 'json']]);
  });

  it('reads curly quotes as straight ones', () => {
    expect(queryTerms('“status code” retry\u2011after')).toEqual(
      queryTerms('"status code" retry-after'),
    );
    expect(words('“status code”')).toEqual([['status', 'code']]);
  });

  it('ignores a quote with no partner', () => {
    expect(words('"status code')).toEqual([['status'], ['code']]);
    expect(words('"status code" "retry after')).toEqual([['status', 'code'], ['retry'], ['after']]);
  });

  it('drops function words outside quotes, and keeps the words of a requirement', () => {
    expect(words('how does the server respond')).toEqual([['server'], ['respond']]);
    expect(words('what must should may not')).toEqual([['must'], ['should'], ['may'], ['not']]);
    expect(words('"to be" cached')).toEqual([['to', 'be'], ['cached']]);
    expect(words('"the" cached')).toEqual([['the'], ['cached']]);
  });

  it('keeps function words when nothing else is there', () => {
    expect(words('what is it')).toEqual([['what'], ['is'], ['it']]);
  });

  it('drops the words of a requirement from a question about something', () => {
    const asked = (query: string) => queryTerms(query, true).terms.map(({ text }) => text);
    expect(asked('a server MUST NOT send Retry-After')).toEqual([
      'server',
      'NOT',
      'send',
      'Retry-After',
    ]);
    expect(asked('must shall should may "must" cache')).toEqual(['must', 'cache']);
    expect(asked('must not')).toEqual(['must', 'not']);
    expect(asked('what should be')).toEqual(['should']);
  });

  it('names the single words in quotes, without the punctuation around them', () => {
    const { asWritten } = queryTerms(
      '"Origin" "access token" “Retry‑After” "id_token:" "§" original',
    );
    expect(asWritten).toEqual(['Origin', 'Retry-After', 'id_token']);
  });

  it('gives FTS5 operators no meaning', () => {
    expect(words('cookie AND cache OR NOT authenticat* NEAR(a b) col:x ^y')).toEqual([
      ['cookie'],
      ['cache'],
      ['NOT'],
      ['authenticat'],
      ['NEAR', 'a'],
      ['b'],
      ['col', 'x'],
      ['y'],
    ]);
  });

  it('drops the possessive "s", which only a quotation needs', () => {
    expect(words("client's cache")).toEqual([['client'], ['cache']]);
    expect(words('client’s cache')).toEqual([['client'], ['cache']]);
    expect(words('"client’s cache"')).toEqual([['client', 's', 'cache']]);
  });

  it('counts a repeated term once, whatever its case', () => {
    expect(queryTerms('Cache cache CACHE "cache"')).toEqual({
      asWritten: ['cache'],
      terms: [{ text: 'Cache', words: ['Cache'] }],
      leftOut: [],
    });
  });

  it('finds no term in punctuation', () => {
    expect(queryTerms(' *** "" - ')).toEqual({ asWritten: [], terms: [], leftOut: [] });
  });

  describe('at the limit', () => {
    const spellings = Array.from({ length: 128 }, (_, i) => `w${i}`);

    it('reads 128 spellings, eight for each word a search uses, and names the next', () => {
      expect(MAX_QUERY_WORDS).toBe(16);
      expect(queryTerms(spellings.join(' '))).toMatchObject({ leftOut: [] });
      const { terms, leftOut } = queryTerms([...spellings, 'One-More', 'last'].join(' '));
      expect(terms.map(({ text }) => text)).toEqual(spellings);
      expect(leftOut).toEqual(['One-More', 'last']);
    });

    it('counts neither function words nor repeated ones', () => {
      const query = `how does the ${spellings.join(' of the ')} with W0 "w1 w2"`;
      const { terms, leftOut } = queryTerms(query);
      expect(terms.map(({ text }) => text)).toEqual([...spellings, 'w1 w2']);
      expect(leftOut).toEqual([]);
    });

    it('cuts a phrase that runs past it, and names the rest', () => {
      const some = spellings.slice(0, 126);
      const { terms, leftOut } = queryTerms(`${some.join(' ')} "one two three four"`);
      expect(terms).toHaveLength(127);
      expect(terms.at(-1)).toEqual({ text: 'one two', words: ['one', 'two'] });
      expect(leftOut).toEqual(['three four']);
    });
  });
});
