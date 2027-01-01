/**
 * @fileoverview The ways to write a citation that are worth showing to a caller, each with an example and what it names.
 * @module src/domain/reference/citation-examples
 */

import type { BodyId, Locator, ReferenceTarget } from '../model.js';
import { parseReference } from './parse.js';
import { REFERENCE_PATTERNS } from './patterns.js';

export interface CitationExample {
  body: BodyId;
  example: string;
  /** What this way of writing a citation names. */
  form: string;
  /** What the example names: an id, a series, a group, or an address, then the version and the place when it gives them. */
  resolvesTo: string;
}

/** Forms that aren't identifiers: places, names, addresses, and versions. `id` is what a name or an address leads to, which only the catalog can tell. */
const MORE_EXAMPLES: readonly (Omit<CitationExample, 'resolvesTo'> & { id?: string })[] = [
  { body: 'ietf', form: 'Document and section', example: 'RFC 9110 §15.6.4' },
  { body: 'ietf', form: 'Section, then document', example: 'Section 15.6.4 of RFC 9110' },
  { body: 'ietf', form: 'Title', example: 'HTTP Semantics', id: 'RFC9110' },
  { body: 'ietf', form: 'Common name', example: 'PKCE', id: 'RFC7636' },
  {
    body: 'ietf',
    form: 'RFC erratum address',
    example: 'https://www.rfc-editor.org/errata/eid7138',
  },
  {
    body: 'ietf',
    form: 'Address, with or without a place on the page',
    example: 'https://www.rfc-editor.org/rfc/rfc9110#section-15.6.4',
    id: 'RFC9110',
  },
  { body: 'w3c', form: 'Success criterion', example: 'WCAG 2.2 SC 1.4.11' },
  { body: 'w3c', form: 'Success criterion by itself, of WCAG', example: 'SC 1.4.11' },
  { body: 'w3c', form: 'Title', example: 'CSS Grid Layout Module Level 2', id: 'css-grid-2' },
  { body: 'w3c', form: 'Address', example: 'https://www.w3.org/TR/css-grid-2/', id: 'css-grid-2' },
  {
    body: 'w3c',
    form: 'Address for the newest WCAG 2 Recommendation',
    example: 'https://www.w3.org/TR/WCAG2/',
  },
  { body: 'w3c', form: 'Dated version', example: 'WCAG 2.2 @2023-10-05' },
  { body: 'whatwg', form: 'Name', example: 'Fetch Standard', id: 'whatwg-fetch' },
  {
    body: 'whatwg',
    form: 'Address, with or without a place on the page',
    example: 'https://fetch.spec.whatwg.org/#cors-preflight-fetch',
    id: 'whatwg-fetch',
  },
  {
    body: 'whatwg',
    form: 'Text in force on a day',
    example: 'URL Standard as of 2026-06-01',
    id: 'whatwg-url',
  },
  { body: 'ecma', form: 'Document and anchor', example: 'ECMA-262 #sec-array.from' },
  {
    body: 'openid',
    form: 'Title',
    example: 'OpenID Connect Core 1.0',
    id: 'openid-connect-core-1_0',
  },
  { body: 'openid', form: 'Common name', example: 'OIDC Core', id: 'openid-connect-core' },
  { body: 'nist', form: 'Control', example: 'SP 800-53 AC-2(3)' },
  { body: 'nist', form: 'Control by itself, of SP 800-53', example: 'AC-2(3)' },
  { body: 'oasis', form: 'Numbered requirement of MQTT', example: 'MQTT-3.1.0-2' },
  { body: 'mcp', form: 'Page', example: 'MCP server/tools', id: 'MCP' },
  { body: 'mcp', form: 'Extension', example: 'MCP Tasks', id: 'MCP-TASKS' },
  {
    body: 'opentelemetry',
    form: 'Name',
    example: 'OpenTelemetry Trace SDK',
    id: 'OTEL-TRACE-SDK',
  },
  {
    body: 'opentelemetry',
    form: 'Semantic Conventions address',
    example: 'https://opentelemetry.io/docs/specs/semconv/http/',
    id: 'SEMCONV-HTTP',
  },
  {
    body: 'opentelemetry',
    form: 'Short name',
    example: 'OTel Metrics API',
    id: 'OTEL-METRICS-API',
  },
  {
    body: 'opentelemetry',
    form: 'Address',
    example: 'https://opentelemetry.io/docs/specs/otel/trace/sdk/',
    id: 'OTEL-TRACE-SDK',
  },
];

const PLACES: Readonly<Record<Locator['kind'], string>> = {
  number: 'section',
  anchor: 'anchor',
  page: 'page',
  line: 'line',
  control: 'control',
  criterion: 'success criterion',
  requirement: 'requirement',
  example: 'example',
  text: 'place',
};

function targetName(target: ReferenceTarget): string {
  switch (target.kind) {
    case 'erratum':
      if (target.id === '7138') return 'RFC9110, section 12.5.1';
      throw new Error(`Missing RFC and section for erratum ${target.id}.`);
    case 'id':
    case 'group':
      return target.id;
    case 'series':
      return target.series;
    case 'url':
      return target.url;
    case 'name':
      return target.key;
    case 'uncovered':
      return target.body;
    default:
      return target satisfies never;
  }
}

/** What an example names. `id` stands for a target that only the catalog can tell. */
function resolvesTo(example: string, id?: string): string {
  const citation = parseReference(example);
  if (!citation) throw new Error(`"${example}" is listed as a citation and is not one.`);
  const { locator, page, target } = citation;
  return [
    id ?? targetName(target),
    ...('version' in target && target.version !== undefined ? [`version ${target.version}`] : []),
    ...(page === undefined ? [] : [`page ${page}`]),
    ...(locator ? [`${PLACES[locator.kind]} ${locator.value}`] : []),
  ].join(', ');
}

/** Ways to write a citation, with an example of each. */
export const CITATION_EXAMPLES: readonly CitationExample[] = [
  ...REFERENCE_PATTERNS.flatMap(({ body, examples, form }) =>
    body === undefined
      ? []
      : examples.map((example) => ({ body, form, example, resolvesTo: resolvesTo(example) })),
  ),
  ...MORE_EXAMPLES.map(({ id, ...row }) => ({ ...row, resolvesTo: resolvesTo(row.example, id) })),
];
