/**
 * @fileoverview Which publisher a caller's word names, and which publishers' texts can change behind their lists.
 * @module tests/domain/bodies
 */

import { describe, expect, it } from 'vitest';
import { BODIES, BODY_IDS, bodyForInput, canTextChange } from '../../src/domain/bodies.js';
import type { BodyId } from '../../src/domain/model.js';

describe('bodyForInput', () => {
  it.each([
    ['ietf', 'ietf'],
    ['RFC', 'ietf'],
    ['rfcs', 'ietf'],
    [' WCAG ', 'w3c'],
    ['TC39', 'ecma'],
    ['ECMAScript', 'ecma'],
    ['oidc', 'openid'],
    ['FIPS', 'nist'],
    ['JSON-Schema', 'json-schema'],
    ['opentelemetry', 'opentelemetry'],
    ['OTel', 'opentelemetry'],
    ['OTLP', 'opentelemetry'],
    ['SemConv', 'opentelemetry'],
  ])('reads %j as %s', (word, body) => {
    expect(bodyForInput(word)).toBe(body);
  });

  it.each(['iso', 'ie', '', '__proto__', 'constructor'])('names nobody for %j', (word) => {
    expect(bodyForInput(word)).toBeUndefined();
  });

  it('gives no word to two publishers', () => {
    const taken = BODY_IDS.flatMap((body) =>
      [body, ...BODIES[body].inputAliases].map((word) => [word, body]),
    );
    expect(taken.map(([word = '']) => [word, bodyForInput(word)])).toEqual(taken);
  });
});

describe('canTextChange', () => {
  const can = (body: BodyId, isDraft?: boolean) =>
    canTextChange({
      body,
      currency: {
        status: '',
        supersededBy: [],
        updatedBy: [],
        newerInSeries: [],
        checkedAt: '2026-12-01T00:00:00Z',
        ...(isDraft !== undefined && { isDraft }),
      },
    });

  it('is false for a publisher that gives every text its own address', () => {
    // An Internet-Draft's next revision has a new number, so a draft of the IETF doesn't change either.
    expect([
      can('ietf', true),
      can('w3c', true),
      can('openapi', false),
      can('opentelemetry', true),
      can('opentelemetry', false),
    ]).toEqual([false, false, false, false, false]);
  });

  it('is true for a text edited in place, finished or not', () => {
    expect([can('whatwg', false), can('nist', false), can('oasis', false)]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('follows the draft mark where only drafts are edited in place, and an unknown one counts as a draft', () => {
    expect([can('ecma', false), can('ecma', true), can('ecma')]).toEqual([false, true, true]);
  });
});
