/**
 * @fileoverview The names an entry answers to, taken from its id, short names, and title, and the names written by hand.
 * @module tests/domain/reference/names
 */

import { describe, expect, it } from 'vitest';
import { aliasKeys, HAND_NAMES, SHORT_FOR } from '../../../src/domain/reference/names.js';
import { parseReference } from '../../../src/domain/reference/parse.js';
import { nameKey } from '../../../src/domain/text.js';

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
    ['source map', 'ECMA426'],
    ['source maps', 'ECMA426'],
    ['opentelemetry', 'OTEL'],
    ['totp', 'RFC6238'],
    ['tls 1.1', 'RFC4346'],
    ['ws security', 'WSS-SOAPMESSAGESECURITY'],
    ['xpath', 'xpath'],
    ['oauth', 'RFC6749 RFC6750 RFC9700 draft-ietf-oauth-v2-1'],
  ])('%s stands for %s', (key, targets) => {
    const named = HAND_NAMES.get(key)?.map((t) => (t.kind === 'series' ? t.series : t.id));
    expect(named?.join(' ')).toBe(targets);
  });

  const everydayProtocolNames: readonly (readonly [
    names: readonly string[],
    targets: readonly (
      | { kind: 'id'; body: string; id: string }
      | { kind: 'series'; body: string; series: string }
      | { kind: 'group'; id: string }
    )[],
  ])[] = [
    [['DHCP', 'DHCPv4'], [{ kind: 'id', body: 'ietf', id: 'RFC2131' }]],
    [['DHCPv6'], [{ kind: 'id', body: 'ietf', id: 'RFC9915' }]],
    [['IPsec'], [{ kind: 'id', body: 'ietf', id: 'RFC4301' }]],
    [['ESP'], [{ kind: 'id', body: 'ietf', id: 'RFC4303' }]],
    [['AH'], [{ kind: 'id', body: 'ietf', id: 'RFC4302' }]],
    [['IKE', 'IKEv2'], [{ kind: 'id', body: 'ietf', id: 'RFC7296' }]],
    [
      ['LDAP', 'LDAPv3'],
      [
        { kind: 'id', body: 'ietf', id: 'RFC4510' },
        { kind: 'id', body: 'ietf', id: 'RFC4511' },
      ],
    ],
    [['Kerberos'], [{ kind: 'id', body: 'ietf', id: 'RFC4120' }]],
    [['Diameter'], [{ kind: 'id', body: 'ietf', id: 'RFC6733' }]],
    [['SCRAM'], [{ kind: 'id', body: 'ietf', id: 'RFC5802' }]],
    [['SNMP', 'SNMPv3'], [{ kind: 'group', id: 'STD62' }]],
    [
      ['MIME'],
      [
        { kind: 'id', body: 'ietf', id: 'RFC2045' },
        { kind: 'id', body: 'ietf', id: 'RFC2046' },
        { kind: 'id', body: 'ietf', id: 'RFC2047' },
        { kind: 'id', body: 'ietf', id: 'RFC2049' },
      ],
    ],
    [['multipart/form-data'], [{ kind: 'id', body: 'ietf', id: 'RFC7578' }]],
    [['Content-Disposition'], [{ kind: 'id', body: 'ietf', id: 'RFC6266' }]],
    [['iSCSI'], [{ kind: 'id', body: 'ietf', id: 'RFC7143' }]],
    [
      ['NFS'],
      [
        { kind: 'id', body: 'ietf', id: 'RFC7530' },
        { kind: 'id', body: 'ietf', id: 'RFC8881' },
        { kind: 'id', body: 'ietf', id: 'RFC7862' },
      ],
    ],
    [['NFSv4'], [{ kind: 'id', body: 'ietf', id: 'RFC7530' }]],
    [['NFSv4.1'], [{ kind: 'id', body: 'ietf', id: 'RFC8881' }]],
    [['NFSv4.2'], [{ kind: 'id', body: 'ietf', id: 'RFC7862' }]],
    [
      ['IP'],
      [
        { kind: 'id', body: 'ietf', id: 'RFC791' },
        { kind: 'id', body: 'ietf', id: 'RFC8200' },
      ],
    ],
    [['NAT'], [{ kind: 'id', body: 'ietf', id: 'RFC3022' }]],
    [['CIDR'], [{ kind: 'id', body: 'ietf', id: 'RFC4632' }]],
    [['ULA'], [{ kind: 'id', body: 'ietf', id: 'RFC4193' }]],
    [['SLAAC'], [{ kind: 'id', body: 'ietf', id: 'RFC4862' }]],
    [['NDP', 'Neighbor Discovery'], [{ kind: 'id', body: 'ietf', id: 'RFC4861' }]],
    [['IGMP'], [{ kind: 'id', body: 'ietf', id: 'RFC9776' }]],
    [['PIM', 'PIM-SM'], [{ kind: 'id', body: 'ietf', id: 'RFC7761' }]],
    [['OSPFv3'], [{ kind: 'id', body: 'ietf', id: 'RFC5340' }]],
    [['MPLS'], [{ kind: 'id', body: 'ietf', id: 'RFC3031' }]],
    [['VXLAN'], [{ kind: 'id', body: 'ietf', id: 'RFC7348' }]],
    [['L2TP'], [{ kind: 'id', body: 'ietf', id: 'RFC2661' }]],
    [['SCTP'], [{ kind: 'id', body: 'ietf', id: 'RFC9260' }]],
    [['Telnet'], [{ kind: 'id', body: 'ietf', id: 'RFC854' }]],
    [['TFTP'], [{ kind: 'id', body: 'ietf', id: 'RFC1350' }]],
    [['XMPP'], [{ kind: 'id', body: 'ietf', id: 'RFC6120' }]],
    [['mDNS'], [{ kind: 'id', body: 'ietf', id: 'RFC6762' }]],
    [['DNS-SD'], [{ kind: 'id', body: 'ietf', id: 'RFC6763' }]],
    [['EDNS', 'EDNS0'], [{ kind: 'id', body: 'ietf', id: 'RFC6891' }]],
    [['TSIG'], [{ kind: 'id', body: 'ietf', id: 'RFC8945' }]],
    [['CAA'], [{ kind: 'id', body: 'ietf', id: 'RFC8659' }]],
    [['PKIX', 'CRL'], [{ kind: 'id', body: 'ietf', id: 'RFC5280' }]],
    [['CMP'], [{ kind: 'id', body: 'ietf', id: 'RFC9810' }]],
    [['EST'], [{ kind: 'id', body: 'ietf', id: 'RFC7030' }]],
    [['ARC'], [{ kind: 'id', body: 'ietf', id: 'RFC8617' }]],
    [['ALPN'], [{ kind: 'id', body: 'ietf', id: 'RFC7301' }]],
    [['SNI'], [{ kind: 'id', body: 'ietf', id: 'RFC6066' }]],
    [['ECH'], [{ kind: 'id', body: 'ietf', id: 'RFC9849' }]],
    [['MLS'], [{ kind: 'id', body: 'ietf', id: 'RFC9420' }]],
    [['HPKE'], [{ kind: 'id', body: 'ietf', id: 'RFC9180' }]],
    [['SFrame'], [{ kind: 'id', body: 'ietf', id: 'RFC9605' }]],
    [['DPoP'], [{ kind: 'id', body: 'ietf', id: 'RFC9449' }]],
    [['PAR'], [{ kind: 'id', body: 'ietf', id: 'RFC9126' }]],
    [['JAR'], [{ kind: 'id', body: 'ietf', id: 'RFC9101' }]],
    [['RAR'], [{ kind: 'id', body: 'ietf', id: 'RFC9396' }]],
    [
      ['mTLS'],
      [
        { kind: 'id', body: 'ietf', id: 'RFC9846' },
        { kind: 'id', body: 'ietf', id: 'RFC8705' },
      ],
    ],
    [['OAuth mTLS'], [{ kind: 'id', body: 'ietf', id: 'RFC8705' }]],
    [['Bearer Tokens'], [{ kind: 'id', body: 'ietf', id: 'RFC6750' }]],
    [
      ['Device Authorization Grant', 'OAuth Device Flow'],
      [{ kind: 'id', body: 'ietf', id: 'RFC8628' }],
    ],
    [['Token Exchange'], [{ kind: 'id', body: 'ietf', id: 'RFC8693' }]],
    [['Token Introspection'], [{ kind: 'id', body: 'ietf', id: 'RFC7662' }]],
    [['Token Revocation'], [{ kind: 'id', body: 'ietf', id: 'RFC7009' }]],
    [
      ['Dynamic Client Registration'],
      [
        { kind: 'id', body: 'ietf', id: 'RFC7591' },
        { kind: 'series', body: 'openid', series: 'openid-connect-registration' },
      ],
    ],
    [
      ['Digest Authentication', 'HTTP Digest Authentication'],
      [{ kind: 'id', body: 'ietf', id: 'RFC7616' }],
    ],
    [
      ['Structured Fields', 'Structured Field Values'],
      [{ kind: 'id', body: 'ietf', id: 'RFC9651' }],
    ],
    [['JSONPath'], [{ kind: 'id', body: 'ietf', id: 'RFC9535' }]],
    [['Punycode'], [{ kind: 'id', body: 'ietf', id: 'RFC3492' }]],
    [
      ['IDNA', 'IDNA2008'],
      [
        { kind: 'id', body: 'ietf', id: 'RFC5890' },
        { kind: 'id', body: 'ietf', id: 'RFC5891' },
      ],
    ],
    [['Language Tags'], [{ kind: 'id', body: 'ietf', id: 'RFC5646' }]],
    [['Flexbox'], [{ kind: 'series', body: 'w3c', series: 'css-flexbox' }]],
    [['Web Authentication'], [{ kind: 'series', body: 'w3c', series: 'webauthn' }]],
    [['Web Authentication Level 2'], [{ kind: 'id', body: 'w3c', id: 'webauthn-2' }]],
    [
      ['Web Authentication Level 3', 'WebAuthn L3'],
      [{ kind: 'id', body: 'w3c', id: 'webauthn-3' }],
    ],
  ];

  it('maps all 72 everyday protocol entries (85 names) and parses each cleanly as a name', () => {
    expect(everydayProtocolNames).toHaveLength(72);
    const flat = everydayProtocolNames.flatMap(([names, targets]) =>
      names.map((name) => [name, targets] as const),
    );
    expect(flat).toHaveLength(85);
    const keys = flat.map(([name]) => nameKey(name));
    expect(new Set(keys).size).toBe(85);
    for (const [name, targets] of flat) {
      const key = nameKey(name);
      expect(HAND_NAMES.get(key), name).toEqual(targets);
      expect(parseReference(name), name).toEqual({
        target: { kind: 'name', key },
        written: name,
      });
    }
    // Existing entries that share targets keep working without duplicate keys.
    expect(HAND_NAMES.get('x.509')).toEqual([{ kind: 'id', body: 'ietf', id: 'RFC5280' }]);
    expect(HAND_NAMES.get('x 509')).toEqual([{ kind: 'id', body: 'ietf', id: 'RFC5280' }]);
    expect(HAND_NAMES.get('oauth bearer tokens')).toEqual([
      { kind: 'id', body: 'ietf', id: 'RFC6750' },
    ]);
    expect(HAND_NAMES.get('webauthn')).toEqual([
      { kind: 'series', body: 'w3c', series: 'webauthn' },
    ]);
    // Never map bare "Level 3" (whose key is "3").
    expect(HAND_NAMES.has('3')).toBe(false);
    // Both singular and plural are explicit for Source Map (`otherNumber()` skips 3-letter words).
    for (const name of ['Source Map', 'Source Maps']) {
      const key = nameKey(name);
      expect(HAND_NAMES.get(key), name).toEqual([
        { kind: 'series', body: 'ecma', series: 'ECMA426' },
      ]);
      expect(parseReference(name), name).toEqual({
        target: { kind: 'name', key },
        written: name,
      });
    }
    // Includes 77 additional protocol names and editions plus IGMPv1, SNMPv2c, HTTP/1.0, MIME 1.0, OAuth 1.0/1, BGP-4, DTLS 1.0/1.2.
    expect(HAND_NAMES.size).toBe(339);
  });

  it('maps IGMPv1, SNMPv2c, HTTP/1.0, MIME 1.0, OAuth 1.0/1, BGP-4, and DTLS 1.0/1.2 while leaving IMAP4 out', () => {
    const cases: readonly (readonly [
      string,
      readonly { kind: 'id'; body: 'ietf'; id: string }[],
    ])[] = [
      ['IGMPv1', [{ kind: 'id', body: 'ietf', id: 'RFC1112' }]],
      ['SNMPv2c', [{ kind: 'id', body: 'ietf', id: 'RFC1901' }]],
      ['SNMP v2c', [{ kind: 'id', body: 'ietf', id: 'RFC1901' }]],
      ['SNMP 2c', [{ kind: 'id', body: 'ietf', id: 'RFC1901' }]],
      ['HTTP/1.0', [{ kind: 'id', body: 'ietf', id: 'RFC1945' }]],
      [
        'MIME 1.0',
        [
          { kind: 'id', body: 'ietf', id: 'RFC2045' },
          { kind: 'id', body: 'ietf', id: 'RFC2046' },
          { kind: 'id', body: 'ietf', id: 'RFC2047' },
          { kind: 'id', body: 'ietf', id: 'RFC2049' },
        ],
      ],
      ['OAuth 1.0', [{ kind: 'id', body: 'ietf', id: 'RFC5849' }]],
      ['OAuth 1', [{ kind: 'id', body: 'ietf', id: 'RFC5849' }]],
      ['BGP-4', [{ kind: 'id', body: 'ietf', id: 'RFC4271' }]],
      ['DTLS 1.0', [{ kind: 'id', body: 'ietf', id: 'RFC4347' }]],
      ['DTLS 1.2', [{ kind: 'id', body: 'ietf', id: 'RFC6347' }]],
    ];
    for (const [name, targets] of cases) {
      const key = nameKey(name);
      expect(HAND_NAMES.get(key), name).toEqual(targets);
      expect(parseReference(name), name).toEqual({
        target: { kind: 'name', key },
        written: name,
      });
    }
    expect(HAND_NAMES.has(nameKey('IMAP4'))).toBe(false);
  });
});

describe('SHORT_FOR', () => {
  it('expands family prefixes including OTel', () => {
    expect(SHORT_FOR.get('oidc')).toBe('openid connect');
    expect(SHORT_FOR.get('odf')).toBe('opendocument');
    expect(SHORT_FOR.get('otel')).toBe('opentelemetry');
  });
});
