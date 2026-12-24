/**
 * @fileoverview Whether a document writes a divided word with a hyphen, counted in its own words.
 * @module tests/services/sources/shared/pdf/hyphens.test
 */

import { describe, expect, it } from 'vitest';
import { hyphenRule } from '../../../../../src/services/sources/shared/pdf/hyphens.js';
import { block, table } from '../../../../helpers/pdf-blocks.js';

describe('hyphenRule', () => {
  it('divides a word that stands without its hyphen more often', () => {
    const rule = hyphenRule([
      block('paragraph', ['A subdivision of the Subdivision,', 'and one sub-division.']),
      block('paragraph', ['The key-wrap and the keywrap function.']),
    ]);
    expect(rule.isDivided('sub', 'division')).toBe(true);
    expect(rule.isDivided('Sub', 'Division')).toBe(true);
    // As often with as without.
    expect(rule.isDivided('key', 'wrap')).toBe(false);
    expect(rule.isDivided('non', 'negative')).toBe(false);
  });

  it('counts the words of tables, and whole words only', () => {
    const rule = hyphenRule([
      table([['Term', 'A preimage']]),
      block('paragraph', ['The pre-imagery and the preimages.']),
    ]);
    expect(rule.isDivided('pre', 'image')).toBe(true);
    expect(rule.isDivided('pre', 'imag')).toBe(false);
  });

  it('counts a word with several hyphens as one', () => {
    const rule = hyphenRule([block('paragraph', ['The well-knownness and well-known-ness.'])]);
    expect(rule.isDivided('well-known', 'ness')).toBe(false);
    const other = hyphenRule([block('paragraph', ['The well-knownness of it.'])]);
    expect(other.isDivided('well-known', 'ness')).toBe(true);
  });
});
