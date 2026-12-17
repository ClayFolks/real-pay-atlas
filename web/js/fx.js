// Live FX rate loader using the Frankfurter REST API (ECB rates) with automatic fallback.
export const FRANKFURTER_URL = "https://api.frankfurter.app/latest?from=USD";

export async function fetchLiveRates(fallbackBundle, options) {
  const opts = options || {};
  const fetchImpl = opts.fetchImpl || (typeof fetch === "function" ? fetch : null);
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : 4500;
  const fallbackRates = Object.assign({ USD: 1 }, (fallbackBundle && fallbackBundle.rates) || {});

  if (!fetchImpl) {
    return {
      status: "fallback",
      source: (fallbackBundle && fallbackBundle.source) || "Offline reference rates",
      date: (fallbackBundle && fallbackBundle.date) || "unknown",
      fetchedAt: new Date().toISOString(),
      rates: fallbackRates,
    };
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetchImpl(FRANKFURTER_URL, controller ? { signal: controller.signal } : undefined);
    if (!res || !res.ok) {
      throw new Error("FX API HTTP " + (res ? res.status : "error"));
    }
    const payload = await res.json();
    if (!payload || !payload.rates || typeof payload.rates !== "object") {
      throw new Error("FX API returned unexpected payload");
    }
    // Merge live ECB rates over fallback so every supported currency is guaranteed present.
    const merged = Object.assign({}, fallbackRates, payload.rates, { USD: 1 });
    return {
      status: "live",
      source: "Frankfurter (ECB)",
      date: payload.date || (fallbackBundle && fallbackBundle.date) || new Date().toISOString().slice(0, 10),
      fetchedAt: new Date().toISOString(),
      rates: merged,
    };
  } catch (err) {
    return {
      status: "fallback",
      source: (fallbackBundle && fallbackBundle.source) || "Offline reference rates",
      date: (fallbackBundle && fallbackBundle.date) || "unknown",
      fetchedAt: new Date().toISOString(),
      error: err && err.message ? err.message : "Network unavailable",
      rates: fallbackRates,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
