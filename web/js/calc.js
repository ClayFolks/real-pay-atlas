// Shared purchasing-power, tax, FX, and equivalent-salary engine.
// Used by the /web PWA, the /api REST server, the /tests suite, and /mobile.

export const WORK_HOURS_PER_MONTH = 160;

export const DEFAULT_LIFESTYLE = {
  housing: "oneBed",
  commute: "transit",
  dining: "balanced",
  savingsTargetUsd: 1500,
};

export const DINING_MULTIPLIERS = {
  cook: { groceries: 1.15, dining: 0.45 },
  balanced: { groceries: 1.0, dining: 1.0 },
  dineOut: { groceries: 0.72, dining: 1.65 },
};

export function normalizeLifestyle(input) {
  const src = input || {};
  const housing = ["roommate", "studio", "oneBed"].includes(src.housing) ? src.housing : DEFAULT_LIFESTYLE.housing;
  const commute = ["remote", "transit", "car"].includes(src.commute) ? src.commute : DEFAULT_LIFESTYLE.commute;
  const dining = ["cook", "balanced", "dineOut"].includes(src.dining) ? src.dining : DEFAULT_LIFESTYLE.dining;
  const rawTarget = Number(src.savingsTargetUsd);
  const savingsTargetUsd = Number.isFinite(rawTarget) && rawTarget >= 0 ? Math.round(rawTarget) : DEFAULT_LIFESTYLE.savingsTargetUsd;
  return { housing, commute, dining, savingsTargetUsd };
}

export function convertCurrency(amount, fromCurrency, toCurrency, ratesMap) {
  const val = Number(amount);
  if (!Number.isFinite(val)) return 0;
  if (fromCurrency === toCurrency) return val;
  const fromRate = ratesMap && Number(ratesMap[fromCurrency]);
  const toRate = ratesMap && Number(ratesMap[toCurrency]);
  if (!Number.isFinite(fromRate) || fromRate <= 0 || !Number.isFinite(toRate) || toRate <= 0) {
    throw new Error("Missing FX rate for " + fromCurrency + " -> " + toCurrency);
  }
  const usd = val / fromRate;
  return usd * toRate;
}

export function estimateTax(annualGrossLocal, city) {
  const gross = Math.max(0, Number(annualGrossLocal) || 0);
  const t = city.tax;
  if (gross === 0) {
    return {
      annualGross: 0,
      annualTax: 0,
      effectiveRate: 0,
      annualNet: 0,
      monthlyGross: 0,
      monthlyTax: 0,
      monthlyNet: 0,
    };
  }

  const taxable = Math.max(0, gross - (t.standardDeduction || 0));
  let incomeTax = 0;
  let prev = 0;
  for (const bracket of t.brackets) {
    const cap = bracket.upTo === null ? Infinity : bracket.upTo;
    if (taxable <= prev) break;
    const slice = Math.min(taxable, cap) - prev;
    incomeTax += slice * bracket.rate;
    prev = cap;
  }

  const socialBase = t.socialCap ? Math.min(gross, t.socialCap) : gross;
  const socialTax = socialBase * (t.socialRate || 0);
  const localTax = taxable * (t.localRate || 0);
  const annualTax = Math.min(gross * 0.62, incomeTax + socialTax + localTax);
  const annualNet = Math.max(0, gross - annualTax);

  return {
    annualGross: gross,
    annualTax,
    effectiveRate: annualTax / gross,
    annualNet,
    monthlyGross: gross / 12,
    monthlyTax: annualTax / 12,
    monthlyNet: annualNet / 12,
  };
}

export function monthlyExpenses(city, lifestyle) {
  const ls = normalizeLifestyle(lifestyle);
  const mult = DINING_MULTIPLIERS[ls.dining];
  const housing = city.costs.housing[ls.housing];
  const groceries = Math.round(city.costs.groceries * mult.groceries);
  const transport = ls.commute === "remote" ? 0 : ls.commute === "car" ? city.costs.car : city.costs.transit;
  const utilities = city.costs.utilities;
  const dining = Math.round(city.costs.dining * mult.dining);
  const total = housing + groceries + transport + utilities + dining;
  return { housing, groceries, transport, utilities, dining, total };
}

export function evaluateOffer(city, annualGrossLocal, lifestyle, ratesMap) {
  const ls = normalizeLifestyle(lifestyle);
  const tax = estimateTax(annualGrossLocal, city);
  const expenses = monthlyExpenses(city, ls);
  const monthlyLeftoverLocal = tax.monthlyNet - expenses.total;
  const hourlyNetLocal = tax.monthlyNet / WORK_HOURS_PER_MONTH;
  const hoursToPayRent = hourlyNetLocal > 0 ? expenses.housing / hourlyNetLocal : WORK_HOURS_PER_MONTH;
  const rentShareOfNet = tax.monthlyNet > 0 ? expenses.housing / tax.monthlyNet : 1;
  const savingsRate = tax.monthlyNet > 0 ? monthlyLeftoverLocal / tax.monthlyNet : 0;

  const toUsd = (v) => convertCurrency(v, city.currency, "USD", ratesMap);
  const monthlyGrossUsd = toUsd(tax.monthlyGross);
  const monthlyTaxUsd = toUsd(tax.monthlyTax);
  const monthlyNetUsd = toUsd(tax.monthlyNet);
  const expensesUsd = {
    housing: toUsd(expenses.housing),
    groceries: toUsd(expenses.groceries),
    transport: toUsd(expenses.transport),
    utilities: toUsd(expenses.utilities),
    dining: toUsd(expenses.dining),
    total: toUsd(expenses.total),
  };
  const monthlyLeftoverUsd = toUsd(monthlyLeftoverLocal);
  const targetGapUsd = monthlyLeftoverUsd - ls.savingsTargetUsd;

  return {
    cityId: city.id,
    cityName: city.name,
    country: city.country,
    currency: city.currency,
    symbol: city.symbol,
    annualGrossLocal: tax.annualGross,
    annualGrossUsd: toUsd(tax.annualGross),
    annualTaxLocal: tax.annualTax,
    effectiveTaxRate: tax.effectiveRate,
    monthlyGrossLocal: tax.monthlyGross,
    monthlyTaxLocal: tax.monthlyTax,
    monthlyNetLocal: tax.monthlyNet,
    expensesLocal: expenses,
    monthlyLeftoverLocal,
    monthlyGrossUsd,
    monthlyTaxUsd,
    monthlyNetUsd,
    expensesUsd,
    monthlyLeftoverUsd,
    annualLeftoverUsd: monthlyLeftoverUsd * 12,
    hoursToPayRent,
    rentShareOfNet,
    savingsRate,
    savingsTargetUsd: ls.savingsTargetUsd,
    passesTarget: monthlyLeftoverUsd >= ls.savingsTargetUsd,
    targetGapUsd,
  };
}

export function equivalentSalary(sourceCity, sourceSalaryLocal, targetCity, lifestyle, ratesMap) {
  const ls = normalizeLifestyle(lifestyle);
  const sourceEval = evaluateOffer(sourceCity, sourceSalaryLocal, ls, ratesMap);
  const targetLeftoverUsd = sourceEval.monthlyLeftoverUsd;

  let lo = 0;
  let hi = Math.max(targetCity.medianSalary * 4, convertCurrency(Math.max(50000, sourceSalaryLocal * 3), sourceCity.currency, targetCity.currency, ratesMap));
  for (let i = 0; i < 8; i++) {
    const ev = evaluateOffer(targetCity, hi, ls, ratesMap);
    if (ev.monthlyLeftoverUsd >= targetLeftoverUsd) break;
    hi *= 2;
  }

  for (let i = 0; i < 42; i++) {
    const mid = (lo + hi) / 2;
    const ev = evaluateOffer(targetCity, mid, ls, ratesMap);
    if (ev.monthlyLeftoverUsd < targetLeftoverUsd) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const targetSalaryLocal = Math.round(hi / 100) * 100;
  const targetSalaryUsd = convertCurrency(targetSalaryLocal, targetCity.currency, "USD", ratesMap);
  const sourceSalaryUsd = sourceEval.annualGrossUsd;
  const diffUsd = targetSalaryUsd - sourceSalaryUsd;
  const diffPct = sourceSalaryUsd > 0 ? diffUsd / sourceSalaryUsd : 0;

  return {
    sourceCityId: sourceCity.id,
    targetCityId: targetCity.id,
    targetCurrency: targetCity.currency,
    targetSymbol: targetCity.symbol,
    targetSalaryLocal,
    targetSalaryUsd,
    sourceSalaryUsd,
    diffUsd,
    diffPct,
    matchedMonthlyLeftoverUsd: targetLeftoverUsd,
  };
}

export function compareOffers(cityA, salaryA, cityB, salaryB, lifestyle, ratesMap) {
  const ls = normalizeLifestyle(lifestyle);
  const evalA = evaluateOffer(cityA, salaryA, ls, ratesMap);
  const evalB = evaluateOffer(cityB, salaryB, ls, ratesMap);
  const eqAtoB = equivalentSalary(cityA, salaryA, cityB, ls, ratesMap);
  const eqBtoA = equivalentSalary(cityB, salaryB, cityA, ls, ratesMap);
  const monthlyDiffUsd = evalA.monthlyLeftoverUsd - evalB.monthlyLeftoverUsd;
  const winner = Math.abs(monthlyDiffUsd) < 15 ? "tie" : monthlyDiffUsd > 0 ? "A" : "B";

  return {
    lifestyle: ls,
    offerA: evalA,
    offerB: evalB,
    equivalentAInB: eqAtoB,
    equivalentBInA: eqBtoA,
    summary: {
      winner,
      monthlyDiffUsd,
      annualDiffUsd: monthlyDiffUsd * 12,
      rentHoursDiff: evalA.hoursToPayRent - evalB.hoursToPayRent,
    },
  };
}

export function formatMoney(amount, currency, symbol) {
  const val = Number(amount);
  if (!Number.isFinite(val)) return (symbol || "$") + "0";
  const neg = val < 0;
  const abs = Math.abs(val);
  const rounded = Math.round(abs);
  const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const prefix = symbol || (currency === "USD" ? "$" : currency + " ");
  return (neg ? "-" : "") + prefix + formatted;
}

export function formatUsd(amount) {
  return formatMoney(amount, "USD", "$");
}

export function formatPct(rate, decimals = 1) {
  const val = Number(rate);
  if (!Number.isFinite(val)) return "0%";
  return (val * 100).toFixed(decimals) + "%";
}

export function buildWaterfallSteps(offer) {
  const gross = Math.round(offer.monthlyGrossUsd);
  const tax = Math.round(offer.monthlyTaxUsd);
  const housing = Math.round(offer.expensesUsd.housing);
  const transport = Math.round(offer.expensesUsd.transport);
  const living = Math.round(offer.expensesUsd.groceries + offer.expensesUsd.utilities + offer.expensesUsd.dining);
  const leftover = Math.round(offer.monthlyLeftoverUsd);
  return [
    { label: "Gross", value: gross, kind: "start" },
    { label: "Taxes", value: -tax, kind: "drop" },
    { label: "Housing", value: -housing, kind: "drop" },
    { label: "Commute", value: transport ? -transport : 0, kind: "drop" },
    { label: "Living", value: -living, kind: "drop" },
    { label: "Leftover", value: leftover, kind: leftover >= 0 ? "end-pos" : "end-neg" },
  ];
}

export function formatComparisonSummary(cmp) {
  const a = cmp.offerA, b = cmp.offerB;
  const win = cmp.summary.winner === "tie"
    ? "Essentially tied"
    : (cmp.summary.winner === "A" ? a.cityName : b.cityName) + " leads by " + formatUsd(Math.abs(cmp.summary.monthlyDiffUsd)) + "/mo (" + formatUsd(Math.abs(cmp.summary.annualDiffUsd)) + "/yr)";
  return [
    "Real Pay Atlas Comparison (" + cmp.lifestyle.housing + " · " + cmp.lifestyle.commute + " · " + cmp.lifestyle.dining + ")",
    "Offer A: " + a.cityName + " — " + formatMoney(a.annualGrossLocal, a.currency, a.symbol) + " gross -> " + formatUsd(a.monthlyLeftoverUsd) + "/mo leftover (" + formatPct(a.effectiveTaxRate) + " tax)",
    "Offer B: " + b.cityName + " — " + formatMoney(b.annualGrossLocal, b.currency, b.symbol) + " gross -> " + formatUsd(b.monthlyLeftoverUsd) + "/mo leftover (" + formatPct(b.effectiveTaxRate) + " tax)",
    "Verdict: " + win,
  ].join("\n");
}
