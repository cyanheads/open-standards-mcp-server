---
name: open-standards-guide
description: Checks for answering from technical standards with the standards_* tools (RFCs, W3C, WHATWG, NIST, OASIS, ECMAScript, OpenAPI, and more). Use before saying what a spec requires or that it is silent, before quoting a clause or calling a draft a standard, when moving citations to a newer document, when two specs define one term, or when a search comes back empty.
license: Apache-2.0
metadata:
  author: cyanheads
  version: "1.3"
---

## Gates

### Before saying that a spec is silent

1. Search inside the document: `standards_search_sections` with it named in `documents`. This also finds words in algorithm steps, notes, and examples, which the list of requirements leaves out.
2. List its requirements with `standards_list_requirements`, filtered by the word in `contains`, then by a broader or related one (`retry`, then `idempotent`). Other forms of a word match too. Put it in double quotes when they get in the way, as `original` does for `"origin"`.
3. Read `not_listed`. `count` is for the whole document, or for the sections you named. `count_with_words` is for your word, and `sections` says where. In the Fetch Standard one listed requirement mentions `redirect`, and about 60 algorithm steps do. Read those sections, since the rule is probably there.
4. Read the documents in `updated_by`. Their changes are not in the text.
5. Look for a document that extends the spec without updating it. RFC 9110 has no section on status 429 and nothing in `updated_by`: RFC 6585 defines it. `standards_search_documents` finds such a document by its subject ("HTTP status codes"), even before the index has filled.

Say what was checked and found. An empty list alone does not show that a spec allows something.

### Before quoting

- Read the clause with `standards_get_sections` and give the `version` it came from. A WHATWG text changes at the same address, so give the date as well.
- Leave the errata on. A `verified` or `held` erratum is a correction the publisher accepts. Quote the text as printed and put the correction beside it, since the text of an RFC never changes.
- Look in `updated_by` for a document that changes this clause.

### Before calling something a standard

`is_current: true` says that nothing has replaced a text. The newest version of an Internet-Draft or a W3C Working Draft has it too. Read `is_draft` and `status` beside it.

### Reading keywords

- In a document that cites BCP 14, only capitals carry the special meaning. CSS specs, WHATWG, and GraphQL give it to the lowercase words too.
- Read the document’s own convention for NIST publications. A definition of “shall” can leave “may” as ordinary prose.
- For OpenTelemetry attributes, read the table in `standards_get_sections`. A row can say `Required` without a BCP 14 keyword. Check the stability cell separately.
- Algorithm steps in WHATWG, ECMAScript, and GraphQL specs carry no keyword and are still requirements.
- `convention` in the result of `standards_list_requirements` quotes what the document declares, and `lowercase_counts` says how its lowercase words were read.

### Reading an empty result

`standards_search_sections` and `standards_find_definitions` report what they covered, on the first page:

- **`coverage`**: with `complete: false`, only part of that publisher was searched, and an empty result says nothing about the rest. Don't wait for the index to fill: name the likely documents in `documents`, and they are read for the call.
- **`complete: true`** still leaves out Internet-Drafts, W3C Notes, OASIS Committee Specifications, and some older editions. Find one with `standards_search_documents`, then name it in `documents`.
- **`not_searched`** lists only documents that you named or that the search tried to read. When it is empty, unread documents can still be missing: `coverage` has them.
- **`superseded_matches`** counts matches in documents that are no longer current, among those already searched. It is always 0 when `documents` is given, since named documents are searched whether they are current or not.

`standards_search_documents` searches titles, abstracts, and keywords in the publishers' lists, so it doesn't depend on the index. Its notice names lists still loading and those that failed. With `total: 0`, its results have only some of the words: read `missing_words` before taking one for an answer.

Text from a PDF can have letters missing. FIPS 197 reads "Finite feld" here, so a search for "finite field" misses it. Try each word alone before giving up on a NIST document.

`text: link_only` on a document means that this server has none of its text, as with SAML 1.1. An empty result says nothing about it: give its `url`.

## Workflows

### Moving citations to a newer document

1. Check the old citations together with `standards_get_documents`. For a document that was replaced, `current_sections` shows where each cited section is now.
   - It is empty when no section pairs. Search the documents in `superseded_by` for the words of the rule: RFC 2616 §8.2.2 has no pair, and its rule is in RFC 9112 §9.5.
   - When the notice says it was not checked, call again in a minute.
   - A document that is still current has none, even when `newer_in_series` names a later one. WCAG 2.1 is such a document. Go on to step 2.
2. Compare the cited sections with `standards_compare_versions`, with `detail` set to `statements`, to see which requirements differ. For the publisher’s own account, follow `stated_changes_next_offset` without a row cursor. A row cursor continues only the section comparison.
3. Read both clauses before changing the citation. The same number or heading does not promise the same rule. SP 800-53 AC-2(3) disables inactive accounts in Rev. 4. In Rev. 5 it also disables accounts that have expired, that no longer belong to a user, or that violate policy.

### One term in two specs

Find the term with `standards_find_definitions`, naming the specs in `documents`, and compare the results by `document` and `defined_for`. One spec can define a word several times: in the Fetch Standard, `origin` is defined for a request and for a connection. Publishers also define the same word differently on purpose, so quote the definition of the spec in question.

RFC definitions come from terminology sections and from running-text defining sentences (`basis: in_text`), so a spec can still explain a term in prose without triggering either and give no result. Then read the sections in `sections_with_heading`, whose heading is the term. For `origin` in RFC 6454 that is §3.2, and §4 has how the origin of a URI is worked out. When there are none, search the term in quotes with `standards_search_sections`.
