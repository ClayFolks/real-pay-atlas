import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cities = JSON.parse(readFileSync(path.join(root, "data/cities.json"), "utf8"));
const presets = JSON.parse(readFileSync(path.join(root, "data/presets.json"), "utf8"));
const fallback = JSON.parse(readFileSync(path.join(root, "data/fallback-rates.json"), "utf8"));

test("cities.json has 32+ valid cities with unique IDs and full cost data", () => {
  assert.ok(cities.length >= 32, "expected at least 32 cities, got " + cities.length);
  const ids = new Set();
  const validRegions = new Set(["US", "Europe", "Asia-Pacific", "Americas"]);
  for (const c of cities) {
    assert.ok(!ids.has(c.id), "duplicate city id: " + c.id);
    ids.add(c.id);
    assert.ok(validRegions.has(c.region), "invalid region: " + c.region);
    assert.ok(Number.isFinite(fallback.rates[c.currency]), "missing fallback rate for " + c.currency);
    assert.ok(c.medianSalary > 0);
    assert.ok(c.costs.housing.roommate < c.costs.housing.studio);
    assert.ok(c.costs.housing.studio < c.costs.housing.oneBed);
    assert.ok(c.costs.groceries > 0 && c.costs.transit > 0 && c.costs.car > 0);
    assert.ok(Array.isArray(c.tax.brackets) && c.tax.brackets.length >= 2);
  }
});

test("presets.json references valid cities and lifestyle options", () => {
  const ids = new Set(cities.map((c) => c.id));
  assert.ok(presets.length >= 4);
  for (const p of presets) {
    assert.ok(ids.has(p.offerA.cityId), "unknown preset offerA city: " + p.offerA.cityId);
    assert.ok(ids.has(p.offerB.cityId), "unknown preset offerB city: " + p.offerB.cityId);
    assert.ok(p.offerA.salary > 0 && p.offerB.salary > 0);
    assert.ok(["roommate", "studio", "oneBed"].includes(p.lifestyle.housing));
    assert.ok(["transit", "car"].includes(p.lifestyle.commute));
    assert.ok(["cook", "balanced", "dineOut"].includes(p.lifestyle.dining));
  }
});

test("web/data and mobile/data stay synced with canonical data/", () => {
  for (const name of ["cities.json", "presets.json", "fallback-rates.json"]) {
    const canon = readFileSync(path.join(root, "data", name), "utf8");
    assert.equal(readFileSync(path.join(root, "web/data", name), "utf8"), canon, "web/data/" + name + " out of sync");
    assert.equal(readFileSync(path.join(root, "mobile/data", name), "utf8"), canon, "mobile/data/" + name + " out of sync");
  }
});
