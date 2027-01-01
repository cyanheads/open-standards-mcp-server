/**
 * @fileoverview How each publisher states requirements: what its documents cite for the meaning of the keywords, and whether lowercase ones count.
 * @module src/domain/keyword-usage
 */

import type { BodyId } from './model.js';

export interface KeywordUsage {
  /** What its documents cite for the meaning of MUST, SHALL, SHOULD, and MAY. */
  convention: string;
  /** Whether a lowercase keyword states a requirement. `varies`: it depends on the document. */
  lowercaseCounts: 'yes' | 'no' | 'varies';
  /** What to know when reading its requirements. */
  note: string;
}

/** For a caller to read. What one document says goes before it: `ParsedDocument.convention`. */
export const KEYWORD_USAGE: Readonly<Record<BodyId, KeywordUsage>> = {
  ietf: {
    convention: 'BCP 14 (RFC 2119 and RFC 8174)',
    lowercaseCounts: 'varies',
    note: 'BCP 14 gives a meaning to the words in capitals only. Some older RFCs define the words themselves, and others, such as RFC 791, define none, so that lowercase counts in them.',
  },
  w3c: {
    convention: 'RFC 2119 or BCP 14, in each specification',
    lowercaseCounts: 'varies',
    note: 'CSS modules say that their keywords do not appear in capitals, so lowercase counts there. WCAG states its rules as success criteria, without keywords.',
  },
  whatwg: {
    convention: 'The Infra Standard, which cites RFC 2119',
    lowercaseCounts: 'yes',
    note: 'Most rules are steps of algorithms, which carry no keyword.',
  },
  ecma: {
    convention: 'None declared',
    lowercaseCounts: 'yes',
    note: 'Most rules are steps of algorithms, which carry no keyword.',
  },
  openid: {
    convention: 'RFC 2119, or the ISO/IEC Directives in newer FAPI specifications',
    lowercaseCounts: 'varies',
    note: 'FAPI 2.0 writes shall, should, may, and can in lowercase and gives them a meaning.',
  },
  openapi: {
    convention: 'BCP 14 (RFC 2119 and RFC 8174)',
    lowercaseCounts: 'no',
    note: 'Many requirements stand in the tables of fields.',
  },
  'json-schema': {
    convention: 'RFC 2119',
    lowercaseCounts: 'no',
    note: 'A keyword there is also a property of a schema: its "required" is a name and states no requirement.',
  },
  graphql: {
    convention: 'RFC 2119',
    lowercaseCounts: 'yes',
    note: 'The specification says that the words keep their meaning in lowercase. Its algorithms are requirements too, and their steps carry no keyword.',
  },
  nist: {
    convention: 'Each publication defines its own words, or none',
    lowercaseCounts: 'varies',
    note: 'FIPS and the publications on cryptography use shall in lowercase, and SP 800-63-4 counts capitals only. SP 800-53 states controls, which are requirements without a keyword.',
  },
  oasis: {
    convention: 'RFC 2119 or BCP 14, in each document',
    lowercaseCounts: 'no',
    note: 'MQTT numbers its requirements, as in MQTT-3.1.0-2.',
  },
  mcp: {
    convention: 'BCP 14 (RFC 2119 and RFC 8174)',
    lowercaseCounts: 'varies',
    note: 'The specification counts capitals only. Extensions and proposals declare nothing, so lowercase counts in them.',
  },
  cloudevents: {
    convention: 'RFC 2119',
    lowercaseCounts: 'varies',
    note: 'The specifications count capitals only. The primer and the adapters declare nothing, so lowercase counts in them.',
  },
  oci: {
    convention: 'RFC 2119',
    lowercaseCounts: 'no',
    note: 'The Image, Runtime, and Distribution specifications each state it once for all their pages.',
  },
  commonmark: {
    convention: 'None declared',
    lowercaseCounts: 'yes',
    note: 'Its rules are definitions and numbered examples. Its must and may are plain words, given no special meaning.',
  },
  opentelemetry: {
    convention: 'BCP 14 (RFC 2119 and RFC 8174)',
    lowercaseCounts: 'no',
    note: 'The server applies the uppercase BCP 14 convention from the specification root (OTEL) to the core documents, OTLP and Semantic Conventions. Read attribute requirement levels in the table cells with standards_get_sections.',
  },
};
