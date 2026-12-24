/**
 * @fileoverview Finds what stands between two heights of a PDF page without a look at the rest of the page.
 * @module src/services/sources/shared/pdf/by-height
 */

/** Things of one page by their height. */
export class ByHeight<T> {
  readonly #sorted: { height: number; item: T; place: number }[];

  constructor(items: readonly T[], heightOf: (item: T) => number) {
    this.#sorted = items
      .map((item, place) => ({ height: heightOf(item), item, place }))
      .sort((a, b) => a.height - b.height);
  }

  /** Those from one height to another, both included, in the order in which they were given. */
  between(bottom: number, top: number): T[] {
    const first = this.#firstWhere((height) => height >= bottom);
    const end = this.#firstWhere((height) => height > top);
    return this.#sorted
      .slice(first, end)
      .sort((a, b) => a.place - b.place)
      .map(({ item }) => item);
  }

  /** The place of the first one whose height is far enough up. Everything above it is, too. */
  #firstWhere(isReached: (height: number) => boolean): number {
    let [low, high] = [0, this.#sorted.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      const each = this.#sorted[middle];
      if (each && isReached(each.height)) high = middle;
      else low = middle + 1;
    }
    return low;
  }
}
