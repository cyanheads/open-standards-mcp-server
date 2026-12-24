/**
 * @fileoverview The dates of a card, for the latest text of a document and for an older one.
 * @module tests/mcp-server/tools/wire/document-card
 */

import { describe, expect, it } from 'vitest';
import type { CatalogEntry, Currency } from '../../../../src/domain/model.js';
import {
  documentCard,
  documentCardSchema,
  type ShownDocument,
} from '../../../../src/mcp-server/tools/wire/document-card.js';

const currency: Currency = {
  isCurrent: true,
  isDraft: false,
  status: 'Living Standard',
  supersededBy: [],
  updatedBy: [],
  newerInSeries: [],
  checkedAt: '2026-12-24T06:00:00.000Z',
};
const entry: CatalogEntry = {
  id: 'whatwg-url',
  aliases: [],
  body: 'whatwg',
  currency,
  indexable: true,
  published: '2026-12-21',
  textUrl: 'https://url.spec.whatwg.org/',
  title: 'URL Standard',
  url: 'https://url.spec.whatwg.org/',
};
const latest: ShownDocument = {
  attribution: { credit: 'URL Standard.', licence: 'CC BY 4.0', licenceUrl: 'https://cc.test/' },
  currency,
  document: { stamp: { readAt: '2026-12-23T23:59:59.000Z' }, version: 'abc1234' },
  entry,
  hasPage: false,
};

describe('documentCard', () => {
  it('has the day a living text was read, and the date of the latest version', () => {
    const card = documentCard(latest);
    expect(documentCardSchema.parse(card)).toEqual(card);
    expect(card).toMatchObject({
      published: '2026-12-21',
      text: 'live',
      text_read_on: '2026-12-23',
      version: 'abc1234',
    });
  });

  it('has neither for an older version, whose text does not change and whose date is its own', () => {
    const older = documentCard({
      ...latest,
      currency: {
        ...currency,
        isCurrent: false,
        newerInSeries: [
          { document: 'whatwg-url', title: 'URL Standard', url: entry.url, inForce: true },
        ],
      },
      version: { version: 'def5678', url: 'https://url.test/def5678/', isLatest: false },
    });
    expect(older).toMatchObject({ version: 'def5678', url: 'https://url.test/def5678/' });
    expect(older).not.toHaveProperty('text_read_on');
    expect(older).not.toHaveProperty('published');
  });
});
