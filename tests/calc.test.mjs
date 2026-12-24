import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  WORK_HOURS_PER_MONTH,
  estimateTax,
  monthlyExpenses,
  convertCurrency,
  evaluateOffer,
  equivalentSalary,
  compareOffers,
  buildWaterfallSteps,
  formatComparisonSummary,
  formatMoney,
} from "../web/js/calc.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cities = JSON.parse(readFileSync(path.join(root, "data/cities.json"), "utf8"));
const fallback = JSON.parse(readFileSync(path.join(root, "data/fallback-rates.json"), "utf8"));
const byId = (id) => cities.find((c) => c.id === id);

test("progressive tax increases monotonically and handles zero income", () => {
  const nyc = byId("nyc");
  const zero = estimateTax(0, nyc);
  assert.equal(zero.annualTax, 0);
  assert.equal(zero.effectiveRate, 0);

  const low = estimateTax(60000, nyc);
  const high = estimateTax(200000, nyc);
  assert.ok(low.effectiveRate > 0.15 && low.effectiveRate < 0.35);
  assert.ok(high.effectiveRate > low.effectiveRate);
  assert.ok(Math.abs(high.annualNet + high.annualTax - 200000) < 0.01);
});

test("Austin has lower effective tax than NYC at identical USD salary", () => {
  const nycTax = estimateTax(120000, byId("nyc"));
  const austinTax = estimateTax(120000, byId("austin"));
  assert.ok(austinTax.effectiveRate < nycTax.effectiveRate);
  assert.ok(austinTax.monthlyNet > nycTax.monthlyNet);
});

test("lifestyle controls adjust housing, commute, and dining accurately", () => {
  const chicago = byId("chicago");
  const lean = monthlyExpenses(chicago, { housing: "roommate", commute: "transit", dining: "cook" });
  const plush = monthlyExpenses(chicago, { housing: "oneBed", commute: "car", dining: "dineOut" });
  assert.ok(lean.housing < plush.housing);
  assert.ok(lean.transport < plush.transport);
  assert.ok(lean.dining < plush.dining);
  assert.ok(lean.total < plush.total);
});

test("currency conversion converts cleanly across non-USD pairs", () => {
  const rates = fallback.rates;
  const eurToUsd = convertCurrency(1000, "EUR", "USD", rates);
  assert.ok(Math.abs(eurToUsd - 1000 / rates.EUR) < 0.001);
  const gbpToJpy = convertCurrency(100, "GBP", "JPY", rates);
  assert.ok(Math.abs(gbpToJpy - (100 / rates.GBP) * rates.JPY) < 0.01);
  assert.equal(convertCurrency(500, "USD", "USD", rates), 500);
});

test("hours to pay rent uses 160 work hours per month", () => {
  const seattle = byId("seattle");
  const ev = evaluateOffer(seattle, 120000, { housing: "oneBed", commute: "transit", dining: "balanced", savingsTargetUsd: 1500 }, fallback.rates);
  const expected = ev.expensesLocal.housing / (ev.monthlyNetLocal / WORK_HOURS_PER_MONTH);
  assert.ok(Math.abs(ev.hoursToPayRent - expected) < 0.0001);
  assert.ok(ev.hoursToPayRent > 20 && ev.hoursToPayRent < 80);
});

test("equivalentSalary matches monthly leftover USD within $15", () => {
  const nyc = byId("nyc");
  const tokyo = byId("tokyo");
  const lifestyle = { housing: "studio", commute: "transit", dining: "balanced", savingsTargetUsd: 1500 };
  const sourceEval = evaluateOffer(nyc, 130000, lifestyle, fallback.rates);
  const eq = equivalentSalary(nyc, 130000, tokyo, lifestyle, fallback.rates);
  const targetEval = evaluateOffer(tokyo, eq.targetSalaryLocal, lifestyle, fallback.rates);
  assert.ok(Math.abs(targetEval.monthlyLeftoverUsd - sourceEval.monthlyLeftoverUsd) < 15);
});

test("compareOffers reports winner and savings target pass/gap status", () => {
  const cmp = compareOffers(
    byId("nyc"),
    125000,
    byId("austin"),
    125000,
    { housing: "oneBed", commute: "transit", dining: "balanced", savingsTargetUsd: 2500 },
    fallback.rates
  );
  assert.equal(cmp.summary.winner, "B");
  assert.ok(cmp.summary.monthlyDiffUsd < 0);
  assert.equal(typeof cmp.offerA.passesTarget, "boolean");
  assert.equal(typeof cmp.offerB.passesTarget, "boolean");
  assert.equal(formatMoney(-1250, "USD", "$"), "-$1,250");
});

test("remote commute mode sets monthly transport cost to zero", () => {
  const nyc = cities.find((c) => c.id === "nyc");
  const remoteExp = monthlyExpenses(nyc, { housing: "oneBed", commute: "remote", dining: "balanced" });
  const transitExp = monthlyExpenses(nyc, { housing: "oneBed", commute: "transit", dining: "balanced" });
  assert.equal(remoteExp.transport, 0);
  assert.ok(remoteExp.total < transitExp.total);
});

test("buildWaterfallSteps and formatComparisonSummary produce structured outputs", () => {
  const nyc = cities.find((c) => c.id === "nyc");
  const austin = cities.find((c) => c.id === "austin");
  const cmp = compareOffers(nyc, 130000, austin, 110000, { housing: "oneBed", commute: "remote", dining: "balanced" }, { USD: 1 });
  const steps = buildWaterfallSteps(cmp.offerA);
  assert.equal(steps.length, 6);
  assert.equal(steps[0].label, "Gross");
  assert.equal(steps[3].value, 0);
  const summary = formatComparisonSummary(cmp);
  assert.ok(summary.includes(nyc.name) && summary.includes(austin.name));
});
