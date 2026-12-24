/**
 * @fileoverview Walks through more rows than a cursor can name: they end, and say how many results are left. Each fills an index with ten thousand of them.
 * @module tests/integration/search-walk-end
 */

import { describe, expect, it } from 'vitest';
import { listed, numbered } from '../services/index/fill-world.js';
import { searchWorld, section } from '../services/search/search-world.js';

describe('the end of a walk that a cursor can no longer hold', () => {
  it('has no cursor after 10,001 rows, and says how many documents are left', async () => {
    const entries = numbered('doc-', 10_003).map((id) => listed('w3c', id, { title: 'T' }));
    const made = await searchWorld({ w3c: { bodies: ['w3c'], entries } });
    await made.list();
    const first = await made.find({ bodies: ['w3c'], limit: 9_999 });
    expect(first).not.toHaveProperty('leftAtEnd');
    const last = await made.find({ bodies: ['w3c'], limit: 2, cursor: first.nextCursor });
    expect(last).toMatchObject({ total: 10_003, leftAtEnd: 2 });
    expect(last.results).toHaveLength(2);
    expect(last).not.toHaveProperty('nextCursor');
  });

  it('counts the sections that are left, with every word and with some', async () => {
    const made = await searchWorld({
      ietf: { bodies: ['ietf'], entries: [listed('ietf', 'RFC1')] },
    });
    await made.list();
    await made.store(
      'RFC1',
      Array.from({ length: 10_006 }, (_, i) =>
        section(`${i + 1}`, 'Rule', [i < 4_000 ? 'Zebra, walrus.' : 'Zebra.']),
      ),
    );
    const page = await made.sections({ query: 'zebra walrus', limit: 10_001 });
    expect(page).toMatchObject({ total: 4_000, totalSomeWords: 6_006, leftAtEnd: 5 });
    expect(page.results).toHaveLength(10_001);
    expect(page).not.toHaveProperty('nextCursor');
  });
});
