/**
 * @fileoverview Which lists a citation is looked up in, so that a call waits for no other, and the mistakes among the adapters' lists that stop the server at its start.
 * @module tests/services/catalog/list-plan.test
 */

import { describe, expect, it } from 'vitest';
import { parseReference } from '../../../src/domain/reference/parse.js';
import { ListPlan } from '../../../src/services/catalog/list-plan.js';
import type { ListSpec, SourceAdapter } from '../../../src/services/sources/source-adapter.js';

const adapter = (...lists: ListSpec[]): SourceAdapter => ({
  lists,
  loadList: () => Promise.reject(new Error('A plan loads nothing.')),
  parserVersion: 1,
});

const spec = (id: string, more: Partial<ListSpec> = {}): ListSpec => ({
  id,
  bodies: ['ietf'],
  refreshHours: 24,
  ...more,
});

const RFC = adapter(
  spec('ietf-rfc', { ids: /^(?:RFC|BCP|STD|FYI)\d+$/i }),
  spec('ietf-errata', { gives: ['errata'], needs: ['ietf-rfc'] }),
  spec('ietf-never-issued', {
    gives: ['never_issued'],
    ids: /^RFC\d+$/i,
    isNamed: false,
    refreshHours: 168,
  }),
);
const DRAFT = adapter(spec('ietf-draft', { ids: /^draft-/i, isNamed: false }));
const W3C = adapter(
  spec('w3c', { bodies: ['w3c'], needs: ['whatwg'] }),
  spec('w3c-superseded', { bodies: ['w3c'], needs: ['w3c'] }),
);
const WHATWG = adapter(spec('whatwg', { bodies: ['whatwg'] }));
const WEBREF = adapter(
  spec('webref', { bodies: ['w3c', 'whatwg'], gives: ['definitions'], needs: ['w3c', 'whatwg'] }),
);
const MCP = adapter(
  spec('mcp', { bodies: ['mcp'], ids: /^(?:MCP|SEP-\d+)$/i }),
  spec('mcp-extensions', { bodies: ['mcp'], ids: /^MCP-[a-z]/i }),
);

const plan = new ListPlan([RFC, DRAFT, W3C, WHATWG, WEBREF, MCP]);

const NAMED = ['ietf-rfc', 'w3c', 'w3c-superseded', 'whatwg', 'mcp', 'mcp-extensions'];

const roundsOf = (text: string) => {
  const citation = parseReference(text);
  if (!citation) throw new Error(`Not a citation: ${text}`);
  return plan.rounds(citation);
};

describe('rounds()', () => {
  it.each([
    [
      'an RFC: its index, and only then the numbers never issued',
      'RFC 9110',
      [['ietf-rfc'], ['ietf-never-issued']],
    ],
    ['a group that no number can be', 'BCP 14', [['ietf-rfc']]],
    ['a draft', 'draft-ietf-httpbis-semantics-19', [['ietf-draft']]],
    ['a draft by its common name', 'SD-JWT VC', [['ietf-draft']]],
    ['a draft by qualified name', 'IETF SD-JWT VC', [['ietf-draft']]],
    ['a protocol edition', 'SNMPv1 (IETF)', [['ietf-rfc'], ['ietf-never-issued']]],
    ['IGMPv1 protocol edition', 'IGMPv1', [['ietf-rfc'], ['ietf-never-issued']]],
    ['SNMPv2c joined spelling', 'SNMPv2c', [['ietf-rfc'], ['ietf-never-issued']]],
    ['SNMP v2c spaced spelling', 'SNMP v2c', [['ietf-rfc'], ['ietf-never-issued']]],
    ['SNMP-v2c hyphenated spelling', 'SNMP-v2c', [['ietf-rfc'], ['ietf-never-issued']]],
    ['SNMP 2c bare spelling', 'SNMP 2c', [['ietf-rfc'], ['ietf-never-issued']]],
    ['SNMP@2c suffixed spelling', 'SNMP@2c', [['ietf-rfc'], ['ietf-never-issued']]],
    ['SNMP@v2c suffixed spelling', 'SNMP@v2c', [['ietf-rfc'], ['ietf-never-issued']]],
    ['IETF-qualified SNMPv2c', 'IETF SNMPv2c', [['ietf-rfc'], ['ietf-never-issued']]],
    ['HTTP/1.0 protocol edition', 'HTTP/1.0', [['ietf-rfc'], ['ietf-never-issued']]],
    ['MIME 1.0 protocol edition', 'MIME 1.0', [['ietf-rfc'], ['ietf-never-issued']]],
    ['OAuth 1.0 protocol edition', 'OAuth 1.0', [['ietf-rfc'], ['ietf-never-issued']]],
    ['BGP-4 protocol edition', 'BGP-4', [['ietf-rfc'], ['ietf-never-issued']]],
    ['DTLS 1.0 protocol edition', 'DTLS 1.0', [['ietf-rfc'], ['ietf-never-issued']]],
    ['DTLS 1.2 protocol edition', 'DTLS 1.2', [['ietf-rfc'], ['ietf-never-issued']]],
    ['an unlisted version of STD62', 'SNMPv2', [['ietf-rfc']]],
    ['a missing edition of a protocol set', 'SNMPv99', [['ietf-rfc']]],
    ['an unknown NFS version', 'IETF NFSv8', [['ietf-rfc'], ['ietf-never-issued']]],
    ['an RFC Editor report', '[Err7138]', [['ietf-errata']]],
    [
      'an RFC 7322 erratum citation: errata and RFC index in round 0',
      'RFC Errata, Erratum ID 1912, RFC 2978',
      [['ietf-errata', 'ietf-rfc'], ['ietf-never-issued'], NAMED],
    ],
    ['a publisher with two lists', 'https://www.w3.org/TR/xml/', [['w3c'], ['w3c-superseded']]],
    [
      'an address that only looks like a W3C name',
      'https://w3c.github.io/webauthn/',
      [['w3c'], ['w3c-superseded']],
    ],
    ['a page of MCP', 'MCP tools', [['mcp']]],
    ['a publisher that isn’t covered', 'ISO 27001', []],
    ['a name: every list with names at once, and no drafts', 'HTTP Semantics', [NAMED]],
    [
      'a hand-written name with targets in two lists',
      'OAuth',
      [['ietf-rfc', 'ietf-draft'], ['ietf-never-issued']],
    ],
    [
      'a line of a bibliography: what it mentions, and then its words',
      'HTTP Semantics, RFC 9110',
      [['ietf-rfc'], ['ietf-never-issued'], NAMED],
    ],
  ])('%s', (_, text, rounds) => {
    expect(roundsOf(text)).toEqual(rounds);
  });
});

describe('giving() and list()', () => {
  it('finds lists by what they hold and by publisher', () => {
    const ids = (...given: Parameters<ListPlan['giving']>) =>
      plan.giving(...given).map(({ id }) => id);
    expect(ids('errata')).toEqual(['ietf-errata']);
    expect(ids('definitions', ['whatwg'])).toEqual(['webref']);
    expect(ids('definitions', ['ietf'])).toEqual([]);
    expect(ids('entries', ['ietf', 'whatwg'])).toEqual(['ietf-rfc', 'ietf-draft', 'whatwg']);
    expect(ids('entries', [])).toEqual([]);
  });

  it('counts a list as due after its own interval, in milliseconds', () => {
    expect(plan.list('ietf-rfc').refreshMs).toBe(86_400_000);
    expect(plan.list('ietf-never-issued').refreshMs).toBe(604_800_000);
  });

  it('reads a part as its list is read, without waiting for what the list needs', () => {
    expect(plan.list('webref/ed/fetch')).toEqual({
      ...plan.list('webref'),
      id: 'webref/ed/fetch',
      needs: [],
    });
    expect(plan.list('webref').needs).toEqual(['w3c', 'whatwg']);
    expect(() => plan.list('elsewhere/ed/fetch')).toThrow(
      'No adapter brings the list elsewhere/ed/fetch.',
    );
  });
});

describe('lists that don’t fit together', () => {
  it.each([
    ['two of one id', [adapter(spec('a')), adapter(spec('a'))], 'Two adapters bring the list a.'],
    [
      'a need nobody brings',
      [adapter(spec('a', { needs: ['b'] }))],
      'a needs the list b, which no adapter brings.',
    ],
    [
      'a circle, also one that a list outside it leads to',
      [
        adapter(
          spec('a', { needs: ['b'] }),
          spec('b', { needs: ['c'] }),
          spec('c', { needs: ['b'] }),
        ),
      ],
      'Lists need one another: a → b → c → b.',
    ],
  ])('%s', (_, adapters, message) => {
    expect(() => new ListPlan(adapters)).toThrow(message);
  });
});
