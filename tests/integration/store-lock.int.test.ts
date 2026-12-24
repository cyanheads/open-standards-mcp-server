/**
 * @fileoverview What the catalog and the library say while another process holds the write lock for longer than a write waits.
 * @module tests/integration/store-lock.int.test
 */

import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { DATABASE_FILE_NAME } from '../../src/services/store/schema.js';
import {
  at,
  caller,
  DAY,
  listed,
  numbered,
  openWorld,
  publisher,
  textOf,
  type World,
} from '../services/catalog/catalog-world.js';

const LONG_AGO = 2 * DAY;

describe('another process that writes for more than five seconds', () => {
  it('costs a call neither the text nor the reason, and is over half a minute later', async () => {
    const world: World = await openWorld([
      publisher('ietf-rfc', 'ietf', numbered('ietf', 'RFC', 1), {
        read: ({ entry }) => textOf(entry, at(0)),
      }),
      publisher('whatwg', 'whatwg', [listed('whatwg', 'whatwg-url')]),
      publisher('mcp', 'mcp', [listed('mcp', 'SPEC')], {
        read: ({ entry, have }) => (have ? { state: 'unchanged' } : textOf(entry, at(0))),
      }),
    ]);
    const load = (body: 'ietf' | 'whatwg' | 'mcp') =>
      world.catalog.load({ gives: 'entries', bodies: [body] }, caller(world.clock).scope);
    await load('mcp');
    const living = { entry: world.entry('SPEC') };
    await world.library.open(living, caller(world.clock).scope);
    world.clock.pass(LONG_AGO);
    await load('ietf');
    const other = new DatabaseSync(join(world.folder, DATABASE_FILE_NAME));
    try {
      other.exec('BEGIN IMMEDIATE');
      const request = { entry: world.entry('RFC1') };
      const [checked, text, unread] = await Promise.all([
        world.library.open(living, caller(world.clock, { ms: DAY }).scope),
        world.library.open(request, caller(world.clock).scope),
        load('whatwg'),
      ]);
      // It was found to stand just now, whatever the store still says.
      expect(checked).toMatchObject({
        document: { stamp: { readAt: at(LONG_AGO) } },
        stored: { stamp: { readAt: at(0) } },
      });
      expect(checked).not.toHaveProperty('miss');
      expect(text).toMatchObject({ state: 'open', document: { entryId: 'RFC1' }, unread: [] });
      expect(text).not.toHaveProperty('stored');
      expect(unread).toHaveLength(1);
      expect(unread[0]).toMatchObject({
        list: 'whatwg',
        error: { data: { reason: 'store_busy' } },
      });
      expect(world.clock.timers).toBe(0);

      other.exec('COMMIT');
      // A list rests for half a minute, so that a busy store doesn't send every call to its publisher.
      expect(await load('whatwg')).toMatchObject([{ error: { data: { reason: 'store_busy' } } }]);
      expect(world.times('list whatwg')).toBe(1);
      world.clock.pass(30_000);
      expect(await load('whatwg')).toEqual([]);
      expect(await world.library.open(request, caller(world.clock).scope)).toMatchObject({
        stored: { state: 'stored' },
      });
      expect([world.times('list whatwg'), world.times('read RFC1')]).toEqual([2, 2]);
    } finally {
      other.close();
    }
  });
});
