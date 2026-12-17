/**
 * Real Pay Atlas REST API.
 * Serves /data JSON resources plus live/fallback FX rates and purchasing-power comparisons.
 * Also hosts the static /web PWA when run via "npm start".
 */
import express from "express";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import * as calc from "../web/js/calc.js";
import { fetchLiveRates } from "../web/js/fx.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

export function loadData(dir) {
  const base = dir || path.join(root, "data");
  const read = (name) => JSON.parse(readFileSync(path.join(base, name + ".json"), "utf8"));
  return {
    cities: read("cities"),
    presets: read("presets"),
    fallbackRates: read("fallback-rates"),
  };
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function createApp(options) {
  const opts = options || {};
  const db = opts.data || loadData();
  const app = express();
  app.disable("x-powered-by");

  let cachedRates = null;
  let cachedAt = 0;
  const CACHE_MS = 1000 * 60 * 30;

  async function getRates(forceRefresh) {
    if (opts.ratesBundle) return opts.ratesBundle;
    const now = Date.now();
    if (!forceRefresh && cachedRates && now - cachedAt < CACHE_MS) {
      return cachedRates;
    }
    const result = await fetchLiveRates(db.fallbackRates, { fetchImpl: opts.fetchImpl });
    cachedRates = result;
    cachedAt = now;
    return result;
  }

  app.use("/api", (req, res, next) => {
    res.set("Access-Control-Allow-Origin", "*");
    res.set("Cache-Control", "no-store");
    next();
  });

  app.get("/api/health", (req, res) => {
    res.json({
      ok: true,
      service: "real-pay-atlas",
      cities: db.cities.length,
      presets: db.presets.length,
    });
  });

  app.get("/api/cities", (req, res) => {
    let list = db.cities;
    if (req.query.region) {
      const r = String(req.query.region).toLowerCase();
      list = list.filter((c) => c.region.toLowerCase() === r);
    }
    if (req.query.q) {
      const q = String(req.query.q).toLowerCase();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.country.toLowerCase().includes(q) ||
          c.currency.toLowerCase().includes(q)
      );
    }
    res.json({ count: list.length, cities: list });
  });

  app.get("/api/cities/:id", (req, res, next) => {
    const city = db.cities.find((c) => c.id === String(req.params.id).toLowerCase());
    if (!city) return next(new HttpError(404, "not_found", "Unknown city: " + req.params.id));
    res.json(city);
  });

  app.get("/api/presets", (req, res) => {
    res.json({ count: db.presets.length, presets: db.presets });
  });

  app.get("/api/rates", async (req, res, next) => {
    try {
      const refresh = req.query.refresh === "1" || req.query.refresh === "true";
      const bundle = await getRates(refresh);
      res.json(bundle);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/compare", async (req, res, next) => {
    try {
      const idA = String(req.query.cityA || "nyc").toLowerCase();
      const idB = String(req.query.cityB || "austin").toLowerCase();
      const cityA = db.cities.find((c) => c.id === idA);
      const cityB = db.cities.find((c) => c.id === idB);
      if (!cityA) throw new HttpError(404, "not_found", "Unknown cityA: " + idA);
      if (!cityB) throw new HttpError(404, "not_found", "Unknown cityB: " + idB);

      const salaryA = req.query.salaryA !== undefined ? Number(req.query.salaryA) : cityA.medianSalary;
      const salaryB = req.query.salaryB !== undefined ? Number(req.query.salaryB) : cityB.medianSalary;
      if (!Number.isFinite(salaryA) || salaryA < 0 || !Number.isFinite(salaryB) || salaryB < 0) {
        throw new HttpError(400, "bad_request", "salaryA and salaryB must be non-negative numbers");
      }

      const lifestyle = calc.normalizeLifestyle({
        housing: req.query.housing,
        commute: req.query.commute,
        dining: req.query.dining,
        savingsTargetUsd: req.query.savingsTargetUsd,
      });

      const fxBundle = await getRates(false);
      const comparison = calc.compareOffers(cityA, salaryA, cityB, salaryB, lifestyle, fxBundle.rates);
      res.json({
        fx: { status: fxBundle.status, source: fxBundle.source, date: fxBundle.date },
        ...comparison,
      });
    } catch (err) {
      next(err);
    }
  });

  app.use((err, req, res, _next) => {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({
      error: err.code || "internal_error",
      message: err.message || "Unexpected server error",
    });
  });

  app.use(express.static(path.join(root, "web")));
  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const app = createApp();
  app.listen(port, () => {
    console.log("Real Pay Atlas running at http://localhost:" + port);
  });
}
