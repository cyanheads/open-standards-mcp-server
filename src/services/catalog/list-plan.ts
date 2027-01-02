/**
 * @fileoverview Every list the adapters bring, and which of them a citation has to be looked up in.
 * @module src/services/catalog/list-plan
 */

import type { BodyId, ReferenceTarget } from '../../domain/model.js';
import type { ParsedCitation } from '../../domain/reference/parse.js';
import { handTargets, targetBody } from '../../domain/reference/resolve.js';
import { urlGuesses } from '../../domain/reference/urls.js';
import type { ListContent, ListId, SourceAdapter } from '../sources/source-adapter.js';

/** One list, with the adapter that reads it. */
export interface PlannedList {
  adapter: SourceAdapter;
  bodies: readonly BodyId[];
  deferred: boolean;
  gives: ReadonlySet<ListContent>;
  id: ListId;
  ids: RegExp | undefined;
  isNamed: boolean;
  needs: readonly ListId[];
  refreshMs: number;
}

/** The lists, in the order their adapters were given. */
export class ListPlan {
  readonly #lists = new Map<ListId, PlannedList>();

  /** @throws Error when two adapters bring one list, or a list needs one that is missing or that needs it in turn. */
  constructor(adapters: readonly SourceAdapter[]) {
    for (const adapter of adapters) {
      for (const list of adapter.lists) {
        const { bodies, gives, id, ids, isNamed = true, needs = [], refreshHours } = list;
        if (this.#lists.has(id)) throw new Error(`Two adapters bring the list ${id}.`);
        this.#lists.set(id, {
          adapter,
          bodies,
          deferred: list.deferred ?? false,
          gives: new Set(gives ?? ['entries']),
          id,
          ids,
          isNamed,
          needs,
          refreshMs: refreshHours * 3_600_000,
        });
      }
    }
    for (const id of this.#lists.keys()) this.#checkNeeds(id, []);
  }

  /** The list an id means. A part, such as `webref/ed/fetch`, is read as its list is and needs nothing more. */
  list(id: ListId): PlannedList {
    const whole = this.#lists.get(id);
    if (whole) return whole;
    const parent = this.#lists.get(id.split('/', 1)[0] ?? '');
    if (!parent) throw new Error(`No adapter brings the list ${id}.`);
    return { ...parent, id, needs: [] };
  }

  all(): PlannedList[] {
    return [...this.#lists.values()];
  }

  /** The lists that hold something, for some publishers or for all. */
  giving(content: ListContent, bodies?: readonly BodyId[]): PlannedList[] {
    return this.all().filter(
      (list) =>
        list.gives.has(content) &&
        (bodies === undefined || list.bodies.some((body) => bodies.includes(body))),
    );
  }

  /**
   * The lists a citation is looked up in, by rounds: a later round is only for what the ones before it don't settle. A name is looked up in every list that has names at once, since two of them can hold it.
   */
  rounds(citation: ParsedCitation): ListId[][] {
    const { mentions = [], target } = citation;
    if (target.kind !== 'name') return this.#roundsOf([target]);
    const byHand = handTargets(target.key);
    if (byHand) return this.#roundsOf(byHand);
    if (citation.page !== undefined) {
      return this.#roundsOf([{ kind: 'series', body: 'mcp', series: 'MCP' }]);
    }
    const named = this.giving('entries').filter(({ isNamed }) => isNamed);
    return [
      ...this.#roundsOf(mentions.map((mention) => mention.target)),
      named.map(({ id }) => id),
    ];
  }

  /** The lists that can hold a target, in order, and after them those that can say it never existed. */
  holding(target: ReferenceTarget): PlannedList[] {
    if (target.kind === 'uncovered' || target.kind === 'name') return [];
    if (target.kind === 'erratum') return this.giving('errata', ['ietf']);
    const body = targetBody(target);
    if (target.kind === 'url') {
      const bodies = body
        ? [body]
        : urlGuesses(target).flatMap((guess) => targetBody(guess.target) ?? []);
      // Editors also publish on independent hosts. Only the main W3C list indexes their addresses.
      if (bodies.length === 0)
        return this.giving('entries', ['w3c']).filter(({ id }) => id === 'w3c');
      return this.giving('entries', bodies).filter(({ isNamed }) => isNamed);
    }
    const id = target.kind === 'series' ? target.series : target.id;
    const bodies = body && [body];
    return [...this.giving('entries', bodies), ...this.giving('never_issued', bodies)].filter(
      ({ ids }) => ids?.test(id) ?? true,
    );
  }

  /** The rounds of several targets side by side. Deferred lists join round 0 so they start in the background without blocking or adding a round. */
  #roundsOf(targets: readonly ReferenceTarget[]): ListId[][] {
    const deferred: ListId[] = [];
    const each = targets.map((target) => {
      const required: PlannedList[] = [];
      for (const list of this.holding(target)) {
        if (list.deferred) deferred.push(list.id);
        else required.push(list);
      }
      return required;
    });
    const count = Math.max(deferred.length > 0 ? 1 : 0, ...each.map(({ length }) => length));
    return Array.from({ length: count }, (_, i) => [
      ...new Set([...each.flatMap((lists) => lists[i]?.id ?? []), ...(i === 0 ? deferred : [])]),
    ]);
  }

  #checkNeeds(id: ListId, above: readonly ListId[]): void {
    const way = [...above, id];
    if (above.includes(id)) throw new Error(`Lists need one another: ${way.join(' → ')}.`);
    const list = this.#lists.get(id);
    if (!list) throw new Error(`${above.at(-1)} needs the list ${id}, which no adapter brings.`);
    for (const need of list.needs) this.#checkNeeds(need, way);
  }
}
