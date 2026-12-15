import { extractContactsFromPage, type PageContacts } from "./legal-extractor.ts";

export interface FetchResult {
  url: string;
  content: string;
  via: "direct-http" | "firecrawl-scrape";
  creditsUsed: number;
}

export interface DomainDiscoveryResult {
  domain: string;
  pagesChecked: string[];
  creditsUsed: number;
  contacts: PageContacts;
}

const DEFAULT_CANDIDATE_PATHS = [
  "/impressum",
  "/aviso-legal",
  "/legal",
  "/legal-notice",
  "/about",
  "/team",
  "/contact",
];

const LEGAL_LINK_REGEX =
  /href=["']([^"']*(?:impressum|aviso-legal|legal|about|sobre-nosotros|equipo|team|kontakt|contact|contacto)[^"']*)["']/gi;

export function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0] ?? "";
}

export function discoverCandidateUrls(domain: string, homepageHtml?: string): string[] {
  const origin = `https://${domain}`;
  const urls = new Set<string>();

  if (homepageHtml) {
    for (const match of homepageHtml.matchAll(LEGAL_LINK_REGEX)) {
      const href = match[1];
      if (!href || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("#")) continue;
      try {
        const resolved = new URL(href, origin);
        if (normalizeDomain(resolved.hostname) === domain) {
          urls.add(resolved.toString());
        }
      } catch {
        // Ignore malformed links.
      }
    }
  }

  for (const path of DEFAULT_CANDIDATE_PATHS) {
    urls.add(`${origin}${path}`);
  }

  return Array.from(urls).slice(0, 6);
}

async function fetchDirectHttp(url: string, timeoutMs = 8000): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; FirecrawlAlexandriaWaterfall/0.1; +https://github.com/firecrawl)",
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
    });
    if (!res.ok) return null;
    const html = await res.text();
    // Skip obvious JS-only shells or anti-bot challenge pages.
    if (html.length < 400 || /cf-browser-verification|just a moment\.\.\./i.test(html)) {
      return null;
    }
    return html;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function scrapeWithFirecrawl(url: string, apiKey: string): Promise<string | null> {
  const res = await fetch("https://api.firecrawl.dev/v1/scrape", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      url,
      formats: ["markdown"],
      onlyMainContent: true,
    }),
  });

  if (!res.ok) return null;
  const payload = (await res.json()) as { success?: boolean; data?: { markdown?: string } };
  if (!payload.success || !payload.data?.markdown) return null;
  return payload.data.markdown;
}

export async function fetchPageWithFallback(
  url: string,
  options: { firecrawlApiKey?: string; allowFirecrawlFallback?: boolean } = {}
): Promise<FetchResult | null> {
  const direct = await fetchDirectHttp(url);
  if (direct) {
    return { url, content: direct, via: "direct-http", creditsUsed: 0 };
  }

  if (options.allowFirecrawlFallback && options.firecrawlApiKey) {
    const scraped = await scrapeWithFirecrawl(url, options.firecrawlApiKey);
    if (scraped) {
      return { url, content: scraped, via: "firecrawl-scrape", creditsUsed: 1 };
    }
  }

  return null;
}

export async function discoverPublicContactsForDomain(
  rawDomain: string,
  options: { firecrawlApiKey?: string; allowFirecrawlFallback?: boolean } = {}
): Promise<DomainDiscoveryResult> {
  const domain = normalizeDomain(rawDomain);
  const homepageUrl = `https://${domain}`;
  let creditsUsed = 0;

  const homeResult = await fetchPageWithFallback(homepageUrl, options);
  if (homeResult) creditsUsed += homeResult.creditsUsed;

  const candidateUrls = discoverCandidateUrls(domain, homeResult?.content);
  const pagesChecked: string[] = homeResult ? [homepageUrl] : [];

  const mergedDecisionMakers = new Map<string, PageContacts["decisionMakers"][number]>();
  const directEmails = new Set<string>();
  const genericEmails = new Set<string>();
  const phones = new Set<string>();

  const absorb = (parsed: PageContacts) => {
    for (const dm of parsed.decisionMakers) {
      const key = dm.name.toLowerCase();
      if (!mergedDecisionMakers.has(key)) mergedDecisionMakers.set(key, dm);
    }
    for (const e of parsed.directEmails) directEmails.add(e);
    for (const e of parsed.genericEmails) genericEmails.add(e);
    for (const p of parsed.phones) phones.add(p);
  };

  if (homeResult) {
    absorb(extractContactsFromPage(homeResult.content, homepageUrl));
  }

  for (const url of candidateUrls) {
    // Stop early once we have both a named decision-maker and a direct email.
    if (mergedDecisionMakers.size > 0 && directEmails.size > 0) break;

    const page = await fetchPageWithFallback(url, options);
    if (!page) continue;
    creditsUsed += page.creditsUsed;
    pagesChecked.push(url);
    absorb(extractContactsFromPage(page.content, url));
  }

  return {
    domain,
    pagesChecked,
    creditsUsed,
    contacts: {
      url: pagesChecked[0] ?? homepageUrl,
      decisionMakers: Array.from(mergedDecisionMakers.values()),
      directEmails: Array.from(directEmails),
      genericEmails: Array.from(genericEmails),
      phones: Array.from(phones),
    },
  };
}

