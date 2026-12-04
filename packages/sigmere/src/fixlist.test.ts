import { test } from "node:test";
import assert from "node:assert/strict";
import { rankFixes } from "./fixlist.ts";

test("fix list: critical first, then dollars, then people, then severity", () => {
  const r = rankFixes([
    { id: "warn", cents: null, people: null, severity: "warning" },
    { id: "small$", cents: 21_200, people: 40, severity: "info" },
    { id: "big$", cents: 124_000, people: 79, severity: "info" },
    { id: "people", cents: null, people: 150, severity: "info" },
    { id: "silent", cents: null, people: null, severity: "critical" },
    { id: "zero$", cents: 0, people: 12, severity: "info" },
  ]);
  assert.deepEqual(r.map((x) => x.id), ["silent", "big$", "small$", "zero$", "people", "warn"]);
});
