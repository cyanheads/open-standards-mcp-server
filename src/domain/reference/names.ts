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
const w3c = (shortName: string): NameTarget[] => [
  { kind: 'id', body: 'w3c', id: w3cId(shortName) },
];
const w3cSeries = (series: string): NameTarget[] => [{ kind: 'series', body: 'w3c', series }];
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
  [['OAuth Bearer Tokens'], rfc(6750)],
  [['OAuth 2.0 Security BCP', 'OAuth Security BCP'], rfc(9700)],
  [['PKCE'], rfc(7636)],
  [['JSON'], rfc(8259)],
  [['JSON Pointer'], rfc(6901)],
  [['JSON Patch'], rfc(6902)],
  [['GeoJSON'], rfc(7946)],
  [['CDDL'], rfc(8610)],
  [['COSE'], rfc(9052)],
  [['JOSE'], rfc(7515, 7516, 7517, 7518)],
  [['URI', 'URI Syntax'], rfc(3986)],
  [['URN'], rfc(8141)],
  [['IRI'], rfc(3987)],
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
  [['IPv4'], rfc(791)],
  [['IPv6'], rfc(8200)],
  [['ICMP'], rfc(792)],
  [['ICMPv6'], rfc(4443)],
  [['ARP'], rfc(826)],
  [['DNS'], rfc(1034, 1035)],
  [['DNSSEC'], rfc(9364)],
  [['DANE'], rfc(6698)],
  [['DoH', 'DNS over HTTPS'], rfc(8484)],
  [['DoT', 'DNS over TLS'], rfc(7858)],
  [['BGP'], rfc(4271)],
  [['NTP'], rfc(5905)],
  [['SMTP'], rfc(5321)],
  [['IMAP'], rfc(9051)],
  [['POP3'], rfc(1939)],
  [['FTP'], rfc(959)],
  [['SSH'], rfc(4251, 4252, 4253, 4254)],
  [['SIP'], rfc(3261)],
  [['SDP'], rfc(8866)],
  [['RTP'], rfc(3550)],
  [['ICE'], rfc(8445)],
  [['TURN'], rfc(8656)],
  [['WebDAV'], rfc(4918)],
  [['CalDAV'], rfc(4791)],
  [['CardDAV'], rfc(6352)],
  [['iCalendar'], rfc(5545)],
  [['vCard'], rfc(6350)],
  [['SCIM'], rfc(7643, 7644)],
  [['Problem Details'], rfc(9457)],
  [['HTTP'], rfc(9110, 9111, 9112, 9113, 9114)],
  [['HPACK'], rfc(7541)],
  [['QPACK'], rfc(9204)],
  [['HTTP Cookies', 'Cookies'], rfc(6265)],
  [['Basic Authentication', 'HTTP Basic Authentication'], rfc(7617)],
  [['robots.txt'], rfc(9309)],
  [['security.txt'], rfc(9116)],
  [['X.509', 'X509'], rfc(5280)],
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
  [['PKCS #1'], rfc(8017)],
  [['PKCS #7'], rfc(2315)],
  [['PKCS #8'], rfc(5208)],
  [['PKCS #10'], rfc(2986)],
  // Up to 3.0 it is in several documents, and the first two are one from 3.1 on.
  [['PKCS #11'], oasis('PKCS11-SPEC', 'PKCS11-BASE', 'PKCS11-CURR')],
  [['PKCS #12'], rfc(7292)],
  [['S/MIME'], rfc(8551)],
  [['DKIM'], rfc(6376)],
  [['SPF'], rfc(7208)],
  [['MTA-STS'], rfc(8461)],
  // Each version of TLS and DTLS has its number in its title only after the word "Protocol".
  [['TLS', 'TLS 1.3'], rfc(8446)],
  [['TLS 1.2'], rfc(5246)],
  [['TLS 1.1'], rfc(4346)],
  [['TLS 1.0'], rfc(2246)],
  [['SSL', 'SSL 3.0', 'SSL 3'], rfc(6101)],
  [['DTLS', 'DTLS 1.3'], rfc(9147)],
  [['XML', 'XML 1.0'], w3c('xml')],
  [['XML 1.1'], w3c('xml11')],
  [['XML Namespaces', 'Namespaces in XML'], w3c('xml-names')],
  [['XML Schema', 'XSD'], w3cSeries('xmlschema')],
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
  [['DID Core'], w3c('did-1.0')],
  [['WebAuthn'], w3cSeries('webauthn')],
  [['ARIA', 'WAI-ARIA'], w3cSeries('wai-aria')],
  // W3C's document of this name is retired, and says that Fetch carries it on.
  [['CORS'], whatwg('fetch')],
  [['AES'], nist('FIPS197')],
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
  [['MCP Auth'], [{ kind: 'group', id: 'MCP-AUTH' }]],
];

/** The targets of each hand-written name, by `nameKey()`. The resolver asks this before the catalog, so the store's alias table doesn't hold them. */
export const HAND_NAMES: ReadonlyMap<string, readonly NameTarget[]> = new Map(
  NAMES.flatMap(([names, targets]) => names.map((name) => [nameKey(name), targets] as const)),
);

/** First words that stand for longer ones in every title of a family, by their keys: `OIDC RP-Initiated Logout`, `ODF 1.3`. */
export const SHORT_FOR: ReadonlyMap<string, string> = new Map([
  ['oidc', 'openid connect'],
  ['odf', 'opendocument'],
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
