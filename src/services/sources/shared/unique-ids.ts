/**
 * @fileoverview Ids for the sections of a document whose headings, numbers, or anchors come up more than once.
 * @module src/services/sources/shared/unique-ids
 */

/**
 * Gives every section of a document an id of its own: the second `x` is `x~2`, and the third `x~3`.
 *
 * @param keyOf What makes two ids one, such as their letters without their case. Absent: only the same id is the same.
 */
export function uniqueIds(keyOf = (id: string): string => id): (id: string) => string {
  /** By key, the last number given to a repeat of it. */
  const used = new Map<string, number>();
  return (id) => {
    let unique = id;
    let n = used.get(keyOf(id)) ?? 1;
    while (used.has(keyOf(unique))) unique = `${id}~${++n}`;
    used.set(keyOf(unique), 1);
    used.set(keyOf(id), n);
    return unique;
  };
}
