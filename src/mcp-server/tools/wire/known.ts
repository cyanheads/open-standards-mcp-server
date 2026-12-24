/**
 * @fileoverview Leaves out of a result what isn't known.
 * @module src/mcp-server/tools/wire/known
 */

/** An object whose optional fields can't be `undefined`. */
export type Known<T extends object> = {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
} & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};

/** A copy without the fields that are `undefined`: in a result, a field that isn't known is absent. `false`, `0`, and an empty list are values and stay. */
export function known<T extends object>(fields: T): Known<T> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as Known<T>;
}
