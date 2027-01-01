/**
 * @fileoverview Whether a document still stands: follows a publisher's replacements to their ends and builds the `Currency` block of an entry, or of an older version of it.
 * @module src/domain/currency
 */

import type { CatalogEntry, Currency, DocumentRef, DocumentVersion } from './model.js';
import { compareVersions } from './reference/versions.js';
import { statusRule } from './statuses.js';

/** An id, or a document outside the catalog. */
type Target = string | { title: string; url: string };

/** What a list says of one document's standing, with its relations as ids. Every `ListedEntry` is one. */
export interface Standing
  extends Pick<CatalogEntry, 'id' | 'body' | 'title' | 'url' | 'version' | 'series' | 'published'> {
  editionInForce?: string;
  expiresOn?: string;
  newerInSeries?: readonly string[];
  status: string;
  /** The next documents and not the ends of the chain. */
  supersededBy?: readonly Target[];
  updatedBy?: readonly Target[];
  withdrawnOn?: string;
}

/** Reads one document's standing by id, or undefined when no list has it. */
export type StandingLookup = (id: string) => Standing | undefined;

/** False when the publisher says so in any of three ways, and absent when none of them does and its status term is unknown. */
function isCurrent({ id, body, status, supersededBy = [], editionInForce }: Standing) {
  const isReplaced = supersededBy.some((target) => keyOf(target) !== keyOf(id));
  if (isReplaced || editionInForce !== undefined) return false;
  return statusRule(body, status)?.isCurrent;
}

/** A link to `target`. One that no list has is named by its id, and the link is to `source`, the page that names it. */
function refTo(target: Target, source: Standing, lookUp: StandingLookup): DocumentRef {
  if (typeof target !== 'string') return { title: target.title, url: target.url };
  const found = lookUp(target);
  if (!found) return { document: target, title: target, url: source.url };
  const current = isCurrent(found);
  const isDraft = statusRule(found.body, found.status)?.isDraft === true;
  return {
    document: found.id,
    title: found.title,
    url: found.url,
    ...(found.version !== undefined &&
      found.series !== undefined &&
      found.series === source.series && { version: found.version }),
    ...((isDraft || current === false) && { status: found.status }),
    ...(current === false && { isCurrent: false }),
    ...(isDraft && { isDraft }),
  };
}

const keyOf = (target: Target) => (typeof target === 'string' ? target.toLowerCase() : target.url);

/** A document on the way through a chain of replacements. */
interface Step {
  /** The steps it was reached from. */
  from: Set<Step>;
  isEnd: boolean;
  key: string;
  /** Steps from the start, by the shortest way. */
  order: number;
  target: Target;
}

/**
 * The ends of the chain of replacements that starts at `start`, each with the ids between, nearest first.
 *
 * A link back to a document that the way already passed through is not followed, so a circle in the data ends at the last document before it closes.
 */
function replacementChain(start: Standing, lookUp: StandingLookup): DocumentRef[] {
  const next = (target: Target): readonly Target[] =>
    typeof target === 'string' ? (lookUp(target)?.supersededBy ?? []) : [];

  // Depth first, to know which documents lie on the way to the one at hand.
  const forward = new Map<string, Target[]>();
  const onTheWay = new Set<string>([keyOf(start.id)]);
  const stack = [{ key: keyOf(start.id), left: [...(start.supersededBy ?? [])] }];
  forward.set(keyOf(start.id), []);
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    if (!top) break;
    const target = top.left.shift();
    if (target === undefined) {
      onTheWay.delete(top.key);
      stack.pop();
      continue;
    }
    const key = keyOf(target);
    if (onTheWay.has(key)) continue;
    forward.get(top.key)?.push(target);
    if (forward.has(key)) continue;
    forward.set(key, []);
    onTheWay.add(key);
    stack.push({ key, left: [...next(target)] });
  }

  // Breadth first, to put what lies between in order.
  const steps = new Map<string, Step>();
  const queue: Step[] = [
    { key: keyOf(start.id), target: start.id, order: 0, from: new Set(), isEnd: false },
  ];
  for (const step of queue) {
    const targets = forward.get(step.key) ?? [];
    step.isEnd = targets.length === 0;
    for (const target of targets) {
      const key = keyOf(target);
      const known = steps.get(key);
      if (known) known.from.add(step);
      else {
        const reached = { key, target, order: queue.length, from: new Set([step]), isEnd: false };
        steps.set(key, reached);
        queue.push(reached);
      }
    }
  }

  return [...steps.values()]
    .filter(({ isEnd }) => isEnd)
    .map((end) => {
      const between = new Set<Step>();
      const back = [...end.from];
      for (const step of back) {
        if (step.order === 0 || between.has(step)) continue;
        between.add(step);
        back.push(...step.from);
      }
      const via = [...between]
        .toSorted((a, b) => a.order - b.order)
        .flatMap(({ target }) =>
          typeof target === 'string' ? [lookUp(target)?.id ?? target] : [],
        );
      return { ...refTo(end.target, start, lookUp), ...(via.length > 0 && { via }) };
    });
}

/** Published versions first and drafts after them, each newest first. */
function byAge(a: Standing, b: Standing): number {
  const isDraft = ({ body, status }: Standing) =>
    Number(statusRule(body, status)?.isDraft === true);
  return (
    isDraft(a) - isDraft(b) ||
    -(
      compareVersions(a.version ?? '', b.version ?? '') ??
      (a.published ?? '').localeCompare(b.published ?? '', 'en')
    )
  );
}

/**
 * The currency of a listed document at its latest version, with its relations followed as the lists stand now.
 *
 * It reads the entry's own relations and the chain behind `supersededBy`, each by id. `checkedAt` is when the entry's list was read, ISO 8601. `isCurrent` and `isDraft` are absent when the publisher's term is unknown and nothing else settles them.
 */
export function currencyOf(entry: Standing, lookUp: StandingLookup, checkedAt: string): Currency {
  const current = isCurrent(entry);
  const isDraft = statusRule(entry.body, entry.status)?.isDraft;
  const later = new Set(entry.newerInSeries);
  if (entry.editionInForce !== undefined) later.add(entry.editionInForce);
  const known = [...later].flatMap((id) => lookUp(id) ?? []).toSorted(byAge);
  const unknown = [...later].filter((id) => !lookUp(id));
  return {
    ...(current !== undefined && { isCurrent: current }),
    ...(isDraft !== undefined && { isDraft }),
    status: entry.status,
    supersededBy: replacementChain(entry, lookUp),
    updatedBy: (entry.updatedBy ?? []).map((target) => refTo(target, entry, lookUp)),
    newerInSeries: [...known.map(({ id }) => id), ...unknown].map((id) => ({
      ...refTo(id, entry, lookUp),
      ...(id.toLowerCase() === entry.editionInForce?.toLowerCase() && { inForce: true }),
    })),
    ...(entry.withdrawnOn !== undefined && { withdrawnOn: entry.withdrawnOn }),
    ...(entry.expiresOn !== undefined && { expiresOn: entry.expiresOn }),
    checkedAt,
  };
}

/**
 * The currency of an entry at one of its versions. Without a version, or at the latest, it is the entry's own.
 *
 * An older version is never current, and the latest one leads its `newerInSeries`. That one is marked as in force only when the entry itself is current. OpenTelemetry status varies by file within each release, so only its own text can supply it.
 *
 * `latest` gives the link its version and address. Without it the entry's own are used.
 */
export function currencyFor(
  entry: CatalogEntry,
  version?: DocumentVersion,
  latest?: DocumentVersion,
): Currency {
  const { currency } = entry;
  if (!version || version.isLatest) return currency;
  const { expiresOn: _, isDraft: __, ...lasting } = currency;
  const status = version.status ?? (entry.body === 'opentelemetry' ? 'Unknown' : currency.status);
  const isDraft =
    version.status === undefined && entry.body !== 'opentelemetry'
      ? currency.isDraft
      : statusRule(entry.body, status)?.isDraft;
  // W3C prints one version number for all of a document's dated publications.
  const label = latest?.version ?? (entry.body === 'w3c' ? entry.published : entry.version);
  const newest: DocumentRef = {
    document: entry.id,
    title: entry.title,
    url: latest?.url ?? entry.url,
    ...(label !== undefined && { version: label }),
    ...((currency.isCurrent === false || currency.isDraft) && { status: currency.status }),
    ...(currency.isCurrent === false && { isCurrent: false }),
    ...(currency.isDraft && { isDraft: true }),
    ...(currency.isCurrent && { inForce: true }),
  };
  return {
    ...lasting,
    isCurrent: false,
    ...(isDraft !== undefined && { isDraft }),
    status,
    newerInSeries: [newest, ...currency.newerInSeries],
  };
}
