/**
 * @fileoverview What the background fill reads, and in which order: everything once, and again what has changed or is overdue.
 * @module tests/services/index/fill-plan
 */

import { describe, expect, it } from 'vitest';
import {
  type Asked,
  DAY,
  type FillWorld,
  fillWorld,
  Gate,
  HOUR,
  list,
  listed,
  MINUTE,
  numbered,
  refusal,
  textOf,
  type WorldOptions,
  wrongPage,
} from './fill-world.js';

const idsOf = (asked: readonly Asked[]) => asked.map(({ id }) => id);

describe('the order', () => {
  it.each(['as listed', 'reversed'])(
    'reads by priority, then publisher, then newest first (%s)',
    async (order) => {
      const rows = [
        listed('oasis', 'OASIS:X'),
        listed('w3c', 'w3c-x', { published: '2026-12-01', status: 'Working Draft' }),
        listed('w3c', 'w3c-y', { published: '2021-04-08', status: 'Recommendation' }),
        listed('w3c', 'w3c-z', { published: '2021-05-06', status: 'Statement' }),
        listed('ietf', 'RFC10', { published: '2020-01-10', supersededBy: ['RFC4'] }),
        listed('ietf', 'RFC9', { published: '2020-01-09', status: 'Historic' }),
        listed('ietf', 'RFC8', { published: '2020-01-08', status: 'Experimental' }),
        listed('ietf', 'RFC7', { published: '2020-01-07', status: 'Informational' }),
        listed('ietf', 'RFC6', { published: '2020-01-06', indexable: false }),
        listed('ietf', 'RFC5', { published: '2020-01-05', status: 'Draft Standard' }),
        listed('ietf', 'RFC4', { published: '2020-01-04' }),
        listed('whatwg', 'whatwg-x', { published: '2026-12-24' }),
        listed('ietf', 'RFC2', { published: '2020-01-02', status: 'Internet Standard' }),
        listed('ietf', 'RFC3', { published: '2020-01-03', status: 'Best Current Practice' }),
      ].map((row) => ({ ...row, textUrl: 'https://one.test/text' }));
      const entries = () => (order === 'reversed' ? rows.toReversed() : rows);
      const world = await fillWorld({
        lists: { all: { bodies: ['ietf', 'w3c', 'whatwg', 'oasis'], entries } },
      });

      expect(idsOf(world.reads)).toEqual([
        ...['RFC3', 'RFC2', 'whatwg-x'],
        ...['RFC5', 'RFC4', 'w3c-z', 'w3c-y', 'OASIS:X'],
        ...['RFC8', 'RFC7', 'w3c-x'],
        ...['RFC10', 'RFC9'],
      ]);
      expect(world.reads.map(({ lane }) => lane)).toEqual(Array(13).fill('fill'));
    },
  );

  it('asks for nothing once all is read, until something is due', async () => {
    const world = await fillWorld({ lists: { rfc: list('ietf', numbered('RFC', 3)) } });
    expect(world.fill.state('ietf')).toBe('complete');
    await world.pass(2 * HOUR);
    await world.leap(22 * HOUR - MINUTE);
    expect([world.reads.length, world.loads.length]).toEqual([3, 1]);
  });
});

describe('what is read again', () => {
  it('is a text that can change, once it is as old as its list may be', async () => {
    const gate = new Gate();
    let isHeld = false;
    const world = await fillWorld({
      lists: { rfc: list('ietf', ['RFC1']), whatwg: list('whatwg', ['whatwg-a']) },
      read: ({ id }, { signal }) => (isHeld ? gate.wait(id, signal) : undefined),
    });
    await world.leap(DAY - MINUTE);
    expect(idsOf(world.reads).toSorted()).toEqual(['RFC1', 'whatwg-a']);

    isHeld = true;
    // The plan is made again once an hour.
    await world.pass(HOUR + MINUTE);
    expect(gate.held).toEqual(['whatwg-a']);
    expect([world.fill.state('whatwg'), world.fill.waiting('whatwg')]).toEqual(['filling', 1]);
    const { rowid = 0 } = world.row('whatwg-a') ?? {};
    expect(world.documents.load(rowid)?.sections[0]?.blocks[0]?.text).toBe(
      'The words of whatwg-a.',
    );
    gate.open('whatwg-a');
    await world.settle();
    expect(world.fill.state('whatwg')).toBe('complete');
  });

  it('is a document whose list names a later version, and not one whose title changed', async () => {
    let published = '2020-01-01';
    let title = 'The old title';
    const world = await fillWorld({
      lists: {
        w3c: {
          bodies: ['w3c'],
          entries: () => [
            listed('w3c', 'w3c-a', { published }),
            listed('w3c', 'w3c-b', { title }),
            listed('w3c', 'w3c-c'),
          ],
        },
      },
    });
    published = '2026-12-20';
    title = 'A new title';
    await world.leap(DAY);
    await world.pass(MINUTE);
    expect(world.entry('w3c-b').title).toBe('A new title');
    expect(idsOf(world.reads)).toEqual(['w3c-a', 'w3c-b', 'w3c-c', 'w3c-a']);
    expect(world.row('w3c-a')).toMatchObject({ version: '2026-12-20', state: 'stored' });
  });

  it('is everything of a source whose parser is a later version', async () => {
    const first = await fillWorld({ lists: { rfc: list('ietf', numbered('RFC', 3)) } });
    await first.close();
    const gate = new Gate();
    const second = await fillWorld({
      clock: first.clock,
      folder: first.folder,
      lists: { rfc: list('ietf', numbered('RFC', 3)) },
      parserVersion: 2,
      read: ({ id }, { signal }) => (id === 'RFC2' ? gate.wait(id, signal) : undefined),
    });
    expect(['RFC1', 'RFC2'].map((id) => second.row(id)?.parser)).toEqual([2, 1]);
    // The old text is there until the new one is.
    expect(second.documents.load(second.row('RFC2')?.rowid ?? 0)?.sections).toHaveLength(1);
    gate.open('RFC2');
    await second.settle();
    expect(idsOf(second.reads)).toEqual(['RFC1', 'RFC2', 'RFC3']);
  });

  it('is a document that an earlier parser failed on, and none that the present one did', async () => {
    const broken = new Set(['RFC2', 'RFC3']);
    const lists = { rfc: list('ietf', numbered('RFC', 3)) };
    const read: NonNullable<WorldOptions['read']> = ({ id }) => {
      if (broken.has(id)) throw wrongPage(id);
      return;
    };
    const giveUp = async (world: FillWorld) => {
      for (const wait of [HOUR, DAY, 7 * DAY]) {
        await world.leap(wait);
        await world.pass(MINUTE);
      }
    };
    const first = await fillWorld({ lists, read });
    await giveUp(first);
    expect(['RFC2', 'RFC3'].map((id) => first.row(id)?.state)).toEqual(Array(2).fill('unreadable'));
    await first.close();
    const { clock, folder } = first;
    const again = await fillWorld({ clock, folder, lists, read });
    expect(again.reads).toEqual([]);
    await again.close();

    broken.delete('RFC2');
    const later = await fillWorld({ clock, folder, lists, parserVersion: 2, read });
    expect(later.row('RFC2')).toMatchObject({ state: 'stored', parser: 2 });
    expect(later.row('RFC3')).toMatchObject({ state: 'pending', attempts: 1 });
    await giveUp(later);
    expect(later.row('RFC3')).toMatchObject({ state: 'unreadable', attempts: 4 });
    // The plan is made again once an hour.
    await later.pass(2 * HOUR);
    expect(later.minutes('RFC3')).toHaveLength(4);
  });

  it('is not a document that a call has read meanwhile', async () => {
    const gate = new Gate();
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 4)) },
      read: ({ id }, { signal }) => (id === 'RFC1' ? gate.wait(id, signal) : undefined),
    });
    const { signal } = new AbortController();
    await world.library.open(
      { entry: world.entry('RFC3') },
      { deadlineAt: world.clock.now() + MINUTE, priority: 'call', signal },
    );
    gate.open('RFC1');
    await world.settle();
    expect(world.reads.map(({ id, lane }) => `${id} ${lane}`)).toEqual([
      ...['RFC1 fill', 'RFC3 call', 'RFC2 fill', 'RFC4 fill'],
    ]);
  });

  it('is a document of which a call has stored only some pages, or stored outside the index', async () => {
    let indexable = false;
    const world = await fillWorld({
      isStarted: false,
      lists: {
        w3c: {
          bodies: ['w3c'],
          entries: () => [
            listed('w3c', 'w3c-draft', { indexable }),
            listed('w3c', 'w3c-pages'),
            listed('w3c', 'w3c-whole'),
          ],
        },
      },
      read: (entry, { priority }) =>
        textOf(entry, 0, { partial: entry.id === 'w3c-pages' && priority === 'call' }),
    });
    const scope = { priority: 'call', signal: new AbortController().signal } as const;
    const deadlineAt = world.clock.now() + MINUTE;
    await world.catalog.load({ gives: 'entries' }, { ...scope, deadlineAt });
    for (const id of ['w3c-draft', 'w3c-pages', 'w3c-whole']) {
      await world.library.open({ entry: world.entry(id) }, { ...scope, deadlineAt });
    }
    world.reads.length = 0;
    await world.run();
    expect(idsOf(world.reads)).toEqual(['w3c-pages']);
    expect(world.row('w3c-pages')?.partial).toBe(false);

    // The draft has become a standard, with the same text.
    indexable = true;
    await world.leap(DAY);
    await world.pass(MINUTE);
    expect(idsOf(world.reads)).toEqual(['w3c-pages', 'w3c-draft']);
    expect(world.row('w3c-draft')?.scope).toBe('index');
  });

  it('is what was put off, when the clock has been set back since', async () => {
    let isBroken = true;
    const world = await fillWorld({
      lists: { rfc: list('ietf', numbered('RFC', 3)), w3c: list('w3c', ['w3c-a', 'w3c-b']) },
      read({ id }) {
        if (isBroken && id === 'RFC2') throw wrongPage(id);
        if (isBroken && id.startsWith('w3c')) throw refusal('w3c.test', 403);
        return;
      },
    });
    expect(world.stored()).toEqual(['RFC1', 'RFC3']);
    isBroken = false;
    world.clock.setBack(30 * DAY);
    await world.pass(MINUTE);
    expect(world.stored()).toEqual(['RFC1', 'RFC2', 'RFC3', 'w3c-a', 'w3c-b']);
    expect(idsOf(world.loads)).toEqual(['rfc', 'w3c', 'rfc', 'w3c']);
  });
});
