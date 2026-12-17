import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchLiveRates } from "../web/js/fx.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fallback = JSON.parse(readFileSync(path.join(root, "data/fallback-rates.json"), "utf8"));

test("fetchLiveRates parses Frankfurter response and merges over fallback", async () => {
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ amount: 1, base: "USD", date: "2026-12-17", rates: { EUR: 0.91, GBP: 0.78 } }),
  });
  const res = await fetchLiveRates(fallback, { fetchImpl: mockFetch });
  assert.equal(res.status, "live");
  assert.equal(res.date, "2026-12-17");
  assert.equal(res.rates.EUR, 0.91);
  assert.equal(res.rates.USD, 1);
  assert.equal(res.rates.JPY, fallback.rates.JPY);
});

test("fetchLiveRates falls back cleanly on HTTP error or network failure", async () => {
  const failHttp = async () => ({ ok: false, status: 503 });
  const r1 = await fetchLiveRates(fallback, { fetchImpl: failHttp });
  assert.equal(r1.status, "fallback");
  assert.equal(r1.rates.EUR, fallback.rates.EUR);

  const failNet = async () => {
    throw new Error("offline");
  };
  const r2 = await fetchLiveRates(fallback, { fetchImpl: failNet });
  assert.equal(r2.status, "fallback");
  assert.equal(r2.rates.GBP, fallback.rates.GBP);
});
