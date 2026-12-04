import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDropoff, ownHealthy, pickHealthy, summarySentence, type DropGroup, type DropoffRaw } from "./journey.ts";
import { detectPageType, typeFromBehaviour, typeFromPath } from "./pages.ts";

const g = (mask: number, n: number, extra: Partial<DropGroup> = {}): DropGroup => ({
  mask, dev: "phone", n, slow_phone: 0, bot: 0, low_scroll: 0, broken: 0, price_hunt: 0, field_quit: 0, booking_issue: 0, outside: 0, came_back: 0, ...extra,
});
// bits: 1 stayed, 2 saw_service, 3 saw_pricing, 4 started, 5 done
const B = (...bits: number[]) => bits.reduce((m, b) => m | (1 << b), 1);

const raw = (groups: DropGroup[], seen = ["service", "pricing"]): DropoffRaw => ({
  seen_types: seen, groups, top_el: {}, top_field: { "4": "Insurance provider" }, lcp_p75_phone: 4200, examples: [],
});

test("page types: URL patterns, content, behaviour", () => {
  assert.equal(typeFromPath("/"), "home");
  assert.equal(typeFromPath("/services/physiotherapy/"), "service");
  assert.equal(typeFromPath("/blog/our-services"), "blog");
  assert.equal(typeFromPath("/services/pricing"), "pricing");
  assert.equal(typeFromPath("/book-online?x=1"), "booking");
  assert.equal(typeFromPath("/thank-you"), "thanks");
  assert.equal(typeFromPath("/privacy-policy"), "legal");
  assert.equal(typeFromPath("/langley-physio"), null);
  assert.deepEqual(detectPageType("/langley-physio", { schemaTypes: ["MedicalProcedure"] }), { type: "service", by: "content" });
  assert.deepEqual(detectPageType("/x", { cmsType: "product" }), { type: "product", by: "cms" });
  assert.equal(detectPageType("/x", {}), null);
  const b = typeFromBehaviour([{ path: "/start", n: 40, booking: 30 }, { path: "/a", n: 10, booking: 0 }]);
  assert.equal(b.get("/start"), "booking");
  assert.equal(b.get("/a"), undefined);
});

test("stages: each = previous − lost; people who skip a stage still count", () => {
  const d = buildDropoff(raw([
    g(B(), 400, { bot: 100, slow_phone: 150 }),
    g(B(1), 200, { low_scroll: 120 }),
    g(B(1, 2), 150, { price_hunt: 90 }),
    g(B(1, 2, 3), 100),
    g(B(1, 2, 3, 4), 100, { field_quit: 70, came_back: 10 }),
    g(B(1, 4, 5), 50), // booked without seeing pricing
  ]), { kind: "service", days: 30, healthy: {}, value: null });
  assert.deepEqual(d.stages.map((s) => s.n), [1000, 600, 400, 250, 150, 50]);
  for (const x of d.drops) assert.equal(x.lost, d.stages[x.from]!.n - d.stages[x.to]!.n);
  assert.equal(d.drops[0]!.reasons[0]!.key, "slow_phone");
  const form = d.drops[4]!;
  assert.equal(form.reasons[0]!.key, "field_quit");
  assert.match(form.reasons[0]!.evidence, /Insurance provider/);
  assert.equal(form.reasons.at(-1)!.key, "came_back");
  assert.equal(d.monthlyCents, null); // no benchmark, no dollars
  assert.equal(d.drops[0]!.costliest, true); // by people when no dollars
  assert.match(summarySentence(d, "visited"), /Of 1,000 people who visited, 50 booked \(5\.0%\)\. You lose the most people on the first page: 400\./);
});

test("a stage with no pages of its type is skipped, not a 100% drop", () => {
  const d = buildDropoff(raw([g(B(), 10), g(B(1, 2, 4, 5), 40)], ["service"]), { kind: "service", days: 30, healthy: {}, value: null });
  assert.deepEqual(d.stages.map((s) => s.key), ["landed", "stayed", "saw_service", "started", "done"]);
  assert.equal(d.skipped[0]!.key, "saw_pricing");
});

test("reasons need 30+ visitors at the step", () => {
  const d = buildDropoff(raw([g(B(), 10, { bot: 10 }), g(B(1, 2, 3, 4, 5), 15)]), { kind: "service", days: 30, healthy: {}, value: null });
  assert.equal(d.drops[0]!.enough, false);
  assert.equal(d.drops[0]!.reasons.length, 0);
});

test("leak value matches a hand calculation", () => {
  // form step: 150 enter, 50 book (actual 1/3); healthy 0.5; later rate 1 (done is the next stage); value $300; 30 days
  const d = buildDropoff(raw([
    g(B(), 400), g(B(1), 200), g(B(1, 2), 150), g(B(1, 2, 3), 100), g(B(1, 2, 3, 4), 100), g(B(1, 2, 3, 4, 5), 50),
  ]), {
    kind: "service", days: 30, value: { cents: 30000, label: "your value", estimated: false },
    healthy: { done: { rate: 0.5, source_kind: "own", label: "own", as_of: null, n: 3 } },
  });
  const form = d.drops[4]!;
  // (0.5 − 1/3) × 150 = 25 people × 1 × $300 = $7,500 a month
  assert.equal(form.monthlyCents, 750000);
  assert.equal(form.costliest, true);
  assert.equal(d.monthlyCents, 750000);
  // 60 days → half a month each
  const d2 = buildDropoff(raw([g(B(1, 2, 3, 4), 100), g(B(1, 2, 3, 4, 5), 50)]), {
    kind: "service", days: 60, value: { cents: 30000, label: "", estimated: true },
    healthy: { done: { rate: 0.5, source_kind: "own", label: "", as_of: null, n: 3 } },
  });
  assert.equal(d2.drops.at(-1)!.monthlyCents, Math.round((0.5 - 1 / 3) * 150 * 30000 / 2));
});

test("healthy rate: own history first, network needs 5+, reference never", () => {
  assert.equal(pickHealthy([
    { rate: 0.4, source_kind: "network", label: "n", as_of: null, n: 4 },
    { rate: 0.3, source_kind: "public", label: "p", as_of: null, n: null },
  ])!.source_kind, "public");
  assert.equal(pickHealthy([{ rate: 0.4, source_kind: "public", label: "r", as_of: null, n: null, reference: true }]), null);
  assert.equal(ownHealthy([{ entering: 40, continued: 10, month: "a" }, { entering: 40, continued: 20, month: "b" }]), null);
  assert.equal(ownHealthy([
    { entering: 40, continued: 10, month: "a" }, { entering: 40, continued: 20, month: "b" }, { entering: 40, continued: 16, month: "c" }, { entering: 5, continued: 5, month: "d" },
  ])!.rate, 0.4);
});

test("page types: same answers as the SQL twin (supabase/tests/page_types.json)", async () => {
  const { readFile } = await import("node:fs/promises");
  const rows = JSON.parse(await readFile(new URL("../../../supabase/tests/page_types.json", import.meta.url), "utf8")) as [string, string | null][];
  for (const [path, want] of rows) assert.equal(typeFromPath(path), want, path);
});
