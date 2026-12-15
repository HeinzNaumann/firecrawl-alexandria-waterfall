#!/usr/bin/env node
import { extractContactsFromPage } from "./legal-extractor.ts";
import { discoverPublicContactsForDomain, normalizeDomain } from "./firecrawl-client.ts";
import { planAlexandriaWaterfall, type DomainTargetInput } from "./alexandria-planner.ts";

function printHelp(): void {
  console.log(`firecrawl-alexandria-waterfall

Usage:
  node src/cli.ts demo [--json]
  node src/cli.ts plan --domains a.com,b.de [--budget 150] [--live] [--include-mobile] [--json]

Commands:
  demo    Run an offline demonstration with realistic EN/ES/DE legal & team pages.
  plan    Check public legal/about pages first (0 credits via HTTP, Firecrawl fallback if --live)
          and output credit-capped Alexandria MCP payloads.

Flags:
  --domains <list>    Comma-separated domains
  --budget <credits>  Hard credit cap across the batch (default: 150)
  --live              Allow Firecrawl /v1/scrape fallback (requires FIRECRAWL_API_KEY)
  --include-mobile    Include expensive mobile lookups in contact_fields (off by default)
  --json              Print raw JSON plan instead of summary
`);
}

function runDemo(asJson: boolean): void {
  const samplePages: Array<{ domain: string; url: string; html: string }> = [
    {
      domain: "nordicbuilds.de",
      url: "https://nordicbuilds.de/impressum",
      html: `
        <html><body>
          <h1>Impressum</h1>
          <p>Nordic Builds GmbH</p>
          <p>Geschäftsführer: Lukas Weber</p>
          <p>E-Mail: l.weber@nordicbuilds.de | info@nordicbuilds.de</p>
          <p>Tel: +49 30 5550192</p>
        </body></html>
      `,
    },
    {
      domain: "solaris-estates.es",
      url: "https://solaris-estates.es/aviso-legal",
      html: `
        <html><body>
          <h2>Aviso Legal (LSSI-CE)</h2>
          <p>Directora General: Elena Morales</p>
          <p>Contacto general: contacto@solaris-estates.es</p>
        </body></html>
      `,
    },
    {
      domain: "acmecloud.io",
      url: "https://acmecloud.io/about",
      html: `
        <html><body>
          <p>AcmeCloud builds developer observability pipelines.</p>
          <p>Reach out at hello@acmecloud.io</p>
        </body></html>
      `,
    },
  ];

  const targets: DomainTargetInput[] = samplePages.map((sample) => ({
    domain: sample.domain,
    publicContacts: extractContactsFromPage(sample.html, sample.url),
  }));

  const plan = planAlexandriaWaterfall(targets, {
    totalBudgetCredits: 100,
    includeMobile: false,
    verifiedOnly: true,
  });

  if (asJson) {
    console.log(JSON.stringify({ targets, plan }, null, 2));
    return;
  }

  console.log("=== Firecrawl + Alexandria Waterfall Demo (0 live credits spent) ===\n");
  for (const t of targets) {
    const dm = t.publicContacts?.decisionMakers[0];
    const direct = t.publicContacts?.directEmails[0];
    console.log(
      `- ${t.domain}: owner=${dm ? `${dm.name} (${dm.role})` : "unknown"} | directEmail=${direct ?? "none"}`
    );
  }
  console.log("\n=== Routing & Credit Savings ===");
  console.log(`Resolved for FREE (0 Alexandria credits): ${plan.resolvedFreeFromPublicPages.join(", ") || "none"}`);
  console.log(`people_company_enrich calls: ${plan.enrichCalls.length}`);
  console.log(`people_company_search calls: ${plan.searchCalls.length}`);
  console.log(
    `Budget cap: ${plan.budget.allocatedMaxCredits}/${plan.budget.totalBudgetCredits} credits (est. saved vs naive: ~${plan.budget.estimatedCreditsSaved} credits)`
  );
  console.log("\n=== Ready-to-run MCP Payloads ===");
  console.log(JSON.stringify([...plan.enrichCalls, ...plan.searchCalls], null, 2));
}

async function runPlan(args: string[]): Promise<void> {
  const getFlagValue = (flag: string): string | undefined => {
    const idx = args.indexOf(flag);
    return idx >= 0 ? args[idx + 1] : undefined;
  };

  const domainsArg = getFlagValue("--domains");
  if (!domainsArg) {
    console.error("Error: --domains is required (e.g. --domains acme.com,example.de)");
    process.exit(1);
  }

  const domains = domainsArg
    .split(",")
    .map(normalizeDomain)
    .filter(Boolean);
  const budget = Number(getFlagValue("--budget") ?? "150");
  const live = args.includes("--live");
  const includeMobile = args.includes("--include-mobile");
  const asJson = args.includes("--json");
  const firecrawlApiKey = process.env.FIRECRAWL_API_KEY;

  if (live && !firecrawlApiKey) {
    console.error("Warning: --live passed without FIRECRAWL_API_KEY; running direct HTTP only.");
  }

  const discoveries = [];
  for (const domain of domains) {
    const result = await discoverPublicContactsForDomain(domain, {
      allowFirecrawlFallback: live,
      firecrawlApiKey,
    });
    discoveries.push(result);
  }

  const stage0Credits = discoveries.reduce((acc, item) => acc + item.creditsUsed, 0);
  const targets: DomainTargetInput[] = discoveries.map((d) => ({
    domain: d.domain,
    publicContacts: d.contacts,
  }));

  const plan = planAlexandriaWaterfall(targets, {
    totalBudgetCredits: Math.max(0, budget - stage0Credits),
    includeMobile,
    verifiedOnly: true,
  });

  if (asJson) {
    console.log(JSON.stringify({ stage0Credits, discoveries, plan }, null, 2));
    return;
  }

  console.log(`Checked ${domains.length} domain(s). Stage 0 credits used: ${stage0Credits}`);
  console.log(`Resolved free from public pages: ${plan.resolvedFreeFromPublicPages.join(", ") || "none"}`);
  console.log(`Allocated Alexandria max_credits: ${plan.budget.allocatedMaxCredits}`);
  console.log(JSON.stringify([...plan.enrichCalls, ...plan.searchCalls], null, 2));
}

const [command, ...rest] = process.argv.slice(2);
if (!command || command === "--help" || command === "-h") {
  printHelp();
} else if (command === "demo") {
  runDemo(rest.includes("--json"));
} else if (command === "plan") {
  await runPlan(rest);
} else {
  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exit(1);
}

