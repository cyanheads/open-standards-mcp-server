# open-standards-mcp-server - Directory Structure

Generated on: 2027-01-02 05:59:42

```text
open-standards-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── changelog/
│   ├── 0.1.x/
│   ├── 0.2.x/
│   └── template.md
├── docs/
│   ├── sources/
│   │   ├── documents.md
│   │   ├── markdown.md
│   │   └── web.md
│   └── design.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── release-github.ts
│   └── tree.ts
├── skills/
│   └── open-standards-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── domain/
│   │   ├── reference/
│   │   │   ├── citation-examples.ts
│   │   │   ├── names.ts
│   │   │   ├── oasis-files.ts
│   │   │   ├── parse.ts
│   │   │   ├── patterns.ts
│   │   │   ├── resolve.ts
│   │   │   ├── urls.ts
│   │   │   └── versions.ts
│   │   ├── address.ts
│   │   ├── attribution.ts
│   │   ├── bodies.ts
│   │   ├── compare.ts
│   │   ├── currency.ts
│   │   ├── cursor.ts
│   │   ├── keyword-usage.ts
│   │   ├── keywords.ts
│   │   ├── model.ts
│   │   ├── reading.ts
│   │   ├── reference-sections.ts
│   │   ├── semantic-conventions.ts
│   │   ├── sentences.ts
│   │   ├── statements.ts
│   │   ├── statuses.ts
│   │   └── text.ts
│   ├── mcp-server/
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── standards-compare-versions.tool.ts
│   │       │   ├── standards-find-definitions.tool.ts
│   │       │   ├── standards-get-documents.tool.ts
│   │       │   ├── standards-get-sections.tool.ts
│   │       │   ├── standards-list-reference.tool.ts
│   │       │   ├── standards-list-requirements.tool.ts
│   │       │   ├── standards-search-documents.tool.ts
│   │       │   └── standards-search-sections.tool.ts
│   │       ├── render/
│   │       │   ├── card.ts
│   │       │   ├── coverage.ts
│   │       │   ├── errata.ts
│   │       │   ├── lines.ts
│   │       │   └── quote.ts
│   │       └── wire/
│   │           ├── call-scope.ts
│   │           ├── coverage.ts
│   │           ├── document-card.ts
│   │           ├── errata.ts
│   │           ├── inputs.ts
│   │           ├── known.ts
│   │           ├── limits.ts
│   │           ├── notices.ts
│   │           ├── one-text.ts
│   │           ├── section-ref.ts
│   │           ├── statement.ts
│   │           └── unresolved.ts
│   ├── services/
│   │   ├── catalog/
│   │   │   ├── catalog-reader.ts
│   │   │   ├── catalog-service.ts
│   │   │   ├── entry-facts.ts
│   │   │   ├── list-loader.ts
│   │   │   ├── list-plan.ts
│   │   │   └── shared-loads.ts
│   │   ├── comparison/
│   │   │   └── version-comparison.ts
│   │   ├── http/
│   │   │   ├── decode-text.ts
│   │   │   ├── host-client.ts
│   │   │   └── host-queue.ts
│   │   ├── index/
│   │   │   ├── backoff.ts
│   │   │   ├── fill-plan.ts
│   │   │   ├── fill-service.ts
│   │   │   ├── hosts.ts
│   │   │   ├── list-upkeep.ts
│   │   │   └── read-failure.ts
│   │   ├── library/
│   │   │   ├── citation-check.ts
│   │   │   ├── current-sections.ts
│   │   │   ├── document-errata.ts
│   │   │   ├── document-reader.ts
│   │   │   ├── held-text.ts
│   │   │   ├── library-service.ts
│   │   │   ├── merge-pages.ts
│   │   │   ├── one-document.ts
│   │   │   └── text-standing.ts
│   │   ├── requirements/
│   │   │   └── requirement-list.ts
│   │   ├── search/
│   │   │   ├── definition-service.ts
│   │   │   ├── described-documents.ts
│   │   │   ├── document-search.ts
│   │   │   ├── passages.ts
│   │   │   ├── search-reads.ts
│   │   │   ├── search-service.ts
│   │   │   └── walk-cursor.ts
│   │   ├── sources/
│   │   │   ├── ietf-rfc/
│   │   │   │   ├── errata.ts
│   │   │   │   └── rfc-index.ts
│   │   │   ├── mcp/
│   │   │   │   ├── extensions.ts
│   │   │   │   └── site.ts
│   │   │   ├── nist/
│   │   │   │   ├── glossary.ts
│   │   │   │   ├── list.ts
│   │   │   │   ├── oscal.ts
│   │   │   │   ├── pages.ts
│   │   │   │   └── pdf.ts
│   │   │   ├── oasis/
│   │   │   │   ├── committee-list.ts
│   │   │   │   ├── committee.ts
│   │   │   │   ├── dita.ts
│   │   │   │   ├── html.ts
│   │   │   │   ├── list.ts
│   │   │   │   ├── pdf.ts
│   │   │   │   └── saml.ts
│   │   │   ├── openid/
│   │   │   │   ├── list.ts
│   │   │   │   └── page.ts
│   │   │   ├── opentelemetry/
│   │   │   │   └── release-pages.ts
│   │   │   ├── shared/
│   │   │   │   ├── markdown/
│   │   │   │   │   ├── anchors.ts
│   │   │   │   │   ├── inline-text.ts
│   │   │   │   │   └── parser.ts
│   │   │   │   ├── pdf/
│   │   │   │   │   ├── by-height.ts
│   │   │   │   │   ├── contents.ts
│   │   │   │   │   ├── divided-run.ts
│   │   │   │   │   ├── font-text.ts
│   │   │   │   │   ├── furniture.ts
│   │   │   │   │   ├── headings.ts
│   │   │   │   │   ├── hidden-text.ts
│   │   │   │   │   ├── hyphens.ts
│   │   │   │   │   ├── join-blocks.ts
│   │   │   │   │   ├── joined-tables.ts
│   │   │   │   │   ├── list-marks.ts
│   │   │   │   │   ├── lists.ts
│   │   │   │   │   ├── notes.ts
│   │   │   │   │   ├── outline.ts
│   │   │   │   │   ├── page-block.ts
│   │   │   │   │   ├── page-content.ts
│   │   │   │   │   ├── page-rows.ts
│   │   │   │   │   ├── page-rules.ts
│   │   │   │   │   ├── ruled-table.ts
│   │   │   │   │   ├── section-number.ts
│   │   │   │   │   ├── sections.ts
│   │   │   │   │   ├── tagged-page.ts
│   │   │   │   │   ├── text-lines.ts
│   │   │   │   │   ├── untagged-contents.ts
│   │   │   │   │   ├── untagged-measures.ts
│   │   │   │   │   ├── untagged-page.ts
│   │   │   │   │   └── untagged-table.ts
│   │   │   │   ├── profiles/
│   │   │   │   │   ├── bikeshed.ts
│   │   │   │   │   ├── commonmark.ts
│   │   │   │   │   ├── dita.ts
│   │   │   │   │   ├── docbook.ts
│   │   │   │   │   ├── ecmarkup.ts
│   │   │   │   │   ├── respec.ts
│   │   │   │   │   ├── sp800-63.ts
│   │   │   │   │   ├── spec-md.ts
│   │   │   │   │   ├── word-export.ts
│   │   │   │   │   ├── xml2rfc-legacy.ts
│   │   │   │   │   ├── xml2rfc.ts
│   │   │   │   │   └── xmlspec.ts
│   │   │   │   ├── broken.ts
│   │   │   │   ├── document-notices.ts
│   │   │   │   ├── fetch-page.ts
│   │   │   │   ├── formula.ts
│   │   │   │   ├── github-archive.ts
│   │   │   │   ├── github-documents.ts
│   │   │   │   ├── github.ts
│   │   │   │   ├── html-pages.ts
│   │   │   │   ├── html-reader.ts
│   │   │   │   ├── html-walk.ts
│   │   │   │   ├── markdown-reader.ts
│   │   │   │   ├── one-line.ts
│   │   │   │   ├── page-furniture.ts
│   │   │   │   ├── page-text.ts
│   │   │   │   ├── pdf-reader.ts
│   │   │   │   ├── printed-blocks.ts
│   │   │   │   ├── printed-contents.ts
│   │   │   │   ├── printed-lines.ts
│   │   │   │   ├── printed-outline.ts
│   │   │   │   ├── section-roles.ts
│   │   │   │   ├── superscript.ts
│   │   │   │   ├── typescript-types.ts
│   │   │   │   ├── unique-ids.ts
│   │   │   │   └── word-html.ts
│   │   │   ├── w3c/
│   │   │   │   ├── api.ts
│   │   │   │   ├── chapters.ts
│   │   │   │   ├── document.ts
│   │   │   │   └── page-survey.ts
│   │   │   ├── cloudevents.ts
│   │   │   ├── commonmark.ts
│   │   │   ├── ecma.ts
│   │   │   ├── graphql.ts
│   │   │   ├── ietf-draft.ts
│   │   │   ├── ietf-rfc.ts
│   │   │   ├── json-schema.ts
│   │   │   ├── mcp.ts
│   │   │   ├── nist.ts
│   │   │   ├── oasis.ts
│   │   │   ├── oci.ts
│   │   │   ├── openapi.ts
│   │   │   ├── openid.ts
│   │   │   ├── opentelemetry.ts
│   │   │   ├── registry.ts
│   │   │   ├── source-adapter.ts
│   │   │   ├── w3c.ts
│   │   │   ├── webref.ts
│   │   │   └── whatwg.ts
│   │   ├── store/
│   │   │   ├── catalog-store.ts
│   │   │   ├── database.ts
│   │   │   ├── definition-store.ts
│   │   │   ├── document-store.ts
│   │   │   ├── lease.ts
│   │   │   ├── schema.ts
│   │   │   └── search-store.ts
│   │   └── services.ts
│   └── index.ts
├── tests/
│   ├── config/
│   │   ├── server-config.test.ts
│   │   └── surfaces.test.ts
│   ├── domain/
│   │   ├── reference/
│   │   │   ├── names.test.ts
│   │   │   ├── oasis-files.test.ts
│   │   │   ├── parse.test.ts
│   │   │   ├── patterns.test.ts
│   │   │   ├── protocols.test.ts
│   │   │   ├── resolve.test.ts
│   │   │   ├── urls.test.ts
│   │   │   └── versions.test.ts
│   │   ├── address.test.ts
│   │   ├── attribution.test.ts
│   │   ├── bodies.test.ts
│   │   ├── compare.test.ts
│   │   ├── currency.test.ts
│   │   ├── cursor.test.ts
│   │   ├── keywords.test.ts
│   │   ├── reading.test.ts
│   │   ├── reference-sections.test.ts
│   │   ├── sentences.test.ts
│   │   ├── statements.test.ts
│   │   ├── statuses.test.ts
│   │   └── text.test.ts
│   ├── fixtures/
│   │   ├── cut-pdf.py
│   │   └── README.md
│   ├── fuzz/
│   │   ├── html-reader.fuzz.test.ts
│   │   ├── markdown-reader.fuzz.test.ts
│   │   ├── merge-pages.fuzz.test.ts
│   │   ├── page-text.fuzz.test.ts
│   │   ├── passages.fuzz.test.ts
│   │   ├── pdf-lines.fuzz.test.ts
│   │   ├── pdf-tables.fuzz.test.ts
│   │   ├── reference.fuzz.test.ts
│   │   ├── render.fuzz.test.ts
│   │   ├── requirements-and-versions.fuzz.test.ts
│   │   ├── statements.fuzz.test.ts
│   │   └── untagged-pages.fuzz.test.ts
│   ├── helpers/
│   │   ├── cpu-cost.ts
│   │   ├── ecma-site.ts
│   │   ├── fake-hosts.ts
│   │   ├── fixtures.ts
│   │   ├── listed-entries.ts
│   │   ├── markdown-words.ts
│   │   ├── mcp-repository.ts
│   │   ├── nist-site.ts
│   │   ├── oasis-list.ts
│   │   ├── oci-repositories.ts
│   │   ├── page-words.ts
│   │   ├── pdf-blocks.ts
│   │   ├── pdf-pages.ts
│   │   ├── pdf-rows.ts
│   │   ├── plain-pdf.ts
│   │   ├── printed-page.ts
│   │   ├── small-catalog.ts
│   │   ├── small-pdf.ts
│   │   ├── table-pages.ts
│   │   ├── untagged-pages.ts
│   │   ├── w3c-api.ts
│   │   └── whatwg-site.ts
│   ├── integration/
│   │   ├── address-cost.int.test.ts
│   │   ├── fill-child.ts
│   │   ├── fill-processes.int.test.ts
│   │   ├── host-client.int.test.ts
│   │   ├── search-walk-end.int.test.ts
│   │   ├── start.int.test.ts
│   │   ├── store-child.ts
│   │   ├── store-lock.int.test.ts
│   │   └── store-processes.int.test.ts
│   ├── live/
│   │   ├── answers.test.ts
│   │   └── vitest.config.ts
│   ├── mcp-server/
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── erratum-citations.test.ts
│   │       │   ├── input-schemas.test.ts
│   │       │   ├── nist-legacy-urls.test.ts
│   │       │   ├── opentelemetry.tool.test.ts
│   │       │   ├── standards-compare-versions.no-clamping.test.ts
│   │       │   ├── standards-compare-versions.texts.test.ts
│   │       │   ├── standards-compare-versions.tool.test.ts
│   │       │   ├── standards-find-definitions.tool.test.ts
│   │       │   ├── standards-get-documents.no-clamping.test.ts
│   │       │   ├── standards-get-documents.reads.test.ts
│   │       │   ├── standards-get-documents.rest.test.ts
│   │       │   ├── standards-get-documents.tool.test.ts
│   │       │   ├── standards-get-sections.beside.test.ts
│   │       │   ├── standards-get-sections.documents.test.ts
│   │       │   ├── standards-get-sections.no-clamping.test.ts
│   │       │   ├── standards-get-sections.rest.test.ts
│   │       │   ├── standards-get-sections.tool.test.ts
│   │       │   ├── standards-list-reference.tool.test.ts
│   │       │   ├── standards-list-requirements.documents.test.ts
│   │       │   ├── standards-list-requirements.no-clamping.test.ts
│   │       │   ├── standards-list-requirements.tool.test.ts
│   │       │   ├── standards-search-documents.tool.test.ts
│   │       │   └── standards-search-sections.tool.test.ts
│   │       ├── render/
│   │       ├── wire/
│   │       │   ├── coverage.test.ts
│   │       │   ├── document-card.test.ts
│   │       │   ├── errata.test.ts
│   │       │   ├── inputs.test.ts
│   │       │   ├── limits-refused.test.ts
│   │       │   ├── notices.test.ts
│   │       │   ├── section-ref.test.ts
│   │       │   ├── statement.test.ts
│   │       │   └── unresolved.test.ts
│   │       ├── chains.test.ts
│   │       ├── compare-versions.ts
│   │       ├── list-requirements.ts
│   │       ├── look-up.ts
│   │       ├── no-clamping.ts
│   │       ├── paged.ts
│   │       ├── pasted-text.test.ts
│   │       ├── read-back.ts
│   │       ├── read-sections.ts
│   │       ├── shelf.ts
│   │       ├── store-compat.test.ts
│   │       ├── tool-env.ts
│   │       └── tool-world.ts
│   └── services/
│       ├── catalog/
│       │   ├── catalog-service.test.ts
│       │   ├── catalog-world.ts
│       │   ├── editor-drafts.test.ts
│       │   ├── entry-facts.test.ts
│       │   ├── list-loader.test.ts
│       │   ├── list-plan.test.ts
│       │   ├── otel-lists.test.ts
│       │   └── shared-loads.test.ts
│       ├── http/
│       │   ├── decode-text.test.ts
│       │   ├── host-client.test.ts
│       │   └── host-queue.test.ts
│       ├── index/
│       │   ├── fill-plan.test.ts
│       │   ├── fill-service.test.ts
│       │   ├── fill-world.ts
│       │   ├── hosts.test.ts
│       │   ├── list-upkeep.test.ts
│       │   └── read-failure.test.ts
│       ├── library/
│       │   ├── citation-check.test.ts
│       │   ├── current-sections.test.ts
│       │   ├── document-errata.test.ts
│       │   ├── document-reader.test.ts
│       │   ├── held-text.test.ts
│       │   ├── library-service.pages.test.ts
│       │   ├── library-service.test.ts
│       │   ├── merge-pages.test.ts
│       │   ├── one-document.test.ts
│       │   └── text-standing.test.ts
│       ├── search/
│       │   ├── definition-service.test.ts
│       │   ├── described-documents.test.ts
│       │   ├── document-search.test.ts
│       │   ├── passages.test.ts
│       │   ├── search-reads.test.ts
│       │   ├── search-service.test.ts
│       │   ├── search-walks.test.ts
│       │   ├── search-world.ts
│       │   └── walk-cursor.test.ts
│       ├── sources/
│       │   ├── ietf-rfc/
│       │   │   ├── errata.test.ts
│       │   │   └── rfc-index.test.ts
│       │   ├── mcp/
│       │   │   ├── extensions.test.ts
│       │   │   ├── mcp-world.ts
│       │   │   └── site.test.ts
│       │   ├── nist/
│       │   │   ├── glossary.test.ts
│       │   │   ├── keywords.test.ts
│       │   │   ├── list.test.ts
│       │   │   ├── oscal.test.ts
│       │   │   ├── pages.test.ts
│       │   │   └── pdf.test.ts
│       │   ├── oasis/
│       │   │   ├── dita.test.ts
│       │   │   ├── html.test.ts
│       │   │   ├── list.test.ts
│       │   │   ├── pdf.test.ts
│       │   │   └── saml.test.ts
│       │   ├── openid/
│       │   │   └── list.test.ts
│       │   ├── shared/
│       │   │   ├── markdown/
│       │   │   │   ├── anchors.test.ts
│       │   │   │   ├── inline-text.test.ts
│       │   │   │   └── parser.test.ts
│       │   │   ├── pdf/
│       │   │   │   ├── by-height.test.ts
│       │   │   │   ├── contents.test.ts
│       │   │   │   ├── divided-run.test.ts
│       │   │   │   ├── font-text.test.ts
│       │   │   │   ├── furniture.test.ts
│       │   │   │   ├── headings.test.ts
│       │   │   │   ├── hidden-text.test.ts
│       │   │   │   ├── hyphens.test.ts
│       │   │   │   ├── join-blocks.test.ts
│       │   │   │   ├── joined-tables.test.ts
│       │   │   │   ├── list-marks.test.ts
│       │   │   │   ├── lists.test.ts
│       │   │   │   ├── notes.test.ts
│       │   │   │   ├── outline.test.ts
│       │   │   │   ├── page-rows.test.ts
│       │   │   │   ├── page-rules.test.ts
│       │   │   │   ├── ruled-table.test.ts
│       │   │   │   ├── section-number.test.ts
│       │   │   │   ├── sections.test.ts
│       │   │   │   ├── tagged-page.test.ts
│       │   │   │   ├── text-lines.test.ts
│       │   │   │   ├── untagged-contents.test.ts
│       │   │   │   ├── untagged-measures.test.ts
│       │   │   │   ├── untagged-page.documents.test.ts
│       │   │   │   ├── untagged-page.test.ts
│       │   │   │   └── untagged-table.test.ts
│       │   │   ├── profiles/
│       │   │   │   ├── bikeshed.test.ts
│       │   │   │   ├── commonmark.test.ts
│       │   │   │   ├── dita.test.ts
│       │   │   │   ├── docbook.test.ts
│       │   │   │   ├── ecmarkup.test.ts
│       │   │   │   ├── respec.test.ts
│       │   │   │   ├── sp800-63.test.ts
│       │   │   │   ├── spec-md.test.ts
│       │   │   │   ├── word-export.test.ts
│       │   │   │   ├── xml2rfc-legacy.json-schema.test.ts
│       │   │   │   ├── xml2rfc-legacy.test.ts
│       │   │   │   ├── xml2rfc.test.ts
│       │   │   │   └── xmlspec.test.ts
│       │   │   ├── document-notices.test.ts
│       │   │   ├── fetch-page.test.ts
│       │   │   ├── formula.test.ts
│       │   │   ├── github-documents.test.ts
│       │   │   ├── github.test.ts
│       │   │   ├── html-pages.test.ts
│       │   │   ├── html-reader.sections.test.ts
│       │   │   ├── html-reader.test.ts
│       │   │   ├── html-walk.test.ts
│       │   │   ├── markdown-reader.documents.test.ts
│       │   │   ├── markdown-reader.test.ts
│       │   │   ├── page-text.test.ts
│       │   │   ├── pdf-reader.documents.test.ts
│       │   │   ├── pdf-reader.test.ts
│       │   │   ├── printed-blocks.test.ts
│       │   │   ├── section-roles.test.ts
│       │   │   ├── superscript.test.ts
│       │   │   ├── typescript-types.test.ts
│       │   │   └── word-html.test.ts
│       │   ├── w3c/
│       │   │   ├── api.test.ts
│       │   │   ├── document.test.ts
│       │   │   ├── page-survey.test.ts
│       │   │   └── wcag.test.ts
│       │   ├── cloudevents.test.ts
│       │   ├── commonmark.test.ts
│       │   ├── ecma.test.ts
│       │   ├── graphql.test.ts
│       │   ├── ietf-draft.test.ts
│       │   ├── ietf-rfc.test.ts
│       │   ├── json-schema.test.ts
│       │   ├── mcp.changes.test.ts
│       │   ├── mcp.documents.test.ts
│       │   ├── mcp.limits.test.ts
│       │   ├── mcp.test.ts
│       │   ├── nist.test.ts
│       │   ├── oasis.documents.test.ts
│       │   ├── oasis.test.ts
│       │   ├── oci.documents.test.ts
│       │   ├── oci.test.ts
│       │   ├── openapi.test.ts
│       │   ├── openid.test.ts
│       │   ├── opentelemetry.test.ts
│       │   ├── registry.test.ts
│       │   ├── w3c.documents.test.ts
│       │   ├── w3c.test.ts
│       │   ├── webref.test.ts
│       │   └── whatwg.test.ts
│       ├── store/
│       │   ├── catalog-store.test.ts
│       │   ├── database.test.ts
│       │   ├── definition-store.test.ts
│       │   ├── document-store.test.ts
│       │   ├── lease.test.ts
│       │   ├── schema.test.ts
│       │   ├── search-store.test.ts
│       │   └── store-file.ts
│       └── services.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._
