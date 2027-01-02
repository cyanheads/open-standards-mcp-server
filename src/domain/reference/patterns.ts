/**
 * @fileoverview The printed identifiers of every publisher, as an ordered table of anchored patterns, and `matchIdentifier()`, which reads a text against it.
 * @module src/domain/reference/patterns
 */

import type { BodyId, ReferenceTarget } from '../model.js';
import { isoDate, versionName } from './versions.js';

/** One way of writing an identifier. */
export interface ReferencePattern {
  /** Absent for a publisher the server doesn't carry. */
  body?: BodyId;
  /** Undefined when the text has the right form and can't be an identifier: `ES256` is an algorithm. */
  build(match: RegExpExecArray): ReferenceTarget | undefined;
  /** References that match, each a form worth showing to a caller. */
  examples: readonly string[];
  /** What the identifier names, for a list of accepted forms. */
  form: string;
  /** Anchored at both ends, and without regard to case. */
  pattern: RegExp;
}

function inSeries(body: BodyId, series: string, printed?: string): ReferenceTarget | undefined {
  if (printed === undefined) return { kind: 'series', body, series };
  const version = versionName(body, series, printed);
  return version === undefined ? undefined : { kind: 'series', body, series, version };
}

/** Internet-Draft names hold letters, digits, hyphens, and now and then `.`, `_`, or `+`. The two digits at the end can be part of the name: the resolver tries the whole first. */
const DRAFT_NAME = '([a-z0-9][a-z0-9.+_-]*?)(?:-(\\d{2}))?(?:\\.(?:txt|html|xml|pdf))?';

const draft = ([, name = '', revision]: RegExpExecArray): ReferenceTarget => ({
  kind: 'id',
  body: 'ietf',
  id: `draft-${name.toLowerCase()}`,
  ...(revision !== undefined && { version: revision }),
});

const VERSION = '(\\d+(?:\\.\\d+){0,2})';

/** A framework of NIST's that the catalog has in one version. Another one is asked for by its number, so that it is missed and not read as a section. */
const framework = (id: string, only: string, printed?: string): ReferenceTarget => ({
  kind: 'id',
  body: 'nist',
  id: `${id}${only}`,
  ...(printed !== undefined && !only.startsWith(printed) && { version: printed }),
});

/** What a draft of a NIST publication is called: initial, final, or numbered, and public, preliminary, or working. */
const NIST_STAGE = '(ipd|iprd|iwd|fpd|\\dpr?d)';

/** "Rev. 1a" is how NIST prints the update of SP 800-22 Rev. 1, and an update has the id of what it updates. */
const SP_PATTERN = new RegExp(
  `^(nist[ .-]?)?(?:(sp|special pub(?:lication|\\.)?(?: \\(sp\\))?)[ .-]?)?(\\d{3,4}-\\d{1,3})((?:[a-df-h]|e(?!\\d))(?![a-qtuw-z]|s(?!up)))?(?:,? ?(?:part|pt\\.?) ?(\\d))?(?:,? ?(?:volume |vol\\.? ?|v(?=\\d))(\\d))?(?:,? ?\\(?(?:revision|rev\\.?|r) ?(\\d{1,2}(?:\\.\\d{1,2}){0,2})a?\\)?|-(\\d)|,? ?(?:version|ver\\.?) ?(\\d)|((?:,? |-)(?:addendum|add|supplement|sup1?)|sup1?)|((?:,? |-)?e2|(?:,? |-)(?:\\(e2\\)|\\(?(?:second|2nd)[ -]edition\\)?)))?(?:[ -]?\\(?(?:includes )?(?:update|upd\\.?) ?\\d\\)?)?(?:[ -]\\(?${NIST_STAGE}\\)?)?$`,
  'i',
);

function specialPublication(match: RegExpExecArray): ReferenceTarget | undefined {
  const [
    ,
    ,
    series,
    number = '',
    letter = '',
    part,
    volume,
    revision,
    dashed,
    edition,
    supplement,
    secondEdition,
    stage,
  ] = match;
  if (series === undefined && !number.startsWith('800-')) return undefined;
  const name = `SP${number}${letter.toUpperCase()}${part ? `pt${part}` : ''}${volume ? `v${volume}` : ''}`;
  const stageSuffix = stage === undefined ? '' : `-${stage.toLowerCase()}`;
  if (supplement !== undefined) {
    return { kind: 'id', body: 'nist', id: `${name}-sup${stageSuffix}` };
  }
  if (secondEdition !== undefined) {
    return { kind: 'id', body: 'nist', id: `${name}-e2${stageSuffix}` };
  }
  if (stage !== undefined) {
    const suffix = revision
      ? `r${revision}`
      : dashed
        ? `-${dashed}`
        : edition
          ? `ver${edition}`
          : '';
    return { kind: 'id', body: 'nist', id: `${name}${suffix}${stageSuffix}` };
  }
  const version = revision ?? dashed ?? edition;
  // NIST published SP 800-63-3 volumes A, B, and C without a revision suffix (`SP800-63A`, `SP800-63B`, `SP800-63C`).
  if (version === '3' && /^SP800-63[ABC]$/.test(name)) {
    return { kind: 'id', body: 'nist', id: name };
  }
  return inSeries('nist', name, version);
}

/** The labels SAML's own documents cite one another by, and the names people write. */
const SAML_PARTS: ReadonlyMap<string, string> = new Map([
  ['core', 'CORE'],
  ['bindings', 'BINDINGS'],
  ['bind', 'BINDINGS'],
  ['profiles', 'PROFILES'],
  ['prof', 'PROFILES'],
  ['metadata', 'METADATA'],
  ['meta', 'METADATA'],
  ['authn-context', 'AUTHN-CONTEXT'],
  ['authentication context', 'AUTHN-CONTEXT'],
  ['authncxt', 'AUTHN-CONTEXT'],
  ['authnctx', 'AUTHN-CONTEXT'],
  ['ac', 'AUTHN-CONTEXT'],
  ['conformance', 'CONFORMANCE'],
  ['conform', 'CONFORMANCE'],
  ['sec-consider', 'SEC-CONSIDER'],
  ['security considerations', 'SEC-CONSIDER'],
  ['sec', 'SEC-CONSIDER'],
  ['glossary', 'GLOSSARY'],
  ['gloss', 'GLOSSARY'],
]);
const SAML_PART = `(${[...SAML_PARTS.keys()].sort((a, b) => b.length - a.length).join('|')})`;

const JSON_SCHEMA_PART = '(core|validation|hyper-?schema)';

function jsonSchema([, before, release, after]: RegExpExecArray): ReferenceTarget | undefined {
  const part = (before ?? after)?.toUpperCase().replace('-', '');
  if (part !== undefined) return inSeries('json-schema', `JSONSCHEMA-${part}`, release);
  if (release === undefined) return { kind: 'group', id: 'JSONSCHEMA' };
  return {
    kind: 'group',
    id: `JSONSCHEMA-${versionName('json-schema', 'JSONSCHEMA', release)}`,
  };
}

/** Tried in order. The first that matches and builds a target wins. */
export const REFERENCE_PATTERNS: readonly ReferencePattern[] = [
  {
    body: 'ietf',
    form: 'RFC erratum by number',
    pattern: /^(?:(?:(?:rfc )?errat(?:a|um) id|rfc errat(?:a|um)|eid|err):? ?(\d+)|\[err(\d+)\])$/i,
    build: ([, id, bracket]) => ({
      kind: 'erratum',
      id: (id ?? bracket ?? '').replace(/^0+(?=\d)/, ''),
    }),
    examples: ['Errata ID 7138', 'RFC Erratum 7138', 'EID 7138', '[Err7138]'],
  },
  {
    body: 'ietf',
    form: 'RFC by number',
    pattern:
      /^(?:ietf )?(?:rfcs?|request for comments)[ -]?(?:no\. ?|#)?0*(\d{1,5})(?:\.(?:txt|html|pdf|xml))?$/i,
    build: ([, number]) => ({ kind: 'id', body: 'ietf', id: `RFC${number}` }),
    examples: ['RFC 9110', 'rfc9110', 'RFC-9110', 'IETF RFC 9110', 'RFC 0768'],
  },
  {
    body: 'ietf',
    form: 'BCP, STD, or FYI number, which can stand for several RFCs',
    pattern: /^(?:ietf )?(bcp|std|fyi)[ -]?0*(\d{1,3})$/i,
    build: ([, set = '', number]) => ({ kind: 'group', id: `${set.toUpperCase()}${number}` }),
    examples: ['BCP 14', 'STD 97', 'FYI 36'],
  },
  {
    body: 'ietf',
    form: 'Internet-Draft by name, with or without its revision',
    pattern: new RegExp(`^draft-${DRAFT_NAME}$`, 'i'),
    build: draft,
    examples: [
      'draft-ietf-httpapi-idempotency-key-header',
      'draft-ietf-httpapi-idempotency-key-header-07',
    ],
  },
  {
    body: 'ietf',
    form: 'Internet-Draft as bibliographies label it',
    pattern: new RegExp(`^i-d[.: ](?:draft-)?${DRAFT_NAME}$`, 'i'),
    build: draft,
    examples: ['I-D.ietf-oauth-v2-1'],
  },
  {
    body: 'ietf',
    form: 'RFC, BCP, STD, or FYI as an IETF URN (RFC 2648)',
    pattern: /^urn:ietf:(rfc|bcp|std|fyi):0*(\d{1,5})$/i,
    build: ([, kind = '', number = '']) => {
      const upper = kind.toUpperCase();
      if (upper === 'RFC') return { kind: 'id', body: 'ietf', id: `RFC${number}` };
      return number.length <= 3 ? { kind: 'group', id: `${upper}${number}` } : undefined;
    },
    examples: ['urn:ietf:rfc:9110', 'urn:ietf:bcp:14', 'urn:ietf:std:97', 'urn:ietf:fyi:36'],
  },
  {
    body: 'ietf',
    form: 'Internet-Draft as an IETF URN (RFC 2648)',
    pattern: /^urn:ietf:id:([a-z0-9][a-z0-9.+_-]*?)(?:-(\d{2}))?$/i,
    build: ([, name = '', revision]) =>
      name.toLowerCase().startsWith('draft-')
        ? undefined
        : {
            kind: 'id',
            body: 'ietf',
            id: `draft-${name.toLowerCase()}`,
            ...(revision !== undefined && { version: revision }),
          },
    examples: ['urn:ietf:id:ietf-httpapi-idempotency-key-header-07'],
  },
  {
    body: 'w3c',
    form: 'WCAG by version, with or without a conformance level',
    pattern: /^(?:w3c )?wcag(?: ?(?:version |v)?(\d)\.?(\d)(?: (?:level )?a{1,3})?)?$/i,
    build: ([, major, minor]) =>
      inSeries('w3c', 'wcag', major === undefined ? undefined : `${major}.${minor}`),
    examples: ['WCAG 2.2', 'WCAG22', 'W3C WCAG 2.1', 'WCAG 2.1 AA'],
  },
  {
    body: 'w3c',
    form: 'W3C document as RFCs label it',
    pattern: /^w3c\.([a-z]+-.+-(\d{4})(\d\d)(\d\d))$/i,
    // The same as its dated address, `https://www.w3.org/TR/2008/REC-xml-20081126/`.
    build: ([, name = '', year, month, day]) => {
      const version = isoDate(`${year}-${month}-${day}`);
      return version === undefined
        ? undefined
        : { kind: 'url', url: `w3.org/tr/${year}/${name.toLowerCase()}`, version };
    },
    examples: ['W3C.REC-xml-20081126'],
  },
  {
    body: 'nist',
    form: 'SP 800-27 Revision A',
    pattern:
      /^(?:nist[ .-]?)?(?:(?:sp|special pub(?:lication|\.)?(?: \(sp\))?)[ .-]?)?800-27(?:r|,? ?(?:revision|rev\.?|r) ?a)$/i,
    build: () => ({ kind: 'id', body: 'nist', id: 'SP800-27R' }),
    examples: ['SP 800-27 Rev A'],
  },
  {
    body: 'nist',
    form: 'Special Publication, with its part, volume, or revision',
    pattern: SP_PATTERN,
    build: specialPublication,
    examples: [
      'SP 800-53',
      'NIST SP 800-53 Rev. 5',
      '800-53r5',
      'SP 800-63B-4',
      'SP 800-57 Part 1 Rev. 5',
      'SP 800-160 Vol. 2',
      'SP 800-45 Version 2',
      'SP 800-22 Rev. 1a',
      'NIST.SP.800-207',
      'SP 800-57',
    ],
  },
  {
    body: 'nist',
    form: 'FIPS by number',
    pattern: new RegExp(
      `^(?:nist[ .-]?)?fips(?: pubs?(?:lication|\\.)?)?[ .-]?(\\d{1,3})(?:-(\\d{1,2}))?(?:[ -]?\\(?(?:update|upd\\.?) ?\\d\\)?)?(?:[ -]\\(?${NIST_STAGE}\\)?)?$`,
      'i',
    ),
    build: ([, number, revision, stage]) =>
      stage === undefined
        ? inSeries('nist', `FIPS${number}`, revision)
        : {
            kind: 'id',
            body: 'nist',
            id: `FIPS${number}${revision ? `-${revision}` : ''}-${stage.toLowerCase()}`,
          },
    examples: ['FIPS 186-5', 'FIPS PUB 186-5', 'FIPS 197'],
  },
  {
    body: 'nist',
    form: 'Cybersecurity Framework',
    pattern:
      /^(?:nist[ .]?)?(?:csf|cybersecurity framework(?: \(csf\))?|cswp[ .]?29)(?: ?(?:version |v)?(\d(?:\.\d)?))?$/i,
    build: ([, version]) => framework('CSF', '2.0', version),
    examples: ['NIST CSF 2.0'],
  },
  {
    body: 'nist',
    form: 'AI Risk Management Framework',
    pattern:
      /^(?:nist[ .]?)?(?:ai rmf|ai risk management framework(?: \(ai rmf\))?|ai[ .]?100-1)(?: ?(?:version |v)?(\d(?:\.\d)?))?$/i,
    build: ([, version]) => framework('AIRMF', '1.0', version),
    examples: ['NIST AI RMF 1.0'],
  },
  {
    body: 'ecma',
    form: 'ECMA-262, ECMA-402, or ECMA-426, by year or edition',
    pattern:
      /^ecma[ -]?(262|402|426)(?:[ ,:(-]+(?:edition |ed\. ?)?(\d{1,4}(?:\.\d)?(?:st|nd|rd|th)?(?: ed(?:ition|\.)?)?|draft)\)?)?$/i,
    build: ([, number, edition]) => inSeries('ecma', `ECMA${number}`, edition),
    examples: ['ECMA-262', 'ECMA-262 17th edition', 'ECMA-402', 'ECMA-426'],
  },
  {
    body: 'ecma',
    form: 'ECMAScript by year or edition',
    pattern: /^(?:ecmascript|es)[ -]?(\d{1,4}(?:\.\d)?)(?: language)?$/i,
    build: ([, edition]) => inSeries('ecma', 'ECMA262', edition),
    examples: ['ECMAScript 2026', 'ES2026', 'ES6'],
  },
  {
    body: 'ecma',
    form: 'ECMAScript',
    pattern: /^(?:ecmascript|javascript)(?: language)?$/i,
    build: () => inSeries('ecma', 'ECMA262'),
    examples: ['ECMAScript'],
  },
  {
    body: 'ecma',
    form: 'ECMA-402 by its title',
    pattern: /^ecmascript internationali[sz]ation api$/i,
    build: () => inSeries('ecma', 'ECMA402'),
    examples: ['ECMAScript Internationalization API'],
  },
  {
    body: 'openapi',
    form: 'OpenAPI by version. Two numbers mean the newest patch',
    pattern: new RegExp(`^(?:oas|open ?api)(?: ?v?${VERSION})?$`, 'i'),
    build: ([, version]) => inSeries('openapi', 'OPENAPI', version),
    examples: ['OpenAPI 3.1', 'OAS 3.1.1', 'OpenAPI'],
  },
  {
    body: 'openapi',
    form: 'OpenAPI 2.0 by its first name',
    pattern: /^swagger ?2(?:\.0)?$/i,
    build: () => inSeries('openapi', 'OPENAPI', '2.0'),
    examples: ['Swagger 2.0'],
  },
  {
    body: 'openapi',
    form: 'Arazzo or Overlay by version',
    pattern: new RegExp(`^(?:open ?api )?(arazzo|overlay)(?: ?v?${VERSION})?$`, 'i'),
    build: ([, name = '', version]) => inSeries('openapi', name.toUpperCase(), version),
    examples: ['Arazzo 1.0.1', 'OpenAPI Overlay 1.0.0'],
  },
  {
    body: 'json-schema',
    form: 'JSON Schema by release, whole or one of its documents',
    pattern: new RegExp(
      `^json[ -]?schema(?:[ -]${JSON_SCHEMA_PART})?(?:[ -]((?:draft[ -]?)?(?:20\\d\\d-\\d\\d|0?\\d)))?(?:[ -]${JSON_SCHEMA_PART})?$`,
      'i',
    ),
    build: jsonSchema,
    examples: [
      'JSON Schema 2020-12',
      'JSON Schema Core 2020-12',
      'JSON Schema Validation 2020-12',
      'JSON Schema draft-07',
    ],
  },
  {
    body: 'graphql',
    form: 'GraphQL by release',
    pattern: /^graphql(?: ([a-z]{3,9}\.? ?20\d\d|20\d\d(?:-\d\d)?|draft))?$/i,
    build: ([, release]) =>
      release === undefined || release.toLowerCase() === 'draft' || isoDate(release) !== undefined
        ? inSeries('graphql', 'GRAPHQL', release)
        : undefined,
    examples: ['GraphQL', 'GraphQL September 2026', 'GraphQL 2026-09'],
  },
  {
    body: 'oasis',
    form: 'MQTT by version',
    pattern: new RegExp(`^(?:oasis )?mqtt(?:[ -]?v?${VERSION})?$`, 'i'),
    build: ([, version]) => inSeries('oasis', 'MQTT', version),
    examples: ['MQTT 5.0', 'MQTT v5', 'MQTT 3.1.1'],
  },
  {
    body: 'oasis',
    form: 'SAML 2.0, whole or one of its documents',
    pattern: new RegExp(
      `^(?:oasis )?saml(?:[ -]?${SAML_PART})?(?:[ -]?v?(\\d(?:\\.\\d)?))?(?:[ -]${SAML_PART})?(?:-os)?$`,
      'i',
    ),
    build: ([, before, version = '2.0', after]) => {
      const release = version.includes('.') ? version : `${version}.0`;
      const part = SAML_PARTS.get((before ?? after ?? '').toLowerCase());
      return part === undefined
        ? { kind: 'group', id: `SAML-${release}` }
        : inSeries('oasis', `SAML-${part}`, release);
    },
    examples: ['SAML 2.0', 'SAML Core 2.0', 'SAMLCore', 'saml-core-2.0-os'],
  },
  {
    body: 'mcp',
    form: 'Model Context Protocol by version',
    pattern: /^(?:mcp|model context protocol)(?: \(mcp\))?(?: (20\d\d-\d\d-\d\d|draft)| latest)?$/i,
    build: ([, version]) => inSeries('mcp', 'MCP', version),
    examples: ['MCP', 'MCP 2025-11-25', 'MCP draft'],
  },
  {
    body: 'mcp',
    form: 'MCP proposal by number',
    pattern: /^(?:mcp )?sep[ -]?0*(\d{1,5})$/i,
    build: ([, number]) => ({ kind: 'id', body: 'mcp', id: `SEP-${number}` }),
    examples: ['SEP-2663'],
  },
  {
    body: 'cloudevents',
    form: 'CloudEvents by version',
    pattern: new RegExp(`^(?:cncf )?cloud ?events(?: ?v?${VERSION}| (draft))?$`, 'i'),
    build: ([, version, isDraft]) => inSeries('cloudevents', 'CLOUDEVENTS', version ?? isDraft),
    examples: ['CloudEvents 1.0.2', 'CloudEvents'],
  },
  {
    body: 'oci',
    form: 'OCI specification by version. Two numbers mean the newest patch',
    pattern: new RegExp(
      `^(?:(?:(?:oci|open container initiative)[ -]|opencontainers/)(image|distribution|runtime)(?:[ -]format)?(?:[ -]spec)?|(image|distribution|runtime)-spec)(?: ?v?${VERSION}| (draft))?$`,
      'i',
    ),
    // `image-spec` is the name of a repository. "Image" alone is no name.
    build: ([, name, repository, version, isDraft]) =>
      inSeries('oci', `OCI-${(name ?? repository ?? '').toUpperCase()}`, version ?? isDraft),
    examples: ['OCI image spec', 'OCI Distribution Spec v1.1', 'runtime-spec 1.3.0'],
  },
  {
    body: 'oci',
    form: 'All three OCI specifications',
    pattern: /^oci$/i,
    build: () => ({ kind: 'group', id: 'OCI' }),
    examples: ['OCI'],
  },
  {
    body: 'commonmark',
    form: 'CommonMark by version',
    pattern: new RegExp(`^common ?mark(?: ?v?${VERSION})?$`, 'i'),
    build: ([, version]) => inSeries('commonmark', 'COMMONMARK', version),
    examples: ['CommonMark 0.31.2', 'CommonMark'],
  },
  {
    body: 'opentelemetry',
    form: 'OpenTelemetry Protocol (OTLP), with or without a version',
    pattern: /^(?:otlp|opentelemetry protocol(?: \(otlp\))?)(?: ?v?(\d+(?:\.\d+)+))?$/i,
    build: ([, version]) => ({
      kind: 'id',
      body: 'opentelemetry',
      id: 'OTLP',
      ...(version !== undefined && { version }),
    }),
    examples: ['OTLP', 'OTLP 1.11.1'],
  },
  {
    body: 'opentelemetry',
    form: 'OpenTelemetry Semantic Conventions by name, with or without a version',
    pattern:
      /^(?:(?:otel|opentelemetry) )?(http semantic conventions|semantic conventions for http|semantic conventions|semconv)(?: v?(\d+(?:\.\d+)+))?$/i,
    build: ([, name = '', version]) => ({
      kind: 'id',
      body: 'opentelemetry',
      id: name.toLowerCase().includes('http') ? 'SEMCONV-HTTP' : 'SEMCONV',
      ...(version !== undefined && { version }),
    }),
    examples: ['OpenTelemetry Semantic Conventions', 'HTTP semantic conventions'],
  },
  {
    body: 'opentelemetry',
    form: 'OpenTelemetry specification document by id, with or without a version',
    pattern: /^((?:otel|semconv)(?:-[a-z0-9]+(?:[._-][a-z0-9]+)*)?)(?: v?(\d+(?:\.\d+)+))?$/i,
    build: ([, id = '', version]) => ({
      kind: 'id',
      body: 'opentelemetry',
      id: id.replaceAll('_', '-').toUpperCase(),
      ...(version !== undefined && { version }),
    }),
    examples: ['OTEL', 'OTEL-TRACE-SDK', 'OTEL-TRACE-SDK 1.63.0', 'SEMCONV-HTTP-HTTP-SPANS'],
  },
  {
    form: 'NIST series this server does not carry',
    pattern: /^nist[ .]?(ir|cswp|ai|tn|hb|gcr|nca?star)[ .-]?\d[\w.-]*(?: (?:rev\.? ?)?\d)?$/i,
    build: ([, series = '']) => ({ kind: 'uncovered', body: `NIST ${series.toUpperCase()}` }),
    examples: ['NIST IR 8259'],
  },
  {
    form: 'Publishers this server does not carry',
    // A digit has to follow, because RFC titles start with these names too.
    pattern:
      /^(iso(?:\/(?:iec\/ieee|iec|ieee|sae|astm|cie))?|iec(?:\/ieee)?|ieee|etsi|itu(?:-[tr])?|ansi(?:\/[a-z]{2,8})?|3gpp|gsma|ogc|unicode|(?:bs en|din|en)(?= )|pci(?:[ -]dss)?|fido2?|ctap2?)[ -]?(?:std\.? |standard |recommendation |rec\.? |release |(?:ts|tr|en|es|eg|pas) ?)?[a-z]{0,2}\.?\d[\w.:/-]*(?: \(?v?\d[\d.:/-]*\)?){0,2}$/i,
    build: ([, name = '']) => ({ kind: 'uncovered', body: publisherName(name) }),
    examples: ['ISO/IEC 27001:2022', 'IEEE 802.11', 'ETSI EN 301 549', 'ITU-T X.680'],
  },
  {
    form: 'Standards this server does not carry, without a number',
    pattern: /^(pci dss|fido2?|ctap2?|iso|ieee|etsi|itu-t|3gpp)$/i,
    build: ([, name = '']) => ({ kind: 'uncovered', body: publisherName(name) }),
    examples: ['PCI DSS', 'FIDO2'],
  },
];

function publisherName(printed: string): string {
  const name = printed.toUpperCase();
  if (name.startsWith('CTAP') || name.startsWith('FIDO')) return 'FIDO';
  return name === 'PCI' ? 'PCI DSS' : name;
}

/** The longest name of an Internet-Draft is 72 characters. */
const MAX_IDENTIFIER_LENGTH = 120;

/** `RFC9110` in `10.17487/RFC9110`, and `NIST.SP.800-53r5` in `10.6028/NIST.SP.800-53r5`. */
const DOI_PREFIX = /^(?:doi[: ] ?)?10\.(?:17487|6028)\//i;
const NIST_DOI_PREFIX = /^(?:doi[: ] ?)?10\.6028\//i;

/** A NIST DOI, PDF file name, or legacy publication address without a revision names the first edition, not whichever revision is newest. */
export function nistFirstEdition(target: ReferenceTarget | undefined): ReferenceTarget | undefined {
  return target?.kind === 'series' && target.body === 'nist' && target.version === undefined
    ? { kind: 'id', body: 'nist', id: target.series }
    : target;
}

function match(text: string): ReferenceTarget | undefined {
  for (const { pattern, build } of REFERENCE_PATTERNS) {
    const found = pattern.exec(text);
    const target = found && build(found);
    if (target) return target;
  }
  return undefined;
}

/**
 * The target of a text that is one identifier and nothing else. The text comes from `normaliseText()`.
 *
 * What only says that it is a specification is dropped before a second try: `the`, `specification`, `spec`, `standard`, and `version` or `v` before a number.
 */
export function matchIdentifier(text: string): ReferenceTarget | undefined {
  if (text.length > MAX_IDENTIFIER_LENGTH) return undefined;
  const isNistDoi = NIST_DOI_PREFIX.test(text);
  const bare = text.replace(DOI_PREFIX, '');
  const plain = bare
    .replace(/[®™]/g, '')
    .replace(/^the /i, '')
    .replace(/[ -](?:specifications?|spec|standard)(?![\w-])/gi, '')
    .replace(/(?<![a-z\d])(?:version|ver\.|v\.?) ?(?=\d)/gi, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  const target = match(bare) ?? (plain === bare ? undefined : match(plain));
  return isNistDoi ? nistFirstEdition(target) : target;
}
