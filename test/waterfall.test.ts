import test from "node:test";
import assert from "node:assert/strict";
import { extractContactsFromPage, htmlToCleanText } from "../src/legal-extractor.ts";
import { planAlexandriaWaterfall } from "../src/alexandria-planner.ts";
import { discoverCandidateUrls, normalizeDomain } from "../src/firecrawl-client.ts";

test("extracts German Impressum owner and separates direct vs generic email", () => {
  const html = `
    <html><body>
      <h1>Impressum</h1>
      <p>Gesch&auml;ftsf&uuml;hrer: Lukas Weber</p>
      <p>E-Mail: l.weber@nordicbuilds.de</p>
      <p>Allgemein: info@nordicbuilds.de</p>
      <p>Telefon: +49 30 5550192</p>
    </body></html>
  `;

  const decoded = htmlToCleanText("<p>A &amp; B &nbsp; &quot;Test&quot;</p>");
  assert.equal(decoded, 'A & B "Test"');

  const parsed = extractContactsFromPage(html, "https://nordicbuilds.de/impressum");

  assert.equal(parsed.decisionMakers.length, 1);
  assert.equal(parsed.decisionMakers[0]?.name, "Lukas Weber");
  assert.equal(parsed.decisionMakers[0]?.role, "Managing Director");
  assert.deepEqual(parsed.directEmails, ["l.weber@nordicbuilds.de"]);
  assert.deepEqual(parsed.genericEmails, ["info@nordicbuilds.de"]);
  assert.deepEqual(parsed.phones, ["+49 30 5550192"]);
});

test("extracts Spanish LSSI-CE administrator and reverse 'Name, Role' lines", () => {
  const html = `
    <div>
      <h2>Aviso Legal</h2>
      <p>Directora General: Elena Morales</p>
      <p>Carlos Mendoza, Co-Founder</p>
      <p>privacidad@ejemplo.es</p>
    </div>
  `;

  const parsed = extractContactsFromPage(html, "https://ejemplo.es/aviso-legal");
  assert.equal(parsed.decisionMakers.length, 2);
  assert.equal(parsed.decisionMakers[0]?.name, "Elena Morales");
  assert.equal(parsed.decisionMakers[1]?.name, "Carlos Mendoza");
  assert.equal(parsed.decisionMakers[1]?.role, "Founder");
  assert.deepEqual(parsed.directEmails, []);
  assert.deepEqual(parsed.genericEmails, ["privacidad@ejemplo.es"]);
});

test("routes waterfall strictly by cost: free public -> enrich -> search -> budget cap", () => {
  const plan = planAlexandriaWaterfall(
    [
      {
        domain: "already-done.com",
        knownDecisionMaker: "Jane Doe",
        knownEmail: "jane@already-done.com",
      },
      {
        domain: "nordicbuilds.de",
        publicContacts: {
          url: "https://nordicbuilds.de/impressum",
          decisionMakers: [
            { name: "Lukas Weber", role: "Managing Director", sourceUrl: "https://nordicbuilds.de/impressum", confidence: "high" },
          ],
          directEmails: ["l.weber@nordicbuilds.de"],
          genericEmails: ["info@nordicbuilds.de"],
          phones: [],
        },
      },
      {
        domain: "solaris-estates.es",
        publicContacts: {
          url: "https://solaris-estates.es/aviso-legal",
          decisionMakers: [
            { name: "Elena Morales", role: "Managing Director", sourceUrl: "https://solaris-estates.es/aviso-legal", confidence: "high" },
          ],
          directEmails: [],
          genericEmails: ["contacto@solaris-estates.es"],
          phones: [],
        },
      },
      {
        domain: "acmecloud.io",
        publicContacts: {
          url: "https://acmecloud.io/about",
          decisionMakers: [],
          directEmails: [],
          genericEmails: ["hello@acmecloud.io"],
          phones: [],
        },
      },
    ],
    { totalBudgetCredits: 100, includeMobile: false, verifiedOnly: true }
  );

  assert.deepEqual(plan.skippedAlreadyComplete, ["already-done.com"]);
  assert.deepEqual(plan.resolvedFreeFromPublicPages, ["nordicbuilds.de"]);
  assert.equal(plan.enrichCalls.length, 1);
  assert.deepEqual(plan.enrichCalls[0]?.arguments.people, [
    { name: "Elena Morales", domain: "solaris-estates.es" },
  ]);
  assert.deepEqual(plan.enrichCalls[0]?.arguments.contact_fields, ["work_email"]);
  assert.equal(plan.searchCalls.length, 1);
  assert.deepEqual(plan.searchCalls[0]?.arguments.filters.company_domains, ["acmecloud.io"]);
  assert.ok(plan.budget.allocatedMaxCredits <= 100);
});

test("enforces zero budget safely when budget is exhausted", () => {
  const plan = planAlexandriaWaterfall(
    [{ domain: "acmecloud.io" }],
    { totalBudgetCredits: 0 }
  );
  assert.equal(plan.enrichCalls.length, 0);
  assert.equal(plan.searchCalls.length, 0);
  assert.equal(plan.budget.allocatedMaxCredits, 0);
});

test("normalizes domains and discovers same-origin legal links first", () => {
  assert.equal(normalizeDomain("https://www.Example.COM/about"), "example.com");
  const urls = discoverCandidateUrls(
    "example.com",
    `<a href="/impressum">Impressum</a><a href="https://other.com/legal">External</a>`
  );
  assert.ok(urls[0]?.startsWith("https://example.com/impressum"));
  assert.ok(!urls.some((u) => u.includes("other.com")));
});

