/**
 * @fileoverview Protocol editions and NIST legacy links through citation parsing and resolution.
 * @module tests/domain/reference/protocols
 */
import { expect, it } from 'vitest';
import { HAND_NAMES } from '../../../src/domain/reference/names.js';
import { parseReference } from '../../../src/domain/reference/parse.js';
import { resolveReference } from '../../../src/domain/reference/resolve.js';
import { smallCatalog } from '../../helpers/small-catalog.js';

const editions: [string, number[]][] = [
  ['SNMPv1', [1157]],
  ['SNMPv2c', [1901]],
  ['SNMP v2c', [1901]],
  ['SNMP-v2c', [1901]],
  ['SNMP 2c', [1901]],
  ['SNMP@2c', [1901]],
  ['SNMP@v2c', [1901]],
  ['IKEv1', [2409]],
  ['NFSv2', [1094]],
  ['NFSv3', [1813]],
  ['NFSv4.0', [7530]],
  ['LDAPv2', [1777]],
  ['IGMPv1', [1112]],
  ['IGMP v1', [1112]],
  ['IGMP 1', [1112]],
  ['IGMP@1', [1112]],
  ['IGMPv2', [2236]],
  ['IGMPv3', [9776]],
  ['HTTP/1.0', [1945]],
  ['HTTP 1.0', [1945]],
  ['HTTPv1.0', [1945]],
  ['HTTP@1.0', [1945]],
  ['MIME 1.0', [2045, 2046, 2047, 2049]],
  ['MIME v1.0', [2045, 2046, 2047, 2049]],
  ['MIME1.0', [2045, 2046, 2047, 2049]],
  ['MIME@1.0', [2045, 2046, 2047, 2049]],
  ['OAuth 1.0', [5849]],
  ['OAuth 1', [5849]],
  ['OAuth v1', [5849]],
  ['OAuth1', [5849]],
  ['OAuth@1', [5849]],
  ['OAuth@1.0', [5849]],
  ['BGP-4', [4271]],
  ['BGP 4', [4271]],
  ['BGP4', [4271]],
  ['BGP@4', [4271]],
  ['DTLS 1.0', [4347]],
  ['DTLS 1.2', [6347]],
  ['DTLS@1.0', [4347]],
  ['DTLS@1.2', [6347]],
  ['Kerberos V5', [4120]],
  ['SSH 2', [4251, 4252, 4253, 4254]],
  ['SCIM 2.0', [7643, 7644]],
  ['SCIM@2.0', [7643, 7644]],
  ['SSH@2', [4251, 4252, 4253, 4254]],
  ['SNMP@1', [1157]],
  ['LDAPv3', [4510, 4511]],
  ['VRRP', [9568]],
  ['VRRPv3', [9568]],
  ['RTSP', [7826]],
  ['RTSP 2.0', [7826]],
  ['SNTP', [5905]],
  ['VRRPv2', [3768]],
  ['RTSP 1.0', [2326]],
  ['SNTPv4', [4330]],
  ['YANG 1.0', [6020]],
  ['NetFlow v9', [3954]],
  ['NETCONF', [6241]],
  ['RESTCONF', [8040]],
  ['YANG', [7950]],
  ['YANG 1.1', [7950]],
  ['WHOIS', [3912]],
  ['Syslog', [5424]],
  ['IPFIX', [7011]],
  ['NetFlow', [3954]],
  ['RPKI', [6480]],
  ['BGPsec', [8205]],
  ['BGP-LS', [9552]],
  ['Sieve', [5228]],
  ['LMTP', [2033]],
  ['IMAP4rev2', [9051]],
  ['IMAP4rev1', [3501]],
  ['Atom', [4287]],
  ['HLS', [8216]],
  ['Web Push', [8030, 8291, 8292]],
  ['VAPID', [8292]],
  ['Alt-Svc', [7838]],
  ['Early Hints', [8297]],
  ['Client Hints', [8942]],
  ['OHTTP', [9458]],
  ['DoQ', [9250]],
  ['DNS over QUIC', [9250]],
  ['SVCB', [9460]],
  ['NAT64', [6146]],
  ['DNS64', [6147]],
  ['6to4', [3056]],
  ['Teredo', [4380]],
  ['DiffServ', [2474, 2475]],
  ['ECN', [3168]],
  ['CUBIC', [9438]],
  ['Geneve', [8926]],
  ['NVGRE', [7637]],
  ['SPNEGO', [4178]],
  ['EAP-TLS', [9190, 5216]],
  ['NTPv4', [5905]],
  ['PEM', [7468]],
  ['RSA', [8017]],
  ['RSASSA-PSS', [8017]],
  ['PGP', [9580]],
  ['SD-JWT', [9901]],
  ['Roughtime', [10049]],
  ['Privacy Pass', [9576, 9577, 9578]],
];
const std62 = [3411, 3412, 3413, 3414, 3415, 3416, 3417, 3418];
const statusOverrides = new Map<number, { status: string; supersededBy?: string[] }>([
  [1901, { status: 'Historic' }],
  [1945, { status: 'Informational' }],
  [2045, { status: 'Draft Standard' }],
  [2046, { status: 'Draft Standard' }],
  [2047, { status: 'Draft Standard' }],
  [2048, { status: 'Best Current Practice', supersededBy: ['RFC4289'] }],
  [2049, { status: 'Draft Standard' }],
  [4271, { status: 'Draft Standard' }],
  [4347, { status: 'Historic', supersededBy: ['RFC6347'] }],
  [5849, { status: 'Informational', supersededBy: ['RFC6749'] }],
  [6347, { status: 'Proposed Standard', supersededBy: ['RFC9147'] }],
]);
const lookup = smallCatalog(
  [
    ...new Set([
      ...editions.flatMap(([, nums]) => nums),
      ...std62,
      8881,
      7862,
      1034,
      1035,
      2048,
      4289,
      6749,
      9110,
      9111,
      9112,
      9113,
      9114,
      9147,
    ]),
  ].map((n) => {
    const override = statusOverrides.get(n);
    return {
      id: `RFC${n}`,
      body: 'ietf' as const,
      title: `Test ${n}`,
      aliases: [],
      status: override?.status ?? 'Internet Standard',
      ...(override?.supersededBy !== undefined && { supersededBy: override.supersededBy }),
      url: `https://www.rfc-editor.org/rfc/rfc${n}.html`,
    };
  }),
  { groups: { STD62: std62.map((n) => `RFC${n}`) } },
);
function resolve(input: string) {
  const parsed = parseReference(input);
  if (!parsed) throw new Error(input);
  return resolveReference(parsed, lookup);
}
it.each(editions)('resolves %s with and without its publisher', (word, nums) => {
  for (const input of [word, `IETF ${word}`]) {
    const result = resolve(input);
    expect(result.outcome).toBe(nums.length === 1 ? 'found' : 'ambiguous');
    expect(
      (result.outcome === 'found'
        ? result.entries
        : result.outcome === 'ambiguous'
          ? result.candidates
          : []
      ).map((e) => e.id),
    ).toEqual(nums.map((n) => `RFC${n}`));
  }
});
it('preserves actual currency on historic, informational, and multi-RFC protocol editions', () => {
  const currencyOf = (word: string) => {
    const res = resolve(word);
    expect(res.outcome).toBe('found');
    return res.outcome === 'found' ? res.entries[0]?.currency : undefined;
  };
  expect(currencyOf('IGMPv1')?.isCurrent).toBe(true);
  expect(currencyOf('SNMPv2c')?.isCurrent).toBe(false);
  expect(currencyOf('SNMPv2c')?.status).toBe('Historic');
  expect(currencyOf('HTTP/1.0')?.isCurrent).toBe(true);
  expect(currencyOf('BGP-4')?.isCurrent).toBe(true);
  expect(currencyOf('OAuth 1.0')?.isCurrent).toBe(false);
  expect(currencyOf('DTLS 1.0')?.isCurrent).toBe(false);
  expect(currencyOf('DTLS 1.2')?.isCurrent).toBe(false);
  const mime = resolve('MIME 1.0');
  expect(mime.outcome).toBe('ambiguous');
  if (mime.outcome === 'ambiguous') {
    expect(mime.candidates.map((e) => e.id)).toEqual(['RFC2045', 'RFC2046', 'RFC2047', 'RFC2049']);
    expect(mime.candidates.every((e) => e.currency.isCurrent === true)).toBe(true);
  }
});
it.each<[string, string, string[]]>([
  ['SNMPv2', '2', std62.map((n) => `RFC${n}`)],
  ['SNMPv99', '99', std62.map((n) => `RFC${n}`)],
  ['NFSv8', '8', ['RFC7530', 'RFC8881', 'RFC7862']],
  ['IETF NFSv8', '8', ['RFC7530', 'RFC8881', 'RFC7862']],
  ['LDAPv99', '99', ['RFC4510', 'RFC4511']],
  ['DNS99', '99', ['RFC1034', 'RFC1035']],
  ['SCIM 99', '99', ['RFC7643', 'RFC7644']],
  ['SSH 99', '99', ['RFC4251', 'RFC4252', 'RFC4253', 'RFC4254']],
  ['HTTP/0.9', '0.9', ['RFC9110', 'RFC9111', 'RFC9112', 'RFC9113', 'RFC9114']],
  ['MIME 2.0', '2.0', ['RFC2045', 'RFC2046', 'RFC2047', 'RFC2049']],
])(
  'returns not_found with base RFC candidates rather than ambiguous for %s',
  (word, missingVersion, expectedNear) => {
    const result = resolve(word);
    expect(result).toMatchObject({ outcome: 'not_found', missingVersion });
    expect(result.outcome === 'not_found' ? result.near.map((e) => e.id) : []).toEqual(
      expectedNear,
    );
  },
);
it.each([
  ['RDAP', 'group', 'STD95'],
  ['SD-JWT VC', 'id', 'draft-ietf-oauth-sd-jwt-vc'],
  ['AES-GCM', 'series', 'SP800-38D'],
  ['GCM', 'series', 'SP800-38D'],
  ['XML Signature', 'series', 'xmldsig-core'],
  ['XML Encryption', 'series', 'xmlenc-core'],
  ['DCAT', 'series', 'vocab-dcat'],
  ['SKOS', 'id', 'skos-reference'],
  ['Web Annotation', 'id', 'annotation-model', 'annotation-protocol', 'annotation-vocab'],
])('parses the catalog name %s', (word, kind, ...ids) => {
  const target = parseReference(word)?.target;
  expect(target?.kind === 'name' && HAND_NAMES.get(target.key)).toMatchObject(
    ids.map((id) => ({ kind, [kind === 'series' ? 'series' : 'id']: id })),
  );
});
const legacy = 'https://csrc.nist.gov/publications/detail/sp/';
const legacyFips = 'https://csrc.nist.gov/publications/detail/fips/';
it.each([
  [`${legacy}800-22/rev-1a/final`, 'SP800-22r1'],
  [`${legacy}800-60/vol-1-rev-1/final`, 'SP800-60v1r1'],
  [`${legacy}800-60/vol-2-rev-1/final`, 'SP800-60v2r1'],
  [`${legacy}800-27/rev-a/final`, 'SP800-27R'],
  ['SP 800-27 Rev A', 'SP800-27R'],
  ['SP800-27R', 'SP800-27R'],
  ['NIST SP 800-27 Revision A', 'SP800-27R'],
  ['https://doi.org/10.6028/NIST.SP.800-27rA', 'SP800-27R'],
  ['https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-27ra.pdf', 'SP800-27R'],
  [`${legacy}800-27/archive/2001-01-01`, 'SP800-27'],
  [`${legacy}800-53/rev-5/draft`, 'SP800-53r5-ipd'],
  [`${legacy}800-207/draft`, 'SP800-207-ipd'],
  [`${legacyFips}186/5/draft`, 'FIPS186-5-ipd'],
  [`${legacy}800-38a/addendum/final`, 'SP800-38A-sup'],
  [`${legacy}800-21/second-edition/archive/2005-12-01`, 'SP800-21-e2'],
  [`${legacy}800-21/second-edition/final`, 'SP800-21-e2'],
  [`${legacy}800-57-part-1/rev-5/draft`, 'SP800-57pt1r5-ipd'],
  [`${legacy}800-38g/rev-1/draft`, 'SP800-38Gr1-ipd'],
  [`${legacy}800-217/draft`, 'SP800-217-ipd'],
  ['FIPS 186-5 IPD', 'FIPS186-5-ipd'],
  ['FIPS 140-3 2PD', 'FIPS140-3-2pd'],
  ['SP 800-38A Addendum', 'SP800-38A-sup'],
  ['SP 800-21 E2', 'SP800-21-e2'],
  ['SP 800-21 Second Edition', 'SP800-21-e2'],
  ['https://doi.org/10.6028/NIST.SP.800-21e2', 'SP800-21-e2'],
  [
    'https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38a-add.pdf',
    'SP800-38A-sup',
  ],
  ['https://doi.org/10.6028/NIST.SP.800-63Bsup1', 'SP800-63B-sup'],
])('requests the exact edition on a cold lookup of %s', (input, id) => {
  expect(resolve(input)).toMatchObject({
    needs: { kind: 'entry', ids: expect.arrayContaining([id]) },
  });
});
it.each(['rev-999q', 'rev-b', 'vol-2-rev-xyz', 'unknown'])('cannot drop qualifier %s', (part) => {
  expect(resolve(`${legacy}800-22/${part}/final`)).toEqual({ outcome: 'not_found', near: [] });
});
it.each([
  `${legacy}800-22/rev-999q/draft`,
  `${legacy}800-60/vol-2-rev-xyz/final`,
  `${legacy}800-53/rev-5/draft/extra`,
  `${legacyFips}186/5/unknown/final`,
])('never emits needs for unrecognized legacy CSRC path %s', (url) => {
  expect(resolve(url)).toEqual({ outcome: 'not_found', near: [] });
});
