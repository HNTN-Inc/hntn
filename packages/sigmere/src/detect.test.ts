import { test } from "node:test";
import assert from "node:assert/strict";
import { formatHours, formatPhone, mergeProfiles, parseAddress, readBusiness, readProblems, tagsOnPage } from "./detect.ts";
import { classifyIndustry } from "./industry.ts";

const page = (body: string, head = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

test("phone formats North American numbers only", () => {
  assert.equal(formatPhone("+1 604-553-7000"), "(604) 553-7000");
  assert.equal(formatPhone("905.555.0199"), "(905) 555-0199");
  assert.equal(formatPhone("12345"), null);
  assert.equal(formatPhone("(055) 555-0199"), null);
});

test("address from a string and from PostalAddress", () => {
  assert.deepEqual(parseAddress("20033 64 Avenue\nLangley, BC, V2Y 1M9\nCanada"), { line: "20033 64 Avenue", city: "Langley", region: "BC", postal: "V2Y 1M9", country: "CA" });
  assert.deepEqual(parseAddress({ streetAddress: "1 Main St", addressLocality: "Oakville", addressRegion: "Ontario", postalCode: "l6j1a1", addressCountry: "CA" }), { line: "1 Main St", city: "Oakville", region: "ON", postal: "L6J 1A1", country: "CA" });
});

test("hours condense into ranges", () => {
  assert.equal(formatHours("Mo 09:00-17:00, Tu 09:00-17:00, We 09:00-17:00, Th 09:00-17:00, Fr 09:00-17:00, , "), "Mon–Fri 9am–5pm");
  assert.equal(formatHours(["Mo-Fr 07:00-19:00", "Sa 09:00-14:00"]), "Mon–Fri 7am–7pm · Sat 9am–2pm");
  assert.equal(formatHours([{ dayOfWeek: ["https://schema.org/Saturday"], opens: "10:00:00", closes: "14:30:00" }]), "Sat 10am–2:30pm");
  assert.equal(formatHours(null), null);
});

test("tags: gtag loader + config is one install; two pixels is a duplicate", () => {
  const html = `<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC1234567"></script><script>gtag('config','G-ABC1234567')</script>
  <script>fbq('init', '123456789012');fbq('init', '123456789012');</script>`;
  const t = tagsOnPage(html);
  assert.equal(t.get("ga4|G-ABC1234567"), 1);
  assert.equal(t.get("meta_pixel|123456789012"), 2);
  const p = readBusiness([{ url: "https://x.ca/", html }], { domain: "x.ca" });
  assert.ok(readProblems(p).some((x) => x.code === "duplicate_meta_pixel"));
});

test("industry: Google category beats words on the page", () => {
  assert.equal(classifyIndustry({ gbpTypes: ["dentist"], schemaTypes: [], title: "Physiotherapy", text: "physiotherapy physio" })?.key, "dental");
  assert.equal(classifyIndustry({ gbpTypes: [], schemaTypes: ["Plumber"], title: "", text: "" })?.key, "plumbing");
  assert.equal(classifyIndustry({ gbpTypes: [], schemaTypes: [], title: "Oakville Plumbing | Drain cleaning", text: "plumber plumbing water heater" })?.key, "plumbing");
  assert.equal(classifyIndustry({ gbpTypes: [], schemaTypes: [], title: "Welcome", text: "hello" }), null, "no guess on thin evidence");
  assert.equal(classifyIndustry({ gbpTypes: [], schemaTypes: [], title: "Plumbing and dental", text: "plumbing plumber dental dentist" }), null, "no guess when two groups tie");
});

test("full read of a small clinic site", () => {
  const home = page(
    `<h1>Downtown Physio</h1><nav><a href="/physiotherapy">Physiotherapy</a><a href="/massage">Massage Therapy</a><a href="/concussion">Concussion care</a></nav>
     <a href="tel:+19055550100">Call</a><a href="tel:905-555-0100">Call</a><a href="https://downtownphysio.janeapp.com">Book online</a>
     <p>Proudly serving Oakville, Burlington and Milton.</p><p>Initial assessment $120</p>`,
    `<title>Downtown Physio | Physiotherapy in Oakville</title><script type="application/ld+json">{"@context":"https://schema.org","@type":"MedicalClinic","name":"Downtown Physio","telephone":"905-555-0100","address":{"@type":"PostalAddress","streetAddress":"1 Main St","addressLocality":"Oakville","addressRegion":"ON","postalCode":"L6J 1A1"},"openingHours":["Mo-Fr 08:00-20:00"]}</script>
     <script src="https://www.googletagmanager.com/gtm.js?id=GTM-ABCD12"></script>`,
  );
  const p = readBusiness([{ url: "https://downtownphysio.ca/", html: home }], { domain: "downtownphysio.ca", now: new Date("2026-12-03T00:00:00Z") });
  assert.equal(p.name?.value, "Downtown Physio");
  assert.equal(p.phone?.value, "(905) 555-0100");
  assert.equal(p.address?.value.city, "Oakville");
  assert.equal(p.timezone?.value, "America/Toronto");
  assert.equal(p.currency?.value, "CAD");
  assert.equal(p.hours?.value, "Mon–Fri 8am–8pm");
  assert.equal(p.industry?.value.key, "physio");
  assert.deepEqual(p.booking_tools?.value, ["Jane App"]);
  assert.deepEqual(p.service_area?.value.towns, ["Oakville", "Burlington", "Milton"]);
  assert.ok(p.services?.value.includes("Concussion care"));
  assert.deepEqual(p.prices?.value, ["$120"]);
  assert.equal(p.model?.value, "leads");
  assert.ok(p.tags?.value.some((t) => t.kind === "gtm" && t.id === "GTM-ABCD12"));
});

test("an empty site says nothing rather than guessing", () => {
  const p = readBusiness([{ url: "https://x.ca/", html: page("<p>Coming soon</p>") }], { domain: "x.ca" });
  assert.equal(p.industry, undefined);
  assert.equal(p.phone, undefined);
  assert.equal(p.country?.confidence, "probable", ".ca alone is only probable");
});

test("owner edits survive a re-read", () => {
  const prev = readBusiness([{ url: "https://x.ca/", html: page("<h1>Plumbing</h1>", "<title>Plumbing plumber plumbing</title>") }], { domain: "x.ca" });
  prev.industry = { value: { group: "home_services", key: "hvac", label: "Heating and cooling" }, source: "You told us", confidence: "confirmed" };
  prev.edited = ["industry"];
  const next = readBusiness([{ url: "https://x.ca/", html: page("<h1>Plumbing</h1>", "<title>Plumbing plumber plumbing</title>") }], { domain: "x.ca" });
  assert.equal(mergeProfiles(prev, next).industry?.value.key, "hvac");
});

test("framework data blobs don't count as a second install", () => {
  const html = `<script async src="https://tag.sigmere.com/s/${"a".repeat(32)}.js"></script><script>self.__next_f.push([1,"[\\"script\\",{\\"src\\":\\"https://tag.sigmere.com/s/${"a".repeat(32)}.js\\"}]"])</script>`;
  assert.equal(tagsOnPage(html).get(`sigmere|${"a".repeat(32)}`), 1);
});

test("name from a title split on a middle dot", () => {
  const p = readBusiness([{ url: "https://x.com/", html: page("", "<title>Acme · We fix pipes</title>") }], { domain: "x.com" });
  assert.equal(p.name?.value, "Acme");
});
