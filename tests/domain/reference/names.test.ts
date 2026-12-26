/**
 * @fileoverview The names an entry answers to, taken from its id, short names, and title, and the names written by hand.
 * @module tests/domain/reference/names
 */

import { describe, expect, it } from 'vitest';
import { aliasKeys, HAND_NAMES } from '../../../src/domain/reference/names.js';

type Named = Parameters<typeof aliasKeys>[0];
const keys = (entry: Partial<Named> & Pick<Named, 'id' | 'title'>) =>
  aliasKeys({ aliases: [], body: 'ietf', ...entry }).toSorted();

describe('aliasKeys', () => {
  it('takes the title, the title without its acronym, and the acronym', () => {
    expect(keys({ id: 'RFC7519', title: 'JSON Web Token (JWT)' })).toEqual([
      'json web token',
      'json web token jwt',
      'jwt',
      'rfc 7519',
    ]);
  });

  it('takes a title without its version, and the acronym with and without it', () => {
    expect(
      keys({
        id: 'WCAG22',
        body: 'w3c',
        series: 'wcag',
        version: '2.2',
        title: 'Web Content Accessibility Guidelines (WCAG) 2.2',
      }),
    ).toEqual([
      'wcag',
      'wcag 2.2',
      'wcag 22',
      'web content accessibility guidelines',
      'web content accessibility guidelines 2.2',
      'web content accessibility guidelines wcag',
      'web content accessibility guidelines wcag 2.2',
    ]);
  });

  it('takes a short name with its hyphens as spaces, and without its level', () => {
    const names = keys({
      id: 'css-grid-2',
      body: 'w3c',
      series: 'css-grid',
      version: '2',
      title: 'CSS Grid Layout Module Level 2',
    });
    expect(names).toEqual(['css grid', 'css grid 2', 'css grid layout', 'css grid layout 2']);
  });

  it('takes an id without its publisher', () => {
    expect(keys({ id: 'whatwg-encoding', body: 'whatwg', title: 'Encoding Standard' })).toEqual([
      'encoding',
      'whatwg encoding',
    ]);
    expect(keys({ id: 'w3c-ldp', body: 'w3c', title: 'Linked Data Platform 1.0' })).toContain(
      'ldp',
    );
  });

  it('writes the version of an OpenID id with a dot', () => {
    const names = keys({
      id: 'openid-connect-core-1_0',
      body: 'openid',
      series: 'openid-connect-core',
      version: '1.0',
      title: 'OpenID Connect Core',
    });
    expect(names).toEqual(
      expect.arrayContaining(['openid connect core', 'openid connect core 1.0']),
    );
  });

  it('gives an acronym only to the title it stands for', () => {
    // RFC 4056 is about signatures, and "CMS" is the name of RFC 5652.
    const title = 'Use of the RSASSA-PSS Signature Algorithm in Cryptographic Message Syntax (CMS)';
    expect(keys({ id: 'RFC4056', title })).not.toContain('cms');
    expect(keys({ id: 'RFC5652', title: 'Cryptographic Message Syntax (CMS)' })).toContain('cms');
    expect(keys({ id: 'A', title: 'Internet Protocol (IPX)' })).not.toContain('ipx');
    const cbor = 'Concise Binary Object Representation (CBOR)';
    expect(keys({ id: 'RFC8949', title: cbor })).toContain('cbor');
  });

  it('takes an acronym with an X for "Ex", and with the version on either side of it', () => {
    const title = 'Access Control Markup Language';
    expect(keys({ id: 'A', title: `Extensible ${title} (XACML) v1.0` })).toContain('xacml 1.0');
    expect(keys({ id: 'B', title: `eXtensible ${title} v2.0 (XACML)` })).toContain('xacml 2.0');
    expect(
      keys({ id: 'C', title: `eXtensible ${title} (XACML) Version 3.0 (Second Edition)` }),
    ).toContain('xacml 3.0');
    expect(keys({ id: 'D', title: 'Internet Expression Language (IXL)' })).toContain('ixl');
    expect(keys({ id: 'E', title: 'Internet Message Language (IXL)' })).not.toContain('ixl');
  });

  it('drops a number from the end of a title only where it is a version', () => {
    expect(keys({ id: 'RFC9113', title: 'HTTP/2' })).toEqual(['http', 'http 2', 'rfc 9113']);
    const revision = 'The Internet Standards Process -- Revision 3';
    expect(keys({ id: 'RFC2026', title: revision })).toEqual([
      'internet standards process revision 3',
      'rfc 2026',
    ]);
    // `RFC 9110` must not make every RFC answer to "RFC".
    expect(keys({ id: 'RFC9110', aliases: ['RFC 9110'], title: 'HTTP Semantics' })).toEqual([
      'http semantics',
      'rfc 9110',
    ]);
  });
});

describe('HAND_NAMES', () => {
  it.each([
    ['oauth 2.0', 'RFC6749'],
    ['pkce', 'RFC7636'],
    ['json', 'RFC8259'],
    ['uri', 'RFC3986'],
    ['uuid', 'RFC9562'],
    ['abnf', 'RFC5234'],
    ['csv', 'RFC4180'],
    ['quic', 'RFC9000'],
    ['udp', 'RFC768'],
    ['ip 4', 'RFC791'],
    ['ip 6', 'RFC8200'],
    ['smtp', 'RFC5321'],
    ['problem details', 'RFC9457'],
    ['x.509', 'RFC5280'],
    ['tls 1.2', 'RFC5246'],
    ['tls 1.3', 'RFC8446'],
    ['did core', 'did-1.0'],
    ['oidc core', 'openid-connect-core'],
    ['webauthn', 'webauthn'],
    ['aria', 'wai-aria'],
    ['mcp tasks', 'MCP-TASKS'],
    ['mcp apps', 'MCP-APPS'],
    ['mcp auth', 'MCP-AUTH'],
    ['http', 'RFC9110 RFC9111 RFC9112 RFC9113 RFC9114'],
    ['cors', 'whatwg-fetch'],
    ['totp', 'RFC6238'],
    ['tls 1.1', 'RFC4346'],
    ['ws security', 'WSS-SOAPMESSAGESECURITY'],
    ['xpath', 'xpath'],
    ['oauth', 'RFC6749 RFC6750 RFC9700 draft-ietf-oauth-v2-1'],
  ])('%s stands for %s', (key, targets) => {
    const named = HAND_NAMES.get(key)?.map((t) => (t.kind === 'series' ? t.series : t.id));
    expect(named?.join(' ')).toBe(targets);
  });
});
