import type { PageContacts } from "./legal-extractor.ts";

export interface DomainTargetInput {
  domain: string;
  knownDecisionMaker?: string;
  knownEmail?: string;
  publicContacts?: PageContacts;
}

export interface AlexandriaWaterfallOptions {
  totalBudgetCredits: number;
  includeMobile?: boolean;
  verifiedOnly?: boolean;
  seniority?: string[];
}

export interface EnrichCallPlan {
  tool: "people_company_enrich";
  arguments: {
    people: Array<{ name: string; domain: string }>;
    contact_fields: Array<"work_email" | "mobile">;
    profile: true;
    verified_only: boolean;
    max_credits: number;
  };
  reason: string;
}

export interface SearchCallPlan {
  tool: "people_company_search";
  arguments: {
    entity: "person";
    filters: {
      company_domains: string[];
      seniority: string[];
    };
    limit: number;
    max_credits: number;
  };
  reason: string;
}

export interface FallbackProviderStep {
  tool: "alexandria_library_read";
  provider: string;
  capability: string;
  note: string;
}

export interface WaterfallSummary {
  totalDomains: number;
  resolvedFreeFromPublicPages: string[];
  skippedAlreadyComplete: string[];
  enrichCalls: EnrichCallPlan[];
  searchCalls: SearchCallPlan[];
  payOnHitFallbacks: FallbackProviderStep[];
  budget: {
    totalBudgetCredits: number;
    allocatedMaxCredits: number;
    estimatedNaiveCreditsWithoutWaterfall: number;
    estimatedCreditsSaved: number;
  };
}

const DEFAULT_SENIORITY = ["owner", "founder", "c_suite", "director"];

const PAY_ON_HIT_FALLBACKS: FallbackProviderStep[] = [
  {
    tool: "alexandria_library_read",
    provider: "hunter",
    capability: "companies/emails",
    note: "Domain-level email discovery first (~10 credits on hit, 0 on miss).",
  },
  {
    tool: "alexandria_library_read",
    provider: "findymail",
    capability: "people/email-find",
    note: "Verified work email lookup (~20 credits on hit, 0 on miss).",
  },
  {
    tool: "alexandria_library_read",
    provider: "prospeo",
    capability: "people/email-find",
    note: "Secondary email finder (~25 credits on hit, 0 on miss).",
  },
  {
    tool: "alexandria_library_read",
    provider: "dropcontact",
    capability: "people/email-find",
    note: "Strong EU/ES/DE fallback (~35 credits on hit, 0 on miss).",
  },
];

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function sameDomainEmail(email: string, domain: string): boolean {
  const emailDomain = email.split("@")[1]?.toLowerCase() ?? "";
  return emailDomain === domain || emailDomain.endsWith(`.${domain}`);
}

export function planAlexandriaWaterfall(
  targets: DomainTargetInput[],
  options: AlexandriaWaterfallOptions
): WaterfallSummary {
  const contactFields: Array<"work_email" | "mobile"> = options.includeMobile
    ? ["work_email", "mobile"]
    : ["work_email"];
  const verifiedOnly = options.verifiedOnly ?? true;
  const seniority = options.seniority?.length ? options.seniority : DEFAULT_SENIORITY;

  const skippedAlreadyComplete: string[] = [];
  const resolvedFreeFromPublicPages: string[] = [];
  const peopleToEnrich: Array<{ name: string; domain: string }> = [];
  const domainsToSearch: string[] = [];

  for (const target of targets) {
    const domain = target.domain.toLowerCase();
    if (target.knownDecisionMaker && target.knownEmail) {
      skippedAlreadyComplete.push(domain);
      continue;
    }

    const publicDms = target.publicContacts?.decisionMakers ?? [];
    const publicDirect = (target.publicContacts?.directEmails ?? []).filter((e) =>
      sameDomainEmail(e, domain)
    );

    const bestName = target.knownDecisionMaker || publicDms[0]?.name;

    // Already found both a named decision-maker and a direct corporate email on public pages.
    if (bestName && publicDirect.length > 0) {
      resolvedFreeFromPublicPages.push(domain);
      continue;
    }

    // Known name -> skip people_company_search and go straight to people_company_enrich.
    if (bestName) {
      peopleToEnrich.push({ name: bestName, domain });
      continue;
    }

    domainsToSearch.push(domain);
  }

  let remainingBudget = Math.max(0, Math.floor(options.totalBudgetCredits));
  const enrichCalls: EnrichCallPlan[] = [];
  const searchCalls: SearchCallPlan[] = [];

  // 1. Allocate budget first to known decision-makers (higher conversion, skips search step).
  const enrichBatches = chunk(peopleToEnrich, 10);
  for (const batch of enrichBatches) {
    if (remainingBudget <= 0) break;
    const perPersonCap = options.includeMobile ? 60 : 25;
    const batchCap = Math.min(remainingBudget, batch.length * perPersonCap);
    remainingBudget -= batchCap;
    enrichCalls.push({
      tool: "people_company_enrich",
      arguments: {
        people: batch,
        contact_fields: contactFields,
        profile: true,
        verified_only: verifiedOnly,
        max_credits: batchCap,
      },
      reason: `Direct enrich for ${batch.length} named decision-maker(s) discovered via public/legal pages (skips people_company_search).`,
    });
  }

  // 2. Allocate remaining budget to domain discovery searches (max 25 domains per call).
  const searchBatches = chunk(domainsToSearch, 25);
  for (const batch of searchBatches) {
    if (remainingBudget <= 0) break;
    const batchCap = Math.min(remainingBudget, batch.length * 15);
    remainingBudget -= batchCap;
    searchCalls.push({
      tool: "people_company_search",
      arguments: {
        entity: "person",
        filters: {
          company_domains: batch,
          seniority,
        },
        limit: Math.min(100, batch.length * 2),
        max_credits: batchCap,
      },
      reason: `Seniority-filtered search (${seniority.join(", ")}) for ${batch.length} domain(s) with no public decision-maker found.`,
    });
  }

  const allocatedMaxCredits = options.totalBudgetCredits - remainingBudget;
  // Naive baseline: calling people_company_search + people_company_enrich with mobile + unverified waste (~85 cr/domain).
  const estimatedNaiveCreditsWithoutWaterfall = targets.length * 85;
  const estimatedCreditsSaved = Math.max(
    0,
    estimatedNaiveCreditsWithoutWaterfall - allocatedMaxCredits
  );

  return {
    totalDomains: targets.length,
    resolvedFreeFromPublicPages,
    skippedAlreadyComplete,
    enrichCalls,
    searchCalls,
    payOnHitFallbacks: PAY_ON_HIT_FALLBACKS,
    budget: {
      totalBudgetCredits: options.totalBudgetCredits,
      allocatedMaxCredits,
      estimatedNaiveCreditsWithoutWaterfall,
      estimatedCreditsSaved,
    },
  };
}

