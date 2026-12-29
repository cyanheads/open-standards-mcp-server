/**
 * @fileoverview What stands between two heights, compared with a look at everything.
 * @module tests/services/sources/shared/pdf/by-height.test
 */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ByHeight } from '../../../../../src/services/sources/shared/pdf/by-height.js';

describe('ByHeight', () => {
  it('gives what stands from one height to another, both included, in the order given', async () => {
    const height = fc.integer({ max: 12, min: 0 });
    await fc.assert(
      fc.property(fc.array(height), height, height, (heights, bottom, top) => {
        const items = heights.map((at, place) => ({ at, place }));
        const found = new ByHeight(items, ({ at }) => at).between(bottom, top);
        expect(found).toEqual(items.filter(({ at }) => at >= bottom && at <= top));
      }),
    );
  });
});
