/**
 * @fileoverview The table of publishers' adapters: that the real one fits together, and that each kind of mistake in one is named.
 * @module tests/services/sources/registry
 */

import { describe, expect, it } from 'vitest';
import { BODY_IDS } from '../../../src/domain/bodies.js';
import type { BodyId } from '../../../src/domain/model.js';
import { checkAdapters, SOURCE_ADAPTERS } from '../../../src/services/sources/registry.js';
import type { ListSpec, SourceAdapter } from '../../../src/services/sources/source-adapter.js';

/** An adapter with these lists. Nothing here reads one. */
const adapter = (...lists: (Pick<ListSpec, 'id' | 'bodies'> & Partial<ListSpec>)[]) =>
  ({
    parserVersion: 1,
    lists: lists.map((each) => ({ refreshHours: 24, ...each })),
    loadList: () => Promise.reject(new Error('Nobody asks for a list here.')),
  }) satisfies SourceAdapter;

/** One list of documents for each publisher, but for those named. */
const others = (...without: BodyId[]) =>
  BODY_IDS.filter((body) => !without.includes(body)).map((body) =>
    adapter({ id: body, bodies: [body] }),
  );

describe('the registry', () => {
  it('has an adapter for every publisher, and none of the mistakes below', () => {
    expect(() => checkAdapters(SOURCE_ADAPTERS)).not.toThrow();
  });

  it('may have several lists for one publisher, and several publishers in one list', () => {
    const adapters = [
      ...others('ietf', 'ecma'),
      adapter({ id: 'both', bodies: ['ietf', 'ecma'] }, { id: 'more', bodies: ['ietf', 'w3c'] }),
      adapter({ id: 'errata', bodies: ['ietf'], gives: ['errata'] }),
    ];
    expect(() => checkAdapters(adapters)).not.toThrow();
  });

  const twice = adapter({ id: 'ietf', bodies: ['ietf'] });
  it.each<[string, SourceAdapter[], string]>([
    ['an adapter named twice', [...others('ietf'), twice, twice], 'An adapter is named twice.'],
    [
      'a list named by two adapters',
      [...others(), adapter({ id: 'w3c', bodies: ['w3c'] })],
      'The list w3c is named twice.',
    ],
    [
      'a list named like a part',
      [...others(), adapter({ id: 'webref/ed', bodies: ['w3c'], gives: ['definitions'] })],
      'The list webref/ed is named like a part of another.',
    ],
    [
      'a publisher named twice in a list',
      [...others(), adapter({ id: 'more', bodies: ['w3c', 'w3c'] })],
      'The list more names a publisher twice.',
    ],
    [
      'publishers without a list of documents',
      [...others('ietf', 'nist'), adapter({ id: 'errata', bodies: ['ietf'], gives: ['errata'] })],
      'No list has the documents of ietf, nist.',
    ],
  ])('names %s', (_, adapters, message) => {
    expect(() => checkAdapters(adapters)).toThrow(new Error(message));
  });
});
