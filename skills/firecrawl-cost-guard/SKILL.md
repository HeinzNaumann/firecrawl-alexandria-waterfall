---
name: firecrawl-cost-guard
description: Enforce a zero-waste B2B enrichment waterfall when using Firecrawl and Alexandria MCP tools. Always discover public legal/team contacts before spending credits, cap max_credits on every call, skip mobile lookups unless requested, and batch domains properly.
---

# Firecrawl + Alexandria Cost-Guard Skill

Use this workflow whenever an agent needs to find decision-makers, emails, or company intel using Firecrawl and Alexandria without wasting credits.

## Core Guardrails

1. **Check balance first:** Call `firecrawl_credit_usage` (`view: "current"`) before running batch enrichment.
2. **Stage 0 is free:** Before calling paid Alexandria endpoints, check the target domain's public `/impressum`, `/aviso-legal`, `/legal`, `/about`, or `/team` pages via HTTP (or `firecrawl_scrape` with `onlyMainContent: true` if JS-rendered). EU/DE/ES sites legally publish Managing Directors (`Geschäftsführer`, `Administrador`, `Founder`) on these pages.
3. **Never pay twice for discovery:**
   - If you already have a person's name + domain (from Stage 0, a registry, or a user list), **skip `people_company_search`** and call `people_company_enrich` directly.
   - Only use `people_company_search` when you have zero decision-maker names for a domain.
4. **Always set `max_credits`:** Pass an explicit `max_credits` on every `people_company_search` and `people_company_enrich` call.
5. **Skip `mobile` by default:** Only request `contact_fields: ["work_email"]`. Phone lookups are the costliest step; add `"mobile"` only when the user explicitly needs phone numbers.
6. **Batch to reduce overhead:**
   - `people_company_search`: batch up to **25** `company_domains` per call with `seniority: ["owner", "founder", "c_suite", "director"]`.
   - `people_company_enrich`: batch up to **10** records per call.
7. **Explore Alexandria for free:** `alexandria_library_search` costs **0 credits**. Check provider contracts and pricing before calling `alexandria_library_read`.

## Recommended Pay-on-Hit Fallback Order

When you only want a specific low-cost provider that charges **0 credits on misses**:

1. `hunter/companies/emails` — domain-level email discovery (~10 cr on hit)
2. `findymail/people/email-find` — verified work email (~20 cr on hit)
3. `prospeo/people/email-find` — secondary email finder (~25 cr on hit)
4. `dropcontact/people/email-find` — strong EU/DE/ES coverage (~35 cr on hit)

