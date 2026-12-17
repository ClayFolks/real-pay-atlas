// Live FX rate loader for React Native using Frankfurter REST API with offline fallback.
export const FRANKFURTER_URL = "https://api.frankfurter.app/latest?from=USD";

export async function loadRates(fallbackBundle) {
  const baseRates = Object.assign({ USD: 1 }, (fallbackBundle && fallbackBundle.rates) || {});
  try {
    const res = await fetch(FRANKFURTER_URL);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    if (!data || !data.rates) throw new Error("Malformed payload");
    return {
      status: "live",
      source: "Frankfurter (ECB)",
      date: data.date || fallbackBundle.date,
      rates: Object.assign({}, baseRates, data.rates, { USD: 1 }),
    };
  } catch (err) {
    return {
      status: "fallback",
      source: fallbackBundle.source || "Offline reference rates",
      date: fallbackBundle.date || "2026-12-17",
      rates: baseRates,
    };
  }
}
