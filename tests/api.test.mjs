import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createApp, loadData } from "../api/server.js";

const db = loadData();
const app = createApp({
  data: db,
  ratesBundle: {
    status: "fallback",
    source: db.fallbackRates.source,
    date: db.fallbackRates.date,
    rates: Object.assign({ USD: 1 }, db.fallbackRates.rates),
  },
});

const server = await new Promise((resolve) => {
  const s = app.listen(0, "127.0.0.1", () => resolve(s));
});
const base = "http://127.0.0.1:" + server.address().port;

after(() => server.close());

test("GET /api/health returns service summary", async () => {
  const res = await fetch(base + "/api/health");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.cities, db.cities.length);
});

test("GET /api/cities supports region and search filters", async () => {
  const all = await (await fetch(base + "/api/cities")).json();
  assert.equal(all.count, db.cities.length);

  const eu = await (await fetch(base + "/api/cities?region=Europe")).json();
  assert.ok(eu.count >= 8);
  assert.ok(eu.cities.every((c) => c.region === "Europe"));

  const q = await (await fetch(base + "/api/cities?q=tokyo")).json();
  assert.equal(q.count, 1);
  assert.equal(q.cities[0].id, "tokyo");
});

test("GET /api/cities/:id returns city or 404", async () => {
  const ok = await fetch(base + "/api/cities/lisbon");
  assert.equal(ok.status, 200);
  const city = await ok.json();
  assert.equal(city.currency, "EUR");

  const miss = await fetch(base + "/api/cities/atlantis");
  assert.equal(miss.status, 404);
});

test("GET /api/presets and /api/rates return valid JSON", async () => {
  const presets = await (await fetch(base + "/api/presets")).json();
  assert.equal(presets.count, db.presets.length);

  const rates = await (await fetch(base + "/api/rates")).json();
  assert.equal(rates.rates.USD, 1);
  assert.ok(rates.rates.EUR > 0);
});

test("GET /api/compare computes full comparison and validates errors", async () => {
  const res = await fetch(base + "/api/compare?cityA=nyc&salaryA=130000&cityB=tokyo&salaryB=10000000&housing=studio");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.offerA.cityId, "nyc");
  assert.equal(body.offerB.cityId, "tokyo");
  assert.ok(body.equivalentAInB.targetSalaryLocal > 0);

  const badCity = await fetch(base + "/api/compare?cityA=nope&cityB=austin");
  assert.equal(badCity.status, 404);

  const badSalary = await fetch(base + "/api/compare?cityA=nyc&salaryA=-500&cityB=austin");
  assert.equal(badSalary.status, 400);
});
