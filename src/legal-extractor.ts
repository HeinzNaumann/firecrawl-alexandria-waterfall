export interface DecisionMakerLead {
  name: string;
  role: string;
  sourceUrl: string;
  confidence: "high" | "medium";
}

export interface PageContacts {
  url: string;
  decisionMakers: DecisionMakerLead[];
  directEmails: string[];
  genericEmails: string[];
  phones: string[];
}

const GENERIC_LOCAL_PARTS = new Set([
  "info",
  "contact",
  "contacto",
  "hello",
  "hola",
  "hi",
  "team",
  "sales",
  "ventas",
  "support",
  "soporte",
  "admin",
  "office",
  "oficina",
  "privacy",
  "privacidad",
  "legal",
  "rgpd",
  "gdpr",
  "datenschutz",
  "noreply",
  "no-reply",
  "press",
  "jobs",
  "careers",
  "hr",
]);

const ROLE_PATTERNS: Array<{ pattern: RegExp; normalizedRole: string }> = [
  { pattern: /\b(ceo|chief executive officer)\b/i, normalizedRole: "CEO" },
  { pattern: /\b(founder|co-founder|fundador(?:a)?|gründer(?:in)?)\b/i, normalizedRole: "Founder" },
  { pattern: /\b(managing director|geschäftsführer(?:in)?|director(?:a)? general|gerente)\b/i, normalizedRole: "Managing Director" },
  { pattern: /\b(owner|propietario|propietaria|inhaber(?:in)?)\b/i, normalizedRole: "Owner" },
  { pattern: /\b(administrador(?:a)? único|administrador(?:a)?|sole administrator)\b/i, normalizedRole: "Administrator" },
];

const NAMED_ROLE_REGEX =
  /(?:CEO|Chief Executive Officer|Founder|Co-Founder|Managing Director|Geschäftsführer(?:in)?|Inhaber(?:in)?|Owner|Director(?:a)? General|Gerente|Fundador(?:a)?|Administrador(?:a)?(?: Único)?|Representante Legal)\s*[:\-–—]?\s*([A-ZÁÉÍÓÚÜÑÄÖÜ][a-záéíóúüñäöüß]+(?:\s+(?:van|von|de|del|la|y)?\s*[A-ZÁÉÍÓÚÜÑÄÖÜ][a-záéíóúüñäöüß\-]+){1,3})/g;

const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
const PHONE_REGEX = /(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}/g;

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  szlig: "ß",
  Auml: "Ä",
  Ouml: "Ö",
  Uuml: "Ü",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  ntilde: "ñ",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  Ntilde: "Ñ",
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&([a-zA-Z]+|#39);/g, (full, key) => NAMED_ENTITIES[key] ?? full)
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

export function htmlToCleanText(html: string): string {
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");

  const withBreaks = withoutScripts
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|br)\s*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return decodeHtmlEntities(withBreaks)
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export function classifyEmails(text: string): { directEmails: string[]; genericEmails: string[] } {
  const seen = new Set<string>();
  const directEmails: string[] = [];
  const genericEmails: string[] = [];

  for (const match of text.matchAll(EMAIL_REGEX)) {
    const email = match[0].toLowerCase();
    if (seen.has(email) || email.endsWith(".png") || email.endsWith(".jpg") || email.endsWith(".webp")) {
      continue;
    }
    seen.add(email);
    const localPart = email.split("@")[0] ?? "";
    if (GENERIC_LOCAL_PARTS.has(localPart)) {
      genericEmails.push(email);
    } else {
      directEmails.push(email);
    }
  }

  return { directEmails, genericEmails };
}

export function extractPhones(text: string): string[] {
  const seen = new Set<string>();
  const results: string[] = [];

  for (const match of text.matchAll(PHONE_REGEX)) {
    const raw = match[0].trim();
    const digits = raw.replace(/\D/g, "");
    // Filter out dates, tax IDs, and short numeric fragments.
    if (digits.length < 9 || digits.length > 15) continue;
    if (/^(19|20)\d{6}$/.test(digits)) continue;
    if (!raw.startsWith("+") && !raw.includes(" ") && !raw.includes("-")) continue;

    if (!seen.has(digits)) {
      seen.add(digits);
      results.push(raw);
    }
  }

  return results;
}

function normalizeRole(snippet: string): string {
  for (const { pattern, normalizedRole } of ROLE_PATTERNS) {
    if (pattern.test(snippet)) return normalizedRole;
  }
  return "Decision Maker";
}

function looksLikePersonName(candidate: string): boolean {
  const words = candidate.trim().split(/\s+/);
  if (words.length < 2 || words.length > 4) return false;
  const banned = new Set([
    "Spain",
    "España",
    "Germany",
    "Deutschland",
    "Street",
    "Calle",
    "Avenida",
    "Plaza",
    "Company",
    "Limited",
    "Sociedad",
    "Terms",
    "Privacy",
    "Policy",
    "Cookies",
    "Register",
    "Handelsregister",
  ]);
  return !words.some((w) => banned.has(w));
}

export function extractContactsFromPage(rawHtmlOrText: string, sourceUrl: string): PageContacts {
  const text = /<[a-z][\s\S]*>/i.test(rawHtmlOrText) ? htmlToCleanText(rawHtmlOrText) : rawHtmlOrText;
  const { directEmails, genericEmails } = classifyEmails(text);
  const phones = extractPhones(text);

  const decisionMakers: DecisionMakerLead[] = [];
  const seenNames = new Set<string>();

  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 260) continue;

    for (const match of trimmed.matchAll(NAMED_ROLE_REGEX)) {
      const fullSnippet = match[0];
      const name = (match[1] ?? "").trim();
      if (!looksLikePersonName(name)) continue;

      const key = name.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);

      decisionMakers.push({
        name,
        role: normalizeRole(fullSnippet),
        sourceUrl,
        confidence: "high",
      });
    }

    // Reverse pattern: "Jane Doe, Managing Director" or "Max Mustermann - Geschäftsführer"
    const reverseMatch = trimmed.match(
      /^([A-ZÁÉÍÓÚÜÑÄÖÜ][a-záéíóúüñäöüß]+(?:\s+[A-ZÁÉÍÓÚÜÑÄÖÜ][a-záéíóúüñäöüß\-]+){1,2})\s*[,|\-–—]\s*(CEO|Chief Executive Officer|Founder|Co-Founder|Managing Director|Geschäftsführer(?:in)?|Inhaber(?:in)?|Owner|Director(?:a)? General|Gerente|Fundador(?:a)?)\b/i
    );
    if (reverseMatch) {
      const name = reverseMatch[1].trim();
      const key = name.toLowerCase();
      if (looksLikePersonName(name) && !seenNames.has(key)) {
        seenNames.add(key);
        decisionMakers.push({
          name,
          role: normalizeRole(reverseMatch[2]),
          sourceUrl,
          confidence: "high",
        });
      }
    }
  }

  return {
    url: sourceUrl,
    decisionMakers,
    directEmails,
    genericEmails,
    phones,
  };
}

