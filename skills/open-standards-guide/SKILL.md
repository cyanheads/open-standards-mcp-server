---
name: open-standards-guide
description: Checks for answering from technical standards with the standards_* tools (RFCs, W3C, WHATWG, NIST, OASIS, ECMAScript, OpenAPI, and more). Use before saying what a spec requires or that it is silent, before quoting a clause, when moving citations to a newer document, when two specs define one term, or when a search comes back empty.
license: Apache-2.0
metadata:
  author: cyanheads
  version: "1.0"
---

## Gates

### Before saying that a spec is silent

1. Search the document with `standards_search_sections`.
2. List its requirements with `standards_list_requirements`, filtered by the word, then by a broader one.
3. Read `not_listed`. It counts what the list cannot show, such as algorithm steps that state a rule without a keyword.
4. Read the documents in `updated_by`. Their changes are not in the text.

Say what was checked and found. An empty list alone does not show that a spec allows something.

### Before quoting

- Read the clause with `standards_get_sections` and name the version it came from.
- Read the errata beside it. The text of an RFC never changes: a correction is in an erratum or in a later RFC.
- Look at `updated_by` for a document that changes this clause.

### Reading keywords

- BCP 14 gives lowercase words no special meaning. A document that doesn't cite it can mean something else by them.
- NIST FIPS states requirements with a lowercase "shall". CSS specs write the keywords in lowercase too.
- Steps in WHATWG and GraphQL specs carry no keyword and are still requirements.
- `convention` in the result of `standards_list_requirements` says what the document itself declares.

### Reading an empty result

- `coverage` says how many documents of each publisher were searched. The index fills over time.
- `not_searched` names documents that were left out, and says what to do about each.
- `superseded_matches` counts matches in documents that are no longer current.

## Workflows

### Moving citations to a newer document

1. Check the old citations together with `standards_get_documents`. For a document that is no longer current, `current_sections` shows where each cited section is now.
2. Compare the two texts with `standards_compare_versions`, with the detail set to statements, to see which requirements differ.
3. Read both clauses before changing the citation. The same heading does not promise the same rule.

### One term in two specs

Find the term with `standards_find_definitions` and compare the results by `document` and `defined_for`. Publishers define the same word differently on purpose, so quote the definition of the spec in question.
