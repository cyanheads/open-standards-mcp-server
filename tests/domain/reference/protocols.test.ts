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
  ['IKEv1', [2409]],
  ['NFSv2', [1094]],
  ['NFSv3', [1813]],
  ['NFSv4.0', [7530]],
  ['LDAPv2', [1777]],
  ['IGMPv2', [2236]],
  ['IGMPv3', [9776]],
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
const lookup = smallCatalog(
  [...new Set([...editions.flatMap(([, nums]) => nums), 3411, 3412, 8881, 7862, 1034, 1035])].map(
    (n) => ({
      id: `RFC${n}`,
      body: 'ietf',
      title: `Test ${n}`,
      aliases: [],
      status: 'Internet Standard',
      url: `https://www.rfc-editor.org/rfc/rfc${n}.html`,
    }),
  ),
  { groups: { STD62: ['RFC3411', 'RFC3412'] } },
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
it.each(['SNMPv99', 'IETF NFSv8', 'LDAPv99', 'DNS99', 'SCIM 99', 'SSH 99'])(
  'does not claim the unversioned set answers %s',
  (word) => {
    expect(resolve(word)).toMatchObject({ outcome: 'not_found', near: [] });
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
])('requests the exact edition on a cold lookup of %s', (input, id) => {
  expect(resolve(input)).toMatchObject({
    needs: { kind: 'entry', ids: expect.arrayContaining([id]) },
  });
});
it.each(['rev-999q', 'rev-b', 'vol-2-rev-xyz', 'unknown'])('cannot drop qualifier %s', (part) => {
  expect(resolve(`${legacy}800-22/${part}/final`)).toEqual({ outcome: 'not_found', near: [] });
});
