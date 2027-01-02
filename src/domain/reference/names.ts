/**
 * @fileoverview Names people use for a document that its title doesn't contain, written by hand, and the names that come from an entry itself.
 * @module src/domain/reference/names
 */

import type { CatalogEntry, ReferenceTarget } from '../model.js';
import { nameKey } from '../text.js';
import { w3cId } from './urls.js';

/** What a hand-written name stands for. */
export type NameTarget = Extract<ReferenceTarget, { kind: 'id' | 'series' | 'group' }>;

const rfc = (...numbers: number[]): NameTarget[] =>
  numbers.map((number) => ({ kind: 'id', body: 'ietf', id: `RFC${number}` }));
const draft = (id: string): NameTarget => ({ kind: 'id', body: 'ietf', id });
const group = (id: string): NameTarget[] => [{ kind: 'group', id }];
const w3c = (shortName: string): NameTarget[] => [
  { kind: 'id', body: 'w3c', id: w3cId(shortName) },
];
const w3cSeries = (series: string): NameTarget[] => [{ kind: 'series', body: 'w3c', series }];
const ecma = (series: string): NameTarget[] => [{ kind: 'series', body: 'ecma', series }];
const nist = (series: string): NameTarget[] => [{ kind: 'series', body: 'nist', series }];
const openid = (...series: string[]): NameTarget[] =>
  series.map((name) => ({ kind: 'series', body: 'openid', series: name }));
const mcp = (series: string): NameTarget[] => [{ kind: 'series', body: 'mcp', series }];
const oasis = (...series: string[]): NameTarget[] =>
  series.map((name) => ({ kind: 'series', body: 'oasis', series: name }));
const whatwg = (spec: string): NameTarget[] => [
  { kind: 'id', body: 'whatwg', id: `whatwg-${spec}` },
];

/** Names as people write them, with their targets. A name with several targets is ambiguous, in the order given here. */
const NAMES: readonly (readonly [names: readonly string[], targets: readonly NameTarget[]])[] = [
  [['OAuth'], [...rfc(6749, 6750, 9700), draft('draft-ietf-oauth-v2-1')]],
  [['OAuth 2.0', 'OAuth 2'], rfc(6749)],
  [['OAuth 2.1'], [draft('draft-ietf-oauth-v2-1')]],
  [['OAuth 1.0', 'OAuth 1'], rfc(5849)],
  [['OAuth Bearer Tokens', 'Bearer Tokens'], rfc(6750)],
  [['OAuth 2.0 Security BCP', 'OAuth Security BCP'], rfc(9700)],
  [['PKCE'], rfc(7636)],
  [['DPoP'], rfc(9449)],
  [['PAR'], rfc(9126)],
  [['JAR'], rfc(9101)],
  [['RAR'], rfc(9396)],
  [['mTLS'], rfc(9846, 8705)],
  [['OAuth mTLS'], rfc(8705)],
  [['Device Authorization Grant', 'OAuth Device Flow'], rfc(8628)],
  [['Token Exchange'], rfc(8693)],
  [['Token Introspection'], rfc(7662)],
  [['Token Revocation'], rfc(7009)],
  [['Dynamic Client Registration'], [...rfc(7591), ...openid('openid-connect-registration')]],
  [['JSON'], rfc(8259)],
  [['JSON Pointer'], rfc(6901)],
  [['JSON Patch'], rfc(6902)],
  [['JSONPath'], rfc(9535)],
  [['GeoJSON'], rfc(7946)],
  [['CDDL'], rfc(8610)],
  [['COSE'], rfc(9052)],
  [['JOSE'], rfc(7515, 7516, 7517, 7518)],
  [['URI', 'URI Syntax'], rfc(3986)],
  [['URN'], rfc(8141)],
  [['IRI'], rfc(3987)],
  [['Punycode'], rfc(3492)],
  [['IDNA', 'IDNA2008'], rfc(5890, 5891)],
  [['Language Tags'], rfc(5646)],
  [['UUID'], rfc(9562)],
  // "WebSockets" is the title of the WHATWG's standard for the API.
  [['WebSocket'], rfc(6455)],
  [['ABNF'], rfc(5234)],
  [['CSV'], rfc(4180)],
  [['UTF-8'], rfc(3629)],
  [['Base64'], rfc(4648)],
  [['QUIC'], rfc(9000)],
  [['UDP'], rfc(768)],
  [['TCP'], rfc(9293)],
  [['SCTP'], rfc(9260)],
  [['IP'], rfc(791, 8200)],
  [['IPv4'], rfc(791)],
  [['IPv6'], rfc(8200)],
  [['ICMP'], rfc(792)],
  [['ICMPv6'], rfc(4443)],
  [['ARP'], rfc(826)],
  [['NAT'], rfc(3022)],
  [['NAT64'], rfc(6146)],
  [['6to4'], rfc(3056)],
  [['Teredo'], rfc(4380)],
  [['DiffServ'], rfc(2474, 2475)],
  [['ECN'], rfc(3168)],
  [['CUBIC'], rfc(9438)],
  [['CIDR'], rfc(4632)],
  [['ULA'], rfc(4193)],
  [['SLAAC'], rfc(4862)],
  [['NDP', 'Neighbor Discovery'], rfc(4861)],
  [['IGMP', 'IGMPv3'], rfc(9776)],
  [['IGMPv2'], rfc(2236)],
  [['IGMPv1'], rfc(1112)],
  [['VRRP', 'VRRPv3'], rfc(9568)],
  [['VRRPv2'], rfc(3768)],
  [['PIM', 'PIM-SM'], rfc(7761)],
  [['DHCP', 'DHCPv4'], rfc(2131)],
  [['DHCPv6'], rfc(9915)],
  [['IPsec'], rfc(4301)],
  [['ESP'], rfc(4303)],
  [['AH'], rfc(4302)],
  [['IKE', 'IKEv2'], rfc(7296)],
  [['IKEv1'], rfc(2409)],
  [['OSPFv3'], rfc(5340)],
  [['MPLS'], rfc(3031)],
  [['VXLAN'], rfc(7348)],
  [['Geneve'], rfc(8926)],
  [['NVGRE'], rfc(7637)],
  [['L2TP'], rfc(2661)],
  [['DNS'], rfc(1034, 1035)],
  [['DNS64'], rfc(6147)],
  [['DoQ', 'DNS over QUIC'], rfc(9250)],
  [['SVCB'], rfc(9460)],
  [['DNSSEC'], rfc(9364)],
  [['DANE'], rfc(6698)],
  [['DoH', 'DNS over HTTPS'], rfc(8484)],
  [['DoT', 'DNS over TLS'], rfc(7858)],
  [['mDNS'], rfc(6762)],
  [['DNS-SD'], rfc(6763)],
  [['EDNS', 'EDNS0'], rfc(6891)],
  [['TSIG'], rfc(8945)],
  [['CAA'], rfc(8659)],
  [['BGP', 'BGP-4'], rfc(4271)],
  [['BGPsec'], rfc(8205)],
  [['BGP-LS'], rfc(9552)],
  [['RPKI'], rfc(6480)],
  [['NTP', 'NTPv4', 'SNTP'], rfc(5905)],
  [['SNTPv4'], rfc(4330)],
  [['Roughtime'], rfc(10049)],
  [['NETCONF'], rfc(6241)],
  [['RESTCONF'], rfc(8040)],
  [['YANG', 'YANG 1.1'], rfc(7950)],
  [['YANG 1.0'], rfc(6020)],
  [['RDAP'], group('STD95')],
  [['WHOIS'], rfc(3912)],
  [['Syslog'], rfc(5424)],
  [['IPFIX'], rfc(7011)],
  [['NetFlow', 'NetFlow v9'], rfc(3954)],
  [['SMTP'], rfc(5321)],
  [['IMAP', 'IMAP4rev2'], rfc(9051)],
  [['IMAP4rev1'], rfc(3501)],
  [['Sieve'], rfc(5228)],
  [['LMTP'], rfc(2033)],
  [['POP3'], rfc(1939)],
  [['FTP'], rfc(959)],
  [['Telnet'], rfc(854)],
  [['TFTP'], rfc(1350)],
  [['XMPP'], rfc(6120)],
  [['SSH', 'SSH 2', 'SSH 2.0'], rfc(4251, 4252, 4253, 4254)],
  [['LDAP', 'LDAPv3'], rfc(4510, 4511)],
  [['LDAPv2'], rfc(1777)],
  [['Kerberos', 'Kerberos V5'], rfc(4120)],
  [['SPNEGO'], rfc(4178)],
  [['EAP-TLS'], rfc(9190, 5216)],
  [['Diameter'], rfc(6733)],
  [['SCRAM'], rfc(5802)],
  [['SNMP', 'SNMPv3'], group('STD62')],
  [['SNMPv1'], rfc(1157)],
  [['SNMPv2c', 'SNMP v2c', 'SNMP 2c'], rfc(1901)],
  [['MIME', 'MIME 1.0'], rfc(2045, 2046, 2047, 2049)],
  [['multipart/form-data'], rfc(7578)],
  [['Content-Disposition'], rfc(6266)],
  [['iSCSI'], rfc(7143)],
  [['NFS'], rfc(7530, 8881, 7862)],
  [['NFSv2'], rfc(1094)],
  [['NFSv3'], rfc(1813)],
  [['NFSv4', 'NFSv4.0'], rfc(7530)],
  [['NFSv4.1'], rfc(8881)],
  [['NFSv4.2'], rfc(7862)],
  [['SIP'], rfc(3261)],
  [['SDP'], rfc(8866)],
  [['RTP'], rfc(3550)],
  [['RTSP', 'RTSP 2.0'], rfc(7826)],
  [['RTSP 1.0'], rfc(2326)],
  [['HLS'], rfc(8216)],
  [['ICE'], rfc(8445)],
  [['TURN'], rfc(8656)],
  [['WebDAV'], rfc(4918)],
  [['CalDAV'], rfc(4791)],
  [['CardDAV'], rfc(6352)],
  [['iCalendar'], rfc(5545)],
  [['vCard'], rfc(6350)],
  [['SCIM', 'SCIM 2', 'SCIM 2.0'], rfc(7643, 7644)],
  [['Atom'], rfc(4287)],
  [['Web Push'], rfc(8030, 8291, 8292)],
  [['VAPID'], rfc(8292)],
  [['Alt-Svc'], rfc(7838)],
  [['Early Hints'], rfc(8297)],
  [['Client Hints'], rfc(8942)],
  [['OHTTP'], rfc(9458)],
  [['Privacy Pass'], rfc(9576, 9577, 9578)],
  [['SD-JWT'], rfc(9901)],
  [['SD-JWT VC'], [draft('draft-ietf-oauth-sd-jwt-vc')]],
  [['Problem Details'], rfc(9457)],
  [['HTTP'], rfc(9110, 9111, 9112, 9113, 9114)],
  [['HTTP/1.0'], rfc(1945)],
  [['HPACK'], rfc(7541)],
  [['QPACK'], rfc(9204)],
  [['HTTP Cookies', 'Cookies'], rfc(6265)],
  [['Basic Authentication', 'HTTP Basic Authentication'], rfc(7617)],
  [['Digest Authentication', 'HTTP Digest Authentication'], rfc(7616)],
  [['Structured Fields', 'Structured Field Values'], rfc(9651)],
  [['robots.txt'], rfc(9309)],
  [['security.txt'], rfc(9116)],
  [['X.509', 'X509', 'PKIX', 'CRL'], rfc(5280)],
  [['CMP'], rfc(9810)],
  [['EST'], rfc(7030)],
  [['OCSP'], rfc(6960)],
  [['HMAC'], rfc(2104)],
  [['HKDF'], rfc(5869)],
  [['HOTP'], rfc(4226)],
  [['TOTP'], rfc(6238)],
  [['PBKDF2', 'PKCS #5'], rfc(8018)],
  [['scrypt'], rfc(7914)],
  [['Argon2'], rfc(9106)],
  [['ChaCha20-Poly1305'], rfc(8439)],
  [['Ed25519'], rfc(8032)],
  [['X25519'], rfc(7748)],
  [['PKCS #1', 'RSA', 'RSASSA-PSS'], rfc(8017)],
  [['PGP'], rfc(9580)],
  [['PEM'], rfc(7468)],
  [['PKCS #7'], rfc(2315)],
  [['PKCS #8'], rfc(5208)],
  [['PKCS #10'], rfc(2986)],
  // Up to 3.0 it is in several documents, and the first two are one from 3.1 on.
  [['PKCS #11'], oasis('PKCS11-SPEC', 'PKCS11-BASE', 'PKCS11-CURR')],
  [['PKCS #12'], rfc(7292)],
  [['S/MIME'], rfc(8551)],
  [['DKIM'], rfc(6376)],
  [['SPF'], rfc(7208)],
  [['ARC'], rfc(8617)],
  [['MTA-STS'], rfc(8461)],
  // Each version of TLS and DTLS has its number in its title only after the word "Protocol".
  [['TLS', 'TLS 1.3'], rfc(8446)],
  [['TLS 1.2'], rfc(5246)],
  [['TLS 1.1'], rfc(4346)],
  [['TLS 1.0'], rfc(2246)],
  [['SSL', 'SSL 3.0', 'SSL 3'], rfc(6101)],
  [['DTLS', 'DTLS 1.3'], rfc(9147)],
  [['DTLS 1.2'], rfc(6347)],
  [['DTLS 1.0'], rfc(4347)],
  [['ALPN'], rfc(7301)],
  [['SNI'], rfc(6066)],
  [['ECH'], rfc(9849)],
  [['MLS'], rfc(9420)],
  [['HPKE'], rfc(9180)],
  [['SFrame'], rfc(9605)],
  [['XML', 'XML 1.0'], w3c('xml')],
  [['XML 1.1'], w3c('xml11')],
  [['XML Namespaces', 'Namespaces in XML'], w3c('xml-names')],
  [['XML Schema', 'XSD'], w3cSeries('xmlschema')],
  [['XML Signature'], w3cSeries('xmldsig-core')],
  [['XML Encryption'], w3cSeries('xmlenc-core')],
  [['DCAT'], w3cSeries('vocab-dcat')],
  [['SKOS'], w3c('skos-reference')],
  [
    ['Web Annotation'],
    [...w3c('annotation-model'), ...w3c('annotation-protocol'), ...w3c('annotation-vocab')],
  ],
  [['SOAP'], w3cSeries('SOAP')],
  [['XPath'], w3cSeries('xpath')],
  [['XQuery'], w3cSeries('xquery')],
  [['RDF'], w3cSeries('rdf-concepts')],
  [['SPARQL'], w3cSeries('sparql-query')],
  [['OWL', 'OWL 2'], w3cSeries('owl-overview')],
  [['WebAssembly', 'Wasm'], w3cSeries('wasm-core')],
  [['WebCrypto', 'Web Crypto', 'Web Crypto API'], w3cSeries('webcrypto')],
  [['Verifiable Credentials'], w3cSeries('vc-data-model')],
  [['CSS 2', 'CSS 2.1'], w3c('CSS2')],
  [['Flexbox'], w3cSeries('css-flexbox')],
  [['DID Core'], w3c('did-1.0')],
  [['WebAuthn', 'Web Authentication'], w3cSeries('webauthn')],
  [['Web Authentication Level 2'], w3c('webauthn-2')],
  [['Web Authentication Level 3', 'WebAuthn L3'], w3c('webauthn-3')],
  [['ARIA', 'WAI-ARIA'], w3cSeries('wai-aria')],
  // W3C's document of this name is retired, and says that Fetch carries it on.
  [['CORS'], whatwg('fetch')],
  // Both numbers are written out because `otherNumber()` leaves 3-letter words alone.
  [['Source Map', 'Source Maps'], ecma('ECMA426')],
  [['AES'], nist('FIPS197')],
  [['AES-GCM', 'GCM'], nist('SP800-38D')],
  [['SHA-1', 'SHA-2', 'SHA-256', 'SHA-384', 'SHA-512'], nist('FIPS180')],
  [['ECDSA'], nist('FIPS186')],
  [['SHA-3'], nist('FIPS202')],
  [['ML-KEM'], nist('FIPS203')],
  [['ML-DSA'], nist('FIPS204')],
  [['SLH-DSA'], nist('FIPS205')],
  // Its own version is only in the title.
  [['SSDF', 'SSDF 1.1'], nist('SP800-218')],
  [['OIDC Core'], openid('openid-connect-core')],
  [['OIDC Discovery'], openid('openid-connect-discovery')],
  [
    ['OpenID Connect', 'OIDC'],
    openid('openid-connect-core', 'openid-connect-discovery', 'openid-connect-registration'),
  ],
  [['FAPI'], openid('fapi-security-profile')],
  [['FAPI 1.0'], openid('openid-financial-api-part-1', 'openid-financial-api-part-2')],
  [['HAIP'], openid('openid4vc-high-assurance-interoperability-profile')],
  [['JARM'], openid('oauth-v2-jarm')],
  // The files of version 2.0 have another name than those of 3.0, so they are no series, and seven of them have this title.
  [['XACML'], oasis('XACML-CORE-SPEC')],
  [['WS-Security', 'WSS'], oasis('WSS-SOAPMESSAGESECURITY')],
  [['WS-Discovery'], oasis('WSDD-DISCOVERY')],
  [['BPEL', 'WS-BPEL'], oasis('WSBPEL')],
  [['OpenC2'], oasis('OC2LS')],
  [['CACAO'], oasis('SECURITY-PLAYBOOKS')],
  // From 1.3 on it is published in these parts.
  [
    ['OpenDocument', 'Open Document Format'],
    oasis(
      'OPENDOCUMENT-PART1-INTRODUCTION',
      'OPENDOCUMENT-PART2-PACKAGES',
      'OPENDOCUMENT-PART3-SCHEMA',
      'OPENDOCUMENT-PART4-FORMULA',
    ),
  ],
  [['MCP Tasks'], mcp('MCP-TASKS')],
  [['MCP Apps'], mcp('MCP-APPS')],
  [['MCP Auth'], group('MCP-AUTH')],
  [['OpenTelemetry'], [{ kind: 'id', body: 'opentelemetry', id: 'OTEL' }]],
];

const handNames = new Map<string, readonly NameTarget[]>();
for (const [names, targets] of NAMES) {
  for (const name of names) {
    const key = nameKey(name);
    if (handNames.has(key)) throw new Error(`Duplicate hand-written name key: ${key}`);
    handNames.set(key, targets);
  }
}

/** The targets of each hand-written name, by `nameKey()`. The resolver asks this before the catalog, so the store's alias table doesn't hold them. */
export const HAND_NAMES: ReadonlyMap<string, readonly NameTarget[]> = handNames;

/** First words that stand for longer ones in every title of a family, by their keys: `OIDC RP-Initiated Logout`, `ODF 1.3`, `OTel Metrics API`. */
export const SHORT_FOR: ReadonlyMap<string, string> = new Map([
  ['oidc', 'openid connect'],
  ['odf', 'opendocument'],
  ['otel', 'opentelemetry'],
]);

/** Words of a title that an acronym leaves out. */
const SMALL_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'for',
  'in',
  'of',
  'on',
  'over',
  'the',
  'to',
  'with',
]);

/** Whether `acronym` is made of the words in order, at least the first letter of each: `CBOR` of Concise Binary Object Representation. An X can stand for a word in "Ex", as in XACML. A title that ends in another document's acronym, as in "AES in Cryptographic Message Syntax (CMS)", has words to spare. */
function standsFor(acronym: string, words: readonly string[]): boolean {
  let next = 0;
  for (const [i, word] of words.entries()) {
    const isX = acronym[next] === 'x' && word.startsWith('ex');
    if (acronym[next] !== word[0] && !isX) return false;
    next++;
    const wordsLeft = words.length - i - 1;
    for (const letter of word.slice(1)) {
      if (acronym.length - next > wordsLeft && acronym[next] === letter) next++;
    }
  }
  return next === acronym.length;
}

const TITLE_VERSION = String.raw`(?:version |level )?v?\d+(?:\.\d+)*`;
/** `WCAG` and ` 2.2` of "Web Content Accessibility Guidelines (WCAG) 2.2". The version can also stand before the acronym, and an edition at the end. */
const TITLE_ACRONYM = new RegExp(
  String.raw`^([^()]{3,200}?)( ${TITLE_VERSION})? \(([a-z][\w./-]{1,14})\)( ${TITLE_VERSION})?(?: \(?\w+ edition\)?)?\.?$`,
  'i',
);

/**
 * The keys an entry answers to, for the store's alias table: its id, short names, and title, the title without its version, the title without the acronym in it, and that acronym.
 *
 * A key that several entries share is expected: the resolver sorts them by standing and by series.
 */
export function aliasKeys(
  entry: Pick<CatalogEntry, 'id' | 'aliases' | 'body' | 'series' | 'title' | 'version'>,
): string[] {
  const keys = new Set<string>();
  const version = entry.version === undefined ? undefined : nameKey(entry.version);
  const add = (name: string, isTitle = false) => {
    const key = nameKey(name);
    if (!/[\p{L}\p{N}]/u.test(key)) return;
    keys.add(key);
    // `RFC 9110` must not add `rfc`, nor a title lose a number that isn't a version.
    if (entry.series !== undefined) {
      if (version !== undefined && key.endsWith(` ${version}`)) {
        keys.add(key.slice(0, -version.length - 1));
      }
    } else if (isTitle && /(?:version |level |v|\/)\d+(?:\.\d+)*$/i.test(name.trim())) {
      keys.add(key.replace(/ \d+(?:\.\d+)*$/, ''));
    }
  };

  add(entry.id);
  // OpenID writes `1_0` in its file names.
  add(entry.id.replace(/(?<=\d)_(?=\d)/g, '.'));
  // The short name is what people say: `Fullscreen` of the Fullscreen API Standard.
  if (entry.body === 'whatwg') add(entry.id.replace(/^whatwg-/, ''));
  if (entry.body === 'w3c') add(entry.id.replace(/^w3c-/, ''));
  for (const alias of entry.aliases) add(alias);
  add(entry.title, true);

  const [, words, before, acronym, number = before ?? ''] = TITLE_ACRONYM.exec(entry.title) ?? [];
  if (words !== undefined && acronym !== undefined) {
    add(`${words}${number}`, true);
    const initials = words
      .toLowerCase()
      .split(' ')
      .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
      .filter((word) => word !== '' && !SMALL_WORDS.has(word));
    if (standsFor(acronym.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), initials)) {
      add(`${acronym}${number}`, true);
    }
  }
  return [...keys];
}
