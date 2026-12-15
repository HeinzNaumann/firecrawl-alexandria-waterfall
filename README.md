# firecrawl-alexandria-waterfall

Zero-waste B2B decision-maker enrichment and public legal-notice discovery for AI agents using **Firecrawl** and **Alexandria**.

Most AI enrichment workflows burn credits unnecessarily: they run `people_company_search` on every domain, request expensive `mobile` fields by default, and ignore public legal notices (`/impressum`, `/aviso-legal`, `/legal`, `/team`) where Managing Directors and Founders are already published in plain text.

This lightweight, zero-dependency TypeScript toolkit + Agent Skill implements a strict **4-stage cost-guarded waterfall**:

```text
Domain List
   │
   ▼
[Stage 0: Direct HTTP Legal/Team Discovery]  ──► 0 credits (finds EU/DE/ES legal owners & direct emails)
   │ (only if JS-rendered / blocked)
   ▼
[Stage 1: Firecrawl /v1/scrape Fallback]     ──► 1 credit (onlyMainContent: true)
   │
   ├── Named owner + direct email found? ──────► DONE (0 Alexandria credits spent)
   │
   ├── Named owner only? ──────────────────────► people_company_enrich (batch 10, work_email only, max_credits)
   │
   └── No owner found? ────────────────────────► people_company_search (batch 25, seniority filter, max_credits)
                                                        │
                                                        ▼
                                                 Pay-on-hit fallbacks via alexandria_library_read
                                                 (hunter -> findymail -> prospeo -> dropcontact)
```

## Why this works in practice

1. **EU/DE/ES Legal Notices are goldmines:** Under German TMG §5 (`Impressum`) and Spanish LSSI-CE (`Aviso Legal`), companies legally publish their Managing Director (`Geschäftsführer`, `Administrador`, `Director General`). Extracting that first lets you **skip `people_company_search`** and jump straight to `people_company_enrich` (or skip paid enrichment completely if a direct email is present).
2. **Strict credit guardrails:** Every planned Alexandria call includes an explicit `max_credits` cap, omits `mobile` unless `--include-mobile` is set, and batches domains cleanly (10 per `people_company_enrich`, 25 per `people_company_search`).
3. **Zero runtime dependencies:** Runs natively on Node.js `>=22.18.0` using built-in type stripping and `node:test`.

## Quickstart

```bash
git clone https://github.com/HeinzNaumann/firecrawl-alexandria-waterfall.git
cd firecrawl-alexandria-waterfall

# Run the offline demo (0 credits spent)
node src/cli.ts demo

# Run unit tests
node --test test/*.test.ts
```

## CLI Usage

### 1. Offline Demo

Inspects sample DE/ES/EN legal and about pages, resolves what it can for free, and outputs ready-to-run Alexandria MCP tool payloads:

```bash
node src/cli.ts demo
```

### 2. Plan a Real Domain Batch

Checks public legal/about pages first via plain HTTP (`0` credits), optionally falls back to Firecrawl `/v1/scrape` (`--live`, requires `FIRECRAWL_API_KEY`), and outputs the exact credit-capped Alexandria MCP calls:

```bash
# HTTP-only Stage 0 + dry-run Alexandria plan
node src/cli.ts plan --domains example.de,example.es --budget 150

# With live Firecrawl fallback for JS-heavy / protected pages
FIRECRAWL_API_KEY=fc-... node src/cli.ts plan --domains example.de,example.es --budget 150 --live

# Output raw JSON for agent pipelines
node src/cli.ts plan --domains example.de,example.es --budget 150 --json
```

## Using the Included Agent Skill

Copy [`skills/firecrawl-cost-guard/SKILL.md`](./skills/firecrawl-cost-guard/SKILL.md) into your project's skills directory (`.agent/skills/`, `.claude/skills/`, or `.codex/skills/`) so your AI agent automatically applies these credit guardrails before calling `people_company_search`, `people_company_enrich`, or `alexandria_library_read`.

## Project Structure

- `src/legal-extractor.ts` — HTML-to-text cleaner, entity decoder, direct vs. generic email classifier, and EN/ES/DE decision-maker extractor.
- `src/firecrawl-client.ts` — Same-origin legal/team URL discovery, direct HTTP fetch, and Firecrawl `/v1/scrape` fallback.
- `src/alexandria-planner.ts` — Budget allocator and batch planner for `people_company_enrich`, `people_company_search`, and pay-on-hit fallbacks.
- `src/cli.ts` — CLI entry point (`demo` and `plan`).
- `skills/firecrawl-cost-guard/SKILL.md` — Drop-in Agent Skill.
- `test/waterfall.test.ts` — Automated test suite.

## License

MIT — see [LICENSE](./LICENSE).
