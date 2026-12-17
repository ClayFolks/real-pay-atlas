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
  const commute = ["transit", "car"].includes(src.commute) ? src.commute : DEFAULT_LIFESTYLE.commute;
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
  const transport = ls.commute === "car" ? city.costs.car : city.costs.transit;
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
