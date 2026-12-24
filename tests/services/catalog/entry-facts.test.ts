/**
 * @fileoverview The names, addresses, and place in a search that the store keeps of an entry.
 * @module tests/services/catalog/entry-facts.test
 */

import { describe, expect, it } from 'vitest';
import { entryFacts } from '../../../src/services/catalog/entry-facts.js';
import type { ListedEntry } from '../../../src/services/sources/source-adapter.js';
import { listed } from './catalog-world.js';

describe('entryFacts()', () => {
  it.each<[string, ListedEntry, { isCurrent?: boolean; isDraft?: boolean; tier: number }]>([
    ['a published document', listed('ietf', 'RFC1'), { isCurrent: true, isDraft: false, tier: 1 }],
    [
      'one that was replaced',
      listed('ietf', 'RFC1', { supersededBy: ['RFC2'] }),
      { isCurrent: false, isDraft: false, tier: 3 },
    ],
    [
      'an edition that isn’t in force',
      listed('ecma', 'ECMA262-2020', { editionInForce: 'ECMA262-2026', status: 'Ecma Standard' }),
      { isCurrent: false, isDraft: false, tier: 3 },
    ],
    [
      'a publisher’s own draft',
      listed('w3c', 'w3c-x', { status: 'Working Draft' }),
      { isCurrent: true, isDraft: true, tier: 2 },
    ],
    [
      'an Internet-Draft of a working group',
      listed('ietf', 'draft-ietf-x', { adopted: true, status: 'Active' }),
      { isCurrent: true, isDraft: true, tier: 2 },
    ],
    [
      'the same once it has expired',
      listed('ietf', 'draft-ietf-x', { adopted: true, status: 'Expired' }),
      { isCurrent: false, isDraft: true, tier: 3 },
    ],
    [
      'an Internet-Draft of a single person',
      listed('ietf', 'draft-doe-x', { status: 'Active' }),
      { isCurrent: true, isDraft: true, tier: 4 },
    ],
    [
      'the same once it has expired, still after all others',
      listed('ietf', 'draft-doe-x', { status: 'Expired' }),
      { isCurrent: false, isDraft: true, tier: 4 },
    ],
  ])('gives the standing of %s', (_, entry, facts) => {
    const { isCurrent, isDraft, tier } = entryFacts(entry);
    expect({ isCurrent, isDraft, tier }).toEqual(facts);
  });

  it('says nothing of a status nobody has heard of', () => {
    const facts = entryFacts(listed('ietf', 'RFC1', { status: 'Mysterious' }));
    expect(facts).not.toHaveProperty('isCurrent');
    expect(facts).not.toHaveProperty('isDraft');
    expect(facts.tier).toBe(1);
  });

  it('has each address once, in the form a citation is brought to', () => {
    const urls = (more: Partial<ListedEntry>) => entryFacts(listed('ietf', 'RFC1', more)).urls;
    expect(
      urls({
        url: 'https://www.rfc-editor.org/info/RFC1',
        textUrl: 'http://www.rfc-editor.org/rfc/rfc1.html#section-2',
      }),
    ).toEqual([{ url: 'rfc-editor.org/info/rfc1' }, { url: 'rfc-editor.org/rfc/rfc1' }]);
    const same = 'https://spec.test/One/';
    expect(urls({ url: same, textUrl: 'https://spec.test/one' })).toHaveLength(1);
  });

  it('answers to its id, its title, and its aliases', () => {
    const { keys } = entryFacts(
      listed('ietf', 'RFC9110', { aliases: ['Hypertext Semantics'], title: 'HTTP Semantics' }),
    );
    expect(keys).toEqual(expect.arrayContaining(['http semantics', 'hypertext semantics']));
  });
});
