/**
 * @fileoverview What the store keeps of an entry to look it up and sort it by: the names and addresses it answers to, and its standing.
 * @module src/services/catalog/entry-facts
 */

import { currencyOf } from '../../domain/currency.js';
import { aliasKeys } from '../../domain/reference/names.js';
import { canonicalUrl } from '../../domain/reference/urls.js';
import type { ListedEntry } from '../sources/source-adapter.js';
import type { EntryFacts } from '../store/catalog-store.js';

function tierOf({ adopted, body }: ListedEntry, isCurrent?: boolean, isDraft?: boolean) {
  // Anyone can submit an Internet-Draft. Every other publisher's drafts come from its own working groups.
  if (isDraft && body === 'ietf' && !adopted) return 4;
  if (isCurrent === false) return 3;
  return isDraft ? 2 : 1;
}

/** The facts of an entry, from the entry alone. It is the `describe` of `CatalogStore`. */
export function entryFacts(entry: ListedEntry): EntryFacts {
  // An entry's own relations settle its standing, so nothing has to be looked up.
  const { isCurrent, isDraft } = currencyOf(entry, () => undefined, '');
  const urls = [entry.url, entry.textUrl, ...(entry.otherUrls ?? [])].flatMap((url) =>
    url === undefined ? [] : (canonicalUrl(url) ?? []),
  );
  return {
    ...(isCurrent !== undefined && { isCurrent }),
    ...(isDraft !== undefined && { isDraft }),
    keys: aliasKeys(entry),
    tier: tierOf(entry, isCurrent, isDraft),
    urls: [...new Set(urls)].map((url) => ({ url })),
  };
}
