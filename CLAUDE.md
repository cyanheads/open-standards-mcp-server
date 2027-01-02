# Developer Protocol

**Server:** @cyanheads/open-standards-mcp-server
**Version:** 0.2.2
**Framework:** [@cyanheads/mcp-ts-core](https://www.npmjs.com/package/@cyanheads/mcp-ts-core) `^0.13.29`
**Engines:** Bun ≥1.5.0, Node ≥24.0.0
**MCP SDK:** `@modelcontextprotocol/server` ^2.6.0
**Zod:** ^4.6.7
**Visibility:** public
**GitHub Issues:** yes — run `gh issue list` before starting; file what you don't fix
**Releases:** yes — version bump, dated changelog, annotated tag, GitHub Release
**Gate:** `bun run devcheck`
**Ships to:** npm, the MCP Registry, and GHCR, on release

> **Read the framework docs first:** `node_modules/@cyanheads/mcp-ts-core/CLAUDE.md` contains the full API reference — builders, Context, error codes, exports, patterns. This file covers server-specific conventions only.

---

## What This Server Is

Eight read-only tools over the published specifications of 15 publishers. It publishes the `open-standards-guide` skill and has no application resources or prompts. The reasons behind its shape are in [`docs/design.md`](docs/design.md). How each publisher's documents are listed, fetched, and parsed is in `docs/sources/`: [`web.md`](docs/sources/web.md) (IETF, W3C, WHATWG, Ecma, OpenID, OpenAPI, JSON Schema, GraphQL), [`documents.md`](docs/sources/documents.md) (NIST, OASIS, CommonMark), and [`markdown.md`](docs/sources/markdown.md) (MCP, CloudEvents, OCI, OpenTelemetry).

Two failures decide most questions here:

1. **Wrong text, or a wrong "current" flag, presented as right.** Text names the version it came from, and currency comes only from the publisher's own list.
2. **An empty result read as "the standard doesn't say so".** Every empty or partial result says what was searched and what was left out.

---

## Core Rules

- **Logic throws, framework catches.** Tool/resource handlers are pure — throw on failure, no `try/catch`. Plain `Error` is fine; the framework catches, classifies, and formats. Use error factories (`notFound()`, `validationError()`, etc.) when the error code matters.
- **Use `ctx.log`** for request-scoped logging. No `console` calls.
- **Storage is the server's own SQLite file**, reached through the stores in `src/services/store/`. It holds public documents, so it isn't kept per tenant, and no tool uses `ctx.state`.
- **Secrets in env vars only** — never hardcoded.
- **Cut noise.** Add only what earns its place: no speculative generality, no guards for states the framework already prevents (Zod-validated params, classified errors), no abstraction until a third caller proves it, no option nothing sets.
- **Close the loop on issues.** When implementing work tracked by a GitHub issue, comment on the issue with what landed and close it. Do both — a comment without a close leaves stale issues open; a close without a comment leaves no record of what shipped. The comment is for future readers — state the concrete changes, not the conversation that produced them.

### Rules of this server

- **Raise `parserVersion` when parsing changes what is stored.** Each adapter in `src/services/sources/` has one, and a stored text from an earlier one is parsed again. A change in a shared reader (`src/services/sources/shared/`) concerns every adapter that uses it. A change to what an adapter makes of its list needs nothing: a new version of the server reads every stored list again.
- **Raise `SCHEMA_VERSION` (`src/services/store/schema.ts`) when a table changes.** It is part of the file's name, and nothing migrates an existing file: installations start a new one and read every document again. `tests/services/store/schema.test.ts` fails when the SQL changes without it.
- **Every request goes through `HostClient`** (`src/services/http/host-client.ts`), which paces each host and keeps background reads to its `robots.txt`. It reads only hosts in `PUBLISHER_HOSTS`, so a new source needs a row there, with its crawl delay and disallowed paths. Never call `fetch` elsewhere.
- **Every address comes from the catalog or an adapter's constants, never from a caller.** A URL that a caller sends is compared with known addresses and not fetched.
- **One deadline per call.** A handler makes its scope with `callScope(ctx)` (45 seconds) and passes it to every service call. It carries the caller's cancellation too.
- **Never start the background fill in a test, a script, or a trial run.** It downloads every document from its publisher. Set `STANDARDS_INDEX=off` and point `STANDARDS_DATA_DIR` at a scratch folder. Over HTTP the fill starts with the server, and over stdio with the first search.
- **The publisher's text is never altered.** It goes out through `quote()` in `src/mcp-server/tools/render/quote.ts`, in a fence. Errata stand beside the text they correct.
- **Never guess currency.** An unknown status gives no `is_current`. Status terms are in `src/domain/statuses.ts`.
- **An adapter fetches and parses, and nothing else.** It never writes to the store, follows a chain of replacements, or decides whether a document is current. A page without the headings or rows it should have throws `source_unavailable`: a missing section must not look like a removed one.
- **`src/domain/` is pure.** It imports nothing from `services/` or `mcp-server/`, and does no I/O.
- **No text is cut to fit a size.** A page is as long as the caller's `limit`, and every list continues with a cursor.

---

## Patterns

### Tool

A handler reads its arguments, calls one service, collects notices, and maps the result to the wire. This is `standards_find_definitions`, shortened:

```ts
import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getServices } from '../../../services/services.js';
import { callScope } from '../wire/call-scope.js';
import { bodiesInput, cursorInput } from '../wire/inputs.js';
import { clampLimit, limitInput } from '../wire/limits.js';
import { Notices, noticeEnrichment, noticeTrailer } from '../wire/notices.js';

const PAGE = { standard: 10, cap: 1000 };

export const standardsFindDefinitions = tool('standards_find_definitions', {
  title: 'Find definitions in standards',
  description: 'Find how standards define a term, and compare definitions across specs. …',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    term: z.string().describe('The term, such as CORS-preflight request. …'),
    bodies: bodiesInput('Search only these publishers. …'),
    limit: limitInput(PAGE, 'definitions'),
    cursor: cursorInput(),
  }),
  output: outputSchema,
  enrichment: noticeEnrichment,
  enrichmentTrailer: noticeTrailer,
  errors: [
    { reason: 'invalid_input', code: JsonRpcErrorCode.ValidationError, when: '…', recovery: '…', thrownBy: 'service' },
  ],

  async handler(input, ctx) {
    const { definitions } = getServices();
    const { limit, notice } = clampLimit(input.limit, PAGE, ctx);
    const found = await definitions.find({ term: input.term, bodies: input.bodies, limit }, callScope(ctx));
    const notices = new Notices();
    notices.add(...searchNotices(found), notice);
    notices.send(ctx);
    return { total: found.total, definitions: found.definitions.map(toRow) };
  },

  format: (result) => [{ type: 'text', text: blocks(...result.definitions.map(definitionLines)) }],
});
```

- **Shared inputs, output fields, and mappings are in `src/mcp-server/tools/wire/`**, and the Markdown for them in `render/`. No tool maps a shared type by hand. Code is camelCase, and everything a caller sends or reads is snake_case.
- **`format()` carries the same data as `structuredContent`.** Every field in `output` must appear in the rendered text (enforced by the linter), labelled with its field name. Clients read one surface or the other.
- **`notice` is the only enrichment field.** Anything a caller acts on is a field in `output`, because `format()` can't see enrichment.

### Source adapter

One per publisher's source, implementing `SourceAdapter` (`src/services/sources/source-adapter.ts`) and listed once in `registry.ts`:

```ts
export const graphqlAdapter: SourceAdapter = {
  parserVersion: 1,
  lists: [{ id: 'graphql', bodies: ['graphql'], refreshHours: 24 }],
  async loadList(id, have, io) { /* the publisher's list → ListLoad */ },
  async read({ entry, version, have }, io) { /* one document → ReadResult */ },
};
```

`detail`, `versions`, `versionAt`, and `statedChanges` are optional. Pass `io` to every request, `io.http.text({ url }, io)`, since it holds the deadline and the lane. Read a page with `fetchPage()` (`shared/fetch-page.ts`), which makes the conditional request and fails when the address leads to another one, and report a page that isn't what it should be with `throw broken(url, message, cause?)` (`shared/broken.ts`). An adapter with one list ignores the `id` of `loadList`.

### Server config

`src/config/server-config.ts` parses four variables with `parseEnvConfig`, none of them required: `STANDARDS_DATA_DIR`, `STANDARDS_INDEX`, `STANDARDS_CLAMP_LIMITS`, and `GITHUB_TOKEN`. `createServices()` reads them in `setup()`, so a bad value stops the server with the framework's message. For env booleans use `z.stringbool()`, never `z.coerce.boolean()`, which reads `"false"` as true. `tests/config/surfaces.test.ts` checks that every surface names the same variables with the same defaults.

### Entry point

`src/index.ts` passes `createApp()` the tools, the `instructions`, `skills: 'skills'`, `sessionMode: 'stateless'` (no tool asks the caller for input), `usageReporting`, `setup: createServices`, and `teardown: closeServices`. `sessionMode`, the `Dockerfile`, `.env.example`, and the README's table say the same; keep them in agreement. `closeServices()` stops the fill, the documents, the lists, and the requests, releases the lease, and closes the database, within the framework's 10 seconds.

---

## Context

What the handlers here use of the unified `ctx` object. The `api-context` skill has the rest.

| Property | Description |
|:---------|:------------|
| `ctx.log` | Request-scoped logger — `.debug()`, `.info()`, `.notice()`, `.warning()`, `.error()`. Auto-correlates requestId, traceId, tenantId. Dual-sink: Pino **and** `notifications/message` to the client, so treat it as client-visible. |
| `ctx.enrich` | Success-path context. Used only through `Notices.send(ctx)`, which sets `notice`. Reaches `structuredContent` and `content[]`. |
| `ctx.fail` | Throws a failure declared in the tool's `errors`, typed against its reasons. |
| `ctx.signal` | `AbortSignal` for cancellation. `callScope(ctx)` joins it with the call's deadline. |
| `ctx.requestId` | Request ID — the one every log record of the call carries and its error envelope returns as `data.requestId`. |

---

## Errors

Handlers throw — the framework catches, classifies, and formats.

**Recommended: typed error contract.** Declare `errors: [{ reason, code, when, recovery, retryable?, severity?, thrownBy? }]` on `tool()` / `resource()` to receive `ctx.fail(reason, …)` typed against the reason union. TypeScript catches typos at compile time, `data.reason` is auto-populated for observability, linter enforces conformance against the handler body. `recovery` is required (≥ 5 words, lint-validated) — the single source of truth for the agent's next move. The framework puts it on the wire whenever a failure carrying that `reason` arrives without a hint — a bare `ctx.fail('reason')` or a service throw with `data: { reason }` — as `data.recovery.hint`, mirrored into `content[]` text unless the message already contains it verbatim; override with an explicit `{ recovery: { hint: '...' } }` when dynamic runtime context matters. A declared `retryable` reaches the same failures the same way, as `data.retryable`, unless the throw sets its own. Every error envelope also carries `data.requestId`, the id the server's log records for that call carry, and `content[]` closes with `(reason … · request <id>)`. Mark an entry the service layer throws with `thrownBy: 'service'` so `error-contract-unthrown` skips it — lint-only metadata, nothing at runtime reads it. Baseline codes (`InternalError`, `ServiceUnavailable`, `Timeout`, `ValidationError`, `SerializationError`, `RequestCancelled`) bubble freely and don't need declaring.

```ts
errors: [
  {
    reason: 'document_not_found',
    code: JsonRpcErrorCode.NotFound,
    when: 'The reference or the version matches nothing',
    recovery: 'Look the document up with standards_search_documents, then pass the id it returns.',
    thrownBy: 'service',
  },
],
```

**Declare contracts inline on each tool.** The contract is part of the tool's public surface, and one file should give the full picture. Don't extract a shared `errors[]` constant. The tools use six reasons, with the same meaning everywhere: `invalid_input`, `invalid_cursor`, `document_not_found`, `ambiguous_document`, `not_comparable`, and `source_unavailable`.

**Services have no `ctx.fail`.** They throw a factory from `@cyanheads/mcp-ts-core/errors` with the reason in its data, and the tool that declares the reason fills in the recovery:

```ts
throw serviceUnavailable(`${host} takes no more requests until ${retryAt}.`, {
  reason: 'source_unavailable',
  retryAt,
});
```

See framework CLAUDE.md and the `api-errors` skill for the classification table, all factories, and the contract reference.

---

## Structure

[`docs/tree.md`](docs/tree.md) lists every file.

```text
src/
  index.ts                    # createApp() entry point: tools, instructions, setup, teardown
  config/server-config.ts     # The server's four env vars (Zod schema)
  domain/                     # Pure: types (model.ts), currency, statuses, requirements, comparison, cursors
    reference/                # Citations: parsing, names, publishers' addresses, resolving
  services/
    services.ts               # createServices(), getServices(), closeServices()
    http/                     # HostClient: pacing per host, retries, robots.txt
    store/                    # The SQLite file: schema.ts, the lease, one store per kind of row
    catalog/                  # The publishers' lists: loading, refreshing, resolving a citation
    library/                  # Documents: opening, checking, errata, where a replaced section is now
    index/                    # The background fill: plan, hosts, back-off, list upkeep
    search/                   # Section, document, and definition search
    requirements/             # standards_list_requirements
    comparison/               # standards_compare_versions
    sources/                  # One adapter per source, registry.ts, source-adapter.ts (the contract)
      shared/                 # Readers for HTML (profiles/), Markdown, PDF, and printed text
  mcp-server/tools/
    definitions/              # Eight tool definitions (*.tool.ts)
    wire/                     # Shared inputs, limits, notices, output fields
    render/                   # Output fields to Markdown
skills/open-standards-guide/  # Published agent skill, served over MCP
tests/                        # Mirrors src/; excerpts of real pages in fixtures/, also fuzz/, integration/, live/
docs/                         # design.md, sources/, tree.md
```

---

## Tests

- **Nothing in `bun run test` reaches the network.** Tool tests start the real services over made-up publishers with `startTools()` (`tests/mcp-server/tools/tool-world.ts`). Import `tool-env.js` before anything else: it gives the file a store of its own and turns the index off before the configuration is read.
- **Adapter tests read excerpts of real pages** in `tests/fixtures/`. A new excerpt gets a row in `tests/fixtures/README.md`.
- **`bun run test:live` asks the publishers.** It builds the server and is not part of `test`. Run it after a change to fetching or parsing.

---

## Naming

| What | Convention | Example |
|:-----|:-----------|:--------|
| Files | kebab-case with suffix | `standards-get-sections.tool.ts` |
| Tool names | snake_case, `standards_` prefix | `standards_get_sections` |
| Directories | kebab-case | `src/services/sources/ietf-rfc/` |
| Descriptions | Single string or template literal, no `+` concatenation | `'Only documents of these publishers.'` |

---

## Skills

Two skill trees live at the project root, written for different readers:

| Tree | For | Written by |
|:-----|:----|:-----------|
| `framework-skills/` | The agent developing this server — framework skills (`metadata.audience: external`) plus any development-time skills of the server's own | `init` and the `maintenance` sync (framework skills); you (your own) |
| `skills/` | The agents that install the server and call its tools — tool chains, identifier sources, gates | You, deliberately, with the `add-skill` skill. Absent by default; usually none is needed |

Development skills are modular instructions. Read them directly when a task matches — e.g., `framework-skills/add-tool/SKILL.md` when adding a tool. `bun run list-skills` prints the full registry. Their directory is deliberately not `skills/`: Claude Code and Codex auto-load a plugin's root `skills/`, so a server that ships `.claude-plugin/` or `.codex-plugin/` would hand them to every agent that installs it.

A published skill in root `skills/` reaches plugin installs and the `.mcpb` bundle as-is, ships in the npm package and the Docker image, and reaches MCP clients when the server opts in with `createApp({ skills: 'skills' })`. `lint:packaging` validates the tree. This server publishes one, `open-standards-guide`: the checks to make before quoting a clause or calling a spec silent. When a tool change alters behavior it describes, update it in the same change.

**Agent skill directory:** Copy `framework-skills/` into the directory your agent discovers (Claude Code: `.claude/skills/`, others: equivalent). Skills then load as context without referencing `framework-skills/` paths. After framework updates, run the `maintenance` skill — Phase B re-syncs the agent directory.

Available skills:

| Skill | Purpose |
|:------|:--------|
| `setup` | Post-init project orientation |
| `design-mcp-server` | Design tool surface, resources, and services for a new server |
| `add-tool` | Scaffold a new tool definition |
| `add-app-tool` | Scaffold an MCP App tool + paired UI resource |
| `add-resource` | Scaffold a new resource definition |
| `add-prompt` | Scaffold a new prompt definition |
| `add-skill` | Author a skill the server publishes in root `skills/` for the agents that use it — when one earns its place, structure, validation, delivery |
| `add-service` | Scaffold a new service integration |
| `add-test` | Scaffold test file for a tool, resource, or service |
| `field-test` | Exercise tools/resources/prompts with real inputs, verify behavior, report issues |
| `tool-defs-analysis` | Read-only audit of MCP definition language across the surface — voice, leaks, defaults, recovery hints, output descriptions |
| `security-pass` | Audit server for MCP-flavored security gaps: output injection, scope blast radius, input sinks, tenant isolation |
| `code-simplifier` | Post-session cleanup against `git diff` — modernize syntax, consolidate duplication, align with the codebase |
| `polish-docs-meta` | Finalize docs, README, metadata, and agent protocol for shipping |
| `git-wrapup` | Land working-tree changes as a commit stack — version bump, changelog, verify, commit by concern, release commit on top. No tag, no push to main; opens the release PR when the project declares release PR mode |
| `release-pr-review` | Review pass on an open release PR — simplifier + correctness review, fixes as ordinary commits on top of the stack, PR body kept in sync. Release PR mode only |
| `release-and-publish` | Fast-forward merge (release PR mode) + tag + push + npm + MCP Registry + GH Release + Docker. Picks up from `git-wrapup` |
| `maintenance` | Investigate changelogs, adopt upstream changes, sync skills to agent dirs |
| `orchestrations` | Chain task skills into a gated multi-phase pipeline — build-out, QA-fix, update-ship — when you can spawn sub-agents |
| `report-issue-framework` | File a bug or feature request against `@cyanheads/mcp-ts-core` via `gh` CLI |
| `report-issue-local` | File a bug or feature request against this server's own repo via `gh` CLI |
| `techniques` | Catalog of response/data-shaping techniques — overflow handling, payload shaping, retrieval patterns |
| `api-auth` | Auth modes, scopes, JWT/OAuth |
| `api-canvas` | DataCanvas: register tabular data, run SQL, export, plus the `spillover()` helper for big result sets — Tier 3 opt-in |
| `api-config` | AppConfig, parseConfig, env vars |
| `api-context` | Context interface, RequestContext, logger, state, multi-round-trip input |
| `api-errors` | McpError, JsonRpcErrorCode, error patterns |
| `api-linter` | Definition linter rule catalog — invoked by `bun run lint:mcp` and `devcheck` |
| `api-mirror` | MirrorService: persistent self-refreshing local mirror (embedded SQLite + FTS5) of a bulk upstream dataset — Tier 3 opt-in |
| `api-services` | LLM, Speech, Graph services |
| `api-testing` | createMockContext, test patterns |
| `api-utils` | Formatting, parsing, security, pagination, scheduling, telemetry helpers |
| `api-telemetry` | OTel catalog: spans, metrics, completion logs, env config, cardinality rules |
| `api-workers` | Cloudflare Workers runtime |

**Chaining skills into pipelines.** When the user wants a multi-phase effort — build this server out, QA-and-fix the surface, update-and-ship — *and you can spawn sub-agents*, `framework-skills/orchestrations/SKILL.md` sequences the task skills above into a gated pipeline with verification at each step. Read it to drive the run. Optional: skip it if you can't orchestrate sub-agents, and ignore it entirely if you were *spawned* as one — you've already been scoped to a single phase.

When you complete a skill's checklist, check the boxes and add a completion timestamp at the end (e.g., `Completed: 2026-03-11`).

---

## Commands

**Runtime:** Scripts use Bun's native TypeScript execution — `bun run <cmd>` is the standard invocation. `npm run <cmd>` also works (npm delegates to bun).

| Command | Purpose |
|:--------|:--------|
| `bun run build` | Compile TypeScript |
| `bun run rebuild` | Clean + build |
| `bun run clean` | Remove build artifacts |
| `bun run devcheck` | Lint + format + typecheck + security + changelog sync |
| `bun run audit:fix` | `bun audit fix` — upgrade vulnerable packages to the lowest safe version within existing ranges (`--dry-run` previews, `--latest` rewrites ranges). First response when `devcheck` flags a transitive advisory; then `bun update <name>`, then `bun dedupe` |
| `bun run audit:refresh` | Delete `bun.lock` and reinstall. Last resort after `audit:fix`, `bun update <name>`, and `bun dedupe` — re-resolves every ranged dep (the framework pin included) and rewrites the lockfile as `lockfileVersion: 2` |
| `bun run lint:mcp` | Run the MCP definition linter standalone (rule catalog: `api-linter` skill) |
| `bun run lint:packaging` | Packaging surface checks — `package.json` `author`, `server.json`/`manifest.json` env-var parity, `.mcpbignore` coverage, plugin manifests, the published `skills/` tree, one `@opentelemetry/api` version for the framework and the OTel SDK (run by devcheck) |
| `bun run list-skills` | Print the skill registry |
| `bun run tree` | Generate directory structure doc |
| `bun run format` | Auto-fix formatting (safe fixes only) |
| `bun run format:unsafe` | Also apply Biome's unsafe autofixes — review the diff; they can change behavior |
| `bun run test` | Run tests (Vitest — use `bun run test`, not `bun test`) |
| `bun run test:live` | Build, then ask the built server seven questions that it answers from the publishers' sites. Not part of `test` |
| `bun run start:stdio` | Production mode (stdio) |
| `bun run start:http` | Production mode (HTTP) |
| `bun run changelog:build` | Regenerate `CHANGELOG.md` from `changelog/*.md` |
| `bun run test:coverage` | Run tests with a coverage report |
| `bun run changelog:check` | Verify `CHANGELOG.md` is in sync (used by devcheck) |
| `bun run release:github` | Create the GitHub Release from the annotated tag, with the `.mcpb` bundle attached |
| `bun run bundle` | Build, pack, and clean a `.mcpb` for one-click Claude Desktop install |

**CI is one file.** `.github/workflows/codeql.yml` (scaffolded) is the only GitHub Actions workflow: CodeQL is GitHub-owned end to end, and the file runs only while the repo's CodeQL *default setup* is turned off. Verification — `devcheck`, tests, the release gates — runs locally; don't add a workflow that re-runs it.

---

## Bundling

`npm run bundle` produces a `.mcpb` extension bundle for one-click install in Claude Desktop. `mcpb pack` reads `.mcpbignore`, not `.gitignore`, so every root path the bundle must not ship — source, tests, docs, caches, logs, agent docs, plugin manifests, gitignored local files — needs a root-anchored line there (`/docs/`, never `docs/`, which also strips `node_modules/*/docs/`); `lint:packaging` names each missing or unanchored line. Root `skills/` ships on purpose. The pack step is followed by `scripts/clean-mcpb.ts`, which prunes dev dependencies (`mcpb clean`) and strips five classes of `node_modules/**` content that root-anchored `.mcpbignore` patterns cannot reach: dependency-shipped agent docs — `framework-skills/`, `skills/`, `.claude/`, `.agents/`, `AGENTS.md`, and `CLAUDE.md` at a package's root, and `SKILL.md` anywhere (a `skills/` deeper in a package is runtime code and stays); platform-specific native bindings, which would otherwise lock the bundle to the platform it was packed on; node-gyp build output beside a `binding.gyp` (`config.gypi`, Makefiles, `obj.target/`, `.deps/`, object files and debug symbols), which records the packing machine's paths — compiled `*.node` addons stay; build-only package files — the framework's `changelog/`, `scripts/`, `templates/`, and config bases (`biome.json`, `vitest.config.base.mjs`, `config/tsconfig.base.json`), and `better-sqlite3`'s `deps/` and `src/` C sources; and dependency test suites — a `test/`, `tests/`, or `__tests__/` directory at a package's root, and `*.test.*` and `*.spec.*` scripts anywhere (a `tests/` deeper in a package can be runtime code and stays). A server using DataCanvas therefore ships a portable bundle without the DuckDB native — `@duckdb/node-api` is an optional peer loaded lazily, so canvas tools report an actionable install hint and every other tool works normally. MCPB is stdio-only — HTTP and Cloudflare Workers deployments are unaffected. Consumers who don't need it can delete `manifest.json` and `.mcpbignore`; `lint:packaging` skips cleanly.

**Adding an env var requires both files:** `server.json` (registry discovery, `environmentVariables[]`) and `manifest.json` (bundle install UX, `mcp_config.env` + `user_config`). `lint:packaging` (run by `devcheck`) verifies the env var names match, that every `user_config` option is wired into `mcp_config.env` as `"X": "${user_config.X}"` (the host substitutes nothing else — `"${X}"` reaches the server as that literal string), and that an optional string option carries `"default": ""`.

**README install badges** (Claude Desktop `.mcpb`, Codex, GitHub Copilot) and the `encodeURIComponent` config-generation command are ship-time concerns — run the `polish-docs-meta` skill, which carries the badge format, layout, and generation snippets in `framework-skills/polish-docs-meta/references/readme.md`.

---

## Changelog

Directory-based, grouped by minor series via the `.x` semver-wildcard convention. Source of truth: `changelog/<major.minor>.x/<version>.md` (e.g. `changelog/0.1.x/0.1.0.md`) — one file per release, shipped in the npm package. At release, author the per-version file with a concrete version and date, then run `npm run changelog:build` to regenerate the rollup. `changelog/template.md` is a **pristine format reference** — never edited or moved; read it for the frontmatter + section layout when scaffolding. `CHANGELOG.md` is a **navigation index** (header + link + summary per version), regenerated by `npm run changelog:build` — devcheck hard-fails on drift; never hand-edit it.

Each per-version file opens with YAML frontmatter:

```markdown
---
summary: "One-line headline, ≤350 chars"  # required — powers the rollup index
breaking: false                            # optional — true flags breaking changes
security: false                            # optional — true ONLY for a source-code security fix, never a dependency CVE bump
---

# 0.1.0 — YYYY-MM-DD
...
```

`breaking: true` renders a `· ⚠️ Breaking` badge — use it when consumers must update code on upgrade (signature changes, removed APIs, config renames). `security: true` renders a `· 🛡️ Security` badge and pairs with a `## Security` body section — set it only for a security fix in this server's *own source code*, never for a routine dependency or transitive CVE bump (record those under `## Dependencies`). When both are set, badges render `· ⚠️ Breaking · 🛡️ Security`.

`agent-notes` is an optional free-form field for maintenance agents processing the release downstream. Content here won't appear in the rendered CHANGELOG — it's consumed by agents running the `maintenance` skill. Use it for adoption instructions that don't fit the human-facing sections: new files to create, fields to populate, one-time migration steps. Omit entirely when there's nothing to say.

**Section order:** the Keep a Changelog sequence — Added, Changed, Deprecated, Removed, Fixed, Security — then `Dependencies` last. Include only sections with entries — don't ship empty headers.

**Tag annotations** render as GitHub Release bodies via `--notes-from-tag`. They must be structured markdown — never a flat comma-separated string. Subject omits the version number (GitHub prepends it). See `changelog/template.md` for the full format reference.

---

## Publishing

**Every release goes through a release PR, straight-through** — `git-wrapup`'s "Release PR mode", mode `straight-through`. One run: `git-wrapup` lands the commit stack on `release/<version>`, pushes it, and opens the PR (title = the release commit subject, body = the release digest: theme line, `## Changes`, `## Gates`, changelog link last); `release-and-publish` then fast-forwards `main` locally with `git merge --ff-only`, creates the tag on `main`'s tip, pushes `main` and the tag, deletes the branch, and publishes. A caller's brief may run a given release as `gated` instead — a `release-pr-review` pass on the open PR before `release-and-publish`. **Never merge through the GitHub UI or `gh pr merge`**: squash and rebase-merge are disabled in the repo settings because both rewrite the stack (rebase-merge also strips the SSH signatures), and a merge commit breaks the linear history.

Publish to npm, the MCP Registry, GHCR, and GitHub Releases with the `.mcpb` bundle. The npm identity is `@cyanheads/open-standards-mcp-server`; the registry identity is `io.github.cyanheads/open-standards-mcp-server`; the display name, Docker image, and bundle name are `open-standards-mcp-server`.

---

## Imports

```ts
// Framework — z is re-exported, no separate zod import needed
import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';

// Server's own code — relative, from the file that declares the symbol (no barrels)
import { getServices } from '../../../services/services.js';
```

---

## Checklist

- [ ] Zod schemas: all fields have `.describe()`, only JSON-Schema-serializable types (no `z.custom()`, `z.date()`, `z.bigint()`, `z.symbol()`, `z.void()`, `z.map()`, `z.set()`, `z.function()`, `z.nan()`; no `.transform()` in `output`, though one in `input` lists as its input type)
- [ ] Optional text and lists go through the helpers in `wire/inputs.ts`, so that a blank counts as not given
- [ ] JSDoc `@fileoverview` + `@module` on every file
- [ ] `ctx.log` for logging, the stores in `src/services/store/` for storage
- [ ] Handlers throw on failure — error factories or plain `Error`, no try/catch
- [ ] `format()` renders all data the LLM needs — different clients forward different surfaces (Claude Code → `structuredContent`, Claude Desktop → `content[]`); both must carry the same data
- [ ] Sources: raw/domain/output schemas reviewed against real upstream sparsity/nullability before finalizing required vs optional fields
- [ ] Sources: normalization and `format()` preserve uncertainty; do not fabricate facts from missing upstream data
- [ ] Sources: tests include at least one sparse payload case with omitted upstream fields
- [ ] Registered in the `createApp()` array in `src/index.ts`, or for an adapter in `src/services/sources/registry.ts`
- [ ] `parserVersion` raised if parsing changes what is stored, `SCHEMA_VERSION` if a table does
- [ ] A new host has its row in `PUBLISHER_HOSTS`, with the crawl delay and disallowed paths of its `robots.txt`
- [ ] Empty and partial results say what was searched and what was left out
- [ ] Tests use `createMockContext()` from `@cyanheads/mcp-ts-core/testing`, start no background fill, and reach no publisher
- [ ] `docs/sources/` updated when a source is listed, fetched, or parsed in another way
- [ ] `plugin.json` + `mcp.json` (Agent Plugins 1.0.0 — read by Codex, GitHub Copilot, VS Code, Kiro) populated — `plugin.json` `name` = the unscoped repo name (lowercase `a-z`, `0-9`, `-`, `.` only); `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords` from `package.json`; no other top-level field, `extensions` included. `mcp.json` holds one `"type": "stdio"` entry keyed by the unscoped name, `npx -y <full package name>`, and the same fixed `env` as `.codex-plugin/mcp.json`. Neither file carries a user-supplied variable (no `""`, no `${…}` besides `${PLUGIN_ROOT}`/`${PLUGIN_DATA}`): keys reach Codex through `.codex-plugin/mcp.json` `env_vars`, which works only while `.codex-plugin/plugin.json` keeps `"mcpServers": "./.codex-plugin/mcp.json"`
- [ ] `.codex-plugin/plugin.json` populated — `name`, `version`, `description`, `repository`, `license` from `package.json`; `interface.displayName` = the unscoped repo name (never the npm scope — `lint:packaging` enforces this); `interface.shortDescription` from `package.json` description
- [ ] `.codex-plugin/mcp.json` updated — server name key is the unscoped repo name; every user-supplied variable (API key, contact email, instance URL) is listed in `env_vars` so Codex forwards it from the user's environment. Never write `"KEY": ""` into `env` — an empty value replaces the user's exported key and is read as unset
- [ ] `.claude-plugin/plugin.json` populated — `name`, `version`, `description`, `author`, `repository`, `license`, `keywords` from `package.json`; inline `mcpServers` entry keyed by the unscoped repo name. Every user-supplied variable is declared under `userConfig` (`type`, `title`, `description`; `sensitive: true` for keys and tokens; `required: true` or `default: ""`) and referenced from `env` as `"KEY": "${user_config.<option>}"` — mirror the `user_config` block in `manifest.json`. Never write `"KEY": ""` into `env`
- [ ] Any new root dev path has a root-anchored line in `.mcpbignore`; `bun run bundle` and `lint:packaging` pass
- [ ] If the server publishes a skill in root `skills/`: `lint:packaging` passes, and `field-test` verified every gate and identifier claim in it against live tool behavior
- [ ] `npm run devcheck` passes
